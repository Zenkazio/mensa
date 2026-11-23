import { createCalendar } from '../calendar.js';

const output = document.querySelector('#output');
const frame = document.querySelector('#preview');
const wait = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));
const doc = () => frame.contentDocument;
const win = () => frame.contentWindow;
function assert(ok, label) { if (!ok) throw new Error(label); }
function pass(label) { output.textContent += `\nPASS: ${label}`; }
async function ready() {
  for (let i = 0; i < 300; i++) {
    if (doc()?.querySelector('.cafeteria-chip') &&
        doc().querySelector('#menus').getAttribute('aria-busy') === 'false') return;
    await wait();
  }
  throw Error('Menus did not finish loading');
}
try {
  const sample = { meal: { name: 'Pasta, Spinat; Käse\\Kräuter\nBEGIN:VALARM' },
    canteen: { name: 'Mensa Ä', address: 'Straße 1, Dresden' } };
  const calendarCases = [
    ['2026-01-15', '20260115T163000Z', '20260115T173000Z'],
    ['2026-07-15', '20260715T153000Z', '20260715T163000Z'],
    ['2026-03-28', '20260328T163000Z', '20260328T173000Z'],
    ['2026-03-29', '20260329T153000Z', '20260329T163000Z'],
    ['2026-10-24', '20261024T153000Z', '20261024T163000Z'],
    ['2026-10-25', '20261025T163000Z', '20261025T173000Z'],
    ['2028-02-29', '20280229T163000Z', '20280229T173000Z'],
    ['2026-12-31', '20261231T163000Z', '20261231T173000Z']
  ];
  for (const [date, start, end] of calendarCases) {
    const ics = createCalendar([{ ...sample, date }], new Date('2026-01-01T00:00:00Z'));
    const unfolded = ics.replace(/\r\n /g, '');
    assert(unfolded.includes(`DTSTART:${start}\r\n`) && unfolded.includes(`DTEND:${end}\r\n`), 'Berlin 17:30–18:30 on ' + date);
    assert(unfolded.includes('DTSTAMP:20260101T000000Z\r\n'), 'Calendar creation timestamp');
    assert(unfolded.includes('SUMMARY:Pasta\\, Spinat\\; Käse\\\\Kräuter\\nBEGIN:VALARM\r\n'), 'Meal title escaped safely');
    assert(unfolded.includes('LOCATION:Mensa Ä\\, Straße 1\\, Dresden\r\n'), 'Cafeteria name and address');
    assert(!unfolded.includes('\r\nBEGIN:VALARM'), 'Text cannot inject calendar components');
    assert(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n') && ics.endsWith('END:VCALENDAR\r\n'), 'Standard calendar envelope');
  }
  const week = createCalendar([
    { ...sample, date: '2026-07-15' },
    { ...sample, meal: { name: 'Zweites Gericht' }, date: '2026-07-16', canteen: { name: 'Mensa B' } }
  ], new Date('2026-01-01T00:00:00Z')).replace(/\r\n /g, '');
  assert((week.match(/\r\nBEGIN:VEVENT\r\n/g) || []).length === 2, 'One file holds one event per card');
  const uids = [...week.matchAll(/UID:(\S+)@mensa/g)].map((match) => match[1]);
  assert(uids.length === 2 && uids[0] !== uids[1], 'Each event gets its own UID');
  assert(week.includes('SUMMARY:Zweites Gericht\r\n') && week.includes('LOCATION:Mensa B\r\n'), 'Every event keeps its own title and location');
  let emptyRejected = false;
  try { createCalendar([]); } catch (error) { emptyRejected = error instanceof RangeError; }
  assert(emptyRejected, 'An empty weekly calendar is rejected');
  const longTitle = 'Käse 🍝, Kräuter; '.repeat(20);
  const folded = createCalendar([{ ...sample, meal: { name: longTitle }, date: '2026-07-15' }]);
  assert(folded.split('\r\n').every((line) => new TextEncoder().encode(line).length <= 75), 'Calendar lines folded at 75 UTF-8 octets');
  assert(folded.replace(/\r\n /g, '').includes('SUMMARY:' + longTitle.replace(/,/g, '\\,').replace(/;/g, '\\;') + '\r\n'), 'Unicode title preserved through folding');
  pass('Calendar format, multiple events with unique UIDs, safe title/location text, Unicode folding and Berlin summer/winter/DST times');

  const [html, css] = await Promise.all([
    fetch('../index.html').then((response) => response.text()),
    fetch('../styles.css').then((response) => response.text())
  ]);
  const fixture = `
    const NativeDate = window.Date;
    window.Date = class extends NativeDate {
      constructor(...args) { super(...(args.length ? args : ['2026-12-31T11:00:00Z'])); }
      static now() { return new NativeDate('2026-12-31T11:00:00Z').getTime(); }
    };
    Object.defineProperty(window, 'localStorage', { value: {
      getItem() { return '[2]'; }, setItem() {}
    }});
    window.requests = [];
    window.activeRequests = 0;
    window.maxRequests = 0;
    window.failTuesday = true;
    window.testDelay = 10;
    window.calendarDownloads = [];
    URL.createObjectURL = (blob) => { window.calendarBlob = blob; return 'blob:calendar-test'; };
    URL.revokeObjectURL = () => {};
    const nativeClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function() {
      if (this.download.endsWith('.ics')) window.calendarDownloads.push({name:this.download,url:this.href});
      else nativeClick.call(this);
    };
    window.fetch = (url, {signal} = {}) => new Promise((resolve, reject) => {
      window.requests.push(url);
      window.activeRequests++;
      window.maxRequests = Math.max(window.maxRequests, window.activeRequests);
      let finished = false;
      const finish = () => {
        if (finished) return false;
        finished = true;
        window.activeRequests--;
        signal?.removeEventListener('abort', abort);
        return true;
      };
      const abort = () => {
        clearTimeout(timer);
        if (finish()) reject(new DOMException('Cancelled', 'AbortError'));
      };
      const timer = setTimeout(() => {
        if (!finish()) return;
        if (url.endsWith('/canteens')) {
          resolve(new Response(JSON.stringify([
            {id:1,name:'Selected A',address:'Campus'},
            {id:2,name:'Hidden B'},{id:3,name:'Selected C'}
          ]))); return;
        }
        const [, id, date] = url.match(/canteens\\/(\\d+)\\/days\\/([\\d-]+)\\/meals/);
        if (id === '3' && date === '2026-12-29' && window.failTuesday) {
          resolve(new Response('', {status:500})); return;
        }
        const meal = (suffix, category, notes = []) => ({
          id: Number(id)*100 + suffix, name: date + ' ' + category + (category.includes('vegan') ? ' (A1)' : ''),
          category, notes, prices:{Studierende:2.35,Bedienstete:4.90}
        });
        const meals = [meal(1,'Mittag')];
        if (id === '1' && new NativeDate(date+'T12:00:00Z').getUTCDay() !== 5) {
          meals.push(meal(2,'Abendangebot vegan',['Menü ist vegan']),meal(3,'Abendangebot Fleisch'));
        }
        resolve(new Response(JSON.stringify(meals)));
      }, window.testDelay);
      signal?.addEventListener('abort', abort, {once:true});
      if (signal?.aborted) abort();
    });
  `;
  frame.srcdoc = html.replace('<head>', `<head><base href="${new URL('../', location.href)}"><script>${fixture}<\/script>`)
    .replace('<link rel="stylesheet" href="./styles.css">', `<style>${css.replace(/^@import.*$/m, '')}</style>`);
  await ready();
  const layoutSwitch = doc().querySelector('#tom-layout-week');
  const layoutControl = doc().querySelector('#tom-layout');
  const evening = doc().querySelector('#evening-switch');
  assert(!doc().querySelector('#tom-view'), 'Tom-View toggle is gone');
  assert(!doc().querySelector('#start-picker') && !doc().querySelector('#start-slot'), 'Swipe and random buttons are gone');
  assert(!evening.checked, 'Initial midday setting');
  assert(!layoutControl.hidden, 'Tag/Woche layout switch is visible');
  assert(doc().querySelector('.tom-stream') && !doc().querySelector('.tom-stream.is-week'),
    'Landing page opens in the continuous Tom-View style');
  assert(Math.abs(doc().querySelector('.menu-area').getBoundingClientRect().top) <= 2,
    'Landing page starts at the meals, not the filters');
  assert(!doc().querySelector('.meal-calendar-button') && !doc().querySelector('.meal-select'),
    'Calendar selection is limited to week mode');
  const dayLabels = [...doc().querySelectorAll('#menus .meal-label')];
  assert(dayLabels.length === 2 && dayLabels.map((label) => label.textContent).join(' ') === 'Selected A – Mittag Selected C – Mittag',
    'Day cards combine the cafeteria and station on one line');
  assert(!doc().querySelector('#menus .meal-category'), 'The station is not repeated on a second line');
  assert(!doc().querySelector('.canteen-section') && !doc().querySelector('.meal-viewport'),
    'Classic per-cafeteria view is not rendered');
  assert(!evening.disabled, 'Day mode keeps the main page period switch');
  doc().querySelector('#week-days .day-button[data-date="2026-12-28"]').click();
  await ready();
  assert(doc().querySelector('#menus .meal-name').textContent.includes('2026-12-28'),
    'Day strip navigates between single days');
  pass('Tom-View is the only view, starts at the meals and combines cafeteria/station in one line');

  layoutSwitch.click();
  await ready();
  assert(doc().querySelector('.tom-stream.is-week') && !doc().querySelector('.tom-stream:not(.is-week)'),
    'Slider switches to the weekly evening view');
  const labels = [...doc().querySelectorAll('#menus .meal-label')];
  assert(labels.length === 8, 'Published evening offers from Monday to Thursday fill the grid');
  assert(labels[0].textContent.startsWith('Mo., 28. Dez.') && labels[0].textContent.endsWith('Selected A – Abendangebot vegan'),
    'First card labels Monday, its cafeteria and its station');
  assert(labels[labels.length - 1].textContent.startsWith('Do., 31. Dez.'), 'Unpublished Friday contributes no cards');
  assert(win().requests.filter((url) => url.includes('/days/')).every((url) => {
    const date = url.match(/days\/([\d-]+)/)[1];
    return ![0, 6].includes(new Date(date + 'T12:00:00Z').getUTCDay());
  }), 'Weekend menus are not requested');
  assert(doc().querySelector('#results-summary').textContent.includes('1. Januar 2027'), 'Weekly summary ends on Friday');
  assert([...doc().querySelectorAll('#menus .meal-name')].every((name) => name.textContent.includes('Abendangebot')), 'Only evening menus displayed');
  assert(!win().requests.some((url) => url.includes('/canteens/2/')), 'Hidden cafeteria never requested');
  assert(win().maxRequests <= 4, 'At most four concurrent requests');
  assert(evening.checked && evening.disabled, 'Weekly mode locks Abend selection');
  const ids = [...doc().querySelectorAll('[id]')].map((node) => node.id);
  assert(new Set(ids).size === ids.length, 'Repeated cafeterias have unique accessible IDs');
  pass('Flat weekly grid, day/cafeteria/station labels, no weekend requests, year boundary, evening-only data, hidden cafeterias, concurrency and unique IDs');

  // The single download is a desktop affordance; check it where it is visible.
  frame.width = 1200;
  await ready();
  const firstCalendar = doc().querySelector('#menus .meal-calendar-button');
  assert(!firstCalendar, 'Individual calendar buttons are gone');
  const weekCalendar = doc().querySelector('#menus .week-calendar-button');
  assert(weekCalendar && weekCalendar.getAttribute('aria-label') === '8 Termine als Kalenderdatei (.ics) herunterladen',
    'One calendar button counts the whole week');
  assert(weekCalendar.textContent === '8 Termine als Kalenderdatei (.ics) herunterladen' && weekCalendar.querySelector('svg'), 'Weekly calendar button with calendar icon and count');
  assert(weekCalendar.previousElementSibling?.classList.contains('meal-grid'), 'Weekly calendar button sits below the cards');
  const selectBoxes = [...doc().querySelectorAll('#menus .meal-select')];
  assert(selectBoxes.length === 8 && selectBoxes.every((box) => box.checked), 'Every weekly card is selected by default');
  assert(selectBoxes.every((box) => /^Termin auswählen: /.test(box.getAttribute('aria-label'))), 'Checkboxes name their meal and date');
  weekCalendar.click();
  const imported = (await win().calendarBlob.text()).replace(/\r\n /g, '');
  assert(win().calendarDownloads.length === 1 && win().calendarDownloads[0].name === 'mensa-2026-12-28.ics', 'Download is a single file named for the Monday');
  assert(win().calendarBlob.type === 'text/calendar;charset=utf-8', 'Calendar MIME type');
  assert((imported.match(/\r\nBEGIN:VEVENT\r\n/g) || []).length === 8, 'Every weekly card is one event in the single file');
  assert(imported.includes('SUMMARY:2026-12-28 Abendangebot vegan\r\n'), 'Meals keep their titles as event titles');
  assert(imported.includes('LOCATION:Selected A\\, Campus\r\n'), 'Each event keeps its cafeteria');
  assert(imported.includes('DTSTART:20261228T163000Z\r\n') && imported.includes('DTEND:20261228T173000Z\r\n'), 'Weekly events use 17:30–18:30 Berlin');
  assert(imported.indexOf('DTSTART:20261228T163000Z') < imported.indexOf('DTSTART:20261229T163000Z'), 'Events follow the week order');

  selectBoxes[0].click();
  selectBoxes[1].click();
  assert(!doc().querySelector('.picker-detail').open, 'Unticking a card does not open its details');
  assert(weekCalendar.textContent === '6 Termine als Kalenderdatei (.ics) herunterladen' && !weekCalendar.disabled,
    'The button counts only the ticked cards');
  // A dietary toggle re-renders the very same eight cards.
  doc().querySelector('#dietary-filter input[value="vegetarian"]').click();
  await ready();
  const weekCalendarAfter = doc().querySelector('#menus .week-calendar-button');
  const boxesAfter = [...doc().querySelectorAll('#menus .meal-select')];
  assert(boxesAfter.length === 8 && !boxesAfter[0].checked && !boxesAfter[1].checked && boxesAfter[2].checked,
    'A re-render keeps unticked cards unticked');
  assert(weekCalendarAfter.textContent === '6 Termine als Kalenderdatei (.ics) herunterladen',
    'The ticked count survives a re-render');
  weekCalendarAfter.click();
  const subset = (await win().calendarBlob.text()).replace(/\r\n /g, '');
  assert(win().calendarDownloads.length === 2, 'A second download replaces the calendar blob');
  assert((subset.match(/\r\nBEGIN:VEVENT\r\n/g) || []).length === 6, 'Only ticked cards go into the file');
  assert(!subset.includes('SUMMARY:2026-12-28 Abendangebot vegan\r\n') &&
    !subset.includes('SUMMARY:2026-12-28 Abendangebot Fleisch\r\n'), 'Unticked meals are left out');
  for (const box of boxesAfter) if (box.checked) box.click();
  assert(weekCalendarAfter.disabled && weekCalendarAfter.textContent === '0 Termine als Kalenderdatei (.ics) herunterladen',
    'The button is disabled and empty when nothing is ticked');
  weekCalendarAfter.click();
  assert(win().calendarDownloads.length === 2, 'An empty selection downloads nothing');
  for (const box of boxesAfter) box.click();
  assert(weekCalendarAfter.textContent === '8 Termine als Kalenderdatei (.ics) herunterladen', 'Reticking restores every card');
  doc().querySelector('#dietary-filter input[value="vegetarian"]').click();
  await ready();
  const previewCard = doc().querySelector('#menus .meal-preview');
  previewCard.focus();
  previewCard.dispatchEvent(new (win()).KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  const detailsDialog = doc().querySelector('.picker-detail');
  assert(detailsDialog.open && !detailsDialog.querySelector('.meal-calendar-button') && !detailsDialog.querySelector('.week-calendar-button'), 'Details dialog has no calendar button of its own');
  detailsDialog.querySelector('.picker-close').click();
  pass('A single weekly calendar file contains exactly the ticked cards, and the selection survives a re-render');
  frame.width = 390;
  await ready();

  const failureNote = doc().querySelector('.tom-stream.is-week > .canteen-empty');
  assert(failureNote && failureNote.textContent.includes('1 Speiseplan konnte nicht geladen werden'), 'Partial failure remains visible');
  win().failTuesday = false;
  const beforeRetry = win().requests.length;
  failureNote.querySelector('button').click();
  await ready();
  assert(win().requests.length === beforeRetry + 1, 'Retry fetches only missing response; successful results cached');
  pass('Partial failures and retry without discarding successful days');

  layoutSwitch.click();
  await ready();
  const backStream = doc().querySelector('.tom-stream');
  assert(backStream && !backStream.classList.contains('is-week') &&
    !doc().querySelector('#menus .meal-calendar-button'),
    'Slider returns to the main-page-style day view');
  assert(doc().querySelectorAll('#menus .meal-label').length === 2, 'Day view shows the selected day again');
  assert(!evening.disabled, 'Day mode re-enables the period switch');

  layoutSwitch.click();
  await ready();
  doc().querySelector('#dietary-filter input[value="meat"]').click();
  doc().querySelector('#dietary-filter input[value="vegetarian"]').click();
  await ready();
  assert(doc().querySelectorAll('#menus .meal-name').length === 4 &&
    [...doc().querySelectorAll('#menus .meal-name')].every((node) => node.textContent.includes('vegan')), 'Dietary multiselect applies across week');
  const beforeExclusions = win().requests.length;
  assert(doc().querySelector('#additive-options input[data-code="A1"]').checked, 'Allergen codes start selected, which means shown');
  assert(doc().querySelector('#additive-count').textContent === 'Keine ausgeblendet', 'No codes hidden by default');
  assert(doc().querySelector('#clear-additives').disabled, 'Reset is disabled while nothing is hidden');
  doc().querySelector('#additive-options input[data-code="A1"]').click();
  await ready();
  assert(!doc().querySelector('#menus .meal-card') &&
    doc().querySelector('#menus .message h3').textContent === 'Keine passenden Abendangebote',
    'Deselecting a code empties the weekly grid with a weekly empty state');
  assert(!doc().querySelector('#additive-options input[data-code="A1"]').checked, 'Hidden code stays listed, unchecked');
  assert(doc().querySelector('#additive-count').textContent === '1 ausgeblendet', 'Hidden code count is announced');
  doc().querySelector('#clear-additives').click();
  await ready();
  assert(doc().querySelectorAll('#menus .meal-name').length === 4, 'Reset restores filtered weekly meals');
  assert(doc().querySelector('#additive-options input[data-code="A1"]').checked, 'Reset re-selects all codes');
  assert(win().requests.length === beforeExclusions, 'Weekly exclusions reuse cached raw responses');
  doc().querySelector('input[name="price-category"][value="employee"]').click();
  assert([...doc().querySelectorAll('#menus .meal-prices')].every((node) => node.textContent.includes('4,90')), 'Selected price applies across week');
  doc().querySelector('#dietary-filter input[value="meat"]').click();
  doc().querySelector('#dietary-filter input[value="vegetarian"]').click();
  await ready();
  assert(doc().querySelectorAll('#menus .meal-name').length === 8, 'Restored diet selections reload the full week');
  pass('Layout slider, shared cache, dietary multiselect, additive exclusions and price selections');

  const next = doc().querySelector('#next-week');
  assert(next.getAttribute('aria-label') === 'Nächste Woche', 'Mobile arrows announce whole week');
  next.click();
  await ready();
  assert(doc().querySelector('#menus .meal-label').textContent.startsWith('Mo., 4. Jan.'), 'Next arrow changes whole week on mobile');
  const stableWeek = doc().querySelector('#menus .meal-label').textContent;
  win().testDelay = 50;
  next.click();
  doc().querySelector('#previous-week').click();
  await ready();
  assert(doc().querySelector('#menus .meal-label').textContent === stableWeek, 'Rapid week changes settle on the latest selection');
  assert(win().maxRequests <= 4, 'Concurrency bound remains valid through cancellation');
  win().testDelay = 10;
  layoutSwitch.click();
  await ready();
  assert(doc().querySelector('.tom-stream') && !doc().querySelector('.tom-stream.is-week'),
    'Slider returns to the day view after week navigation');
  pass('Week navigation and rapid changes cancel obsolete work');

  for (const width of [320, 390, 1200]) {
    const mobile = width <= 560;
    frame.width = width;
    await ready();
    assert(doc().documentElement.scrollWidth <= width, 'No horizontal overflow at ' + width);
    const dayCards = doc().querySelectorAll('.tom-stream .meal-grid > .meal-card');
    const dayHeight = dayCards[0].getBoundingClientRect().height;
    if (mobile) {
      assert(dayCards.length >= 2, 'Multiple meals available for the row check at ' + width);
      assert(dayCards[0].getBoundingClientRect().top === dayCards[1].getBoundingClientRect().top,
        'Two day-mode meals share one row at ' + width);
      assert(dayHeight >= 220, 'Day-mode card sizes to its content at ' + width);
    } else {
      assert(dayHeight === 360, 'Day-mode cards keep their 360px height at ' + width);
    }
    assert(doc().querySelector('.meal-content').scrollHeight <= doc().querySelector('.meal-content').clientHeight + 1,
      'Day-mode card content does not overflow at ' + width);
    const gridGap = win().getComputedStyle(doc().querySelector('.tom-stream .meal-grid')).columnGap;
    const gutter = win().getComputedStyle(doc().querySelector('.container')).paddingLeft;
    const nameSize = win().getComputedStyle(doc().querySelector('.meal-name')).fontSize;
    const metaSize = win().getComputedStyle(doc().querySelector('.meal-label')).fontSize;
    if (mobile) {
      assert(gridGap === '2px', 'Tighter mobile gap between cards at ' + width);
      assert(gutter === '2px', 'Tighter mobile gap to the page edge at ' + width);
      assert(nameSize === '15px' && metaSize === '11px', 'Slightly smaller mobile card text at ' + width);
    } else {
      assert(gridGap === '8px', 'Tighter desktop gap between cards at ' + width);
      assert(gutter === '8px', 'Tighter desktop gap to the page edge at ' + width);
      assert(nameSize === '16px' && metaSize === '12px', 'Desktop card text unchanged at ' + width);
    }
    layoutSwitch.click();
    await ready();
    assert(doc().documentElement.scrollWidth <= width, 'No horizontal overflow in week mode at ' + width);
    const weekHeight = doc().querySelector('.meal-card').getBoundingClientRect().height;
    if (mobile) {
      assert(weekHeight >= 250, 'Week-mode card sizes to its content at ' + width);
    } else {
      assert(weekHeight === 400, 'Week-mode cards keep their 400px height at ' + width);
    }
    const content = doc().querySelector('.meal-content');
    assert(content.scrollHeight <= content.clientHeight + 1, 'Week-mode card content does not overflow at ' + width);
    const weekCalendar = doc().querySelector('#menus .week-calendar-button');
    const selectBox = doc().querySelector('#menus .meal-select');
    if (mobile) {
      assert(win().getComputedStyle(weekCalendar).display === 'none' && win().getComputedStyle(selectBox).display === 'none',
        'Weekly calendar button and card selection are hidden on phones at ' + width);
    } else {
      assert(win().getComputedStyle(weekCalendar).display === 'inline-flex' && win().getComputedStyle(selectBox).display !== 'none' &&
        weekCalendar.getBoundingClientRect().top >= doc().querySelector('#menus .meal-grid').getBoundingClientRect().bottom &&
        weekCalendar.getBoundingClientRect().right <= width, 'Weekly calendar button and card selection stay visible below the cards at ' + width);
    }
    layoutSwitch.click();
    await ready();
  }
  doc().querySelector('#theme-toggle').click();
  assert(doc().documentElement.dataset.theme, 'Theme toggle still works');
  doc().querySelector('#toggle-all').click();
  await ready();
  assert(doc().querySelector('#results-summary').textContent === 'Keine Mensa ausgewählt', 'No selection empty state');
  pass('Responsive meal rows, tighter gaps, mobile type scale, themes and empty cafeteria selection');
  output.textContent += '\n\nAll tests passed.';
  document.title = 'PASS — Tom-View regression tests';
} catch (error) {
  output.textContent += `\nFAIL: ${error.message}`;
  document.title = 'FAIL — Tom-View regression tests';
  console.error(error);
}

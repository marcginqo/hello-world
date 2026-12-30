import * as M from './model.js';
import { money, PRICES } from './money.js';
import { find } from './search.js';
import * as C from './city.js';

{
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const num = (n, d = 0) => Number(n).toLocaleString('en-CA', { minimumFractionDigits: d, maximumFractionDigits: d });
  const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
  const KEY = 'burnaby-transit-sites-2', PAGE = 10, STOREY = 3.2;
  const tall = (n) => (n === 40 ? '40+' : n);

  // ---------- settings ----------
  const start = { view: 'city', tall: C.TODAY.tall, mid: C.TODAY.mid, yard: C.TODAY.yard, slim: 0, station: -1, storeys: 8, lots: 6, rental: false, large: false, sort: 'even', ...PRICES, home: M.DEFAULTS.home, cover: M.DEFAULTS.cover, open: M.DEFAULTS.large, mine: [] };
  const state = { ...start };
  let saved = null;
  try { saved = window.claude?.hot?.data ?? JSON.parse(localStorage.getItem(KEY)); } catch { /* storage is off */ }
  if (saved && typeof saved === 'object') for (const k of Object.keys(start)) if (typeof saved[k] === typeof start[k]) state[k] = saved[k];
  const OPTIONS = { tall: [15, 20, 25, 30], mid: [9, 12, 15, 18], yard: [2, 3, 4], slim: [0, 1] };
  for (const k in OPTIONS) if (!OPTIONS[k].includes(state[k])) state[k] = C.TODAY[k];
  if (state.view !== 'site') state.view = 'city';
  const city = () => state.view === 'city';
  if (!M.CLASSES.includes(state.storeys)) state.storeys = 8;
  if (!['even', 'added', 'easy', 'near'].includes(state.sort)) state.sort = 'even';
  if (!Array.isArray(state.mine)) state.mine = [];
  window.claude?.hot?.snapshot?.(() => state);
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage is off */ } };
  const rules = () => ({ home: state.home, cover: state.cover, large: state.open });

  const million = (n) => `${n < 0 ? '−' : ''}$${num(Math.abs(n) / 1e6, 1)}M`;
  const SHOW = { price: (v) => `$${num(v)}`, build: (v) => `${v}%`, stalls: (v) => num(v, 1), soft: (v) => `${v}%`, profit: (v) => `${v}%`, extra: (v) => `${v}%` };

  let world, context, streets = [], sites, shown = [], siteOf, limit = PAGE, map, ready = false, mine = [], editing = false, drawn = null, marker = null, tests, now, base;

  const dark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
  const inks = () => (dark()
    ? { bg: '#14110f', land: '#1f1a17', park: '#1f2a1e', street: '#3a302a', rail: '#a99a8d', ring: '#8f7f72', lot: '#2c2520', building: '#574a41', edge: '#14110f', steps: ['#6b4a35', '#935b38', '#bd713e', '#e39254', '#ffc48c'], on: ['#fff', '#fff', '#fff', '#241a14', '#241a14'], mine: '#4fd1cb', fits: ['#64a2e6', '#2c6cb4', '#d2701f'], halo: '#14110f', ink: '#f5ece4' }
    : { bg: '#efe8e1', land: '#fbf8f4', park: '#e2ead9', street: '#e9e1d9', rail: '#7d6d61', ring: '#a39385', lot: '#efe7df', building: '#d6cbc1', edge: '#ffffff', steps: ['#f3cba4', '#e59f66', '#cc6f3c', '#9c4323', '#5f2212'], on: ['#241a14', '#241a14', '#fff', '#fff', '#fff'], mine: '#00676b', fits: ['#1d5fa8', '#5a9ce0', '#cf5a1f'], halo: '#ffffff', ink: '#241a14' });

  function drawControls() {
    document.body.classList.toggle('view-city', city());
    for (const b of $('view').children) b.setAttribute('aria-pressed', b.dataset.view === state.view);
    for (const k of ['tall', 'mid', 'yard']) { $(`gap-${k}`).value = state[k]; $(`gap-${k}-o`).textContent = `${state[k]} m${state[k] === C.TODAY[k] ? ', today' : ''}`; $(`gap-${k}`).setAttribute('aria-valuetext', `${state[k]} metres`); }
    $('slim').checked = !!state.slim;
    $('today').hidden = C.same(state, C.TODAY);
    $('station').value = state.station;
    $('lots').value = state.lots; $('lots-o').textContent = state.lots;
    $('rental').checked = state.rental; $('large').checked = state.large; $('sort').value = state.sort;
    $('home').value = state.home; $('home-o').textContent = `${state.home} m²`;
    $('cover').value = state.cover; $('cover-o').textContent = `${state.cover}%`;
    $('open').value = state.open; $('open-o').textContent = `${state.open}%`;
    for (const k in SHOW) { $(k).value = state[k]; $(`${k}-o`).textContent = SHOW[k](state[k]); }
    const c = inks();
    $('heights').innerHTML = M.CLASSES.map((h, i) => `<button data-h="${h}" class="${h >= state.storeys ? 'in' : ''}" aria-pressed="${h === state.storeys}" aria-label="${tall(h)} storeys or more" style="background:${c.steps[i]};color:${c.on[i]}">${tall(h)}</button>`).join('');
  }
  function change(fn) { fn(); limit = PAGE; store(); drawControls(); update(); }
  const on = (id, event, fn) => $(id).addEventListener(event, (e) => change(() => fn(e.target)));
  $('view').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.dataset.view === state.view) return;
    state.view = b.dataset.view; editing = false;
    choose([]);
    change(() => {});
    drawLegend();
  });
  for (const k of ['tall', 'mid', 'yard']) on(`gap-${k}`, 'input', (t) => { state[k] = +t.value; });
  on('slim', 'change', (t) => { state.slim = +t.checked; });
  $('today').addEventListener('click', () => { change(() => Object.assign(state, C.TODAY)); $('gap-tall').focus(); });
  on('station', 'change', (t) => { state.station = +t.value; goStation(); });
  on('lots', 'input', (t) => { state.lots = +t.value; });
  on('rental', 'change', (t) => { state.rental = t.checked; });
  on('large', 'change', (t) => { state.large = t.checked; });
  on('sort', 'change', (t) => { state.sort = t.value; });
  for (const k of ['home', 'cover', 'open']) on(k, 'input', (t) => { state[k] = +t.value; });
  for (const k in SHOW) on(k, 'input', (t) => { state[k] = +t.value; });
  on('reset-money', 'click', () => Object.assign(state, PRICES));
  on('reset', 'click', () => { for (const k of ['home', 'cover', 'open']) state[k] = start[k]; });
  $('heights').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { const h = +b.dataset.h; change(() => { state.storeys = h; }); $('heights').querySelector(`[data-h="${h}"]`).focus(); } });

  // ---------- list ----------
  const mineKey = () => [...mine].sort((a, b) => a - b).join();
  let waiting = 0;
  function update() {
    if (!world || waiting) return;
    waiting = requestAnimationFrame(() => {
      waiting = 0;
      if (city()) {
        now = C.result(world, tests, state);
        drawCity();
        if (mine.length) choose(siteAt(mine[0]));
        paint();
        return;
      }
      const all = sites.map((s) => { const r = { ...s, ...M.count(world, s.lots, s.shape, rules()) }; return { ...r, money: money(r, s.about, state) }; });
      shown = M.choose(all, state);
      drawList();
      if (mine.length) drawDetail();
      paint();
    });
  }
  function drawList() {
    const c = inks(), key = mineKey();
    $('count').textContent = shown.length ? `${plural(shown.length, 'site')}` : 'No sites match';
    const pay = shown.filter((s) => s.money.left > 0).length;
    $('pay').textContent = shown.length ? `${num(pay)} cover their costs at $${num(state.price)} per sq ft, with land at assessed value plus ${state.extra}%.` : '';
    const figure = (s) => (state.sort !== 'even' ? `+${num(s.added)}` : s.money.even == null ? 'No value' : `$${num(s.money.even)}`);
    $('unit').textContent = state.sort === 'even' ? 'Right: sale price per sq ft needed to break even' : 'Right: homes added';
    $('list').innerHTML = shown.slice(0, limit).map((s) => {
      const i = M.CLASSES.indexOf(s.storeys);
      return `<li><button data-id="${s.id}"${s.key === key ? ' aria-current="true"' : ''}><i style="background:${c.steps[i]};color:${c.on[i]}">${tall(s.storeys)}</i><span>${esc(s.name)}</span><b>${figure(s)}</b><small>${esc(context.stations[s.about.station][0])}, ${num(s.about.metres)} m · ${plural(s.lots.length, 'lot')}</small></button></li>`;
    }).join('') || '<li class="note">Raise the number of lots, lower the height or pick another station.</li>';
    $('more').hidden = shown.length <= limit;
    $('csv').disabled = !shown.length;
  }
  $('more').addEventListener('click', () => { limit += 25; drawList(); });
  $('list').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { editing = false; choose(sites[b.dataset.id].lots, true); } });
  // ---------- city view ----------
  const sign = (n) => (n ? `${n > 0 ? '+' : '−'}${num(Math.abs(n))}` : '0');
  const barOf = (t, c) => ['alone', 'joined', 'stuck'].map((k, i) => (t[k] ? `<i style="flex:${t[k]};background:${c.fits[i]}"></i>` : '')).join('');
  const withLots = () => [...new Set(world.lots.filter(M.OPEN).map((l) => l.station))].filter((s) => C.totals(world, base, s).open >= 10);
  function drawCity() {
    const c = inks(), t = C.totals(world, now, state.station), b = C.totals(world, base, state.station), moved = !C.same(state, C.TODAY);
    const place = state.station < 0 ? 'near transit' : `near ${context.stations[state.station][0]}`;
    $('headline').textContent = `${num(t.alone)} of ${num(t.open)} available lots ${place} can hold their planned height alone`;
    $('bar').innerHTML = barOf(t, c);
    const more = (n, up, down) => `${num(Math.abs(n))} ${n < 0 ? down : up}`;
    $('moved').textContent = moved ? `Against today's rules: ${more(t.alone - b.alone, 'more', 'fewer')} alone, ${more(t.stuck - b.stuck, 'more', 'fewer')} that cannot reach it, ${more(t.added - b.added, 'more', 'fewer')} homes.` : `${num(t.stuck)} cannot reach it even with neighbours. Move a slider to test a rule.`;
    $('versus').hidden = !moved;
    const row = (name, k, i) => `<tr><th scope="row">${i == null ? '' : `<i style="background:${c.fits[i]}"></i>`}${name}</th><td>${num(t[k])}</td>${moved ? `<td>${sign(t[k] - b[k])}</td>` : ''}</tr>`;
    $('split').tBodies[0].innerHTML = row('Can do it alone', 'alone', 0) + row('Need to join neighbours', 'joined', 1) + row('Cannot reach it', 'stuck', 2) + row('Lots in a typical site', 'typical') + row('Homes that could be added', 'added');
    $('stations-note').textContent = 'Lots that cannot reach their planned height, most first. Bars show each station\'s split.';
    const rows = withLots().map((s) => [s, C.totals(world, now, s), C.totals(world, base, s)]).sort((x, y) => y[1].stuck - x[1].stuck || y[1].open - x[1].open);
    const focus = document.activeElement?.closest?.('#stations button')?.dataset.s;
    $('stations').innerHTML = rows.map(([s, x, y]) => `<li><button data-s="${s}" aria-pressed="${s === state.station}"><span>${esc(context.stations[s][0])}</span><b>${num(x.stuck)} of ${num(x.open)}${moved && x.stuck !== y.stuck ? ` (${sign(x.stuck - y.stuck)})` : ''}</b><span class="bar">${barOf(x, c)}</span></button></li>`).join('');
    if (focus) $('stations').querySelector(`[data-s="${focus}"]`)?.focus();
    $('progress').innerHTML = `<thead><tr><th>Station</th><th>Homes in new buildings</th><th>Lots approved</th><th>Homes applied for</th></tr></thead><tbody>${[...rows].sort((x, y) => context.stations[x[0]][0].localeCompare(context.stations[y[0]][0])).map(([s]) => { const p = tests.progress[s]; return `<tr><th scope="row">${esc(context.stations[s][0])}</th><td>${num(p.finished)}</td><td>${num(p.approved)}</td><td>${num(p.applied)}</td></tr>`; }).join('')}</tbody>`;
  }
  $('stations').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) change(() => { const s = +b.dataset.s; state.station = state.station === s ? -1 : s; goStation(); }); });
  $('csv-city').addEventListener('click', () => {
    const set = (r) => `towers ${r.tall} m apart, 7 to 12 storeys ${r.mid} m apart, ${r.yard} m from streets and lot lines${r.slim ? ', smaller buildings tried' : ''}`;
    const line = (name, s) => { const t = C.totals(world, now, s), b = C.totals(world, base, s), p = tests.progress[s]; return [name, t.open, t.alone, t.joined, t.stuck, t.sites, t.added, b.alone, b.joined, b.stuck, b.added, ...(p ? [p.finished, p.approved, p.applied, p.rental] : ['', '', '', ''])]; };
    save('burnaby-planned-height-by-station.csv', [[`First-look estimate, not a City of Burnaby product. Rules tested: ${set(state)}. Rules today: ${set(C.TODAY)}`],
      ['station', 'available_lots', 'reach_height_alone', 'reach_height_with_neighbours', 'cannot_reach_height', 'sites', 'homes_added', 'alone_today_rules', 'with_neighbours_today_rules', 'cannot_today_rules', 'homes_added_today_rules', 'homes_in_new_buildings', 'lots_approved', 'homes_applied_for', 'rental_homes_on_available_lots'],
      ...withLots().map((s) => line(context.stations[s][0], s)), line('All stations', -1)], 'saved-city');
  });
  $('csv').addEventListener('click', () => {
    const head = ['site', 'station', 'metres_to_transit', 'planned_storeys', 'lots', 'site_m2', 'homes_estimated', 'homes_now', 'homes_added', 'title_count', 'rental_homes', 'building_share_of_value_pct', 'break_even_price_per_sqft', 'sales_value', 'building_and_parking', 'other_project_costs', 'government_charges', 'builder_profit', 'land_cost', 'left_over', 'addresses'];
    const body = shown.map((s) => [s.name, context.stations[s.about.station][0], s.about.metres, tall(s.storeys), s.lots.length, Math.round(s.area), s.homes, s.now, s.added, s.about.titles, s.about.rental, s.about.worth == null ? '' : Math.round(s.about.worth), ...[s.money.even, s.money.sales, s.money.build, s.money.soft, s.money.charges, s.money.profit, s.money.land, s.money.left].map((v) => (v == null ? '' : Math.round(v))), s.about.lots.map((l) => l.address).join('; ')]);
    save('burnaby-transit-sites.csv', [[`First-look estimate, not zoning advice. Average home ${state.home} m2, lower floors cover ${state.cover}%, ${state.open}% of sites over 1 ha kept for streets and parks. Homes sell at $${state.price}/sq ft, construction ${state.build}% of the 2026 guide, ${state.stalls} parking stalls per home, other costs ${state.soft}%, profit ${state.profit}%, land at assessed value plus ${state.extra}%`], head, ...body], 'saved');
  });
  async function save(filename, rows, status) {
    const text = M.toCsv(rows);
    try {
      if (window.claude?.use) {
        const downloads = await window.claude.use('downloads');
        if (!downloads) throw new Error('unavailable');
        await downloads.save({ filename, data: new Blob([text], { type: 'text/csv' }) });
      } else {
        const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'text/csv' })), download: filename });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }
      $(status).textContent = `${filename} is ready.`;
    } catch { $(status).textContent = 'The file was not saved. Downloads may be declined or turned off here.'; }
  }

  // ---------- the site being worked on ----------
  const WHY = { application: 'has an active rezoning application', heritage: 'is protected heritage', public: 'is public or institutional land', park: 'is park or planned park', built: 'is already built up', approved: 'has an approved high-density rezoning. City records do not show a finished building yet, so it may be waiting, under construction or only just done' };
  const shapeNow = () => M.shape(world, mine, undefined, city() ? M.withRules(state) : M.RULES);
  // In the city view the lot that was picked stays first, so the card follows it when a rule regroups the lots
  const siteAt = (id) => (city() ? [id, ...(now?.groupOf.get(id)?.lots ?? []).filter((i) => i !== id)] : siteOf.get(id) || [id]);
  function choose(ids, zoom) {
    mine = [...ids];
    state.mine = mine;
    store();
    if (marker) { marker.remove(); marker = null; }
    if (!mine.length) { drawn = null; editing = false; $('detail').hidden = true; } else { drawn = shapeNow(); drawDetail(); }
    if (!city()) drawList();
    paint();
    if (zoom && map && mine.length) {
      const b = new maplibregl.LngLatBounds();
      mine.forEach((i) => world.lots[i].rings.flat().forEach((p) => b.extend(p)));
      const wide = innerWidth > 860;
      map.fitBounds(b, { padding: wide ? { top: 190, bottom: 130, left: 270, right: 400 } : { top: 90, bottom: 260, left: 50, right: 50 }, maxZoom: 17.4, pitch: 58, bearing: -20, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1100 });
      if (!wide) $('stage').scrollIntoView({ block: 'start' });
    }
  }
  function photo() {
    const at = [0, 1].map((k) => { const v = mine.flatMap((i) => world.lots[i].rings[0].map((p) => p[k])); return ((Math.min(...v) + Math.max(...v)) / 2).toFixed(6); });
    return `https://www.google.com/maps/@?api=1&map_action=map&basemap=satellite&zoom=19&center=${at[1]},${at[0]}`;
  }
  function drawDetail() {
    const r = M.count(world, mine, drawn, rules()), a = M.describe(world, mine), $m = money(r, a, state), whole = M.connected(world, mine);
    if (a.lots.every(M.DONE)) { drawDone(a); return; }
    if (city()) { drawFit(a); return; }
    const heights = new Set(a.lots.map((l) => l.storeys));
    const notes = [], warn = (t) => notes.push(`<li class="warn">${t}</li>`), say = (t) => notes.push(`<li>${t}</li>`);
    if (!whole) warn('These lots do not all touch, so they cannot be one site.');
    if (!r.reaches) warn(`Too tight for ${tall(r.storeys)} storeys. About ${r.top} fit. Add a neighbouring lot.`);
    if (heights.size > 1) warn(`Planned heights differ. The lowest, ${tall(r.storeys)} storeys, is used.`);
    for (const l of a.lots) if (M.DONE(l)) warn(`${esc(l.address || 'A lot')} already has a new building${l.status === 'likely' ? ', most likely finished' : ''}.`); else if (l.status) warn(`${esc(l.address || 'A lot')} ${WHY[l.status]}${l.application ? ` (${esc(l.application)})` : ''}.`);
    if (a.lots.some((l) => l.strata > 2)) warn(`Includes strata buildings with ${num(a.lots.reduce((s, l) => s + (l.strata > 2 ? l.strata : 0), 0))} titles.`);
    if (a.rental) warn(`Likely rental building, about ${plural(a.rental, 'home')}. Tenant and replacement rules may apply, and their cost is not in the figures.`);
    if (a.stream > 0.05) warn('Partly inside a streamside protection area.');
    if (M.nearLine(world, mine, context.rail, 8)) warn('The SkyTrain line crosses or runs beside this site. The homes shown ignore it.');
    if (r.area > M.LARGE) say('Over 1 hectare, so new streets and parks are likely.');
    if (r.shops) say('The plan asks for commercial space here. One floor is set aside.');
    say(`${plural(a.titles, 'land title')} to buy.`);
    if (a.worth != null) say(`Buildings are about ${num(Math.round(a.worth / 5) * 5)}% of assessed value. A low share means the land matters more than what stands on it.`);
    if ($m.share) say(`${num($m.share * 100)}% of homes must be below-market rentals. They are valued at 40% of the sale price.`);
    const zones = [...new Set(a.lots.map((l) => l.zone).filter(Boolean))];
    if (zones.length) say(`Zoned ${esc(zones.join(', '))} today.`);
    const scroll = $('detail').scrollTop;
    $('detail').innerHTML = `<button id="close" aria-label="Close">×</button><h2>${esc(M.siteName(world, mine))}</h2>
      <p>${num(a.metres)} m from ${esc(context.stations[a.station][0])}, planned for ${tall(r.storeys)} storeys</p>
      <dl><div><dt>Homes</dt><dd>${num(r.homes)}</dd></div><div><dt>Today</dt><dd>${num(r.now)}</dd></div><div><dt>Land</dt><dd>${num(r.area)} m²</dd></div></dl>
      <h3>${$m.even == null ? 'No assessed value for part of this site' : `Breaks even at $${num($m.even)} per sq ft`}</h3>
      <table><tbody>${[['Home sales', $m.sales], ['Building and parking', -$m.build], ['Design, loans, selling', -$m.soft], ['Government charges', -$m.charges], [`Builder's profit`, -$m.profit], [`Land, assessed plus ${state.extra}%`, $m.land == null ? null : -$m.land]].map(([k, v]) => `<tr><th>${k}</th><td>${v == null ? 'unknown' : million(v)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><th>${$m.left == null ? 'Left to pay for land' : $m.left < 0 ? 'Short by' : 'Left over'}</th><td>${million($m.left == null ? $m.sales - $m.build - $m.soft - $m.charges - $m.profit : Math.abs($m.left))}</td></tr></tfoot></table>
      <ul>${notes.join('')}</ul>
      <p><a href="${photo()}" target="_blank" rel="noopener">See the aerial photo in Google Maps</a></p>
      <button id="edit" aria-pressed="${editing}">${editing ? 'Click lots on the map, then finish here' : 'Add or remove lots'}</button>
      <details><summary>${plural(mine.length, 'lot')}</summary><p>${a.lots.map((l) => esc(l.address || 'No address')).join('<br>')}</p></details>`;
    $('detail').hidden = false;
    $('detail').scrollTop = scroll;
    $('close').addEventListener('click', () => choose([]));
    $('edit').addEventListener('click', () => { editing = !editing; drawDetail(); $('edit').focus(); map?.easeTo(editing ? { pitch: 0, bearing: 0 } : { pitch: 58, bearing: -20 }); }); // lots are easier to hit from above
  }

  // City view card: what fits under the rules being tested, with no money
  function drawFit(a) {
    const r = M.count(world, mine, drawn), [l] = a.lots, s = now.state[mine[0]], notes = [];
    const head = !s ? 'Not counted as available' : s === C.STUCK ? `Cannot reach ${tall(r.storeys)} storeys` : mine.length > 1 ? `Reaches ${tall(r.storeys)} storeys as one site of ${mine.length} lots` : `Reaches ${tall(r.storeys)} storeys alone`;
    if (!s) notes.push(l.status ? `${esc(l.address || 'This lot')} ${WHY[l.status]}${l.application ? ` (${esc(l.application)})` : ''}.` : l.strata > 2 ? `A strata building with ${num(l.strata)} titles stands here.` : 'Most of it is in a streamside protection area.');
    if (s === C.STUCK) notes.push(`On its own, about ${plural(r.top, 'storey')} fit. No group of matching neighbours was found that reaches the planned height.`);
    const alone = mine.filter((i) => now.state[i] === C.ALONE).length;
    if (mine.length > 1) notes.push(alone ? `${plural(alone, 'lot')} here could do it alone. The rest are too small and join it.` : 'None of these lots could do it alone.');
    if (a.rental) notes.push(`Likely rental building, about ${plural(a.rental, 'home')}. Tenant and replacement rules may apply.`);
    if (M.nearLine(world, mine, context.rail, 8)) notes.push('The SkyTrain line crosses or runs beside this site. The homes shown ignore it.');
    if (r.area > M.LARGE) notes.push('Over 1 hectare. A quarter of the land is set aside for streets and parks.');
    $('detail').innerHTML = `<button id="close" aria-label="Close">×</button><h2>${esc(M.siteName(world, mine))}</h2>
      <p>${num(a.metres)} m from ${esc(context.stations[a.station][0])}, planned for ${tall(r.storeys)} storeys</p>
      ${s ? `<dl><div><dt>Homes</dt><dd>${num(r.homes)}</dd></div><div><dt>Today</dt><dd>${num(r.now)}</dd></div><div><dt>Land</dt><dd>${num(r.area)} m²</dd></div></dl>` : ''}
      <h3>${head}</h3>
      <ul>${notes.map((n) => `<li>${n}</li>`).join('')}</ul>
      <p><a href="${photo()}" target="_blank" rel="noopener">See the aerial photo in Google Maps</a></p>
      <details><summary>${plural(mine.length, 'lot')}</summary><p>${a.lots.map((x) => esc(x.address || 'No address')).join('<br>')}</p></details>`;
    $('detail').hidden = false;
    $('close').addEventListener('click', () => choose([]));
  }

  function drawDone(a) {
    const [l] = a.lots, sure = a.lots.every((x) => x.status === 'finished');
    $('detail').innerHTML = `<button id="close" aria-label="Close">×</button><h2>${esc(M.siteName(world, mine))}</h2>
      <p>${num(a.metres)} m from ${esc(context.stations[a.station][0])}</p>
      <h3>${sure ? 'New building, finished' : 'New building, most likely finished'}</h3>
      <p>${sure ? `${num(a.lots.reduce((s, x) => s + x.strata, 0))} homes here have their own land titles. A condo building gets those once it is built.` : 'This looks like a rental building. The city lists many unit addresses here and a high building value, but there is no record that confirms the finish.'}</p>
      ${l.application ? `<p>A rezoning application (${esc(l.application)}) is also open here.</p>` : ''}
      <p>There is no estimate, because the site is already used.</p>
      ${a.lots.some((x) => !x.floor) ? '<p>The city\'s 3D building data does not include it yet, so the lot looks empty on this map.</p>' : ''}
      <p><a href="${photo()}" target="_blank" rel="noopener">See the aerial photo in Google Maps</a></p>`;
    $('detail').hidden = false;
    $('close').addEventListener('click', () => choose([]));
  }

  // ---------- address ----------
  let hits = [], note = '', active = -1;
  function drawHits() {
    const open = !!(hits.length || note);
    $('matches').hidden = !open;
    $('search').setAttribute('aria-expanded', open);
    $('matches').innerHTML = (note ? `<li class="tip" role="presentation">${esc(note)}</li>` : '') + hits.map((h, i) => `<li role="option" id="hit-${i}" data-i="${i}" aria-selected="${i === active}">${esc(h.label)}</li>`).join('');
    if (active >= 0) $('search').setAttribute('aria-activedescendant', `hit-${active}`); else $('search').removeAttribute('aria-activedescendant');
  }
  const closeHits = () => { hits = []; note = ''; active = -1; drawHits(); };
  function look() {
    ({ hits, note } = streets.length ? find(streets, $('search').value) : { hits: [], note: $('search').value ? 'Addresses are still loading.' : '' });
    active = hits.length ? 0 : -1;
    drawHits();
  }
  function go(h) {
    $('search').value = h.label;
    $('search').blur(); // closes the phone keyboard so the map can be seen
    closeHits();
    editing = false;
    if (h.lot >= 0) choose(siteAt(h.lot), true);
    else {
      choose([]);
      $('detail').innerHTML = `<button id="close" aria-label="Close">×</button><h2>${esc(h.label)}</h2><p>There is no estimate here. This app covers lots near rapid transit that the city plans for 8 storeys or more.</p>`;
      $('detail').hidden = false;
      $('close').addEventListener('click', () => choose([]));
      map?.flyTo({ center: h.at, zoom: 16, pitch: 0, bearing: 0, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 900 });
      if (innerWidth <= 860) $('stage').scrollIntoView({ block: 'start' });
    }
    if (map) marker = new maplibregl.Marker({ color: inks().ink }).setLngLat(h.at).addTo(map);
  }
  $('search').addEventListener('input', look);
  $('search').addEventListener('focus', () => { if ($('search').value) { $('search').select(); look(); } });
  $('search').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeHits();
    if (e.key === 'Enter' && !hits.length) look();
    if (!hits.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); active = (active + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length; drawHits(); }
    if (e.key === 'Enter') { e.preventDefault(); go(hits[active]); }
  });
  $('search').addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== $('search')) closeHits(); }, 150));
  $('matches').addEventListener('pointerdown', (e) => { const li = e.target.closest('li'); e.preventDefault(); if (li?.dataset.i) { go(hits[+li.dataset.i]); } });

  // ---------- map ----------
  const fc = (features) => ({ type: 'FeatureCollection', features });
  const feature = (type, coordinates, id, properties = {}) => ({ type: 'Feature', id, properties, geometry: { type, coordinates } });
  const many = (rings) => rings.map((r) => [r]);
  let sources;
  const STEP = () => { const { steps } = inks(); return ['match', ['get', 'h'], 8, steps[0], 12, steps[1], 20, steps[2], 30, steps[3], steps[4]]; };
  function style() {
    const c = inks(), width = (a, b, d) => ['interpolate', ['linear'], ['zoom'], 11, a, 14, b, 18, d];
    const step = STEP();
    return {
      version: 8, sources, light: { anchor: 'viewport', intensity: 0.35 },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': c.bg } },
        { id: 'city', type: 'fill', source: 'city', paint: { 'fill-color': c.land } },
        { id: 'parks', type: 'fill', source: 'parks', paint: { 'fill-color': c.park } },
        { id: 'streets', type: 'line', source: 'streets', layout: { 'line-cap': 'round' }, paint: { 'line-color': c.street, 'line-width': width(0.4, 2, 15) } },
        { id: 'lots', type: 'fill', source: 'lots', paint: { 'fill-color': step, 'fill-opacity': 0.22 } },
        { id: 'fits', type: 'fill', source: 'lots', layout: { visibility: city() ? 'visible' : 'none' }, paint: { 'fill-color': ['match', ['feature-state', 'fit'], 1, c.fits[0], 2, c.fits[1], 3, c.fits[2], c.lot], 'fill-opacity': ['match', ['feature-state', 'fit'], [1, 2, 3], ['case', ['boolean', ['feature-state', 'still'], false], 0.22, 0.95], 0] } },
        { id: 'sites', type: 'fill', source: 'sites', paint: { 'fill-color': step, 'fill-opacity': ['case', ['boolean', ['feature-state', 'on'], false], 0.95, 0] } },
        { id: 'site-edge', type: 'line', source: 'sites', minzoom: 12.5, paint: { 'line-color': c.edge, 'line-width': width(0.3, 1, 3), 'line-opacity': ['case', ['boolean', ['feature-state', 'on'], false], 1, 0] } },
        { id: 'lot-edge', type: 'line', source: 'lots', minzoom: 15, paint: { 'line-color': c.edge, 'line-width': 0.7, 'line-opacity': 0.8 } },
        { id: 'rail', type: 'line', source: 'rail', paint: { 'line-color': c.rail, 'line-width': width(1.5, 3, 5), 'line-dasharray': [3, 1.2] } },
        { id: 'rings', type: 'line', source: 'rings', paint: { 'line-color': c.ring, 'line-width': 1.3 } },
        { id: 'mine', type: 'fill', source: 'mine', paint: { 'fill-color': c.mine, 'fill-opacity': 0.35 } },
        { id: 'mine-edge', type: 'line', source: 'mine', paint: { 'line-color': c.mine, 'line-width': 3 } },
        { id: 'stations', type: 'circle', source: 'stations', paint: { 'circle-color': c.ink, 'circle-radius': 5, 'circle-stroke-color': c.halo, 'circle-stroke-width': 2 } },
        { id: 'buildings', type: 'fill-extrusion', source: 'buildings', minzoom: 14.5, paint: { 'fill-extrusion-color': c.building, 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-opacity': 0.75 } },
        { id: 'low', type: 'fill-extrusion', source: 'mine', paint: { 'fill-extrusion-color': c.mine, 'fill-extrusion-height': ['get', 'low'], 'fill-extrusion-opacity': 0.3 } },
        { id: 'towers', type: 'fill-extrusion', source: 'towers', paint: { 'fill-extrusion-color': c.mine, 'fill-extrusion-height': ['get', 'top'], 'fill-extrusion-opacity': 0.92 } },
      ],
    };
  }
  let lit = new Set(), tinted = [];
  function paint() {
    if (!ready || !world) return;
    map.setLayoutProperty('fits', 'visibility', city() ? 'visible' : 'none');
    map.setPaintProperty('lots', 'fill-color', city() ? inks().ring : STEP());
    if (city() && now) {
      const testing = !C.same(state, C.TODAY); // lots a rule does not affect are faded
      for (let id = 0; id < now.state.length; id++) {
        const fit = now.state[id], still = testing && fit === base.state[id], key = fit * 2 + still;
        if (tinted[id] !== key) { map.setFeatureState({ source: 'lots', id }, { fit, still }); tinted[id] = key; }
      }
    }
    const next = new Set(city() ? [] : shown.map((s) => s.id));
    for (const id of lit) if (!next.has(id)) map.setFeatureState({ source: 'sites', id }, { on: false });
    for (const id of next) if (!lit.has(id)) map.setFeatureState({ source: 'sites', id }, { on: true });
    lit = next;
    const set = new Set(mine), done = mine.length && mine.every((i) => M.DONE(world.lots[i])); // a finished site keeps today's buildings
    map.getSource('mine').setData(fc(mine.map((i) => feature('MultiPolygon', many(world.lots[i].rings), i, { low: done ? 0 : drawn.base * STOREY }))));
    map.getSource('towers').setData(fc(drawn && !done ? drawn.blocks.map((p, i) => feature('Polygon', [p], i, { top: drawn.top * STOREY })) : []));
    // Hide today's buildings where the new ones are drawn
    map.setFilter('buildings', set.size && !done ? ['!', ['in', ['id'], ['literal', under(mine)]]] : null);
  }
  function under(ids) {
    const inRing = (p, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > p[1] !== r[j][1] > p[1] && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
    const out = [];
    const rings = ids.flatMap((i) => world.lots[i].rings);
    context.buildings.forEach(([, r], k) => { const n = r.length - 1, p = [0, 1].map((d) => r.slice(0, n).reduce((a, q) => a + q[d], 0) / n); if (rings.some((x) => inRing(p, x))) out.push(k); });
    return out;
  }
  function drawLegend() {
    const c = inks();
    if (city()) {
      $('legend').innerHTML = `Planned height on each available lot${['Can do it alone', 'Needs to join neighbours', 'Cannot reach it'].map((t, i) => `<div class="swatch"><i style="background:${c.fits[i]}"></i>${t}</div>`).join('')}
        <div class="swatch"><i style="background:${c.fits[1]};opacity:.22"></i>Faded: no change from today's rules</div>
        <div class="swatch"><i style="background:${c.ring};opacity:.3"></i>Not available: built, approved, applied for, public or protected</div>
        <div class="swatch"><i style="background:${c.mine}"></i>Your pick and the buildings that fit</div>`;
      return;
    }
    $('legend').innerHTML = `Planned storeys<div class="steps">${M.CLASSES.map((h, i) => `<span style="background:${c.steps[i]};color:${c.on[i]}">${tall(h)}</span>`).join('')}</div>
      <div class="swatch"><i style="background:${c.steps[2]}"></i>Strong colour: a listed site</div>
      <div class="swatch"><i style="background:${c.steps[2]};opacity:.3"></i>Pale: planned for apartments but not listed</div>
      <div class="swatch"><i style="background:${c.mine}"></i>Your site and the buildings that fit</div>
      <div class="swatch"><i style="border:2px solid ${c.ring};border-radius:50%;width:14px;margin:3px 2px 0"></i>200, 400 and 800 m from transit</div>`;
  }
  function restyle() {
    drawLegend(); drawControls();
    if (world) { if (city()) drawCity(); else drawList(); }
    if (!map) return;
    ready = false;
    map.setStyle(style(), { diff: false });
    map.once('style.load', () => { ready = true; lit = new Set(); tinted = []; paint(); });
  }
  new MutationObserver(restyle).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', restyle);

  const cityView = () => { const b = new maplibregl.LngLatBounds(); context.stations.slice(0, 16).forEach(([, x, y]) => b.extend([x, y])); return b; };
  function goStation() {
    if (!map) return;
    choose([]);
    if (state.station < 0) map.fitBounds(cityView(), { padding: 60, pitch: 0, bearing: 0 });
    else { const [, x, y] = context.stations[state.station]; map.flyTo({ center: [x, y], zoom: 14.4, pitch: 0, bearing: 0, duration: 900 }); }
  }
  $('tilt').addEventListener('click', () => map?.easeTo(map.getPitch() > 5 ? { pitch: 0, bearing: 0 } : { pitch: 58, bearing: -20, zoom: Math.max(15, map.getZoom()) }));

  function drawMap() {
    const geo = (d) => ({ type: 'geojson', data: d });
    sources = {
      city: geo(feature('MultiPolygon', many(context.city))), parks: geo(feature('MultiPolygon', many(context.parks))),
      streets: geo(feature('MultiLineString', context.streets)), rail: geo(feature('MultiLineString', context.rail)),
      rings: geo(fc(context.rings.map(([d, r]) => feature('MultiLineString', r, d)))),
      stations: geo(fc(context.stations.map(([, x, y]) => feature('Point', [x, y])))),
      lots: geo(fc(world.lots.map((l) => feature('MultiPolygon', many(l.rings), l.id, { h: l.storeys })))),
      sites: geo(fc(sites.map((s) => feature('MultiPolygon', many(s.rings), s.id, { h: s.shape.storeys })))),
      buildings: geo(fc(context.buildings.map(([h, r], i) => feature('Polygon', [r], i, { h: h ?? 6 })))),
      mine: geo(fc([])), towers: geo(fc([])),
    };
    map = new maplibregl.Map({ container: 'map', style: style(), bounds: cityView(), fitBoundsOptions: { padding: innerWidth > 1100 ? { top: 60, bottom: 60, right: 60, left: 200 } : 30 }, minZoom: 10, maxZoom: 19, maxPitch: 70, attributionControl: { compact: false, customAttribution: 'City of Burnaby open data' } });
    map.addControl(new maplibregl.NavigationControl(), 'top-right');
    for (const [name, x, y] of context.stations) new maplibregl.Marker({ element: Object.assign(document.createElement('div'), { className: 'place', textContent: name }), anchor: 'bottom', offset: [0, -8] }).setLngLat([x, y]).addTo(map);
    const labels = () => { const small = map.getZoom() < (innerWidth <= 860 ? 12.5 : 11.3); for (const el of document.querySelectorAll('.place')) el.hidden = small; };
    map.on('zoom', labels);
    labels();
    map.on('pitch', () => $('tilt').setAttribute('aria-pressed', map.getPitch() > 5));
    map.once('style.load', () => { ready = true; paint(); if (mine.length) choose(mine, true); else if (state.station >= 0) goStation(); });
    map.once('idle', () => { $('loading').hidden = true; document.body.dataset.ready = '1'; });
    const lotAt = (p) => map.queryRenderedFeatures(p, { layers: ['lots'] })[0]?.id;
    map.on('click', (e) => {
      if (!ready) return;
      const id = lotAt(e.point);
      if (editing) { if (id != null) choose(mine.includes(id) ? mine.filter((i) => i !== id) : [...mine, id]); return; }
      choose(id == null ? [] : siteAt(id), id != null && map.getZoom() < 15);
    });
    map.on('mousemove', (e) => { if (ready) map.getCanvas().style.cursor = lotAt(e.point) != null ? 'pointer' : ''; });
  }

  // ---------- load ----------
  async function getJson(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.json();
  }
  if (innerWidth <= 860) document.querySelector('#key details').open = false;
  drawControls();
  drawLegend();
  (async () => {
    try {
      const [lots, others, list, ctx, buildings, meta, addresses, checks] = await Promise.all(['lots', 'others', 'sites', 'context', 'buildings', 'meta', 'addresses', 'rules'].map((f) => getJson(`data/${f}.json`)));
      streets = addresses;
      context = { ...ctx, buildings };
      world = M.prepare(M.parseLots(lots), others);
      sites = M.parseSites(list).map((s) => ({ ...s, name: M.siteName(world, s.lots), about: M.describe(world, s.lots), key: [...s.lots].sort((a, b) => a - b).join() }));
      siteOf = new Map(sites.flatMap((s) => s.lots.map((i) => [i, s.lots])));
      tests = checks;
      base = C.result(world, tests, C.TODAY);
      now = C.result(world, tests, state);
      const with_ = [...new Set([...sites.map((s) => s.about.station), ...withLots()])].sort((a, b) => ctx.stations[a][0].localeCompare(ctx.stations[b][0]));
      $('station').innerHTML = `<option value="-1">All stations</option>${with_.map((i) => `<option value="${i}">${esc(ctx.stations[i][0])}</option>`).join('')}`;
      if (!with_.includes(state.station)) state.station = -1;
      mine = state.mine.filter((i) => Number.isInteger(i) && world.lots[i]);
      if (mine.length && city()) mine = [...siteAt(mine[0])];
      if (mine.length) drawn = shapeNow();
      $('checked').textContent = meta.checked;
      $('built').textContent = `Data prepared on ${meta.built}.`;
      drawControls();
      update();
    } catch (e) {
      console.error(e);
      $('headline').textContent = 'No lots loaded';
      $('loading').textContent = 'The lots did not load. Reload the page to try again.';
      $('count').textContent = 'No sites loaded';
      return;
    }
    try { drawMap(); } catch (e) {
      console.error(e);
      $('loading').textContent = 'This browser cannot draw the map. The list still works.';
    }
  })();
}

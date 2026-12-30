import * as M from './model.js';
import { find, sameAddress } from './search.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (x, d = 0) => x.toLocaleString('en-CA', { minimumFractionDigits: d, maximumFractionDigits: d });
const money = (x) => (x >= 1e6 ? `$${num(x / 1e6, 1)}M` : `$${num(Math.round(x / 1000))}k`);
const metres = (x) => (x >= 1000 ? `${num(x / 1000, 1)} km` : `${num(x)} m`);
const YEAR = new Date().getFullYear();
const SAVE = 'growth-renewal-planner-1';
const PAGE = 25;

const PRESETS = [
  ['City plan pace', { percent: 56, by: 2050, small: 100, low: 100, tower: 100 }],
  ['Ten years early', { percent: 56, by: 2040, small: 100, low: 100, tower: 100 }],
  ['Half the growth', { percent: 28, by: 2050, small: 100, low: 100, tower: 100 }],
  ['Towers lead', { percent: 56, by: 2050, small: 50, low: 80, tower: 150 }],
  ['Spread across lots', { percent: 56, by: 2050, small: 150, low: 120, tower: 50 }],
];
const FIELDS = {
  cutoffs: [
    ['before', 'Sewer installed before', 1940, 2000, 5, (v) => v],
    ['share', 'Length beside an old water main', 0, 100, 5, (v) => `at least ${v}%`],
    ['trigger', 'Growth trigger, added people per hectare', 5, 150, 5, (v) => v],
    ['minLength', 'Shortest project', 0, 300, 10, (v) => (v ? `${v} m` : 'any length')],
  ],
  weights: [
    ['age', 'Pipe age', 0, 100, 5, (v) => v],
    ['material', 'Pipe material', 0, 100, 5, (v) => v],
    ['water', 'Old water main alongside', 0, 100, 5, (v) => v],
    ['growth', 'How soon growth arrives', 0, 100, 5, (v) => v],
    ['capacity', 'Estimated capacity use', 0, 100, 5, (v) => v],
  ],
  growth: [
    ['percent', 'Population increase', 0, 100, 1, (v) => `${v}%, ${num(Math.round((M.POPULATION * v) / 100000) * 1000)} people`],
    ['by', 'Reached by', 2035, 2060, 1, (v) => v],
    ['small', 'Density of small multiplex lots', 0, 200, 10, (v) => `${v}%`],
    ['low', 'Density of townhouses and low-rise', 0, 200, 10, (v) => `${v}%`],
    ['tower', 'Density of mid-rise and towers', 0, 200, 10, (v) => `${v}%`],
  ],
};
FIELDS.applications = [
  ['share', 'Share of yearly growth they can take', 0, 100, 5, (v) => `up to ${v}%`],
  ['build', 'Years from final adoption to move-in', 2, 10, 1, (v) => v],
  ['people', 'People per home', 1, 3.5, 0.1, (v) => v.toFixed(1)],
  ['perYear', 'Most homes finished per application in a year', 100, 1000, 50, (v) => v],
];
const STAGES = [[1, 'Any stage'], [2, 'Second reading or later'], [3, 'Third reading or later'], [4, 'Final adoption only']];
const REPORT = 'https://www.burnaby.ca/sites/default/files/acquiadam/2024-08/Major-Development-Projects.pdf';
const COSTS = [
  ['sewerSmall', 'Sewer up to 200 mm, $ per metre'],
  ['sewerMedium', 'Sewer 201 to 375 mm, $ per metre'],
  ['sewerLarge', 'Sewer over 375 mm, $ per metre'],
  ['water', 'Water main, $ per metre'],
  ['saving', 'Water main saving in a shared dig, %'],
];
const PARTS = { age: 'Age', material: 'Material', water: 'Water main', growth: 'Growth timing', capacity: 'Capacity' };

const merge = (saved) => {
  const s = structuredClone(M.DEFAULTS);
  for (const g in s) for (const k in s[g]) if (Number.isFinite(saved?.settings?.[g]?.[k])) s[g][k] = saved.settings[g][k];
  if (![10, 15, 25].includes(s.cutoffs.distance)) s.cutoffs.distance = 15;
  return s;
};
let stored = null;
try { stored = JSON.parse(localStorage.getItem(SAVE)); } catch { /* private browsing */ }
const hot = window.claude?.hot;
if (hot?.ready) hot.ready(start); else start(hot?.data);

function start(restored) {
  const saved = restored?.settings ? restored : stored;
  const settings = merge(saved);
  const view = { sort: M.SORTS[saved?.view?.sort] ? saved.view.sort : 'benefit', colour: 'score', tab: 'projects', shown: PAGE, year: Math.min(M.HORIZON, Math.max(YEAR, saved?.view?.year || M.HORIZON)) };
  let data, meta, sites = [], result, ranked = [], map, lots = null, ready = false;
  let picked = null; // { type: 'project' | 'main' | 'parcel', id }

  hot?.snapshot?.(() => ({ settings, view }));

  // ---------- controls ----------
  const field = (group, [key, label, min, max, step, show]) => `<div class="field"><label for="${group}-${key}">${label}<output id="${group}-${key}-o">${show(settings[group][key])}</output></label>
    <input type="range" id="${group}-${key}" data-group="${group}" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${settings[group][key]}"></div>`;

  function drawControls() {
    $('cutoffs').innerHTML = FIELDS.cutoffs.map((f) => field('cutoffs', f)).join('')
      + `<div class="field"><label for="cutoffs-distance">What counts as beside</label><select id="cutoffs-distance" data-group="cutoffs" data-key="distance">${[10, 15, 25].map((d) => `<option value="${d}"${d === settings.cutoffs.distance ? ' selected' : ''}>Within ${d} m</option>`).join('')}</select></div>`;
    $('weights').innerHTML = FIELDS.weights.map((f) => field('weights', f)).join('');
    $('growth-inputs').innerHTML = FIELDS.growth.map((f) => field('growth', f)).join('');
    $('cost-inputs').innerHTML = COSTS.map(([k, l]) => `<div class="field num"><label for="costs-${k}">${l}</label><input type="number" id="costs-${k}" data-group="costs" data-key="${k}" min="0" ${k === 'saving' ? 'max="100"' : ''} value="${settings.costs[k]}"></div>`).join('');
    const a = settings.applications;
    $('application-inputs').innerHTML = `<label class="check"><input type="checkbox" id="applications-use" data-group="applications" data-key="use"${a.use ? ' checked' : ''}> Use the city's rezoning applications</label>
      <div class="field"><label for="applications-stage">Count applications that have reached</label><select id="applications-stage" data-group="applications" data-key="stage">${STAGES.map(([v, l]) => `<option value="${v}"${v === a.stage ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
      <label class="check"><input type="checkbox" id="applications-dormant" data-group="applications" data-key="dormant"${a.dormant ? ' checked' : ''}> Include ones with no progress in five years</label>`
      + FIELDS.applications.map((f) => field('applications', f)).join('');
    drawPresets();
  }
  function drawPresets() {
    $('presets').innerHTML = PRESETS.map(([name, p], i) => `<button data-preset="${i}" aria-pressed="${Object.keys(p).every((k) => p[k] === settings.growth[k])}">${name}</button>`).join('');
  }

  let timer;
  function changed() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      remember();
      recompute();
    }, 60);
  }
  function remember() {
    try { localStorage.setItem(SAVE, JSON.stringify({ settings, view: { sort: view.sort, year: view.year } })); } catch { /* keep working without saving */ }
  }
  $('panel').addEventListener('input', (e) => {
    const { group, key } = e.target.dataset;
    if (!group) return;
    let v = e.target.type === 'checkbox' ? +e.target.checked : parseFloat(e.target.value);
    if (!Number.isFinite(v)) return;
    if (group === 'costs') v = Math.max(0, key === 'saving' ? Math.min(100, v) : v);
    settings[group][key] = v;
    const f = FIELDS[group]?.find((x) => x[0] === key);
    if (f) $(`${group}-${key}-o`).textContent = f[5](v);
    if (group === 'growth') drawPresets();
    changed();
  });
  $('panel').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.reset) {
      for (const g of b.dataset.reset.split(' ')) settings[g] = structuredClone(M.DEFAULTS[g]);
      drawControls();
      changed();
    } else if (b.dataset.preset) {
      Object.assign(settings.growth, PRESETS[b.dataset.preset][1]);
      drawControls();
      $('presets').children[b.dataset.preset].focus();
      changed();
    } else if (b.role === 'tab') showTab(b.id.slice(4));
    else if (b.dataset.project) pick({ type: 'project', id: b.dataset.project }, true);
  });
  function showTab(name) {
    view.tab = name;
    for (const t of document.querySelectorAll('[role=tab]')) {
      const on = t.id === `tab-${name}`;
      t.setAttribute('aria-selected', on);
      t.tabIndex = on ? 0 : -1;
      $(t.id.slice(4)).hidden = !on;
    }
  }
  document.querySelector('[role=tablist]').addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const tabs = [...document.querySelectorAll('[role=tab]')];
    const next = tabs[(tabs.indexOf(document.activeElement) + step + tabs.length) % tabs.length];
    showTab(next.id.slice(4));
    next.focus();
  });
  $('sort').value = view.sort;
  $('sort').addEventListener('change', (e) => { view.sort = e.target.value; view.shown = PAGE; drawList(); });
  $('more').addEventListener('click', () => { view.shown += PAGE; drawList(); });
  $('colour').addEventListener('change', (e) => { view.colour = e.target.value; paint(); drawLegend(); });
  $('show-sites').addEventListener('change', () => map?.getLayer('sites') && map.setLayoutProperty('sites', 'visibility', $('show-sites').checked ? 'visible' : 'none'));
  $('show-water').addEventListener('change', () => map?.getLayer('water-old') && map.setLayoutProperty('water-old', 'visibility', $('show-water').checked ? 'visible' : 'none'));

  // ---------- timeline ----------
  $('year').min = YEAR;
  $('year').max = M.HORIZON;
  $('year').value = view.year;
  $('year').addEventListener('input', (e) => {
    view.year = +e.target.value;
    view.shown = PAGE;
    if (!result) return;
    drawList();
    paint();
    drawLegend();
    remember();
  });
  function drawTimeline() {
    const metresIn = {};
    for (const p of result.projects) metresIn[p.needed] = (metresIn[p.needed] || 0) + p.length;
    const top = Math.max(1, ...Object.values(metresIn));
    let html = '';
    for (let y = YEAR; y <= M.HORIZON; y++) html += `<i title="${y}: ${metres(metresIn[y] || 0)}" class="${y > view.year ? 'later' : ''}" style="height:${(100 * (metresIn[y] || 0)) / top}%"></i>`;
    $('years').innerHTML = html;
    $('year-o').textContent = view.year;
  }

  // ---------- applications ----------
  const queued = (app) => result.plan.queue.find((q) => q.app === app);
  const moveIn = (app) => {
    const q = queued(app);
    if (!q) return 'Not counted with these settings';
    if (!q.arrivals.length) return q.left ? `After ${M.HORIZON}` : 'No net increase in people';
    const first = q.arrivals[0][0], last = q.arrivals[q.arrivals.length - 1][0];
    return q.left > 1 ? `${first}, still filling in ${M.HORIZON}` : first === last ? first : `${first} to ${last}`;
  };
  function drawApplications() {
    const { queue } = result.plan, about = meta.applications;
    const people = queue.reduce((a, q) => a + q.arrivals.reduce((s, [, n]) => s + n, 0), 0);
    const total = result.added.reduce((a, b) => a + b, 0);
    const late = queue.filter((q) => q.left > 1).length;
    $('application-summary').textContent = settings.applications.use
      ? `${num(queue.length)} applications with ${num(queue.reduce((a, q) => a + q.app.homes, 0))} homes are counted.${data.apps.length > queue.length ? ` ${data.apps.length - queue.length} more are left out by the choices below.` : ''} They supply ${total ? num((100 * people) / total) : 0}% of the people added by 2050.${late ? ` ${late} ${late === 1 ? 'is' : 'are'} not finished by 2050 at this pace.` : ''}`
      : 'Applications are ignored. All growth is spread by unused plan capacity.';
    $('application-source').textContent = `${about.source}. It lists ${about.total} applications: ${about.used} can be used, ${about.noCount} have no home count, ${about.replaced} were replaced by a newer one and ${about.notLocated} give no usable address.`;
  }
  function drawSites() {
    if (!ready) return;
    map.getSource('sites').setData({ type: 'FeatureCollection', features: sites.flatMap((s, id) => {
      const live = s.apps.map(queued).filter((q) => q?.arrivals.length);
      if (!live.length) return [];
      return [{ type: 'Feature', id, properties: { homes: live.reduce((a, q) => a + q.app.homes, 0), here: live.some((q) => q.arrivals[0][0] <= view.year) ? 1 : 0.3 }, geometry: { type: 'Point', coordinates: s.at } }];
    }) });
  }

  // ---------- results ----------
  function recompute() {
    if (!data) return;
    result = M.evaluate(data, settings, YEAR);
    view.shown = PAGE;
    drawList();
    drawAreas();
    drawApplications();
    paint();
    if (picked?.type === 'project' && !result.projects.some((p) => p.id === picked.id)) pick(null);
    else if (picked) pick(picked);
  }
  function drawList() {
    drawTimeline();
    ranked = result.projects.filter((p) => p.needed <= view.year).sort(M.SORTS[view.sort]);
    const sum = (k) => ranked.reduce((a, p) => a + p[k], 0);
    $('t-count').textContent = num(ranked.length);
    $('t-length').textContent = metres(sum('length'));
    $('t-cost').textContent = money(sum('cost'));
    $('list').innerHTML = ranked.length ? ranked.slice(0, view.shown).map((p, i) => `<li><button data-project="${esc(p.id)}" aria-pressed="${picked?.type === 'project' && picked.id === p.id}">
      <span class="n">${i + 1}</span><span class="s">${esc(p.street)}</span><span class="v">${money(p.cost)}</span>
      <span class="m">${esc(p.area || 'Outside plan areas')}, ${metres(p.length)}, score ${num(p.score)}, by ${p.needed}</span></button></li>`).join('')
      : `<li><p>No projects are needed by ${view.year}. Move the year later, loosen a cut-off in Scoring, or raise growth.</p></li>`;
    $('more').hidden = ranked.length <= view.shown;
    $('csv').disabled = $('geojson').disabled = !ranked.length;
  }
  function drawAreas() {
    const totals = {};
    data.parcels.forEach((p, i) => { const a = data.mains[p.main]?.area; if (a) totals[a] = (totals[a] || 0) + result.added[i]; });
    const rows = Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const top = rows[0]?.[1] || 1;
    $('areas').innerHTML = rows.map(([n, v]) => `<div class="row"><span>${esc(n)}</span><i style="width:${(100 * v) / top}%"></i><span>${num(Math.round(v / 100) * 100)}</span></div>`).join('')
      + '<p>Ten plan areas with the most added people.</p>';
  }

  // ---------- selection ----------
  const mainName = (m) => `${m.diameter ? `${m.diameter} mm ` : ''}${m.kind === 'C' ? 'combined' : 'sanitary'} sewer`;
  const percent = (x) => (x == null ? 'No estimate' : `${num(100 * x)}%`);
  const facts = (rows) => `<dl>${rows.map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl>`;
  function traceFacts(path) {
    const pipes = path.map((i) => data.mains[i]);
    const sized = pipes.filter((m) => m.diameter), dated = pipes.filter((m) => m.year);
    const used = path.map((i) => result.segments[i].use.later).filter((x) => x != null);
    return facts([
      ['Mains downstream', num(pipes.length)],
      ['Distance', metres(pipes.reduce((a, m) => a + m.length, 0))],
      ['Narrowest pipe', sized.length ? `${Math.min(...sized.map((m) => m.diameter))} mm` : 'Unknown'],
      ['Oldest pipe', dated.length ? Math.min(...dated.map((m) => m.year)) : 'Unknown'],
      ['Fullest pipe, 2050 estimate', used.length ? percent(Math.max(...used)) : 'No estimate'],
    ]);
  }
  function pick(next, zoom) {
    picked = next;
    const box = $('detail');
    let path = [], lots0 = [], html = '';
    if (next?.type === 'project') {
      const p = result.projects.find((x) => x.id === next.id);
      path = p.mains;
      html = `<h2>${esc(p.street)}</h2><p>${esc(p.area || 'Outside plan areas')}. ${num(p.mains.length)} sewer main${p.mains.length > 1 ? 's' : ''} with an old water main alongside.</p>` + facts([
        ['Needed by', p.needed], ['Score', num(p.score)], ['Sewer length', metres(p.length)], ['Old water main alongside', metres(p.waterLength)],
        ['Oldest sewer', p.oldest], ['Added people per hectare by 2050', num(p.density)],
        ['Assumed cost, one dig', money(p.cost)], ['Assumed saving over two digs', money(p.saving)]])
        + (p.applications.length ? `<p>Rezoning applications within 100 m: ${p.applications.map((r) => `REZ #${esc(r)}`).join(', ')}.</p>` : '<p>No counted rezoning application within 100 m. Growth here comes from unused plan capacity.</p>');
    } else if (next?.type === 'site') {
      const s = sites[next.id];
      lots0 = s.apps[0].lots;
      html = s.apps.map((a) => `<h2>REZ #${esc(a.rez)}</h2><p>${esc(a.address)}. ${esc(a.description)}</p>` + facts([
        ['Homes', num(a.homes)], ['Status', a.status], ['Could be ready', M.readyYear(a, settings.applications.build, YEAR)], ['Move-in after queueing', moveIn(a)]])
        + (a.exact ? '' : '<p>The listed address no longer exists, so this is the nearest lot on the street.</p>')).join('')
        + `<p><a href="${REPORT}">City report</a></p>`;
    } else if (next) {
      const parcel = next.type === 'parcel' ? data.parcels[next.id] : null;
      const start = parcel ? parcel.main : next.id;
      lots0 = parcel ? [parcel.index] : [];
      path = M.trace(data.mains, start);
      if (parcel) {
        html = `<h2>${esc(parcel.address || 'Lot without an address')}</h2>${next.asked && !sameAddress(next.asked, parcel.address) ? `<p>${esc(next.asked)} is on this lot.</p>` : ''}` + facts([
          ['2050 plan', parcel.landUse || 'Not designated'], ['Densest housing allowed', M.HOUSING_NAMES[parcel.code] || 'None assumed'], ['Lot size', `${num(parcel.area)} m²`],
          ['Added people by 2050', num(result.added[parcel.index], 1)]]);
        html += start < 0 ? '<p>No sewer main found within 120 m of this lot.</p>'
          : `<p>${parcel.byService ? 'Connected by the city’s recorded service line.' : 'No service line on record, so this uses the nearest main.'}</p>${traceFacts(path)}`;
      } else {
        const m = data.mains[start], s = result.segments[start];
        html = `<h2>${esc(m.street || 'Sewer main')}</h2><p>${mainName(m)}, ${esc((M.MATERIAL_NAMES[m.material] || m.material || 'material unknown').toLowerCase().replace(/pvc|hdpe/, (x) => x.toUpperCase()))}, ${m.year ? `installed ${m.year}` : 'install date unknown'}. ${s.priority ? 'Part of a project.' : 'Not part of a project.'}</p>`
          + facts([['Growth reaches trigger', s.needed == null ? 'Not by 2050' : s.needed], ['Score', num(s.score)], ['Length', metres(m.length)], ['Estimated capacity use, today', percent(s.use.now)], ['Estimated capacity use, 2050', percent(s.use.later)]])
          + Object.entries(PARTS).map(([k, l]) => `<div class="row"><span>${l}</span><i style="width:${100 * (s.parts[k] ?? 0)}%"></i><span>${s.parts[k] == null ? 'No data' : num(100 * s.parts[k])}</span></div>`).join('')
          + `<p>Each part scores 0 to 100 before weighting.</p>${traceFacts(path)}`;
      }
    }
    box.hidden = !next;
    box.innerHTML = next ? `<button class="close" id="close" aria-label="Close details">×</button>${html}` : '';
    if (next) $('close').onclick = () => pick(null);
    for (const b of $('list').querySelectorAll('button')) b.setAttribute('aria-pressed', next?.type === 'project' && b.dataset.project === next.id);
    if (!ready) return;
    map.getSource('picked').setData(lines(path));
    map.getSource('lot').setData({ type: 'FeatureCollection', features: lots0.map((i) => ({ type: 'Feature', properties: {}, geometry: lots?.[i]?.length ? { type: 'Polygon', coordinates: [lots[i]] } : { type: 'Point', coordinates: [data.parcels[i].lng, data.parcels[i].lat] } })) });
    if (zoom) {
      const b = new maplibregl.LngLatBounds();
      for (const i of path) for (const c of data.mains[i].coords) b.extend(c);
      for (const i of lots0) b.extend([data.parcels[i].lng, data.parcels[i].lat]);
      const narrow = innerWidth <= 860;
      if (!b.isEmpty()) map.fitBounds(b, { padding: narrow ? { top: 60, left: 30, right: 30, bottom: 40 } : { top: 60, bottom: 60, left: 280, right: 370 }, maxZoom: 17, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 700 });
      if (narrow) $('stage').scrollIntoView();
    }
  }
  const lines = (path) => ({ type: 'FeatureCollection', features: path.map((i) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: data.mains[i].coords } })) });

  // ---------- search ----------
  let hits = [], note = '', active = -1, streets = [];
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  function look() {
    const text = $('search').value, q = norm(text), list = [];
    if (q.length > 1 && data) sites.forEach((s, id) => s.apps.forEach((a) => { if (list.length < 3 && norm(`rez ${a.rez}`).includes(q)) list.push({ label: `REZ #${a.rez}, ${a.address}`, site: id }); }));
    const found = !data ? { hits: [], note: text ? 'Addresses are still loading.' : '' } : /^rez\b/.test(q) ? { hits: [], note: list.length ? '' : 'No rezoning application has that number.' } : find(streets, text, 7 - list.length);
    hits = [...list, ...found.hits];
    note = list.length ? '' : found.note;
    active = hits.length ? 0 : -1;
    drawHits();
  }
  function drawHits() {
    $('matches').hidden = !hits.length && !note;
    $('search').setAttribute('aria-expanded', !$('matches').hidden);
    if (active >= 0) $('search').setAttribute('aria-activedescendant', `hit-${active}`); else $('search').removeAttribute('aria-activedescendant');
    $('matches').innerHTML = (note ? `<li class="tip" role="presentation">${esc(note)}</li>` : '') + hits.map((h, i) => `<li role="option" id="hit-${i}" data-i="${i}" aria-selected="${i === active}">${esc(h.label)}</li>`).join('');
  }
  const closeHits = () => { hits = []; note = ''; active = -1; drawHits(); };
  function choose(i) {
    const h = hits[i];
    if (!h) return;
    $('search').value = h.label;
    $('search').blur(); // closes the phone keyboard so the map can be seen
    closeHits();
    if (h.site != null) pick({ type: 'site', id: h.site }, true);
    else if (h.lot >= 0) pick({ type: 'parcel', id: h.lot, asked: h.label }, true);
    else {
      pick(null);
      $('detail').innerHTML = `<button class="close" id="close" aria-label="Close details">×</button><h2>${esc(h.label)}</h2><p>The city's lot data has no ground lot for this address, so its sewer cannot be traced. Click a lot beside it instead.</p>`;
      $('detail').hidden = false;
      $('close').onclick = () => pick(null);
      map?.jumpTo({ center: h.at, zoom: 17 });
      if (innerWidth <= 860) $('stage').scrollIntoView();
    }
  }
  $('search').addEventListener('input', look);
  $('search').addEventListener('focus', () => { if ($('search').value) { $('search').select(); look(); } });
  $('search').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { if (!hits.length) look(); choose(active); }
    else if (e.key === 'Escape') closeHits();
    else if (hits.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length;
      drawHits();
    }
  });
  $('matches').addEventListener('pointerdown', (e) => { const li = e.target.closest('[data-i]'); e.preventDefault(); if (li) choose(+li.dataset.i); });
  $('search').addEventListener('blur', closeHits);

  // ---------- export ----------
  async function save(filename, text, type) {
    $('saved').textContent = 'Preparing file…';
    try {
      if (window.claude?.use) {
        const downloads = await window.claude.use('downloads');
        if (!downloads) throw new Error('unavailable');
        await downloads.save({ filename, data: new Blob([text], { type }) });
      } else {
        const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type })), download: filename });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }
      $('saved').textContent = `${filename} is ready.`;
    } catch {
      $('saved').textContent = 'The file was not saved. Downloads may be declined or turned off here.';
    }
  }
  $('csv').addEventListener('click', () => save('renewal-projects.csv', M.toCsv(ranked), 'text/csv'));
  $('geojson').addEventListener('click', () => save('renewal-projects.geojson', JSON.stringify(M.toGeoJson(data.mains, result.segments, ranked)), 'application/geo+json'));

  // ---------- map ----------
  const dark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
  const inks = () => (dark()
    ? { dark: '#14201f', bg: '#15191a', land: '#1b2121', park: '#1c2f27', lake: '#1d3345', street: '#2c3534', edge: '#55625f', lot: '#3b4644', ramp: ['#3b74b0', '#5f7f9c', '#8d8a86', '#f07850', '#ff3b3b'], none: '#3d4746', project: '#b58cff', water: '#35c2b0', trace: '#ffffff', app: '#ffd84d', text: '#c9d3d0' }
    : { dark: '#14201f', bg: '#eef1f0', land: '#ffffff', park: '#e3efe1', lake: '#d3e5f3', street: '#e2e7e5', edge: '#8b9895', lot: '#c9d2cf', ramp: ['#7fb3e6', '#a9c3da', '#cbbfb6', '#e5603a', '#b30019'], none: '#dadfdd', project: '#6b2fd6', water: '#00857a', trace: '#14201f', app: '#f5c211', text: '#53615f' });
  let context;
  const collect = (kind, type) => ({ type: 'FeatureCollection', features: context.filter((r) => r[0] === kind && r[2].length).map(([, name, c]) => ({ type: 'Feature', properties: { name }, geometry: { type, coordinates: type === 'Polygon' ? [c] : c } })) });
  const empty = { type: 'FeatureCollection', features: [] };
  let sources;
  function style() {
    const c = inks();
    const byValue = (low, high) => ['interpolate', ['linear'], ['coalesce', ['feature-state', 'v'], 0], 0, low, 0.4, low, 1, high];
    const width = (a, b, d) => ['interpolate', ['linear'], ['zoom'], 11, a, 14, b, 18, d];
    return {
      version: 8,
      sources,
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': c.bg } },
        { id: 'land', type: 'fill', source: 'boundary', paint: { 'fill-color': c.land } },
        { id: 'parks', type: 'fill', source: 'parks', paint: { 'fill-color': c.park } },
        { id: 'lakes', type: 'fill', source: 'lakes', paint: { 'fill-color': c.lake } },
        { id: 'lots-fill', type: 'fill', source: 'lots', minzoom: 14.5, paint: { 'fill-color': c.lot, 'fill-opacity': 0 } },
        { id: 'lots', type: 'line', source: 'lots', minzoom: 14.5, paint: { 'line-color': c.lot, 'line-width': 0.6 } },
        { id: 'streets', type: 'line', source: 'streets', layout: { 'line-cap': 'round' }, paint: { 'line-color': c.street, 'line-width': width(0.4, 2, 14) } },
        { id: 'areas', type: 'line', source: 'areas', paint: { 'line-color': c.edge, 'line-width': 0.8, 'line-dasharray': [3, 3], 'line-opacity': 0.6 } },
        { id: 'edge', type: 'line', source: 'boundary', paint: { 'line-color': c.edge, 'line-width': 1.2 } },
        { id: 'water-old', type: 'line', source: 'water', layout: { visibility: $('show-water').checked ? 'visible' : 'none' }, paint: { 'line-color': c.water, 'line-width': width(0.8, 2, 4), 'line-dasharray': [4, 1.5] } },
        { id: 'priority', type: 'line', source: 'mains', layout: { 'line-cap': 'round' }, paint: { 'line-color': c.project, 'line-opacity': ['coalesce', ['feature-state', 'p'], 0], 'line-width': width(5, 11, 20) } },
        { id: 'mains', type: 'line', source: 'mains', layout: { 'line-cap': 'round' }, paint: { 'line-color': ['case', ['<', ['coalesce', ['feature-state', 'v'], -1], 0], c.none, ['interpolate', ['linear'], ['coalesce', ['feature-state', 'v'], 0], ...c.ramp.flatMap((x, i) => [i / 4, x])]], 'line-width': width(byValue(0.7, 2), byValue(1.7, 4), byValue(4.5, 9)) } },
        { id: 'lot', type: 'fill', source: 'lot', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': c.trace, 'fill-opacity': 0.35 } },
        { id: 'lot-dot', type: 'circle', source: 'lot', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-color': c.trace, 'circle-radius': 6 } },
        { id: 'picked-case', type: 'line', source: 'picked', layout: { 'line-cap': 'round' }, paint: { 'line-color': c.land, 'line-width': width(6, 10, 14) } },
        { id: 'picked', type: 'line', source: 'picked', layout: { 'line-cap': 'round' }, paint: { 'line-color': c.trace, 'line-width': width(3, 5, 7) } },
        { id: 'sites', type: 'circle', source: 'sites', layout: { visibility: $('show-sites').checked ? 'visible' : 'none', 'circle-sort-key': ['-', 0, ['get', 'homes']] }, paint: { 'circle-color': c.app, 'circle-opacity': ['*', 0.85, ['get', 'here']], 'circle-stroke-color': c.dark, 'circle-stroke-opacity': ['get', 'here'], 'circle-stroke-width': 1.2, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, ['+', 2.5, ['*', 0.17, ['sqrt', ['get', 'homes']]]], 16, ['+', 6, ['*', 0.45, ['sqrt', ['get', 'homes']]]]] } },
        { id: 'stations', type: 'circle', source: 'stations', paint: { 'circle-color': c.trace, 'circle-radius': 4.5, 'circle-stroke-color': c.land, 'circle-stroke-width': 2 } },
      ],
    };
  }
  function paint() {
    if (!ready || !result) return;
    drawSites();
    const use = view.colour === 'capacity' ? M.capacityUse(data, M.addedBy(result.plan, view.year), settings.flow) : null;
    const due = new Set(ranked.flatMap((p) => p.mains));
    const value = {
      score: (s) => Math.min(1, s.score / 80),
      age: (s) => s.parts.age ?? -1,
      growth: (s) => Math.min(1, s.densityAt(view.year) / settings.cutoffs.trigger),
      capacity: (s, i) => Math.min(1, use[i].later ?? -1),
    }[view.colour];
    result.segments.forEach((s, id) => map.setFeatureState({ source: 'mains', id }, { v: value(s, id), p: !s.priority ? 0 : due.has(id) ? 1 : 0.3 }));
  }
  function drawLegend() {
    const c = inks();
    const [a, b] = { score: ['0', '80 or more'], age: ['20 years or less', '80 or more'], growth: ['None', 'Trigger reached'], capacity: ['Empty', 'Full or over'] }[view.colour];
    $('legend').innerHTML = `<div class="ramp" style="background:linear-gradient(90deg,${c.ramp})"></div><div class="ends"><span>${a}</span><span>${b}</span></div>
      ${view.colour === 'capacity' ? `<div class="key"><i style="background:${c.none}"></i>No estimate</div>` : ''}
      <div class="key"><i style="background:${c.project}"></i>Project needed by ${view.year}</div>${view.year < M.HORIZON ? `<div class="key"><i style="background:${c.project};opacity:.3"></i>Needed later</div>` : ''}`;
  }
  function restyle() {
    drawLegend();
    if (!map) return;
    ready = false;
    map.setStyle(style(), { diff: false });
    map.once('style.load', () => { ready = true; paint(); pick(picked); });
  }
  new MutationObserver(restyle).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', restyle);

  let lotsWanted = false;
  async function loadLots() {
    if (lotsWanted) return;
    lotsWanted = true;
    try {
      lots = await getJson('data/lots.json');
      sources.lots.data = { type: 'FeatureCollection', features: lots.flatMap((r, id) => (r.length ? [{ type: 'Feature', id, properties: {}, geometry: { type: 'Polygon', coordinates: [r] } }] : [])) };
      map.getSource('lots')?.setData(sources.lots.data);
      if (picked) pick(picked);
    } catch { lotsWanted = false; } // try again on the next zoom
  }

  function drawMap() {
    const geo = (d) => ({ type: 'geojson', data: d });
    sources = {
      boundary: geo(collect('boundary', 'Polygon')), parks: geo(collect('park', 'Polygon')), lakes: geo(collect('water', 'Polygon')),
      streets: geo(collect('street', 'LineString')), areas: geo(collect('plan area', 'Polygon')), water: geo(collect('old water main', 'LineString')),
      stations: geo(collect('station', 'Point')), sites: geo(empty), lots: geo(empty), lot: geo(empty), picked: geo(empty),
      mains: geo({ type: 'FeatureCollection', features: data.mains.map((m) => ({ type: 'Feature', id: m.index, properties: {}, geometry: { type: 'LineString', coordinates: m.coords } })) }),
    };
    const outline = context.find((r) => r[0] === 'boundary')[2];
    const bounds = new maplibregl.LngLatBounds();
    outline.forEach((c) => bounds.extend(c));
    map = new maplibregl.Map({ container: 'map', style: style(), bounds, fitBoundsOptions: { padding: innerWidth > 1100 ? { top: 16, bottom: 16, right: 16, left: 270 } : 16 }, minZoom: 10, maxZoom: 19, dragRotate: false, pitchWithRotate: false, attributionControl: { compact: false, customAttribution: 'City of Burnaby open data' } });
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    for (const [, name, at] of context.filter((r) => r[0] === 'label')) {
      const el = Object.assign(document.createElement('div'), { className: 'place', textContent: name });
      new maplibregl.Marker({ element: el }).setLngLat(at).addTo(map);
    }
    const places = () => { const show = map.getZoom() < 14.5 && map.getZoom() > (innerWidth <= 860 ? 11.4 : 10.8); for (const el of document.querySelectorAll('.place')) el.hidden = !show; if (map.getZoom() >= 14.3) loadLots(); };
    map.on('zoom', places);
    places();
    map.once('style.load', () => { ready = true; paint(); if (picked) pick(picked, true); });
    map.once('idle', () => { $('loading').hidden = true; document.body.dataset.ready = '1'; });
    const near = (p, layers, r) => map.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers });
    map.on('click', (e) => {
      if (!ready) return;
      const site = near(e.point, ['sites'], 2)[0];
      if (site) return pick({ type: 'site', id: site.id });
      const main = near(e.point, ['mains'], 5)[0];
      if (main) {
        const p = result.projects.find((x) => x.mains.includes(main.id));
        const again = picked?.type === 'project' && p?.id === picked.id;
        return pick(p && !again ? { type: 'project', id: p.id } : { type: 'main', id: main.id });
      }
      const lot = near(e.point, ['lots-fill'], 0)[0];
      pick(lot ? { type: 'parcel', id: lot.id } : null);
    });
    map.on('mousemove', (e) => { if (ready) map.getCanvas().style.cursor = near(e.point, ['sites', 'mains', 'lots-fill'], 4).length ? 'pointer' : ''; });
  }

  // ---------- load ----------
  async function getJson(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.json();
  }
  drawControls();
  showTab('projects');
  drawLegend();
  (async () => {
    let done = 0;
    const files = ['mains', 'parcels', 'context', 'meta', 'applications', 'addresses'];
    try {
      const [mains, parcels, ctx, about, apps, book] = await Promise.all(files.map(async (f) => {
        const j = await getJson(`data/${f}.json`);
        $('loading').textContent = `Loading pipes and lots, ${++done} of ${files.length}`;
        return j;
      }));
      streets = book;
      context = ctx;
      meta = about;
      data = M.prepare(M.parseMains(mains), M.parseParcels(parcels), M.parseApplications(apps));
      const byLots = {};
      for (const a of data.apps) (byLots[a.lots] ||= []).push(a);
      sites = Object.values(byLots).map((list) => {
        const on = list[0].lots.map((i) => data.parcels[i]), area = on.reduce((s, p) => s + p.area, 0);
        return { apps: list, at: ['lng', 'lat'].map((k) => on.reduce((s, p) => s + (p[k] * p.area) / area, 0)) };
      });
      $('a-links').textContent = `The city's service line records connect ${num((100 * meta.parcelsByService) / meta.parcels)}% of lots to a sewer main. Others use the nearest main within 120 m.`;
      $('a-built').textContent = `City open data prepared on ${meta.built}.`;
      recompute();
    } catch (e) {
      console.error(e);
      $('loading').textContent = 'The pipe data did not load. Reload the page to try again.';
      return;
    }
    try { drawMap(); } catch (e) {
      console.error(e);
      $('loading').textContent = 'This browser cannot draw the map. The project list still works.';
    }
  })();
}

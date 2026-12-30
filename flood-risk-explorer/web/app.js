import * as M from './model.js';
import { find, sameAddress } from './search.js';

{
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const num = (n, d = 0) => Number(n).toLocaleString('en-CA', { minimumFractionDigits: d, maximumFractionDigits: d });
  const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
  const span = (m) => (m < 60 ? `${m} minutes` : m === 60 ? 'one hour' : `${m / 60} hours`);
  // Very high loads mostly mean a doubtful slope on record, so they are not quoted.
  const times = (v) => (v > 5 ? 'more than 5 times' : `${num(v, 1)} times`);
  const KEY = 'burnaby-flood-explorer-1', PAGE = 12;

  // ---------- settings ----------
  const settings = structuredClone(M.DEFAULTS);
  const view = { list: 'places', shown: PAGE };
  let saved = null;
  try { saved = window.claude?.hot?.data ?? JSON.parse(localStorage.getItem(KEY)); } catch { /* storage is off */ }
  const pickFrom = (list, v, old) => (list.includes(v) ? v : old);
  if (saved) {
    settings.source = pickFrom(['rain', 'creek', 'river'], saved.source, settings.source);
    settings.rain.years = pickFrom(M.RETURNS, saved.rain?.years, settings.rain.years);
    settings.rain.climate = pickFrom(Object.keys(M.CLIMATE), saved.rain?.climate, settings.rain.climate);
    if (saved.rain?.drains >= 0 && saved.rain.drains <= 100) settings.rain.drains = +saved.rain.drains;
    settings.creek.rise = pickFrom(M.RISES, saved.creek?.rise, settings.creek.rise);
    settings.river.level = pickFrom(M.LEVELS, saved.river?.level, settings.river.level);
    settings.river.dikes = saved.river?.dikes ? 1 : 0;
  }
  window.claude?.hot?.snapshot?.(() => settings);
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* storage is off */ } };

  let data, meta, context, result, map, ready = false, picked = null, marker = null;

  function drawControls() {
    for (const b of document.querySelectorAll('#sources button')) b.setAttribute('aria-pressed', b.dataset.source === settings.source);
    for (const d of document.querySelectorAll('#controls [data-for]')) d.hidden = d.dataset.for !== settings.source;
    const { rain, creek, river } = settings;
    $('years').value = M.RETURNS.indexOf(rain.years);
    $('years').setAttribute('aria-valuetext', `${rain.years}-year storm`);
    $('years-o').textContent = `${rain.years}-year`;
    const mm = M.rainfall(rain);
    $('storm-note').textContent = `A 1 in ${rain.years} chance in any year. About ${num(mm[4])} mm in one hour, or ${num(mm[8])} mm in a day.${rain.years === 10 ? " The city's pipes are designed for this size." : ''}`;
    $('drains').value = rain.drains;
    $('drains-o').textContent = `${rain.drains}%`;
    $('climate').value = rain.climate;
    $('rise').value = M.RISES.indexOf(creek.rise);
    $('rise').setAttribute('aria-valuetext', `${creek.rise} metres`);
    $('rise-o').textContent = `${num(creek.rise, 1)} m`;
    $('level').value = M.LEVELS.indexOf(river.level);
    $('level').setAttribute('aria-valuetext', `${river.level} metres`);
    $('level-o').textContent = `${num(river.level, 1)} m`;
    $('dikes').checked = !!river.dikes;
    $('dike-note').hidden = !river.dikes;
    $('lists').hidden = settings.source !== 'rain';
    for (const b of document.querySelectorAll('#lists button')) b.setAttribute('aria-pressed', b.dataset.list === listKind());
  }
  const listKind = () => (settings.source === 'rain' ? view.list : 'places');

  function change(fn) {
    fn();
    view.shown = PAGE;
    store();
    drawControls();
    update();
  }
  document.querySelectorAll('#sources button').forEach((b) => b.addEventListener('click', () => change(() => { settings.source = b.dataset.source; if (picked?.type !== 'lot') pick(null); })));
  document.querySelectorAll('#lists button').forEach((b) => b.addEventListener('click', () => change(() => {
    view.list = b.dataset.list;
    if (view.list === 'pipes') $('show-pipes').checked = true;
    showLayers();
  })));
  const on = (id, event, fn) => $(id).addEventListener(event, (e) => change(() => fn(e.target)));
  on('years', 'input', (t) => { settings.rain.years = M.RETURNS[t.value]; });
  on('drains', 'input', (t) => { settings.rain.drains = +t.value; });
  on('climate', 'change', (t) => { settings.rain.climate = t.value; });
  on('rise', 'input', (t) => { settings.creek.rise = M.RISES[t.value]; });
  on('level', 'input', (t) => { settings.river.level = M.LEVELS[t.value]; });
  on('dikes', 'change', (t) => { settings.river.dikes = +t.checked; });

  // ---------- results ----------
  let waiting = 0;
  function update() {
    if (!data || waiting) return;
    waiting = requestAnimationFrame(() => {
      waiting = 0;
      result = M.evaluate(data, settings);
      drawHeadline();
      drawList();
      paint();
      drawLegend();
      if (picked) showDetail();
    });
  }
  function drawHeadline() {
    const wet = result.depths.filter((d) => d >= M.TOUCH).length;
    $('count').textContent = num(wet);
    const { rain, creek, river } = settings;
    const when = { now: '', 2055: " in the 2050s' climate", 2085: " in the 2080s' climate" }[rain.climate];
    $('claim').textContent = `${wet === 1 ? 'building' : 'buildings'} could have water at the wall ${{
      rain: `in a ${rain.years}-year storm${when} with drains ${rain.drains}% working.`,
      creek: `if creeks and lakes rose ${num(creek.rise, 1)} m.`,
      river: `if the Fraser reached ${num(river.level, 1)} m ${river.dikes ? 'and dikes held as surveyed.' : 'and the dikes failed.'}`,
    }[settings.source]}`;
  }

  function rows() {
    if (listKind() === 'pipes') {
      return result.streets.map((s) => ({ type: 'street', key: s.name, name: s.name, value: `${num(s.length)} m`, size: s.length, note: `${plural(s.pipes.length, 'pipe')} too small, worst at ${times(s.worst)} capacity` }));
    }
    return result.places.map((p) => ({ type: 'place', key: p.key, name: p.name, value: num(p.buildings.length), size: p.buildings.length, note: `up to ${num(p.deepest, 1)} m deep at a wall` }));
  }
  function drawList() {
    const all = rows();
    const pipes = listKind() === 'pipes';
    const over = pipes ? result.load.reduce((a, v, i) => a + (v > 1 ? data.pipes[i].length : 0), 0) / 1000 : 0;
    $('list-note').textContent = pipes
      ? `${num(over)} km of ${num(meta.pipeKm)} km estimated would be over capacity in this storm.${settings.rain.years > 10 ? " City pipes are designed for a 10-year storm, so set that size to see which ones fall short." : ''} Streets are ranked by length. Drain blockage does not change this list.`
      : !all.length ? 'No building is reached at this level.'
        : { rain: `${plural(all.length, 'hollow')} with buildings, ranked by how many are reached.`, creek: 'Buildings reached, by nearest creek.', river: 'Buildings reached, by nearest street.' }[settings.source];
    const top = all[0]?.size || 1;
    $('list').innerHTML = all.slice(0, view.shown).map((r) => `<li><button data-type="${r.type}" data-key="${esc(r.key)}"${picked?.type === r.type && String(picked.key) === String(r.key) ? ' aria-current="true"' : ''}><span>${esc(r.name)}</span><b>${r.value}</b><small>${r.note}</small><i style="width:${Math.max(2, (100 * r.size) / top)}%"></i></button></li>`).join('');
    $('more').hidden = all.length <= view.shown;
  }
  $('more').addEventListener('click', () => { view.shown += 25; drawList(); });
  $('list').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) pick({ type: b.dataset.type, key: b.dataset.type === 'place' && settings.source === 'rain' ? +b.dataset.key : b.dataset.key }, true);
  });
  $('csv').addEventListener('click', async () => {
    if (!result) return;
    const pipes = listKind() === 'pipes';
    const head = pipes ? ['street', 'metres_over_capacity', 'pipes', 'worst_load_ratio'] : ['place', 'buildings_reached', 'deepest_m', 'addresses'];
    const body = pipes ? result.streets.map((s) => [s.name, s.length, s.pipes.length, +s.worst.toFixed(2)])
      : result.places.map((p) => [p.name, p.buildings.length, +p.deepest.toFixed(2), [...new Set(p.buildings.map((i) => data.buildings[i].address).filter(Boolean))].join('; ')]);
    const s = settings;
    const what = { rain: `${s.rain.years}-year storm, climate ${s.rain.climate}, drains ${s.rain.drains}%`, creek: `creeks up ${s.creek.rise} m`, river: `river at ${s.river.level} m, dikes ${s.river.dikes ? 'counted' : 'ignored'}` }[s.source];
    const text = M.toCsv([[`Screening estimate, not for design. Scenario: ${what}`], head, ...body]);
    const filename = `burnaby-${pipes ? 'storm-pipes' : `${s.source}-places`}.csv`;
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
      $('saved').textContent = `${filename} is ready.`;
    } catch { $('saved').textContent = 'The file was not saved. Downloads may be declined or turned off here.'; }
  });

  // ---------- details ----------
  const ring = (list) => list.flat();
  function pick(next, zoom) {
    picked = next;
    if (marker) { marker.remove(); marker = null; }
    if (!next) { $('detail').hidden = true; if (result) drawList(); mark([]); return; }
    showDetail();
    drawList();
    if (zoom && map) {
      const b = new maplibregl.LngLatBounds();
      where().forEach((c) => b.extend(c));
      if (!b.isEmpty()) map.fitBounds(b, { padding: innerWidth > 860 ? { top: 80, bottom: 80, left: 270, right: 380 } : 40, maxZoom: 17.5, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 900 });
      if (innerWidth <= 860) $('stage').scrollIntoView({ block: 'start' });
    }
  }
  const place = () => result.places.find((p) => p.key === picked.key);
  const street = () => result.streets.find((s) => s.name === picked.key);
  function where() {
    if (picked.type === 'lot') { const l = data.lots[picked.key]; return [[l.lng - 0.0012, l.lat - 0.0008], [l.lng + 0.0012, l.lat + 0.0008]]; }
    if (picked.type === 'pipe') return data.pipes[picked.key].line;
    if (picked.type === 'street') return (street()?.pipes || []).flatMap((i) => data.pipes[i].line);
    if (picked.type === 'place' && settings.source === 'rain') return ring(data.hollows[picked.key].rings.flat());
    return (place()?.buildings || []).flatMap((i) => data.buildings[i].ring);
  }
  const pipeText = (p, load) => `${num(p.diameter)} mm${p.year ? `, laid in ${p.year}` : ''}. It drains about ${num(p.drains, 1)} hectares. This storm would send it ${load > 5 ? times(load) : `${num(load * 100)}% of`} what it can carry.`;
  function showDetail() {
    let html = '';
    if (picked.type === 'lot') {
      const l = data.lots[picked.key];
      const on = l.buildings.map((i) => data.buildings[i]);
      const pit = on.filter((b) => b.hollow >= 0).sort((a, b) => a.sill - b.sill)[0];
      const depth = pit ? Math.max(0, result.water[pit.hollow] - pit.sill) : 0;
      const creek = on.filter((b) => b.hand != null).sort((a, b) => a.hand - b.hand)[0];
      const low = on.filter((b) => b.ground != null).sort((a, b) => a.ground - b.ground)[0];
      const r = settings.rain;
      html = `<h2>${esc(l.address)}</h2>${picked.asked && !sameAddress(picked.asked, l.address) ? `<p>${esc(picked.asked)} is on this lot.</p>` : ''}<p>Ground is about ${num(l.ground, 1)} m above sea level.${l.peat ? ' The lot is on mapped peat, which settles and holds water.' : ''}</p>
        <h3>Heavy rain</h3><p${depth >= M.TOUCH ? ' class="bad"' : ''}>${!pit ? 'No building here touches a hollow.' : depth >= M.TOUCH ? `Up to ${num(depth, 1)} m of water at the wall in a ${r.years}-year storm with drains ${r.drains}% working.` : `A building here touches a hollow, but it stays under ${num(M.TOUCH * 100)} cm in a ${r.years}-year storm with drains ${r.drains}% working.`}</p>
        <h3>Storm pipe</h3><p>${l.pipe < 0 ? 'No storm pipe with an estimate within 60 m.' : esc(`The nearest pipe is ${pipeText(data.pipes[l.pipe], result.load[l.pipe])}`)}</p>
        <h3>Creeks</h3><p>${creek ? `Water would reach a building here if ${esc(creek.creek)} rose about ${num(Math.max(0.1, creek.hand), 1)} m.` : 'Buildings here are more than 3 m above the nearest creek or lake.'}</p>
        <h3>Fraser River</h3><p>${low ? `The lowest wall is at ${num(low.ground, 1)} m, so it relies on the dikes when the river is higher than that.` : 'Too high for the river levels in this tool.'}</p>`;
    } else if (picked.type === 'pipe') {
      const p = data.pipes[picked.key];
      html = `<h2>Storm pipe, ${esc(p.street)}</h2><p>${esc(pipeText(p, result.load[picked.key]))}</p><p>The estimate assumes the land above is built out as planned.</p>`;
    } else if (picked.type === 'street') {
      const s = street();
      html = `<h2>${esc(picked.key)}</h2><p>${s ? `${num(s.length)} m of storm pipe here would be over capacity in a ${settings.rain.years}-year storm. The worst would get ${times(s.worst)} what it can carry.` : 'No storm pipe here is over capacity in this storm.'}</p>`;
    } else {
      const p = place(), h = settings.source === 'rain' ? data.hollows[picked.key] : null;
      const list = p ? [...new Set(p.buildings.map((i) => data.buildings[i].address).filter(Boolean))] : [];
      html = `<h2>${esc(h ? h.place : picked.key)}</h2><p>${p ? `<span class="bad">${plural(p.buildings.length, 'building')} reached</span>, up to ${num(p.deepest, 1)} m deep at a wall.` : 'No building is reached with these settings.'}</p>`;
      if (h) {
        const water = result.water[picked.key];
        html += `<p>The hollow is ${num(h.area)} m² and up to ${num(h.depth, 1)} m deep. Rain runs in from ${num(h.catchment / 10000, 1)} hectares${h.down >= 0 ? ', and overflow continues to another hollow' : ''}. In this storm it fills to ${num(water, 1)} m.</p>
          <p>${h.rate ? `Drains nearby can take about ${num(h.rate)} mm of runoff an hour when clear.` : 'There is no storm pipe or ditch within 60 m on record.'}</p>`;
      }
      if (list.length) html += `<h3>Addresses</h3><p>${list.slice(0, 12).map(esc).join('<br>')}${list.length > 12 ? `<br>and ${num(list.length - 12)} more in the CSV` : ''}</p>`;
    }
    $('detail').innerHTML = `<button id="close" aria-label="Close">×</button>${html}`;
    $('detail').hidden = false;
    $('close').addEventListener('click', () => pick(null));
    if (!map) return;
    if (picked.type === 'lot' && !marker) marker = new maplibregl.Marker({ color: '#d92b1c' }).setLngLat([data.lots[picked.key].lng, data.lots[picked.key].lat]).addTo(map);
    mark(picked.type === 'pipe' ? [picked.key] : picked.type === 'street' ? street()?.pipes || [] : []);
  }
  function mark(ids) {
    if (!ready) return;
    map.getSource('picked').setData({ type: 'FeatureCollection', features: ids.map((i) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: data.pipes[i].line } })) });
  }

  // ---------- address search ----------
  let hits = [], note = '', active = -1, streets = [];
  function drawHits() {
    $('matches').hidden = !hits.length && !note;
    $('search').setAttribute('aria-expanded', !$('matches').hidden);
    $('matches').innerHTML = (note ? `<li class="tip" role="presentation">${esc(note)}</li>` : '') + hits.map((h, i) => `<li role="option" id="hit-${i}" data-i="${i}" aria-selected="${i === active}">${esc(h.label)}</li>`).join('');
    if (active >= 0) $('search').setAttribute('aria-activedescendant', `hit-${active}`); else $('search').removeAttribute('aria-activedescendant');
  }
  const closeHits = () => { hits = []; note = ''; active = -1; drawHits(); };
  function look() {
    ({ hits, note } = data ? find(streets, $('search').value) : { hits: [], note: $('search').value ? 'Addresses are still loading.' : '' });
    active = hits.length ? 0 : -1;
    drawHits();
  }
  function choose(h) {
    $('search').value = h.label;
    $('search').blur(); // closes the phone keyboard so the map can be seen
    closeHits();
    if (h.lot >= 0) { pick({ type: 'lot', key: h.lot, asked: h.label }, true); return; }
    pick(null);
    $('detail').innerHTML = `<button id="close" aria-label="Close">×</button><h2>${esc(h.label)}</h2><p>The city's lot data has no ground lot for this address, so there is no address report. The map still shows the building it is in.</p>`;
    $('detail').hidden = false;
    $('close').addEventListener('click', () => pick(null));
    if (map) { marker = new maplibregl.Marker({ color: '#d92b1c' }).setLngLat(h.at).addTo(map); map.jumpTo({ center: h.at, zoom: 16.5 }); }
    if (innerWidth <= 860) $('stage').scrollIntoView({ block: 'start' });
  }
  $('search').addEventListener('input', look);
  $('search').addEventListener('focus', () => { if ($('search').value) { $('search').select(); look(); } });
  $('search').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeHits();
    if (e.key === 'Enter' && !hits.length) look();
    if (!hits.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); active = (active + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length; drawHits(); }
    if (e.key === 'Enter') { e.preventDefault(); choose(hits[active]); }
  });
  $('search').addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== $('search')) closeHits(); }, 150));
  $('matches').addEventListener('pointerdown', (e) => { const li = e.target.closest('[data-i]'); e.preventDefault(); if (li) choose(hits[+li.dataset.i]); });

  // ---------- map ----------
  const dark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
  const inks = () => (dark()
    ? { bg: '#0b141b', land: '#1a2831', park: '#1d3330', lake: '#0f4a7a', street: '#2f414d', edge: '#6d8494', creek: '#3f8fcf', dry: '#40545f', wet: '#ff6a55', halo: '#0b141b', peat: '#b98a4a', water: ['#2f78b8', '#4aa8ee', '#a8dcff'], ramp: ['#3b74b0', '#8d8a86', '#ff4b3b'], pick: '#ffffff' }
    : { bg: '#e6edf1', land: '#fbfbf8', park: '#e2eedd', lake: '#a9d3f2', street: '#d5dadb', edge: '#6b7f8c', creek: '#5aa5dc', dry: '#c3cbcf', wet: '#d92b1c', halo: '#ffffff', peat: '#9a6b2c', water: ['#8cc8f5', '#2b8fe0', '#00418a'], ramp: ['#7fb3e6', '#cbbfb6', '#b30019'], pick: '#0c1c28' });
  const fc = (features) => ({ type: 'FeatureCollection', features });
  const shape = (type, coordinates, id, properties = {}) => ({ type: 'Feature', id, properties, geometry: { type, coordinates } });
  let sources;
  function style() {
    const c = inks();
    const v = ['coalesce', ['feature-state', 'v'], 0];
    const width = (a, b, d) => ['interpolate', ['linear'], ['zoom'], 11, a, 14, b, 18, d];
    const show = (id) => ({ visibility: $(id).checked ? 'visible' : 'none' });
    const depth = ['interpolate', ['linear'], v, 0.05, c.water[0], 0.8, c.water[1], 2, c.water[2]];
    return {
      version: 8, sources,
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': c.bg } },
        { id: 'land', type: 'fill', source: 'city', paint: { 'fill-color': c.land } },
        { id: 'parks', type: 'fill', source: 'parks', paint: { 'fill-color': c.park } },
        { id: 'relief', type: 'raster', source: 'relief', paint: { 'raster-opacity': dark() ? 0.9 : 0.55 } },
        { id: 'peat', type: 'fill', source: 'peat', layout: show('show-peat'), paint: { 'fill-color': c.peat, 'fill-opacity': 0.35 } },
        { id: 'streets', type: 'line', source: 'streets', layout: { 'line-cap': 'round' }, paint: { 'line-color': c.street, 'line-width': width(0.4, 2, 14) } },
        { id: 'lakes', type: 'fill', source: 'lakes', paint: { 'fill-color': c.lake } },
        { id: 'creeks', type: 'line', source: 'creeks', layout: show('show-creeks'), paint: { 'line-color': c.creek, 'line-width': width(0.7, 1.5, 4) } },
        { id: 'edge', type: 'line', source: 'city', paint: { 'line-color': c.edge, 'line-width': 1.4 } },
        { id: 'spread', type: 'fill', source: 'spread', paint: { 'fill-color': c.water[1], 'fill-opacity': 0.55 } },
        { id: 'hollows', type: 'fill', source: 'hollows', layout: { visibility: settings.source === 'rain' ? 'visible' : 'none' }, paint: { 'fill-color': depth, 'fill-opacity': ['case', ['<', v, 0.05], 0, 0.85] } },
        { id: 'hollow-edge', type: 'line', source: 'hollows', layout: { visibility: settings.source === 'rain' ? 'visible' : 'none' }, paint: { 'line-color': depth, 'line-opacity': ['case', ['<', v, 0.05], 0, 1], 'line-width': width(1.6, 1.2, 1) } },
        { id: 'buildings', type: 'fill', source: 'buildings', paint: { 'fill-color': ['case', ['<', v, M.TOUCH], c.dry, c.wet] } },
        { id: 'building-edge', type: 'line', source: 'buildings', paint: { 'line-color': ['case', ['<', v, M.TOUCH], c.dry, c.wet], 'line-width': width(1.6, 1, 0.5), 'line-opacity': ['case', ['<', v, M.TOUCH], 0, 1] } },
        { id: 'picked', type: 'line', source: 'picked', layout: { 'line-cap': 'round' }, paint: { 'line-color': c.pick, 'line-width': width(4, 8, 14) } },
        { id: 'pipes', type: 'line', source: 'pipes', layout: { 'line-cap': 'round', ...show('show-pipes') }, paint: { 'line-color': ['interpolate', ['linear'], v, 0, c.ramp[0], 1, c.ramp[1], 2, c.ramp[2]], 'line-width': width(['interpolate', ['linear'], v, 0.8, 0.6, 2, 1.8], ['interpolate', ['linear'], v, 0.8, 1.5, 2, 4], ['interpolate', ['linear'], v, 0.8, 4, 2, 9]) } },
        { id: 'stations', type: 'circle', source: 'stations', paint: { 'circle-color': c.pick, 'circle-radius': 3.5, 'circle-stroke-color': c.halo, 'circle-stroke-width': 2 } },
      ],
    };
  }
  const extents = {};
  async function drawSpread() {
    const { source, creek, river } = settings;
    if (source === 'rain') { map.getSource('spread').setData(fc([])); return; }
    try {
      const rows = await (extents[source] ||= getJson(`data/${source === 'creek' ? 'creeks' : 'river'}.json`));
      if (settings.source !== source || !ready) return;
      const row = rows.find((r) => r[0] === (source === 'creek' ? settings.creek.rise : settings.river.level));
      map.getSource('spread').setData(shape('MultiPolygon', source === 'river' && !settings.river.dikes ? row[2] : row[1]));
    } catch { delete extents[source]; $('list-note').textContent = 'The water outline did not load. Move the slider to try again. The building list is still right.'; }
  }
  function paint() {
    if (!ready || !result) return;
    const rain = settings.source === 'rain';
    for (const l of ['hollows', 'hollow-edge']) map.setLayoutProperty(l, 'visibility', rain ? 'visible' : 'none');
    if (rain) result.water.forEach((v, id) => map.setFeatureState({ source: 'hollows', id }, { v }));
    result.depths.forEach((v, id) => map.setFeatureState({ source: 'buildings', id }, { v }));
    result.load.forEach((v, id) => map.setFeatureState({ source: 'pipes', id }, { v }));
    drawSpread();
  }
  function showLayers() {
    if (!ready) return;
    for (const [id, layer] of [['show-pipes', 'pipes'], ['show-creeks', 'creeks'], ['show-peat', 'peat']]) map.setLayoutProperty(layer, 'visibility', $(id).checked ? 'visible' : 'none');
    drawLegend();
  }
  for (const id of ['show-pipes', 'show-creeks', 'show-peat']) $(id).addEventListener('change', showLayers);
  function drawLegend() {
    const c = inks();
    $('legend').innerHTML = (settings.source === 'rain'
      ? `Water depth in hollows<div class="ramp" style="background:linear-gradient(90deg,${c.water})"></div><div class="ends"><span>Shallow</span><span>2 m or more</span></div>`
      : `<div class="swatch"><i style="background:${c.water[1]};opacity:.6"></i>Ground below the water level</div>`)
      + `<div class="swatch"><i style="background:${c.wet}"></i>Building with water at the wall</div>`
      + ($('show-pipes').checked ? `Storm pipe load in this storm<div class="ramp" style="background:linear-gradient(90deg,${c.ramp})"></div><div class="ends"><span>Empty</span><span>Full</span><span>Double</span></div>` : '');
  }
  function restyle() {
    drawLegend();
    if (!map) return;
    ready = false;
    map.setStyle(style(), { diff: false });
    map.once('style.load', () => { ready = true; paint(); if (picked) showDetail(); });
  }
  new MutationObserver(restyle).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', restyle);

  function drawMap() {
    const geo = (d) => ({ type: 'geojson', data: d });
    const rings = (list) => geo(fc(list.map((r) => shape('Polygon', [r]))));
    const lines = (list) => geo(shape('MultiLineString', list));
    sources = {
      city: rings(context.city), parks: rings(context.parks), lakes: rings([...context.lakes, ...context.river]), peat: rings(context.peat),
      streets: lines(context.streets), creeks: lines([...context.creeks, ...context.ditches]),
      relief: { type: 'image', url: new URL('data/relief.png', document.baseURI).href, coordinates: context.relief },
      stations: geo(fc(context.stations.map(([, lng, lat]) => shape('Point', [lng, lat])))),
      hollows: geo(fc(data.hollows.map((h) => shape('MultiPolygon', h.rings, h.id)))),
      buildings: geo(fc(data.buildings.map((b) => shape('Polygon', [b.ring], b.id)))),
      pipes: geo(fc(data.pipes.map((p) => shape('LineString', p.line, p.id)))),
      spread: geo(fc([])), picked: geo(fc([])),
    };
    const bounds = new maplibregl.LngLatBounds();
    context.city.flat().forEach((p) => bounds.extend(p));
    map = new maplibregl.Map({ container: 'map', style: style(), bounds, fitBoundsOptions: { padding: innerWidth > 1100 ? { top: 16, bottom: 30, right: 16, left: 180 } : 16 }, minZoom: 10, maxZoom: 19, dragRotate: false, pitchWithRotate: false, attributionControl: { compact: false, customAttribution: 'City of Burnaby, Natural Resources Canada' } });
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    for (const [name, at] of [['Burnaby Lake', [-122.945, 49.2435]], ['Deer Lake', [-122.972, 49.2365]], ['Big Bend', [-122.99, 49.196]], ['Still Creek', [-122.992, 49.2605]], ['Metrotown', [-123.0, 49.2275]], ['Brentwood', [-123.0, 49.2705]], ['Edmonds', [-122.956, 49.213]], ['Burnaby Mountain', [-122.915, 49.283]], ['Capitol Hill', [-122.985, 49.287]]]) {
      new maplibregl.Marker({ element: Object.assign(document.createElement('div'), { className: 'place', textContent: name }) }).setLngLat(at).addTo(map);
    }
    const labels = () => { const show = map.getZoom() < 14.5; for (const el of document.querySelectorAll('.place')) el.hidden = !show; };
    map.on('zoom', labels);
    map.once('style.load', () => { ready = true; paint(); if (picked) pick(picked, true); });
    map.once('idle', () => { $('loading').hidden = true; document.body.dataset.ready = '1'; });
    const near = (p, layers, r) => map.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers: layers.filter((l) => map.getLayoutProperty(l, 'visibility') !== 'none') });
    const target = (point) => {
      const pipe = near(point, ['pipes'], 4)[0];
      if (pipe) return { type: 'pipe', key: pipe.id };
      const house = near(point, ['buildings'], 2)[0];
      const b = house && data.buildings[house.id];
      if (b && result.depths[b.id] >= M.TOUCH) {
        const l = data.lots.find((x) => x.buildings.includes(b.id));
        if (l) return { type: 'lot', key: l.id };
      }
      const h = near(point, ['hollows'], 2).find((x) => result.water[x.id] > 0.05);
      return h ? { type: 'place', key: h.id } : null;
    };
    map.on('click', (e) => ready && result && pick(target(e.point)));
    map.on('mousemove', (e) => { if (ready && result) map.getCanvas().style.cursor = target(e.point) ? 'pointer' : ''; });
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
    const files = ['hollows', 'buildings', 'pipes', 'lots', 'context', 'meta', 'addresses'];
    let done = 0;
    try {
      const [hollows, buildings, pipes, lots, ctx, about, book] = await Promise.all(files.map(async (f) => {
        const j = await getJson(`data/${f}.json`);
        $('loading').textContent = `Loading the ground model, ${++done} of ${files.length}`;
        return j;
      }));
      data = { hollows: M.parseHollows(hollows), buildings: M.parseBuildings(buildings), pipes: M.parsePipes(pipes), lots: M.parseLots(lots) };
      streets = book;
      context = ctx;
      meta = about;
      $('m-hollows').textContent = num(meta.hollows);
      $('m-pipes').textContent = `${num(meta.pipeKm)} km of ${num(meta.allPipeKm)} km`;
      $('m-built').textContent = `Data prepared on ${meta.built}.`;
      update();
    } catch (e) {
      console.error(e);
      $('loading').textContent = 'The data did not load. Reload the page to try again.';
      return;
    }
    try { drawMap(); } catch (e) {
      console.error(e);
      $('loading').textContent = 'This browser cannot draw the map. The list still works.';
    }
  })();
}

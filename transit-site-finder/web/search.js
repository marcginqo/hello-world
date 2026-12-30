// Address search. `streets` is [name, [[number, lot or -1, lng, lat], ...]], numbers in order. Pure functions.
const SHORT = { hwy: 'highway', hy: 'highway', dr: 'drive', rd: 'road', wy: 'way', ct: 'court', crt: 'court', crct: 'court', blvd: 'boulevard', bv: 'boulevard', bvd: 'boulevard', ln: 'lane', pky: 'parkway', pkwy: 'parkway', cl: 'close', py: 'parkway', pk: 'park', gt: 'gate', ms: 'mews', xg: 'crossing', crk: 'creek', gr: 'green', north: 'n', n: 'n' };
const words = (s) => s.toLowerCase().split(' ');

export function parse(text) {
  const t = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f']/g, '').replace(/\b[a-z]\d[a-z] ?\d[a-z]\d\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim()
    .replace(/^(unit|apt|apartment|suite|no) /, '').split(' ').filter(Boolean);
  while (t.length > 2 && ['canada', 'bc', 'burnaby', 'british', 'columbia'].includes(t.at(-1))) t.pop();
  if (t.length > 1 && /^(ph)?\d*[a-z]?$/.test(t[0]) && /^\d+$/.test(t[1])) t.shift(); // unit number first
  const number = /^\d+[a-z]?$/.test(t[0] || '') ? parseInt(t.shift(), 10) : null;
  return { number, street: t };
}
// 0 no match, 1 matches from a later word, 2 matches from the first word, 3 the same name
function score(name, query) {
  const w = words(name);
  for (let s = 0; s + query.length <= w.length; s++) {
    if (query.every((q, i) => w[s + i].startsWith(q) || w[s + i] === SHORT[q])) return s ? 1 : query.length === w.length && query[0] === w[0] ? 3 : 2;
  }
  return 0;
}
function apart(a, b) { // letters to change to turn one word into the other
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1])); row = next; }
  return row[b.length];
}
export function find(streets, text, most = 7) {
  const { number, street } = parse(text);
  if (number == null && (street[0] || '').length < 2) return { hits: [], note: '' };
  let named = street.length ? streets.map((s) => [score(s[0], street), s]).filter(([n]) => n) : streets.map((s) => [2, s]), note = '';
  if (!named.length && street[0].length > 4) {
    const near = streets.map((s) => [apart(street[0], words(s[0])[0]), s]).filter(([n]) => n <= 2), best = Math.min(...near.map(([n]) => n));
    named = near.filter(([n]) => n === best).map(([, s]) => [1, s]);
    if (named.length) note = 'No exact match. Similar street names:';
  }
  if (!named.length) return { hits: [], note: 'No Burnaby address matches. Try a number and street, like 4800 Kingsway.' };
  const all = named.flatMap(([n, [name, rows]]) => rows.map((row) => ({ n, name, row })));
  const rank = ({ row: [k] }) => (number == null ? 0 : k === number ? 0 : String(k).startsWith(number) ? 1 : 2);
  let found = all.filter((h) => rank(h) < 2).sort((a, b) => rank(a) - rank(b) || b.n - a.n || a.name.localeCompare(b.name) || a.row[0] - b.row[0]);
  if (!found.length) {
    if (!street.length) return { hits: [], note: 'Add the street name.' };
    note = `No number ${number} there. Closest addresses:`;
    found = all.sort((a, b) => Math.abs(a.row[0] - number) - Math.abs(b.row[0] - number) || b.n - a.n);
  }
  return { hits: found.slice(0, most).map(({ name, row }) => ({ label: `${row[0]} ${name}`, lot: row[1], at: [row[2], row[3]] })), note };
}
// '7020 Kingsway' is not '7010 Kingsway', but '6450 Telford Avenue' is '6450 Telford Av'
export const sameAddress = (a, b) => {
  const [x, y] = [a, b].map((s) => words((s || '').trim()));
  return x.length === y.length && x.every((w, i) => w === y[i] || w.startsWith(y[i]) || w === SHORT[y[i]]);
};

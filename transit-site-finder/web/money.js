// A rough cost and value estimate for one site, in 2026 dollars. Pure functions: no DOM, no map.
export const FT = 10.7639; // square feet in a square metre
export const PRICES = { price: 1150, build: 100, stalls: 0.5, soft: 30, profit: 13, extra: 20 };
// Middle of the Vancouver range per square foot, Altus 2026 Canadian Cost Guide
export const BUILD = [[6, 307.5], [12, 365], [39, 387.5], [60, 407.5]];
export const STALL = 375 * 247.5; // square feet of garage per stall x middle of the underground parking range
// Per apartment from January 1, 2027: Burnaby growth and amenity charges, regional water, sewer (Fraser area) and parks, TransLink, schools
export const CHARGES = 25360 + 13481 + 9630 + 8040 + 763 + 1811 + 600;
export const BELOW = 0.4; // what a below-market rental home is worth next to one sold at full price
const SOLD = 0.85;
const EAST = new Set([8, 9, 10, 11, 12, 13, 14]); // stations in the northeast and southeast quadrants, by number in context.json

export const belowShare = (storeys, station) => (storeys < 12 ? 0 : EAST.has(station) ? 0.05 : 0.1);

// `r` is what count() returns, `about` is what describe() returns
export function money(r, about, p = PRICES) {
  const gross = (r.floor - r.shops) * FT, sold = gross * SOLD, share = belowShare(r.storeys, about.station);
  const full = sold * (1 - share + share * BELOW); // floor area counted at full price
  const build = (gross * BUILD.find(([top]) => r.top <= top)[1] * p.build) / 100;
  const parking = r.homes * p.stalls * STALL;
  const soft = ((build + parking) * p.soft) / 100;
  const charges = r.homes * CHARGES;
  const sales = full * p.price, profit = (sales * p.profit) / 100;
  const cost = build + parking + soft + charges;
  const land = about.value == null ? null : about.value * (1 + p.extra / 100);
  return {
    sales, build: build + parking, soft, charges, profit, land, share,
    left: land == null ? null : sales - profit - cost - land,
    even: land == null || !full ? null : (cost + land) / (1 - p.profit / 100) / full, // sale price per square foot that covers everything
  };
}

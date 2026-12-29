import path from 'node:path';

const num = (value: string | undefined, fallback: number, min: number) => {
  const n = Number(value);
  return value && Number.isFinite(n) ? Math.max(min, n) : fallback;
};

export const config = {
  port: num(process.env.PORT, 8787, 1),
  cacheDir: path.resolve('data/cache'),
  translink: {
    apiKey: process.env.TRANSLINK_API_KEY?.trim() ?? '',
    positionsUrl: 'https://gtfsapi.translink.ca/v3/gtfsposition',
    staticUrl: 'https://gtfs-static.translink.ca/gtfs/google_transit.zip',
    pollSeconds: num(process.env.TRANSLINK_POLL_SECONDS, 100, 15),
    alertsUrl: 'https://gtfsapi.translink.ca/v3/gtfsalerts',
    /** 96 a day, from the same allowance as the positions. */
    alertsSeconds: 900,
    /** The key allows 1,000 a day; stop short of it. */
    dailyLimit: 980,
  },
  bctransit: {
    alertsUrl: 'https://bct.tmix.se/gtfs-realtime/alerts.pb?operatorIds=13',
    alertsSeconds: 300,
    positionsUrl: 'https://bct.tmix.se/gtfs-realtime/vehicleupdates.pb?operatorIds=13',
    staticUrl: 'https://bct.tmix.se/Tmix.Cap.TdExport.WebApi/gtfs/?operatorIds=13',
    pollSeconds: 20,
  },
};

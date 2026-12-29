import { config } from './config.ts';
import { StaticFeed } from './staticFeed.ts';

export const translinkStatic = new StaticFeed('translink', config.translink.staticUrl);
export const bctransitStatic = new StaticFeed('bctransit', config.bctransit.staticUrl);

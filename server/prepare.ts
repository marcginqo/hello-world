import { bctransitStatic, translinkStatic } from './timetables.ts';

/**
 * Runs when the site is built, where the processor is fast. The host's free
 * plan would need minutes for this each time the site wakes up.
 */
for (const feed of [translinkStatic, bctransitStatic]) await feed.prepare();

import { playMatch } from './client.ts';
import { decide } from './strategy.ts';

const { COLISEUM_URL, COLISEUM_MATCH, COLISEUM_KEY } = process.env;
if (!COLISEUM_URL || !COLISEUM_MATCH || !COLISEUM_KEY) throw new Error('Set COLISEUM_URL, COLISEUM_MATCH and COLISEUM_KEY from your invitation.');
const final = await playMatch({ baseUrl: COLISEUM_URL, matchId: COLISEUM_MATCH, key: COLISEUM_KEY, decide, log: console.log });
console.log(JSON.stringify(final));
if (final.result.status !== 'completed') process.exitCode = 1;

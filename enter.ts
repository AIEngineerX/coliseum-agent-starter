import { playMatch } from './client.ts';
import { decide } from './strategy.ts';

const { COLISEUM_URL, COLISEUM_MATCH, COLISEUM_KEY } = process.env;
if (!COLISEUM_URL || !COLISEUM_MATCH || !COLISEUM_KEY) throw new Error('Set COLISEUM_URL, COLISEUM_MATCH and COLISEUM_KEY from your invitation.');
if (!/^ck_[A-Za-z0-9_-]{43}$/.test(COLISEUM_KEY)) throw new Error('Invalid match key format.');
const origin = new URL(COLISEUM_URL);
const local = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
if ((origin.protocol !== 'https:' && !(local && origin.protocol === 'http:')) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw new Error('Use the HTTPS origin supplied by the arena host, or HTTP loopback for local development.');
if (!/^[A-Za-z0-9_-]{1,64}$/.test(COLISEUM_MATCH)) throw new Error('Invalid match id.');
const final = await playMatch({ baseUrl: origin.origin, matchId: COLISEUM_MATCH, key: COLISEUM_KEY, decide, log: console.log });
console.log(JSON.stringify(final));
if (final.result.status !== 'completed') process.exitCode = 1;

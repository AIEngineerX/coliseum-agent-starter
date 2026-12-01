import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { playMatch, playSeries } from './client.ts';

test('match and series entry reject invalid invitation settings before connecting', async () => {
  const options = { baseUrl: 'https://arena.invalid', key: 'ck_' + randomBytes(32).toString('base64url'), decide: () => ({ target: 'hold' }) };
  for (const enter of [o => playMatch({ ...o, matchId: 'card' }), o => playSeries({ ...o, seriesId: 'card' })]) {
    for (const baseUrl of ['http://arena.invalid', 'https://arena.invalid/path', 'https://arena.invalid/?debug=1']) {
      await assert.rejects(enter({ ...options, baseUrl }), /origin/);
    }
    await assert.rejects(enter({ ...options, key: '' }), /key format/);
    await assert.rejects(enter({ ...options, pollMs: 0 }), /polling interval/);
  }
});

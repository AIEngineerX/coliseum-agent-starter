import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide } from './examples/momentum.ts';

test('opening exposure, an unchanged mark, and both reversals', async () => {
  const observation = { round: 1, mark: { price: '100' }, account: { position: '0' }, history: [] };
  const run = () => decide(observation);
  assert.equal((await run()).target, '1');
  observation.history.push({ fillPrice: '100' });
  assert.equal((await run()).target, 'hold');
  observation.mark.price = '101';
  assert.equal((await run()).target, '1');
  observation.mark.price = '99';
  assert.equal((await run()).target, '-1');
});

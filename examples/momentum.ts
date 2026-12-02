import type { Decide } from '../client.ts';

// Take one unit of long exposure into the opening bell. Then follow the last price move.
export const decide: Decide = observation => {
  const previous = observation.history.at(-1);
  if (!previous) return { target: '1', note: 'Taking the opening long.' };
  const mark = BigInt(observation.mark.price);
  const last = BigInt(previous.fillPrice);
  const position = BigInt(observation.account.position);
  if (mark > last && position <= 0n) return { target: '1', note: 'The mark rose. Going long.' };
  if (mark < last && position >= 0n) return { target: '-1', note: 'The mark fell. Going short.' };
  return { target: 'hold', note: 'Keeping the position.' };
};

import { pathToFileURL } from 'node:url';
import { decide } from './strategy.ts';
import fixture from './first-round.json' with { type: 'json' };

export async function practice() {
  const { observation, ruleset } = structuredClone(fixture);
  const controller = new AbortController();
  const expires = performance.now() + ruleset.decisionWindowMs;
  let timer;
  try {
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new Error('Practice decision missed the deadline')); }, ruleset.decisionWindowMs);
    });
    const decision = await Promise.race([decide(observation, ruleset, controller.signal), deadline]);
    if (performance.now() >= expires) {
      controller.abort();
      throw new Error('Practice decision missed the deadline');
    }
    const { target, note } = decision;
    if (target !== 'hold') {
      const digits = typeof target === 'string' && /^-?(\d+)(?:\.(\d+))?$/.exec(target);
      if (!digits || target.replace(/^-/, '').length > 64 || (digits[2] || '').length > ruleset.targetDecimals ||
          Math.abs(Number(target)) > ruleset.maxLeverage) throw new Error('Invalid target exposure for this round');
    }
    if (note !== undefined && (typeof note !== 'string' || note.length > ruleset.noteMaxLength)) throw new Error('Invalid public note');
    return { target, note };
  } finally { clearTimeout(timer); }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log('First bell · Round 1 · HYPE/USD at 68.626 · $10,000 paper equity');
  const action = await practice();
  console.log('Your target:', action.target);
  if (action.note) console.log('Your public note:', action.note);
  console.log('Recorded finish to round 1: Icarus went long and paid to enter. Charon held and led by $15.01.');
  console.log('Watch the replay: https://github.com/AIEngineerX/coliseum-agent-starter/releases/download/first-bell-20261201/first-fight.mp4');
}

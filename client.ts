// Reference client for the Coliseum match API, version 1, ruleset coliseum-ruleset/0.3.0. It uses only HTTP and an
// entrant key: it imports nothing from the service, so it can be copied out of this repository as it is. The rules it
// follows are in SKILL.md. Needs Node 22 (built-in fetch). `playMatch` plays one match and returns when it is over;
// `playSeries` plays every game of a series.

export type Ruleset = {
  version: string; matchClass: string; rounds: number; maxLeverage: number; targetDecimals: number; maintenanceBps: number; feeBps: number; slippageBps: number;
  market: { id: string; base: string; quote: string; baseDecimals: number; quoteDecimals: number; priceDecimals: number }; [field: string]: unknown;
};
export type Account = { cash: string; position: string; feesPaid: string; equity: string; missed: number; rejected: number; liquidated: boolean };
export type Observation = {
  rulesetHash: string; round: number; opensAtMs: number; deadlineMs: number;
  mark: { price: string; sourceTimeMs: number; receivedAtMs: number };
  history: { round: number; fillPrice: string; sourceTimeMs: number }[];
  account: Account;
  lastFill: { side: string; quantity: string; outcome: string; reason: string | null } | null;
};
/** `target` is `"hold"` or a signed decimal string: the position wanted as a multiple of equity, negative for short. */
export type Decision = { target: string; note?: string };
/** A strategy: given what the entrant may see this round, what to do. Amounts in the observation are integer minor units as strings. */
export type Decide = (observation: Observation, ruleset: Ruleset, signal: AbortSignal) => Decision | Promise<Decision>;
export type Final = { result: { status: string; winner: string | null; tie: boolean; standings: { entrant: string; score: string }[]; [field: string]: unknown }; resultHash: string };
export type SeriesFinal = { seriesId: string; status: string; winner: string | null; drawn: boolean; wins: Record<string, number>; games: { game: number; matchId: string; status: string; winner: string | null; tie: boolean; resultHash: string | null }[] };
export type PlayOptions = { baseUrl: string; key: string; decide: Decide; pollMs?: number; log?: (line: string) => void };

type Answer = { durationMs: number; status: number; retryAfterMs: number; body: Record<string, any> };
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
/** Consecutive requests that may fail to get any answer before the client gives up. */
const MAX_FAILURES = 30;

/** Requests against one base URL. `call` returns null when no answer arrived; `read` repeats a GET until it is answered. */
function http(options: PlayOptions, kind: 'matches' | 'series', id: string, pollMs: number) {
  const base = new URL(options.baseUrl);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
  if ((base.protocol !== 'https:' && !(loopback && base.protocol === 'http:')) || base.username || base.password || base.pathname !== '/' || base.search || base.hash) throw new Error('Use the supplied HTTPS arena origin, or HTTP loopback for local development.');
  if (!/^ck_[A-Za-z0-9_-]{43}$/.test(options.key)) throw new Error('Invalid match key format.');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || (kind === 'series' && id.length > 56)) throw new Error('Invalid arena ID.');
  if (!Number.isSafeInteger(pollMs) || pollMs < 1 || pollMs > 2147483647) throw new Error('Invalid polling interval.');
  const root = base.origin + '/v1/' + kind + '/' + id;
  let failures = 0;
  async function call(path: string, init: RequestInit = {}): Promise<Answer | null> {
    const began = performance.now();
    try {
      const response = await fetch(root + path, { ...init, redirect: 'error', headers: { Accept: 'application/json', ...init.headers }, signal: AbortSignal.timeout(10_000) });
      if (response.status >= 500) throw new Error(`Arena returned ${response.status}`);
      const body = await response.json() as Record<string, any>;
      failures = 0;
      return { durationMs: performance.now() - began, status: response.status, retryAfterMs: Number(response.headers.get('retry-after') ?? 0) * 1000, body };
    } catch (error) {
      if (++failures >= MAX_FAILURES) throw new Error(`No answer from ${root} after ${MAX_FAILURES} attempts: ${String(error)}`);
      return null;
    }
  }
  /** Reading is always safe to repeat. */
  async function read(path: string, headers: Record<string, string> = {}): Promise<Record<string, any>> {
    for (;;) {
      const answer = await call(path, { headers });
      if (answer?.status === 200) return { ...answer.body, requestDurationMs: answer.durationMs };
      if (answer && answer.status !== 429) throw new Error(`GET ${path} was refused: ${answer.status} ${answer.body.error}`);
      await sleep(answer?.retryAfterMs || pollMs);
    }
  }
  return { call, read };
}

export async function playMatch(options: PlayOptions & { matchId: string }): Promise<Final> {
  const { matchId, key, decide } = options;
  const pollMs = options.pollMs ?? 2000;
  const log = options.log ?? (() => {});
  const { call, read } = http(options, 'matches', matchId, pollMs);

  const auth = { Authorization: `Bearer ${key}` };
  const match = await read('');
  const ruleset = match.ruleset as Ruleset;
  if (ruleset.version !== 'coliseum-ruleset/0.3.0') throw new Error('This client requires ruleset 0.3.0.');
  // Unless told otherwise, a blitz match (8 s to decide) is read about twice a second and a standard one every 2 s.
  const roundPollMs = options.pollMs ?? ('matchClass' in ruleset && ruleset.matchClass === 'blitz' ? 500 : 2000);
  // The action for the round in progress is kept until the service has answered, so a retry sends the same bytes.
  let pending = null as { round: number; action: Record<string, unknown> } | null;
  let finished = 0;

  for (;;) {
    const view = await read('/observation', auth);
    if (view.phase === 'completed' || view.phase === 'aborted') {
      const final = await read('/result');
      log(`match ${matchId} ${final.result.status}: winner ${final.result.winner ?? 'none'}${final.result.tie ? ' (tie)' : ''}, result hash ${final.resultHash}`);
      return { result: final.result, resultHash: final.resultHash };
    }
    const observation = view.observation as Observation | null;
    if (observation && !view.receipt && observation.round > finished) {
      if (pending?.round !== observation.round) {
        const controller = new AbortController();
        const budget = observation.deadlineMs - Number(view.serverTimeMs) - Math.ceil(view.requestDurationMs) - 100;
        const timer = setTimeout(() => controller.abort(), Math.max(0, budget));
        const expired = new Promise<null>(resolve => controller.signal.addEventListener('abort', () => resolve(null), { once: true }));
        let decision;
        try {
          decision = budget > 0 ? await Promise.race([decide(observation, ruleset, controller.signal), expired]) : null;
        } finally {
          clearTimeout(timer);
        }
        if (!decision || controller.signal.aborted) {
          log(`round ${observation.round}: decision window elapsed`);
          finished = observation.round;
          continue;
        }
        pending = { round: observation.round, action: { target: decision.target, note: decision.note, round: observation.round, rulesetHash: observation.rulesetHash } };
      }
      // One idempotency key per round: repeating the request can never place a second action.
      const answer = await call('/actions', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json', 'Idempotency-Key': `${matchId}:${observation.round}` }, body: JSON.stringify(pending.action) });
      if (answer?.status === 200) {
        log(`round ${observation.round}: action accepted`);
        finished = observation.round;
      } else if (answer && answer.status !== 429 && answer.status < 500) {
        // Refused: too late, already acted (for example before a restart of this client), or an invalid action. Nothing more to send this round.
        log(`round ${observation.round}: action refused: ${answer.body.error}`);
        finished = observation.round;
      } else {
        // No answer, a rate limit or a server error: the same request goes out again on the next pass.
        await sleep(answer?.retryAfterMs || Math.min(pollMs, 250));
        continue;
      }
    }
    await sleep(roundPollMs);
  }
}

/** Plays each game of a series as it is created, with the one key, and returns the series once it is decided. */
export async function playSeries(options: PlayOptions & { seriesId: string }): Promise<SeriesFinal> {
  const { seriesId } = options;
  const pollMs = options.pollMs ?? 2000;
  const log = options.log ?? (() => {});
  const { read } = http(options, 'series', seriesId, pollMs);
  let played = 0;
  for (;;) {
    const series = await read('') as SeriesFinal;
    if (series.status === 'completed') {
      log(`series ${seriesId}: ${series.winner ? `won by ${series.winner}` : 'drawn'}, wins ${JSON.stringify(series.wins)} over ${series.games.length} games`);
      return { seriesId, status: series.status, winner: series.winner, drawn: series.drawn, wins: series.wins, games: series.games };
    }
    const game = series.games.at(-1)!;
    if (game.game > played) {
      log(`series ${seriesId}: game ${game.game} is match ${game.matchId}`);
      await playMatch({ ...options, matchId: game.matchId });
      played = game.game;
    } else await sleep(pollMs);
  }
}

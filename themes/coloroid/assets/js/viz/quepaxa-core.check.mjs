// node themes/coloroid/assets/js/viz/quepaxa-core.check.mjs
// Random schedules: no two proposers may decide different values (safety),
// and with no message loss every live proposer decides (liveness).
import assert from 'node:assert/strict';
import { simulate } from './quepaxa-core.js';

function mulberry(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let runs = 0, fast = 0, undecided = 0;
for (let seed = 1; seed <= 20000; seed++) {
  const rng = mulberry(seed);
  const nRec = rng() < 0.5 ? 3 : 5;
  const nProp = 2 + Math.floor(rng() * 4);
  const lossy = rng() < 0.3;
  const hedge = rng() < 0.5 ? 0 : rng() * 200;
  const props = Array.from({ length: nProp }, (_, i) => ({
    name: `P${i}`, leader: i === 0, val: `v${i}`,
    start: i === 0 ? 0 : hedge * rng(),
    crashAt: lossy && rng() < 0.2 ? rng() * 300 : null,
  }));
  const lat = () => (lossy && rng() < 0.1 ? null : 5 + rng() ** 3 * 300);
  const res = simulate({ nRec, props, lat, rng, maxSteps: 2000 });
  const vals = new Set(res.decisions.map((d) => d.val));
  assert.ok(vals.size <= 1, `seed ${seed}: decided ${[...vals]}`);
  if (!lossy) {
    const live = res.props.filter((p) => p.crashAt == null);
    for (const p of live) assert.ok(p.decided, `seed ${seed}: ${p.name} never decided`);
  }
  if (!lossy && res.decisions.some((d) => d.how === 'fast')) fast++;
  if (res.decisions.length === 0) undecided++;
  runs++;
}
console.log(`ok: ${runs} runs, safety held; fast path in ${fast} lossless runs; ${undecided} lossy runs decided nothing`);

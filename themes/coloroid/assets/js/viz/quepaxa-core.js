/*
 * QuePaxa single-slot simulator. No DOM, so node can run the safety check
 * (quepaxa-core.check.mjs) against the same code the figures use.
 *
 * Model, following the Cloudflare post and the SOSP '23 paper:
 *   step s = 4 * round + phase. Recorders only move forward in steps.
 *   recorder keeps, for its current step S:
 *     F  first proposal recorded at S
 *     A  highest-priority proposal recorded at S
 *     M  highest-priority proposal of step S-1 (null if it skipped S-1)
 *   A request for an older step is not recorded; the reply carries the
 *   newer step and the proposer jumps to it, adopting that step's A.
 *
 * ponytail: one log slot, crash-stop only, priorities in [0,1) with the
 * leader at exactly 1 in round 0. That is the post's model; the paper's
 * crash-recovery extension is out of scope.
 */

export const PHASES = ['Propose', 'Spread', 'Check', 'Carry'];
export const stepName = (s) => `r${Math.floor(s / 4)}·p${s % 4}`;

export function gt(a, b) {
  if (!a) return false;
  if (!b) return true;
  return a.prio > b.prio || (a.prio === b.prio && a.tag > b.tag);
}
export const maxP = (xs) => xs.reduce((m, x) => (gt(x, m) ? x : m), null);

/**
 * props: [{ name, leader, start, val, crashAt }]
 * lat(kind, propIdx, recIdx, step, t) -> one-way delay in ms, or null = lost.
 * learn: if set, a proposer whose hedge fires more than `learn` ms after
 * someone decided has already heard the decision and stays quiet.
 * kind is 'req' (proposer -> recorder) or 'rep' (recorder -> proposer).
 */
export const RULES = { leaderOnlyFast: true, skipGuard: true, carry: true };

export function simulate({ nRec = 3, props, lat, rng = Math.random, maxTime = 60000, maxSteps = 400, rules = RULES, learn = null }) {
  const maj = Math.floor(nRec / 2) + 1;
  const recs = Array.from({ length: nRec }, () => ({ S: -1, F: null, A: null, M: null }));
  const ps = props.map((p, i) => ({ ...p, i, s: -1, v: null, replies: new Map(), decided: null, dead: false }));
  const log = [];
  const queue = [];
  let tagSeq = 0;
  let seq = 0;

  const push = (t, ev) => {
    ev.seq = seq++;
    let k = queue.length;
    queue.push(null);
    while (k > 0 && (queue[k - 1].t > t || (queue[k - 1].t === t && queue[k - 1].seq > ev.seq))) { queue[k] = queue[k - 1]; k--; }
    queue[k] = { t, ...ev };
  };
  const proposal = (p, val, prio, oi = p.i) => ({ val, prio, tag: ++tagSeq, owner: p.name, oi });

  function broadcast(p, t) {
    p.replies = new Map();
    log.push({ t, type: 'step', p: p.i, s: p.s, v: p.v });
    for (let r = 0; r < nRec; r++) {
      const d = lat('req', p.i, r, p.s, t);
      const id = log.length;
      log.push({ t, type: 'send', p: p.i, r, s: p.s, v: p.v, arrive: d == null ? null : t + d });
      if (d != null) push(t + d, { kind: 'req', p: p.i, r, s: p.s, v: p.v, sendId: id });
    }
  }

  function decide(p, t, how) {
    p.decided = { val: p.v.val, t, s: p.s, how };
    log.push({ t, type: 'decide', p: p.i, s: p.s, v: p.v, how });
  }

  function advance(p, t, nextV, nextS) {
    if (nextS >= maxSteps) { p.dead = true; return; }
    p.s = nextS;
    p.v = nextV;
    broadcast(p, t);
  }

  function onReplies(p, t) {
    const reps = [...p.replies.values()];
    const r = Math.floor(p.s / 4);
    const ph = p.s % 4;
    if (ph === 0) {
      if (r === 0 && (p.leader || !rules.leaderOnlyFast) && reps.every((x) => x.F && x.F.tag === p.v.tag)) return decide(p, t, 'fast');
      return advance(p, t, maxP(reps.map((x) => x.A)), p.s + 1);
    }
    if (ph === 1) return advance(p, t, p.v, p.s + 1);
    if (ph === 2) {
      const ms = reps.map((x) => x.M);
      if (ms.some(Boolean) && maxP(ms).tag === p.v.tag) return decide(p, t, 'slow');
      return advance(p, t, p.v, p.s + 1);
    }
    const carried = rules.carry ? maxP(reps.map((x) => x.M)) ?? maxP(reps.map((x) => x.A)) : p.v;
    return advance(p, t, proposal(p, carried.val, rng(), carried.oi), p.s + 1);
  }

  for (const p of ps) {
    if (p.start == null) continue;
    push(p.start, { kind: 'start', p: p.i });
    if (p.crashAt != null) push(p.crashAt, { kind: 'crash', p: p.i });
  }

  while (queue.length) {
    const ev = queue.shift();
    const t = ev.t;
    if (t > maxTime) break;
    if (ev.kind === 'crash') {
      ps[ev.p].dead = true;
      log.push({ t, type: 'crash', p: ev.p });
      continue;
    }
    if (ev.kind === 'start') {
      const p = ps[ev.p];
      if (p.dead) continue;
      if (learn != null && ps.some((q) => q.decided && q.decided.t + learn <= t)) {
        log.push({ t, type: 'skip', p: p.i });
        continue;
      }
      p.s = 0;
      p.v = proposal(p, p.val, p.leader ? 1 : rng());
      broadcast(p, t);
      continue;
    }
    if (ev.kind === 'req') {
      const rec = recs[ev.r];
      const before = { ...rec };
      if (ev.s > rec.S) {
        rec.M = ev.s === rec.S + 1 || !rules.skipGuard ? rec.A : null;
        rec.S = ev.s; rec.F = ev.v; rec.A = ev.v;
      } else if (ev.s === rec.S && gt(ev.v, rec.A)) rec.A = ev.v;
      const snap = { S: rec.S, F: rec.F, A: rec.A, M: rec.M };
      const stale = ev.s < before.S;
      log.push({ t, type: 'recv', p: ev.p, r: ev.r, s: ev.s, v: ev.v, rec: snap, stale, sendId: ev.sendId });
      const d = lat('rep', ev.p, ev.r, ev.s, t);
      const id = log.length;
      log.push({ t, type: 'reply', p: ev.p, r: ev.r, s: ev.s, rep: snap, arrive: d == null ? null : t + d });
      if (d != null) push(t + d, { kind: 'rep', p: ev.p, r: ev.r, s: ev.s, rep: snap, sendId: id });
      continue;
    }
    // reply
    const p = ps[ev.p];
    log.push({ t, type: 'got', p: ev.p, r: ev.r, s: ev.s, rep: ev.rep, sendId: ev.sendId, used: !(p.dead || p.decided || ev.s !== p.s) });
    if (p.dead || p.decided || ev.s !== p.s) continue;
    if (ev.rep.S > p.s) {
      log.push({ t, type: 'jump', p: p.i, from: p.s, to: ev.rep.S, v: ev.rep.A });
      advance(p, t, ev.rep.A, ev.rep.S);
      continue;
    }
    p.replies.set(ev.r, ev.rep);
    if (p.replies.size >= maj) onReplies(p, t);
  }

  return { log, recs, props: ps, maj, decisions: ps.filter((p) => p.decided).map((p) => ({ name: p.name, ...p.decided })) };
}

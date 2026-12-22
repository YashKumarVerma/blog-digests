/*
 * Figures for "Choosing QuePaxa". Every protocol figure runs the simulator
 * in quepaxa-core.js; the Paxos duel and Raft timeline are scripted.
 */
import { h, s, btn, range, chips, stepper, mulberry, register, clamp } from './lib.js';
import { simulate, stepName, PHASES, RULES } from './quepaxa-core.js';

const prio = (p) => (p >= 1 ? 'max' : String(Math.max(1, Math.round(p * 99))));
const chip = (v) => (v
  ? h('span', { class: `qp-chip qp-c${v.oi}` }, v.val, h('small', null, prio(v.prio)))
  : h('span', { class: 'qp-none' }, '–'));
const chipHTML = (v) => chip(v).outerHTML;
const pct = (x) => `${Math.round(x * 100)}%`;
const ms = (x) => `${Math.round(x)} ms`;

/* ------------------------------------------------------------ 1. duel */

function duel(fig, app) {
  const W = 640, H = 230, ax = 320, ays = [55, 115, 175];
  const steps = [
    { label: 'B prepare 1', from: 0, kind: 'prep', n: 1, ok: true, prom: [1, 1, 1],
      note: '<b>Blue</b> sends <code>Prepare(1)</code>. Every acceptor promises to ignore ballots below 1.' },
    { label: 'R prepare 2', from: 1, kind: 'prep', n: 2, ok: true, prom: [2, 2, 2],
      note: '<b>Red</b> sends <code>Prepare(2)</code> before Blue finishes. Acceptors now promise 2.' },
    { label: 'B accept 1', from: 0, kind: 'acc', n: 1, ok: false, prom: [2, 2, 2],
      note: 'Blue\'s <code>Accept(1, x)</code> lands. <span class="c-bad">Rejected</span>: the acceptors promised 2. Blue\'s round is wasted.' },
    { label: 'B prepare 3', from: 0, kind: 'prep', n: 3, ok: true, prom: [3, 3, 3],
      note: 'Blue retries with a higher ballot, <code>Prepare(3)</code>, which locks Red out.' },
    { label: 'R accept 2', from: 1, kind: 'acc', n: 2, ok: false, prom: [3, 3, 3],
      note: 'Red\'s <code>Accept(2, y)</code> is <span class="c-bad">rejected</span>. Red retries with 4, Blue with 5…' },
    { label: 'Forever', from: 1, kind: 'prep', n: 4, ok: true, prom: [4, 4, 4],
      note: 'Each proposer\'s Prepare lands between the other\'s two phases. No value is ever chosen. Nothing crashed; timing alone stalls it. <b>QuePaxa fixes this by making the loser adopt the winner\'s value instead of outbidding it.</b>' },
  ];
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Two Paxos proposers alternating ballots' });
  const note = h('div', { class: 'wv-note', 'aria-live': 'polite' });
  const px = [70, 570];
  function draw(i) {
    const st = steps[i];
    svg.replaceChildren();
    ['Blue', 'Red'].forEach((n, k) => {
      const g = s('g', { class: `qp-c${k}` });
      g.append(s('rect', { x: px[k] - 46, y: 95, width: 92, height: 40, class: 'box', style: 'stroke:var(--pc);fill:var(--pcl)' }),
        s('text', { x: px[k], y: 120, 'text-anchor': 'middle', class: 't-m t-b' }, `${n} prop.`));
      svg.append(g);
    });
    ays.forEach((y, k) => {
      svg.append(s('rect', { x: ax - 70, y: y - 22, width: 140, height: 44, class: 'box' }),
        s('text', { x: ax, y: y - 5, 'text-anchor': 'middle', class: 't-s t-b' }, `Acceptor ${k + 1}`),
        s('text', { x: ax, y: y + 12, 'text-anchor': 'middle', class: 't-s t-mute' }, `promised ≥ ${st.prom[k]}`));
      const x0 = st.from === 0 ? px[0] + 46 : px[1] - 46;
      const x1 = st.from === 0 ? ax - 70 : ax + 70;
      const g = s('g', { class: `qp-c${st.from}` });
      g.append(s('line', { x1: x0, y1: 115, x2: x1, y2: y, class: `qp-msg is-hot${st.ok ? '' : ' is-lost'}` }));
      if (!st.ok) g.append(s('text', { x: (x0 + x1) / 2, y: (115 + y) / 2 + 5, 'text-anchor': 'middle', class: 't-m t-b t-bad halo' }, '✕'));
      svg.append(g);
    });
    const lx = st.from === 0 ? 180 : 460;
    svg.append(s('text', { x: lx, y: 22, 'text-anchor': 'middle', class: `t-s t-b halo` }, `${st.kind === 'prep' ? 'Prepare' : 'Accept'}(${st.n})`));
    note.innerHTML = st.note;
    note.className = `wv-note${st.ok ? '' : ' is-bad'}`;
  }
  const st = stepper(fig, steps, (i) => draw(i), { interval: 2600 });
  app.append(st.el, svg, note);
  st.go(0);
}

/* ---------------------------------------------------------- 2. quorum */

function quorum(fig, app) {
  let n = 5;
  let mem = [];
  const svg = s('svg', { role: 'img', 'aria-label': 'Recorders split into two majorities' });
  const note = h('div', { class: 'wv-note', 'aria-live': 'polite' });
  const reset = () => { mem = Array.from({ length: n }, () => 0); };
  function randomPair() {
    const m = Math.floor(n / 2) + 1;
    const pick = () => { const ids = [...Array(n).keys()].sort(() => Math.random() - 0.5); return new Set(ids.slice(0, m)); };
    const a = pick(), b = pick();
    mem = Array.from({ length: n }, (_, i) => (a.has(i) ? 1 : 0) | (b.has(i) ? 2 : 0));
    draw();
  }
  function draw() {
    const W = 640, H = 120, gap = W / n;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren();
    mem.forEach((m, i) => {
      const cx = gap * (i + 0.5);
      const style = ['fill:var(--board);stroke:var(--ink)', 'fill:var(--blue-l);stroke:var(--blue)', 'fill:var(--red-l);stroke:var(--red)', 'fill:var(--purple-l);stroke:var(--purple)'][m];
      const g = s('g', { tabindex: 0, role: 'button', 'aria-label': `Recorder ${i + 1}`, style: 'cursor:pointer' });
      g.append(s('circle', { cx, cy: 52, r: Math.min(30, gap / 2 - 6), style: `${style};stroke-width:${m === 3 ? 3 : 1.6}` }),
        s('text', { x: cx, y: 57, 'text-anchor': 'middle', class: 't-m t-b' }, `R${i + 1}`),
        s('text', { x: cx, y: 105, 'text-anchor': 'middle', class: 't-xs t-mute' }, ['–', 'Q1', 'Q2', 'Q1+Q2'][m]));
      const cyc = () => { mem[i] = (mem[i] + 1) % 4; draw(); };
      g.addEventListener('click', cyc);
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cyc(); } });
      svg.append(g);
    });
    const maj = Math.floor(n / 2) + 1;
    const q1 = mem.filter((m) => m & 1).length, q2 = mem.filter((m) => m & 2).length, both = mem.filter((m) => m === 3).length;
    const ok1 = q1 >= maj, ok2 = q2 >= maj;
    let txt = `Majority of ${n} is <b>${maj}</b>. Q1 has ${q1}${ok1 ? ' ✓' : ''}, Q2 has ${q2}${ok2 ? ' ✓' : ''}. `;
    if (ok1 && ok2) txt += `They share <b class="c-look">${both}</b> recorder${both === 1 ? '' : 's'}. ${maj} + ${maj} = ${2 * maj} &gt; ${n}, so two majorities can never be disjoint. Whatever the first majority recorded, the second one sees.`;
    else txt += 'Click recorders to cycle Q1 → Q2 → both. Try to build two majorities that share nothing.';
    note.innerHTML = txt;
    note.className = `wv-note${ok1 && ok2 ? ' is-good' : ''}`;
  }
  const sizes = chips([[3, '3 recorders'], [5, '5'], [7, '7']], (v) => { n = v; reset(); draw(); }, { value: n, label: 'Recorders' });
  app.append(h('div', { class: 'wv-bar' }, sizes.el, btn('Random pair of majorities', randomPair)), svg, note);
  reset(); draw();
}

/* -------------------------------------------------------- 3. explorer */

const SCENARIOS = {
  fast: {
    label: 'Leader fast path',
    props: [{ name: 'Leader', leader: true, start: 0, val: 'x' }, { name: 'Red', start: 0, val: 'y' }],
    lat: (k, p, r, st) => (k === 'rep' ? 10 : st === 0 ? [[10, 12, 40], [35, 38, 10]][p][r] : [[12, 14, 16], [14, 12, 10]][p][r]),
    intro: 'The post\'s first example. The leader reaches R1 and R2 first; Red reaches R3 first.',
  },
  slow: {
    label: 'Contended slow path',
    props: [{ name: 'Leader', leader: true, start: 0, val: 'x' }, { name: 'Red', start: 0, val: 'y' }],
    lat: (k, p, r, st) => {
      if (k === 'rep') return 10;
      if (p === 0 && r === 2 && st === 1) return null;
      return st === 0 ? [[10, 30, 30], [35, 10, 10]][p][r] : [[12, 14, 16], [16, 14, 10]][p][r];
    },
    intro: 'The post\'s second example. Red reaches R2 and R3 first, so the fast path fails, and the leader\'s Phase 1 message to R3 is lost.',
  },
  down: {
    label: 'Leader down',
    props: [{ name: 'Leader', leader: true, start: null, val: 'x' }, { name: 'Red', start: 20, val: 'y' }, { name: 'Orange', start: 20, val: 'z' }],
    seed: 7,
    intro: 'The leader is dead. Nobody detects that. Red and Orange wait a 20 ms hedge timeout, then propose with random priorities.',
  },
  rand: {
    label: 'Three-way race',
    props: [{ name: 'Leader', leader: true, start: 0, val: 'x' }, { name: 'Red', start: 0, val: 'y' }, { name: 'Orange', start: 0, val: 'z' }],
    seed: 3,
    intro: 'Hedge timeout of zero: all three propose at once over jittery links. Shuffle for a new schedule.',
  },
};

function runScenario(sc, seed) {
  const rng = mulberry(seed ?? 1);
  const lat = sc.lat ?? (() => Math.round(5 + rng() ** 2 * 45));
  return simulate({ nRec: 3, props: sc.props, lat, rng });
}

function narrate(ev, res, prevV) {
  const P = (i) => `<b>${res.props[i].name}</b>`;
  const ph = (st) => st % 4;
  switch (ev.type) {
    case 'step': {
      const why = [
        'sends its proposal to every recorder and waits for a majority.',
        'spreads the proposal it adopted so a majority holds it.',
        'asks a majority for the highest proposal they saw in Phase 1.',
        'did not decide. It spreads again and will adopt the best Phase 2 proposal it finds.',
      ][ph(ev.s)];
      let adopted = '';
      if (prevV && ev.v && prevV.tag !== ev.v.tag) {
        adopted = prevV.val !== ev.v.val ? ` <span class="c-look">Adopted</span> ${chipHTML(ev.v)} (was ${chipHTML(prevV)}).` : ` Carries ${chipHTML(ev.v)} into the new round with a fresh random priority.`;
      }
      return `${P(ev.p)} enters <b>${stepName(ev.s)} ${PHASES[ph(ev.s)]}</b> and ${why}${adopted}`;
    }
    case 'recv': {
      const R = `<b>R${ev.r + 1}</b>`;
      if (ev.stale) return `${R} is already at ${stepName(ev.rec.S)}, so ${P(ev.p)}'s ${stepName(ev.s)} message is not recorded. The reply tells it to catch up.`;
      const parts = [`${R} records ${chipHTML(ev.v)} for ${stepName(ev.s)}.`, `First = ${chipHTML(ev.rec.F)}, max = ${chipHTML(ev.rec.A)}`];
      if (ph(ev.s) === 2 || ph(ev.s) === 3) parts.push(`, max of previous phase = ${chipHTML(ev.rec.M)}`);
      return `${parts.join(' ')}.`;
    }
    case 'got':
      return ev.used ? `${P(ev.p)} gets R${ev.r + 1}'s reply for ${stepName(ev.s)}.` : `${P(ev.p)} ignores a late reply from R${ev.r + 1}.`;
    case 'decide':
      return ev.how === 'fast'
        ? `${P(ev.p)} <span class="c-safe">decides ${chipHTML(ev.v)}</span> in one round trip: every reply in its majority says its proposal arrived first. Any other majority overlaps this one, so every other proposer will see this max-priority proposal and adopt it.`
        : `${P(ev.p)} <span class="c-safe">decides ${chipHTML(ev.v)}</span>: the highest Phase 1 proposal across its majority is its own. Phase 3 now forces everyone else onto it.`;
    case 'jump':
      return `${P(ev.p)} is behind. It jumps from ${stepName(ev.from)} to ${stepName(ev.to)} and adopts ${chipHTML(ev.v)}.`;
    default:
      return '';
  }
}

function explorer(fig, app) {
  let key = 'fast', seed = 1, res = null, evs = [], k = 0, timer = null;
  const intro = h('p', { class: 'wv-note' });
  const svg = s('svg', { role: 'img', 'aria-label': 'Space-time diagram of one QuePaxa slot' });
  const note = h('div', { class: 'wv-note', 'aria-live': 'polite' });
  const recT = h('table', { class: 'wv-table' });
  const propT = h('table', { class: 'wv-table' });
  const pos = h('span', { class: 'wv-pos' });
  const scrub = h('input', { type: 'range', min: 0, max: 1, value: 0, 'aria-label': 'Event' });
  const shuffle = btn('Shuffle schedule', () => { seed = Math.floor(Math.random() * 1e6); load(); });
  const sc = chips(Object.entries(SCENARIOS).map(([k2, v]) => [k2, v.label]), (v) => { key = v; seed = SCENARIOS[v].seed ?? 1; load(); }, { value: key, label: 'Scenario' });
  const back = btn('◀', () => { stop(); go(k - 1); }, { 'aria-label': 'Previous event' });
  const next = btn('▶', () => { stop(); go(k + 1); }, { 'aria-label': 'Next event' });
  const play = btn('Play', () => (timer ? stop() : start()), { 'aria-pressed': 'false' });
  scrub.addEventListener('input', () => { stop(); go(+scrub.value); });
  fig.addEventListener('keydown', (e) => {
    if (e.target.closest('input')) return;
    if (e.key === 'ArrowRight') { stop(); go(k + 1); e.preventDefault(); }
    if (e.key === 'ArrowLeft') { stop(); go(k - 1); e.preventDefault(); }
  });
  function start() { if (k >= evs.length - 1) go(0); timer = setInterval(() => (k >= evs.length - 1 ? stop() : go(k + 1)), 900); play.textContent = 'Pause'; play.setAttribute('aria-pressed', 'true'); }
  function stop() { clearInterval(timer); timer = null; play.textContent = 'Play'; play.setAttribute('aria-pressed', 'false'); }

  function load() {
    stop();
    const S = SCENARIOS[key];
    res = runScenario(S, seed);
    evs = res.log.map((e, i) => ({ ...e, i })).filter((e) => ['step', 'recv', 'got', 'decide', 'jump', 'crash'].includes(e.type));
    shuffle.hidden = !S.seed;
    intro.innerHTML = S.intro;
    scrub.max = evs.length - 1;
    go(0, true);
  }

  function go(n, force) {
    n = clamp(n, 0, evs.length - 1);
    if (n === k && !force) return;
    k = n;
    scrub.value = k;
    pos.textContent = `${k + 1} / ${evs.length}`;
    back.disabled = k === 0; next.disabled = k === evs.length - 1;
    render();
  }

  function stateAt(upto) {
    const recs = [0, 1, 2].map(() => ({ S: -1, F: null, A: null, M: null }));
    const ps = res.props.map((p) => ({ name: p.name, s: -1, v: null, n: 0, status: p.start == null ? 'down' : 'waiting' }));
    let prevV = null;
    res.log.slice(0, upto + 1).forEach((e, idx) => {
      if (e.type === 'recv') Object.assign(recs[e.r], e.rec);
      if (e.type === 'step') {
        if (idx === upto) prevV = ps[e.p].v;
        Object.assign(ps[e.p], { s: e.s, v: e.v, n: 0, status: PHASES[e.s % 4] });
      }
      if (e.type === 'got' && e.used && e.s === ps[e.p].s) ps[e.p].n++;
      if (e.type === 'decide') ps[e.p].status = 'decided';
    });
    return { recs, ps, prevV };
  }

  function render() {
    const ev = evs[k];
    const { recs, ps, prevV } = stateAt(ev.i);
    const nP = res.props.length;
    const tEnd = Math.max(...res.log.map((e) => e.arrive ?? e.t)) + 8;
    const W = 760, L = 64, R = 70, rowH = 42, top = 30;
    const yP = (i) => top + i * rowH;
    const yR = (r) => top + nP * rowH + 34 + r * rowH;
    const H = yR(2) + 26;
    const x = (t) => L + (t / tEnd) * (W - L - R);
    const now = ev.t;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren();

    // step bands
    const steps = res.log.filter((e) => e.type === 'step' && e.t <= now);
    steps.forEach((e) => {
      const nxt = res.log.find((f) => (f.type === 'step' || f.type === 'decide') && f.p === e.p && f.t >= e.t && res.log.indexOf(f) > res.log.indexOf(e));
      const t1 = Math.min(nxt && nxt.t <= now ? nxt.t : now, now);
      const g = s('g', { class: `qp-c${e.p}` });
      g.append(s('rect', { x: x(e.t), y: yP(e.p) - 11, width: Math.max(0, x(t1) - x(e.t)), height: 22, class: 'qp-band', style: e.s % 2 ? 'opacity:.3' : '' }));
      if (x(t1) - x(e.t) > 34) g.append(s('text', { x: x(e.t) + 3, y: yP(e.p) - 14, class: 't-xs t-mute' }, stepName(e.s)));
      svg.append(g);
    });
    // lanes
    res.props.forEach((p, i) => {
      svg.append(s('g', { class: `qp-c${i}` },
        s('text', { x: 4, y: yP(i) + 4, class: 't-s t-b', style: 'fill:var(--pc)' }, p.name),
        s('line', { x1: L, y1: yP(i), x2: W - R, y2: yP(i), class: `qp-lane${p.start == null ? ' is-dead' : ''}` })));
      if (p.start == null) svg.append(s('text', { x: L + 6, y: yP(i) + 4, class: 't-xs t-bad halo' }, 'crashed: sends nothing'));
    });
    [0, 1, 2].forEach((r) => svg.append(
      s('text', { x: 4, y: yR(r) + 4, class: 't-s t-b' }, `R${r + 1}`),
      s('line', { x1: L, y1: yR(r), x2: W - R, y2: yR(r), class: 'qp-lane' })));
    svg.append(s('text', { x: 4, y: yR(0) - 20, class: 't-xs t-mute t-up' }, 'recorders'));

    // messages
    const hotSend = ev.type === 'recv' || ev.type === 'got' ? ev.sendId : -1;
    res.log.forEach((e, idx) => {
      if ((e.type !== 'send' && e.type !== 'reply') || e.t > now) return;
      const isRep = e.type === 'reply';
      const y0 = isRep ? yR(e.r) : yP(e.p), y1 = isRep ? yP(e.p) : yR(e.r);
      const g = s('g', { class: `qp-c${e.p}` });
      const cls = `qp-msg${isRep ? ' is-rep' : ''}${idx === hotSend ? ' is-hot' : ''}`;
      if (e.arrive == null) {
        const tm = Math.min(now, e.t + 12);
        const f = (tm - e.t) / 24;
        g.append(s('line', { x1: x(e.t), y1: y0, x2: x(tm), y2: y0 + (y1 - y0) * f, class: `${cls} is-lost` }));
        if (now >= e.t + 12) g.append(s('text', { x: x(tm), y: y0 + (y1 - y0) * f + 4, 'text-anchor': 'middle', class: 't-s t-b t-bad halo' }, '✕'));
      } else {
        const f = clamp((now - e.t) / Math.max(1e-9, e.arrive - e.t), 0, 1);
        g.append(s('line', { x1: x(e.t), y1: y0, x2: x(e.t) + (x(e.arrive) - x(e.t)) * f, y2: y0 + (y1 - y0) * f, class: cls }));
      }
      svg.append(g);
    });
    // decisions
    res.log.forEach((e) => {
      if (e.type !== 'decide' || e.t > now) return;
      svg.append(s('g', null, s('circle', { cx: x(e.t), cy: yP(e.p), r: 8, style: 'fill:var(--green);stroke:var(--board);stroke-width:2' }),
        s('text', { x: x(e.t), y: yP(e.p) + 4, 'text-anchor': 'middle', class: 't-xs t-b t-board' }, '✓'),
        s('text', { x: x(e.t) + 11, y: yP(e.p) + 4, class: 't-xs t-b t-safe halo' }, `${e.v.val} @ ${Math.round(e.t)}ms`)));
    });
    svg.append(s('line', { x1: x(now), y1: 8, x2: x(now), y2: H - 14, class: 'qp-cursor' }),
      s('text', { x: x(now), y: H - 2, 'text-anchor': 'middle', class: 't-xs t-look' }, `${Math.round(now)} ms`));

    note.innerHTML = narrate(ev, res, prevV);
    note.className = `wv-note${ev.type === 'decide' ? ' is-good' : ev.type === 'recv' && ev.stale ? ' is-bad' : ''}`;

    recT.replaceChildren(h('thead', null, h('tr', null, ...['', 'step', 'first', 'max', 'prev max'].map((c) => h('th', null, c)))),
      h('tbody', null, ...recs.map((r, i) => h('tr', { class: ev.type === 'recv' && ev.r === i ? 'is-hot' : '' },
        h('td', null, h('b', null, `R${i + 1}`)), h('td', null, r.S < 0 ? '–' : stepName(r.S)), h('td', null, chip(r.F)), h('td', null, chip(r.A)), h('td', null, chip(r.M))))));
    propT.replaceChildren(h('thead', null, h('tr', null, ...['', 'step', 'holding', 'replies', 'status'].map((c) => h('th', null, c)))),
      h('tbody', null, ...ps.map((p, i) => h('tr', { class: ev.p === i && ev.type !== 'recv' ? 'is-hot' : '' },
        h('td', { class: `qp-c${i}` }, h('b', { style: 'color:var(--pc)' }, p.name)), h('td', null, p.s < 0 ? '–' : stepName(p.s)), h('td', null, chip(p.v)),
        h('td', null, p.s < 0 || p.status === 'decided' ? '–' : `${p.n}/${res.maj}`),
        h('td', { class: p.status === 'decided' ? 'qp-ok' : p.status === 'down' ? 'qp-bad' : '' }, p.status === 'decided' ? `✓ ${res.props[i].decided?.val}` : p.status)))));
  }

  app.append(sc.el, intro,
    h('div', { class: 'wv-bar' }, back, play, next, scrub, pos, h('span', { class: 'wv-sp' }), shuffle),
    h('div', { class: 'wv-scroll' }, svg), note,
    h('div', { class: 'qp-panels' }, h('div', null, h('h5', null, 'Recorders'), h('div', { class: 'wv-scroll' }, recT)), h('div', null, h('h5', null, 'Proposers'), h('div', { class: 'wv-scroll' }, propT))));
  load();
}

/* -------------------------------------------------------- 4. break it */

const RULE_TEXT = {
  leaderOnlyFast: ['Only the max-priority leader may take the fast path',
    'Without it, a random-priority proposer can see "first" at a majority and decide, while the leader\'s higher-priority proposal still wins the max at the overlapping recorder. Two values get decided. The fast path is only safe for a proposal nobody can outrank.'],
  skipGuard: ['A recorder forgets the previous-phase max if it skipped that phase',
    'Without it, a recorder that jumped from Phase 0 straight to Phase 2 reports its Phase 0 max as if it were a Phase 1 max. A proposer can decide on evidence from the wrong phase.'],
  carry: ['Phase 3 adopts the best Phase 2 proposal',
    'Without it, a proposer that lost Phase 2 carries its own value into the next round even though someone else already decided. The next round can then decide something else.'],
};

function breakIt(fig, app) {
  const rules = { ...RULES };
  const out = h('div', { 'aria-live': 'polite' });
  const why = h('div', { class: 'wv-note' });
  let token = 0;
  const toggles = chips(Object.entries(RULE_TEXT).map(([k, [label]]) => [k, label]), (on) => {
    Object.keys(rules).forEach((k) => { rules[k] = on.includes(k); });
    run();
  }, { multi: true, value: Object.keys(RULES), label: 'Protocol rules' });

  function run() {
    const my = ++token;
    const off = Object.keys(rules).filter((k) => !rules[k]);
    why.innerHTML = off.length
      ? off.map((k) => `<b class="c-bad">Removed:</b> ${RULE_TEXT[k][0]}. ${RULE_TEXT[k][1]}`).join('<br><br>')
      : 'All three rules on. This is the protocol as the simulator implements it. Untick one to see what it was protecting.';
    let seedN = 1, viol = 0, first = null;
    const total = 3000;
    const chunk = () => {
      if (my !== token) return;
      for (let c = 0; c < 150 && seedN <= total; c++, seedN++) {
        const rng = mulberry(seedN);
        const nProp = 2 + Math.floor(rng() * 3);
        const props = Array.from({ length: nProp }, (_, i) => ({ name: i ? `P${i}` : 'Leader', leader: i === 0, val: 'xyzw'[i], start: i ? rng() * 60 : 0 }));
        const res = simulate({ nRec: rng() < 0.5 ? 3 : 5, props, lat: () => 5 + rng() ** 3 * 200, rng, rules, maxSteps: 400 });
        const vals = new Set(res.decisions.map((d) => d.val));
        if (vals.size > 1) { viol++; if (!first) first = { seed: seedN, res }; }
      }
      paint(Math.min(seedN - 1, total), viol, first);
      if (seedN <= total) setTimeout(chunk, 0);
    };
    chunk();
  }

  function paint(done, viol, first) {
    const v = h('div', { class: `wv-verdict ${viol ? 'is-bad' : 'is-good'}` },
      viol ? `${viol} of ${done} random schedules decided two different values.` : `${done} random schedules, every one agreed on a single value.`);
    const ex = first ? h('div', { class: 'wv-note is-bad' }, h('b', null, `First split brain (schedule #${first.seed}): `),
      ...first.res.decisions.flatMap((d, i) => [i ? ' · ' : '', h('b', null, d.name), ' decided ', h('b', null, d.val), ` at ${stepName(d.s)} (${d.how}, ${Math.round(d.t)} ms)`])) : null;
    out.replaceChildren(v, ex ?? '');
  }

  app.append(h('p', { class: 'wv-note' }, 'Each run: 2–4 proposers, 3 or 5 recorders, random start times, heavy-tailed link delays. Toggle a rule off and the simulator hunts for a schedule where two proposers decide different values.'),
    toggles.el, out, why);
  run();
}

/* ------------------------------------------------------- 5. converge */

function converge(fig, app) {
  const cfg = { n: 3, hedge: 0, jitter: 0.5, leader: 'up' };
  const ONE_WAY = 50;
  const bars = h('div', { class: 'qp-bars' });
  const stats = h('div', { class: 'wv-stats' });
  const note = h('div', { class: 'wv-note', 'aria-live': 'polite' });
  let pending = 0;
  const schedule = () => { clearTimeout(pending); pending = setTimeout(run, 60); };
  function run() {
    const N = 600, buckets = new Map(), lats = [], msgs = [];
    let others = 0;
    for (let seed = 1; seed <= N; seed++) {
      const rng = mulberry(seed * 7919 + cfg.n * 31 + cfg.hedge);
      const props = Array.from({ length: cfg.n }, (_, i) => ({
        name: `P${i}`, leader: i === 0, val: `v${i}`,
        start: i === 0 ? (cfg.leader === 'up' ? 0 : null) : cfg.hedge,
      }));
      const lat = () => ONE_WAY * (1 - cfg.jitter + rng() * 2 * cfg.jitter);
      const res = simulate({ nRec: 5, props, lat, rng, learn: ONE_WAY, maxSteps: 200 });
      const d = res.decisions.reduce((a, b) => (!a || b.t < a.t ? b : a), null);
      if (!d) continue;
      const r = Math.floor(d.s / 4);
      const b = d.how === 'fast' ? 'fast' : r >= 3 ? 'r3+' : `r${r}`;
      buckets.set(b, (buckets.get(b) ?? 0) + 1);
      lats.push(d.t);
      msgs.push(res.log.filter((e) => e.type === 'send' || e.type === 'reply').length);
      if (res.log.some((e) => e.type === 'step' && e.p > 0)) others++;
    }
    lats.sort((a, b) => a - b);
    const q = (p) => lats[Math.min(lats.length - 1, Math.floor(p * lats.length))];
    const order = [['fast', 'fast path'], ['r0', 'round 0'], ['r1', 'round 1'], ['r2', 'round 2'], ['r3+', 'round 3+']];
    const max = Math.max(...order.map(([k]) => buckets.get(k) ?? 0), 1);
    bars.replaceChildren(...order.map(([k, label]) => {
      const c = buckets.get(k) ?? 0;
      return h('div', { class: `qp-bar${k === 'fast' ? ' is-fast' : ''}` }, h('b', null, pct(c / N)), h('i', { style: `height:${(c / max) * 120}px` }), h('span', null, label));
    }));
    const rtt = 2 * ONE_WAY;
    const stat = (k, v, cls = '') => h('div', { class: `wv-stat ${cls}` }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, v));
    const fastShare = (buckets.get('fast') ?? 0) / N;
    stats.replaceChildren(
      stat('median decide', `${(q(0.5) / rtt).toFixed(1)} RTT`),
      stat('p99 decide', `${(q(0.99) / rtt).toFixed(1)} RTT`, q(0.99) > 6 * rtt ? 'is-bad' : ''),
      stat('fast path', pct(fastShare), fastShare > 0.9 ? 'is-good' : ''),
      stat('non-leaders proposed', pct(others / N)),
      stat('messages / decision', Math.round(msgs.reduce((a, b) => a + b, 0) / msgs.length)));
    let txt;
    if (cfg.leader === 'down') txt = `No leader, so no fast path. ${cfg.n - 1} proposers race with random priorities and still converge, almost always inside round 0: three phases, about 3 round trips. Nobody had to notice the leader was gone; the hedge timeout (${cfg.hedge} ms) is all the delay a crash costs.`;
    else if (cfg.hedge >= ONE_WAY) txt = `Hedge ≥ half an RTT: the leader's proposal reaches every recorder before anyone else's, so it is first everywhere and the fast path holds. This is the "upwards of 95% in Phase 0" regime from the post.`;
    else txt = `Hedge below half an RTT: other proposers' messages race the leader's to the recorders. Wherever one lands first, the leader's reply says first ≠ own, and the fast path is lost. Everyone still adopts the leader's max priority and decides in Phase 2. Lower hedge reacts faster to a dead leader and pays for it here.`;
    note.innerHTML = txt;
  }
  const lead = chips([['up', 'Leader healthy'], ['down', 'Leader crashed']], (v) => { cfg.leader = v; schedule(); }, { value: cfg.leader, label: 'Leader' });
  app.append(lead.el,
    h('div', { class: 'wv-grid-ctrl' },
      range('Proposers', { min: 2, max: 7, value: cfg.n, fmt: (v) => `${v}`, oninput: (v) => { cfg.n = v; schedule(); } }).el,
      range('Hedge timeout', { min: 0, max: 200, step: 10, value: cfg.hedge, fmt: (v) => `${v} ms`, oninput: (v) => { cfg.hedge = v; schedule(); } }).el,
      range('Link jitter', { min: 0, max: 0.9, step: 0.1, value: cfg.jitter, fmt: (v) => `±${Math.round(v * 100)}%`, oninput: (v) => { cfg.jitter = v; schedule(); } }).el),
    h('p', { class: 'wv-key' }, `600 simulated slots per setting · 5 recorders · one-way latency ${ONE_WAY} ms (RTT ${2 * ONE_WAY} ms) · bars show where the first decision happened`),
    bars, stats, note);
  run();
}

/* -------------------------------------------------------- 6. failover */

function failover(fig, app) {
  const cfg = { rtt: 200, mult: 5, hedge: 20, splits: 1 };
  const svg = s('svg', { role: 'img', 'aria-label': 'Time to first write after leader failure, Raft vs QuePaxa' });
  const note = h('div', { class: 'wv-note', 'aria-live': 'polite' });

  function quepaxaRecovery() {
    const times = [];
    for (let seed = 1; seed <= 150; seed++) {
      const rng = mulberry(seed * 104729 + cfg.rtt);
      const props = [{ name: 'L', leader: true, start: null, val: 'x' }, { name: 'B', start: cfg.hedge, val: 'y' }, { name: 'C', start: cfg.hedge, val: 'z' }];
      const res = simulate({ nRec: 5, props, lat: () => (cfg.rtt / 2) * (0.8 + rng() * 0.4), rng, maxSteps: 200 });
      const d = Math.min(...res.decisions.map((x) => x.t));
      if (Number.isFinite(d)) times.push(d);
    }
    times.sort((a, b) => a - b);
    return times[Math.floor(times.length / 2)];
  }

  function draw() {
    const et = cfg.mult * cfg.rtt;
    const raft = [];
    for (let i = 0; i <= cfg.splits; i++) {
      raft.push({ w: et, label: i ? 'retry timeout' : 'election timeout', cls: 'bad' });
      raft.push({ w: cfg.rtt, label: i < cfg.splits ? 'split vote' : 'votes', cls: i < cfg.splits ? 'bad' : 'look' });
    }
    raft.push({ w: cfg.rtt, label: 'commit', cls: 'safe' });
    const qp = quepaxaRecovery();
    const qsegs = [{ w: cfg.hedge, label: 'hedge', cls: 'look' }, { w: qp - cfg.hedge, label: 'rounds', cls: 'safe' }];
    const raftT = raft.reduce((a, b) => a + b.w, 0);
    const W = 760, L = 92, R = 20, span = Math.max(raftT, qp) * 1.05;
    const x = (t) => L + (t / span) * (W - L - R);
    svg.setAttribute('viewBox', `0 0 ${W} 150`);
    svg.replaceChildren();
    const color = { bad: ['var(--red-l)', 'var(--red)'], look: ['var(--purple-l)', 'var(--purple)'], safe: ['var(--green-l)', 'var(--green)'] };
    const row = (y, name, segs, total) => {
      svg.append(s('text', { x: 4, y: y + 16, class: 't-s t-b' }, name));
      let t = 0;
      segs.forEach((g) => {
        const [f, st] = color[g.cls];
        svg.append(s('rect', { x: x(t), y, width: Math.max(0.5, x(t + g.w) - x(t)), height: 24, style: `fill:${f};stroke:${st};stroke-width:1.2` }));
        if (x(t + g.w) - x(t) > 60) svg.append(s('text', { x: x(t) + 4, y: y + 16, class: 't-xs' }, g.label));
        t += g.w;
      });
      svg.append(s('text', { x: x(total) + 4, y: y + 16, class: 't-s t-b' }, ms(total)));
    };
    row(22, 'Raft', raft, raftT);
    row(78, 'QuePaxa', qsegs, qp);
    svg.append(s('line', { x1: x(0), y1: 10, x2: x(0), y2: 116, class: 'rule-ink' }),
      s('text', { x: x(0), y: 136, class: 't-xs t-bad' }, 'leader dies'),
      s('text', { x: W - R, y: 136, 'text-anchor': 'end', class: 't-xs t-mute' }, `RTT ${cfg.rtt} ms`));
    note.innerHTML = `Raft cannot write until a timer of ${cfg.mult}×RTT = ${ms(et)} expires${cfg.splits ? `, then loses ${cfg.splits} more timeout${cfg.splits > 1 ? 's' : ''} to split votes` : ''}: <b>${ms(raftT)}</b>. QuePaxa never decides the leader is dead. After the ${cfg.hedge} ms hedge the other replicas propose and settle in a few round trips: median <b>${ms(qp)}</b>, <b>${(raftT / qp).toFixed(1)}×</b> sooner. The Raft bar is a simple model (best case timer, no pre-vote); the QuePaxa bar is the simulator.`;
  }
  app.append(h('div', { class: 'wv-grid-ctrl' },
    range('Round trip', { min: 20, max: 400, step: 10, value: cfg.rtt, fmt: ms, oninput: (v) => { cfg.rtt = v; draw(); } }).el,
    range('Election timeout', { min: 5, max: 10, value: cfg.mult, fmt: (v) => `${v}× RTT`, oninput: (v) => { cfg.mult = v; draw(); } }).el,
    range('Split votes', { min: 0, max: 3, value: cfg.splits, fmt: String, oninput: (v) => { cfg.splits = v; draw(); } }).el,
    range('Hedge timeout', { min: 0, max: 200, step: 5, value: cfg.hedge, fmt: ms, oninput: (v) => { cfg.hedge = v; draw(); } }).el),
  h('div', { class: 'wv-scroll' }, svg), note);
  draw();
}

register({ duel, quorum, explorer, 'break-it': breakIt, converge, failover });

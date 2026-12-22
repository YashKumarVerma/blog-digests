+++
title = "QuePaxa: Consensus Without Waiting for the Leader"
description = "How Cloudflare's chosen consensus algorithm keeps deciding when the leader is slow, partitioned or dead, without ever detecting the failure."
date = 2026-12-22T00:00:00+05:30
tags = ['distributed-systems', 'consensus']
theme = "arctic"
+++

This is a digest of Cloudflare's post [Choosing QuePaxa, an unusual consensus algorithm](https://blog.cloudflare.com/choosing-quepaxa/) (November 2026), retold in simple language with interactive diagrams. Read the original for Cloudflare's own explanation, diagrams and production charts.

It also draws on the paper the post builds on, [QuePaxa: Escaping the Tyranny of Timeouts in Consensus](https://dl.acm.org/doi/10.1145/3600006.3613150) (SOSP 2023).

Every figure below runs a real simulator of one QuePaxa log slot, written for this digest from the post's description. It is not Cloudflare's code. Where the post leaves a rule unstated, the simulator fills it in from the paper's design and a randomized safety check: 20,000 random schedules with no split decision. It is a teaching model, not a verified implementation.

## 01. The Problem Cloudflare Had

Cloudflare's control plane needs one ordered log that every data centre agrees on. Their consensus service for this is called **Meerkat**. A key-value store sits on top of the log.

Most consensus systems (etcd, Consul, ZooKeeper) run inside one data centre, where a round trip takes about a millisecond and is predictable. Meerkat runs across continents. Round trips are hundreds of milliseconds, they vary, and links degrade without fully failing.

In 2020, one core switch failed partially. A consensus-backed system kept losing and re-electing its leader. The dashboard ran 80 times slower for six hours and writes stopped until the network was fixed. No server crashed. The network was only slow and unreliable in places, and that was enough.

> **Rule:** On a wide-area network, "slow" is the common failure, not "dead". Choose an algorithm for the failure you will see most.

## 02. Why Paxos Stalls: Proposers Fight

Classic Paxos has no leader. Any node can propose, in two phases: `Prepare(n)` reserves ballot `n`, then `Accept(n, value)` asks acceptors to take the value. An acceptor that has promised a higher ballot rejects the lower one.

If two proposers run at once, each one's `Prepare` can land between the other's two phases. Step through it:

{{< viz kind="duel" fig="1" title="Paxos: two proposers, no progress" wide="false" caption="Scripted. Nothing fails, yet nothing is decided. The more proposers, the worse it gets." >}}

This is **destructive interference**. Paxos only makes progress when timing is calm long enough for one proposer to finish both phases. On a jittery WAN, that window is short.

## 03. Why Raft Stalls: Waiting on One Node

Raft, Multi-Paxos and Viewstamped Replication remove the fight by having a single **leader** propose everything. This is fast, one round trip per decision. It also makes the leader a single point of stall.

When the leader dies or slows down, followers cannot tell which. Over the network, a dead server and a slow server look the same: replies stop arriving. So each follower runs a timer. When it expires, the follower assumes the leader is dead and starts an election. That causes three problems:

- **The timer must be long.** etcd recommends an election timeout of 5 to 10 times the round trip. With 200 ms round trips, that is one to two seconds of guaranteed downtime before anyone even starts an election.
- **Elections fight like Paxos.** Two candidates can split the vote, wait another timeout, and split again.
- **Wrong guesses are expensive.** A leader that is only slow gets deposed anyway, and every election stops writes. In 2020 this loop kept going after the network had recovered. That is a **metastable failure**: the recovery mechanism keeps the system down.

> **Rule:** Any protocol that has to decide "is the leader dead?" pays at least one timeout per failure, and that timeout has to be several round trips long.

## 04. QuePaxa's Three Decisions

QuePaxa makes three design choices:

1. **The leader is optional.** It speeds up the normal case but nothing waits for it.
2. **There is no failure detection.** No node ever decides another node is dead.
3. **Proposers help each other instead of fighting.** When a proposer sees a better proposal, it switches to it.

There are two roles:

- **Proposers** propose values. Any number of them may be active at once.
- **Recorders** are passive storage. They record what proposers send and answer with what they have seen. Every phase waits for a **majority** of recorders.

Each proposal carries a **priority**. Non-leaders pick a random one. The leader always gets the maximum, which no one else can reach. Whenever a proposer learns of a higher-priority proposal, it **adopts** it and pushes that one instead of its own. Two proposers can no longer lock each other out, because the loser joins the winner.

Why random? The FLP theorem proves that no deterministic algorithm can guarantee agreement in an asynchronous network if even one node can crash. Paxos and Raft escape it by assuming the network eventually becomes calm. QuePaxa escapes it with randomness: each round has a good chance of convergence, regardless of timing.

## 05. The Recorder: One Small Register

Almost all of the protocol's safety lives in what a recorder keeps. Time is cut into **steps**: `step = 4 × round + phase`. A recorder only ever moves forward through steps. For its current step it keeps three things:

```text
recorder state:
  S  current step
  F  first proposal recorded at step S
  A  highest-priority proposal recorded at step S
  M  highest-priority proposal of step S-1 (empty if it skipped S-1)

record(step, proposal):
  if step > S:                       // moving forward
      M = (step == S + 1) ? A : empty
      S = step; F = proposal; A = proposal
  else if step == S:
      A = max(A, proposal)
  // step < S: too late, record nothing
  reply (S, F, A, M)

proposer, on a reply with S > its own step:
  jump to step S and adopt that reply's A
```

Two properties do the work. Recorders never go back, so once a majority has moved past a phase, no late message can change what that phase saw. And `M` is only kept when the recorder moved straight from the previous phase. Figure 4 shows what breaks without that.

## 06. One Round, Phase by Phase

A proposer sends its current proposal to all recorders at the start of every phase and moves on when a majority replies.

| Phase | What the proposer does with the majority's replies |
|---|---|
| 0 Propose | Leader in round 0: if every reply's `F` is its own proposal, **decide** (fast path, one round trip). Everyone else: adopt the highest `A`. |
| 1 Spread | Nothing to decide. This puts the adopted proposal on a majority. |
| 2 Check | If the highest `M` (the best Phase 1 proposal) is its own, **decide**. |
| 3 Carry | Adopt the highest `M` (the best Phase 2 proposal). Start the next round with it under a fresh random priority. |

Step through the post's two worked examples, then a dead leader and a three-way race. Arrows go from proposers down to recorders (solid) and back up (dashed). The tables show each recorder's register and what each proposer holds at the moment under the cursor.

{{< viz kind="explorer" fig="2" title="One QuePaxa slot, message by message" caption="Use ◀ ▶ or the arrow keys to step through events, or drag the slider. Chip colour shows whose value it is; the small number is its priority (`max` = leader, 1 to 99 = random draw). Latencies are scripted for the first two scenarios and seeded random for the others." >}}

Things to watch for:

- **Fast path.** The leader's reply set is all `first = x`, so it decides at about 22 ms. Red's majority includes R1, where `max` is already the leader's `x`. Red adopts `x` and later decides `x` too. Red's own value `y` never had a chance.
- **Contended.** R2's first proposal is Red's, so the leader cannot take the fast path. It still holds the highest priority, wins the Phase 1 max on its majority, and decides in Phase 2. Red's Phase 2 check fails because the leader's `x` outranks Red's `y`. In Phase 3, Red adopts `x` and decides it in round 1.
- **Leader down.** Nobody notices the crash. Red and Orange draw random priorities, the higher one spreads, and they converge. No timeout fires, because there is no timeout.

> **Rule:** In QuePaxa, losing a race means adopting the winner's proposal. Contention costs extra round trips, never a lost round.

## 07. Why It Is Safe

Safety means no two proposers ever decide different values. It rests on one fact: **any two majorities share at least one recorder.**

{{< viz kind="quorum" fig="3" title="Majorities always overlap" wide="false" caption="Click recorders to put them in Q1, Q2 or both. With n recorders a majority has ⌊n/2⌋+1, and two of them add up to more than n." >}}

Apply it to each way to decide:

- **Fast path.** The leader decided because a majority Q1 saw its proposal first. Any other proposer's Phase 0 majority Q2 contains a recorder from Q1. That recorder already holds the leader's max-priority proposal as `A`, so the other proposer adopts it. No other value can survive round 0.
- **Phase 2.** A proposer decided `v` because the highest Phase 1 proposal across its majority was `v`. Any proposal with a higher priority would have had to reach a majority in Phase 1, and that majority overlaps the decider's. Recorders move forward only, so the overlapping recorder would have reported it. In Phase 3, every other proposer's majority overlaps the decider's Phase 2 majority, and `v` is the highest thing there, so everyone carries `v` into the next round.

The post explains only the intuition. The clearest way to see why each rule matters is to remove it:

{{< viz kind="break-it" fig="4" title="Remove a rule, find a split brain" caption="Runs 3,000 random schedules in your browser with the selected rules. With all three on, the simulator also passes 20,000 schedules in its offline check." >}}

The first rule is the least obvious. A non-leader can also see `first = own` at a majority, but it cannot decide on that. The leader's higher-priority proposal could still arrive at an overlapping recorder, win the max there, and get decided through Phase 2. The fast path is only safe for a proposal nobody can outrank, which is why the leader gets an exclusive maximum priority.

## 08. Why It Keeps Deciding

Safety never depends on timing. Progress depends on luck, and the protocol keeps the odds high.

Each round, the highest-priority proposal tends to spread: anyone who sees it adopts it. If every proposer adopts the same one by Phase 2, that round decides. The paper's analysis gives each round about a 50% chance of deciding. Cloudflare says it is much higher in practice, because adoption makes proposers converge before Phase 2. The simulator agrees: with realistic jitter, almost every slot decides inside round 0. So the chance of needing k more rounds shrinks geometrically. There is no worst-case bound, but long runs of bad luck are vanishingly rare.

{{< viz kind="converge" fig="5" title="Where the first decision lands" caption="Monte Carlo over the simulator. A proposer whose hedge timeout fires after a decision is already known stays quiet, as a real replica would." >}}

Try these:

- **Healthy leader, hedge 50 ms or more** (half a round trip). The leader's proposal reaches every recorder first, so nearly everything decides on the fast path. This matches the post's production number: upwards of 95% of decisions in Phase 0.
- **Healthy leader, hedge 0.** Every proposer starts at once and some reach a recorder before the leader does. The fast path drops to about 10% with three proposers and 1% with seven. Decisions still land in round 0, because everyone adopts the leader's max priority: about 3 round trips instead of 1.
- **Leader crashed.** There is no fast path. The other proposers decide in about 3 round trips plus the hedge, and nothing had to detect the crash.

## 09. Hedging Replaces Failure Detection

Clients send every request to every replica. The leader proposes immediately. Other replicas wait a **hedge timeout**, then propose too. (Cloudflare moved this wait into the client, which saves messages; the effect is the same.)

This looks like a timeout, but it is not failure detection. If it fires too early, nothing breaks and no one is deposed. There are just more proposers in that slot and a lower chance of the fast path. So it does not need to be longer than the round trip. The post's example: a 5 ms hedge on a 100 ms network is fine.

{{< viz kind="failover" fig="6" title="Leader dies: time to the next decision" caption="Raft bar: election timeout, then RequestVote round trip(s), then one round trip to commit. Best case timer, no pre-vote. QuePaxa bar: simulator median over 150 runs, 5 recorders, ±20% jitter." >}}

What sets recovery time:

- **Raft:** the election timeout, which is set by the network's worst round trip and multiplied by split votes.
- **QuePaxa:** the hedge timeout, which you choose freely, plus a few round trips of the slow path.

The trade-off is how often the fast path is lost. A lower hedge reacts faster to a dead leader, but sends more messages and takes the fast path less often when the leader is healthy. Figure 5 shows the cost.

Because the leader is only a hint, it can also be changed on a live cluster without a stall. Two nodes that both think they are the leader cannot break safety. They just compete like any other proposers.

> **Rule:** A timeout that triggers a correctness-critical action has to be pessimistic. A timeout that only adds help can be aggressive.

## 10. What Cloudflare Saw in Production

- Upwards of **95%** of decisions take the one-round-trip fast path in normal operation.
- In a leader-failure test, the decision rate dropped to about **65%** of normal. Decisions moved entirely to Phase 2, at three round trips. The rate never dropped to zero. When the leader was replaced about 53 seconds later, the rate returned to 100%.
- Throughput through the slow path is at most a third of normal, because each decision takes three round trips instead of one.
- Across servers on nearly every continent: "At no point have we ever seen it completely stall."

## 11. What the Post Does Not Tell You

- **No benchmarks.** There are no latency percentiles, cluster sizes, workloads or measured comparison with Raft. The only production evidence is one chart.
- **Crash-stop only.** The published algorithm assumes crashed nodes never return. Meerkat needs crash-recovery, where a recorder restarts with its state from disk. Cloudflare says this needs careful engineering and formal verification, and that work is not published yet.
- **Slow path throughput.** Three round trips with a third of the throughput is fine for a control plane. It would hurt a hot write path under sustained contention.
- **"No fault detection" applies to correctness, not performance.** A leader that is slow but alive still loses the fast path on every slot until the hedge sends traffic elsewhere. Rotating that leader out is an operator or policy decision. The post does not say how Meerkat makes it.

## 12. Takeaways

- On a WAN, design for slow, not dead. Failure detectors cannot tell them apart and wrong guesses are expensive.
- Leader-based consensus is fast exactly as long as the leader is healthy. Every failure costs a multi-round-trip timeout before anything else can happen.
- QuePaxa keeps the leader's one-round-trip fast path but makes the leader optional. When it is gone, everyone else keeps deciding.
- Contention becomes cooperation: proposers adopt the highest-priority proposal instead of outbidding each other.
- Safety comes from majority overlap and recorders that only move forward. Progress comes from randomness, which is how the protocol gets around FLP.
- The hedge timeout tunes speed against message cost. It never affects correctness, so it can be short.

# 1146. Concurrent checkouts share the machine

Status: accepted (2026-11-14)

## Context

Two checkouts of the repository, worktrees or a worktree beside the main
checkout, may run their checks and mutation runs on one machine at once.
Each sized itself as if it had the machine alone. Two `check:fast --all`
runs started together both passed, but:

- **The cores were oversubscribed.** Each pool took every core: the load
  averaged 3.5 times the cores and peaked at 4.8 times them, and each check
  took 507 s and 519 s, against about 300 s alone.
- **Job times could be lost.** Two runs ending together each read the
  machine's job times, added theirs and wrote what they had, so one's runs
  were lost; a test of two writers kept 12 and 36 of each one's 40.
- **One checkout's pruning reached into another's live stores.**
  `disk.ts --prune` bounded every checkout's `crate-corpus`, `crater` and
  `mutants`, which could remove a project the other run was building.
- **Two mutation runs in one checkout built into one `target/mutants`,**
  each the other's mutant.
- **Vitest's browser server listened on 63315 by default,** moving to the
  next port if that one was taken. A concurrent run racing for the same
  port can leave a browser waiting on the wrong server; one did, timing out
  at 60 s.

## Decision

- **Leases** (`scripts/leases.ts`). A check or mutation run that sizes itself
  by the machine holds a lease in the machine's store while it runs. Its
  share is the machine's cores and memory divided by the live leases, its
  own among them (`fairShare`). A check's pool asks for its share again,
  at most once a second, as jobs start, and clamps each job's measured cores
  to it. A share counts runs, not the load, so two pools settle at half
  each and neither swings with the other's load; when one ends, the other
  takes the whole at its next job. A lease whose process is gone counts for
  nothing and is removed. What a pool starts inherits its lease
  (`RUST_JS_LEASED`) and holds none of its own.
- **Locks** (`acquire`, `withLock`): a directory made atomically, its owner a
  process. One whose owner's process is gone is taken, as is one with no
  owner named 5 s after it was made.
  - The job times' read, change and write is done under the store's lock;
    past its wait, nothing is written, the times being a guide.
  - A checkout's `target/mutants` is one mutation run's at a time; another
    waits, and says so.
- **Pruning** bounds another checkout's stores only while no live lease is
  in it. They're counted in the budget all the same.
- **Ports:** Vitest's browser server takes a port the system gives
  (`api.port: 0`). Every other server already did: Vite's and Playwright's
  through `port: 0`, Next's through a probe.
- **The pool backfills** (#1762): when the next job in its longest-first
  queue doesn't fit the room left, the first one after it that does starts,
  so free cores or memory aren't left idle. When nothing runs, the first
  job starts alone, as one heavier than the machine always has.

## Consequences

Two `check:fast --all` runs started together both pass, in 497 s and 511 s,
at a load that averaged 1.6 times the cores and peaked at 2 times them: half
the load, at the same wall times. One alone, backfilled, took 268 s against
its usual 322 s. docs/dev-loop.md has the times.
A run alone keeps the whole machine. A lease is per process, not per
checkout, so two runs in one checkout each take their share as well.

## Amendment: tracked source-owner mutations (#1848)

[ADR 1154](1154-source-mutations-run-in-isolated-workspaces.md) extends the
existing runner to isolated ECMAScript/TypeScript module inputs, with actual
load evidence, unchanged-source controls, per-workspace package aliases and
the same lease, lock and target isolation. Generator chains use existing
build workers; pure module tests use existing test slots.

Amended (#1767): a mutation run took its share of the cores (`ownShare`) but sized its builds and its tests' memory by the whole budget, so beside another run it planned for memory its neighbour held. Both now come from one part of the machine, `ownPart`: `ownShare` of the cores and `ownMemory` of the memory budget, which `compilerBuildsAsked` and `testsMemory` read.

## Amendment: one heavy run at a time (Tu's rule, 2026-11-24)

Where agents share a machine, as the Mac mini's and the M5 Pro's coordinators each run two, a fair share of the cores still slows every run: two checks at half the machine each take about twice as long as one alone, so neither lands sooner. The rule is now **one heavy run at a time on a machine**, built on the lease:

- **A lease is taken with the machine's turn** (`turnLock`, a lock beside the leases' store). A check, a push (its whole run, its check and mutants inheriting it), a mutation run or a sweep built on them waits for the turn while another holds it, and says so each minute with the holder's process. What other agents do meanwhile is medium or light: reading, editing, single test files, small builds.
- **A lane's run (`RUST_JS_LANE=1`), background work, starts only where no run holds a lease,** and takes no turn. A run started after it goes on at once beside it. The lane runs at `nice -n 10`, and `sharers` doesn't count it against the run's share, while the lane counts the run.
- **What a run starts inherits its lease,** `RUST_JS_LEASED` naming the holder's process, which `sharers` doesn't count again.

The fair share stays for what still overlaps: a run beside a lane, or a lane beside a lane.

Measured on the M5 Pro, 18 cores, quiet and warm (2026-11-24). Each medium loop was a `cargo build` after one file's change plus two single test files, about 17 s:

| Run | Wall time |
|---|---|
| `check:fast --all` alone | 180.4 s and 189.9 s (mean 185.2 s) |
| Beside a loop of medium work at `nice -n 10` | 191.3 s (+3.3%), 11 loops done beside it |
| At cores − 2, beside the same loop | 204.7 s (+10.5%), 13 loops |

So the heavy run keeps the machine's whole width, and what runs beside it runs niced. Leaving cores spare costs the heavy run more than it gives the work beside it.

## Amendment: the turn has an order, and a push goes first (#2516, 2026-11-24)

The turn had no order: each waiter polled every 25 ms, and whichever polled
first after it was let go took it. On 2026-11-24 the worker-04 agent's push of a
fix for a red `main` waited 34 minutes behind a subagent's `--retire`, then
behind that subagent's next one, started in the moment between.

- **Pushes go next.** A run waiting for the turn writes what it is and
  since when in the waiters' store beside the leases (`waiterStore`), and
  takes the turn only where it's next (`nextWaiter`): a push first, then
  the longest waiting. A waiter whose process is gone counts for nothing.
- **Long runs yield between batches.** A mutation run lets the turn go
  where a push waits (`pushWaits`, `yieldToPush`): its workers take no new
  batch, those running and their tests end, the turn and the lease go to
  the push, and the run waits for them again as it first did, since then,
  so it's next after the push and before a run that began to wait later.
  A retirement does so between names, the name before judged first.
  Neither stops mid-batch, so no work is lost.
- **Measured** by the push's line: its wait for the turn is its first phase,
  `turn <s>`.

Held by test/leases.test.ts: "a push waiting goes before a run that waited
longer, and the rest by how long each waited", and "a run of three batches
lets a push have the turn between two, and finishes its third after it",
each of a run calling `yieldToPush` itself, a mutation run's pool
(`runYielding`, which the runner's pool is) and a retirement's names
(`yieldBetween`). Mutations `turn-order-ignored`, `push-not-first`,
`push-yield-never-made`, `mutation-run-never-yields`, `names-never-yield`,
`retire-never-yields`, `mutation-pool-unyielding`;
`heavy-runs-at-once` and `lock-absent-taken-for-stale` retargeted.

## Amendment: a heavy run's limit is of its run, not its wait (#2517, 2026-11-24)

AGENTS.md asks every local command for a timeout about twice its usual
time. A heavy run's `timeout` counted its wait for the turn too: on the M5
Pro, beside a `--retire`, `timeout 900 bun scripts/mutations.ts
native-run-kept-past-given-floor`, one mutant and about 5 s of work, was
killed at 900 s still waiting; run again with a longer limit, it waited
24 minutes, then ran in seconds. A limit that fits the run kills a run that
never started, and one that fits the wait guards nothing.

- **`--limit=<seconds>`, the run's own.** Every heavy command, `bun run
  push`, `check:fast` and `scripts/mutations.ts` (`--retire` too), takes
  it, read by the lease (`runLimit`, refused unless one number of seconds
  above 0, before any wait) and armed once the turn is taken: a watcher of
  its own (`watchLimit`, in a process apart, as a push's `spawnSync` of its
  check blocks the push's own timers) counts the run's time but while it
  waits for the turn again, a yield's to a push, and past the limit tells
  the run and all it started to end, kills what hasn't 5 s on, and says it
  was the run: `<kind>: past its limit, <s> s of its run against
  --limit=<s>, its <s> s waiting for the machine's turn not counted:
  stopped, with what it started`. An outer `timeout`, where one is still
  wanted, is the wait's bound and the run's together. One way: no
  environment variable beside the flag, which a run's children would
  inherit.
- **The wait is said apart.** A run's wait, its first and each after a
  yield, is said as the turn is taken, past a second, and is its line's
  first phase, `turn <s>`, written by the lines' one writer
  (`scripts/devTimes.ts`, from `turnPhase`): check:fast's and the
  mutation runner's lines, not only the push's. Their times said against
  their usual leave it out, so a wait reads as a wait, not a slow run.
- **A run in its holder's lease says no turn.** `holdLease` returns
  `undefined` there, not 0: push run again from the rebased tree, in its
  first's lease, wrote a second `turn 0s` on the line
  (`turn 0s, rebase 4s, gate 0s, turn 0s, rebase 3s, ..`).

Held by test/leases.test.ts: "a run's limit counts its run, not its wait
for the machine's turn" (a run and a lane, each of a 2 s limit, waiting
3.5 s, then running), "a run past its limit once it has the turn is
stopped, with what it started, and says it was its run", "a run's wait for
the turn again, after it let it go to a push, isn't counted against its
limit", "a run's line says its wait for the turn first, and a run in its
holder's lease says none", and the flag's form. Mutations
`limit-armed-before-the-wait`, `limit-counts-a-yields-wait`,
`limit-spares-what-it-started`, `limit-never-armed`,
`turn-said-of-a-leased-run`, `turn-left-off-the-line`.

## Amendment: a check yields between its jobs too (#2585, 2026-11-25)

Only a mutation run and a retirement let the turn go. A check that held it
kept it to its end: three pushes waited about 1,600 s each behind #2403's
local `check:fast --all`, past 3,600 s, and the Mac mini's pushes waited
24,495 s for the turn in about 8 h.

check:fast's pool now does as a mutation run's does. Where a push waits
for the turn the check took itself (`pushWaits`), it starts no job more;
once those running end, the turn goes to the push (`yieldToPush`), and the
pool goes on after it, no work lost. A push's own check holds no turn of
its own, so it never yields. Measured first, the pool simulated on this
machine's 18 cores with its last day's 595 jobs as the job-times store has
them, longest first, the makespan 523 s, a push arriving at a uniform
moment:

| A push's wait | mean | p50 | p90 | max |
|---|---:|---:|---:|---:|
| behind the whole check, as before | 262 s | 262 s | 471 s | 523 s |
| at its jobs' ends | 55 s | 40 s | 119 s | 171 s |

The wait is now the longest running job's rest (the rows a change names,
`cargo test`, the change's mutations), not the check's rest, however long
the check runs. Held by test/leases.test.ts' "a run of three batches lets
a push have the turn between two, and finishes its third after it
(check)"; mutation `check-pool-never-yields`.

## Amendment: a lock is let go by its holder alone, and a stale one removed by one taker (#2613, 2026-11-26)

On the M5 Pro two runs held the machine's turn at once, twice: a Holodeck
shard through the review repo's `turn-run.ts`, alive and running, and a
build that had taken the turn after it, one second after another waiter.
Three ways let a lock go that wasn't the releaser's to let go:

- **A release removed the lock whoever held it.** `acquire` returned
  `() => rmSync(lock)`, with no look at `lock/owner`.
- **A holder's release ran twice.** `holdLease` lets its turn go on a
  signal and again as the process exits, and the signal's handler exits:
  the second call removed the turn again, the next holder's where it had
  taken it between. A run that let the turn go to a push (`yieldToPush`)
  kept its spent release meanwhile, which a signal's handler or the exit
  could run again once it had the turn anew. Bun runs a signal's handler
  only once a synchronous wait ends, so a run told to end as it waits for
  the turn again ends only once it has it, and lets it go then.
- **Every waiter that found the lock stale removed it.** Two that asked
  its state together each removed it; the second removed what the next
  holder had made of it in between, and both held it, in one second.

Now:

- **A release is spent once called, and removes the lock only while it
  names this process** (`releaseOwn`). It needs no rename to be atomic: no
  process but its owner removes a lock whose owner lives (below), so a lock
  that names this process as it's checked is still this process's as it's
  removed. The spent release covers `yieldToPush` and every other path that
  could call one twice, so `yieldToPush` needs no reset of its own, which
  no test could tell from the spent release.
- **A stale lock is removed by one of those that found it, and only while
  it's that stale lock** (`removeStale`). Its owner file is taken aside by
  a rename, which one taker wins; the lock is removed where what the file
  names is gone, and the file put back where it names a live process, a
  lock made anew since it was found stale. A lock that names no owner 5 s
  past its making, its maker gone between `mkdir` and naming itself, is
  marked abandoned instead, by an owner file of no process (`0`) made only
  where none is, and the next taker that finds it removes it as above. A
  maker names itself only where no owner file is (`wx`), so one marked
  abandoned before it named itself isn't taken; it waits and takes the next.
- What remains: a lock's owner file aside for a stale check's instant (a
  lock made anew between two takers' looks at it) reads as naming none, so
  its owner's release within that instant would leave it, and a process
  killed in that instant leaves it to the 5 s rule. Each needs three events
  within microseconds. A checkout whose `leases.ts` predates this one still
  releases and removes as before; the review repo's `turn-run.ts` reads the
  main checkout's, so the fix holds there once that checkout has it.

Held by test/leases.test.ts: "a lock's release lets it go once, and only
while it names this process", "of two waiters that find a lock let go or
stale in one instant, one takes it and the other never removes it" (the
second waiter's whole take run as the first asks the lock's state), and
"a run told to end while it waits for the turn it let go to a push leaves
the push's turn alone". Mutations `lock-released-whoever-holds-it`,
`lock-released-twice`, `stale-lock-removed-by-each`,
`stale-check-keeps-a-live-owner`, `ownerless-lock-never-taken`;
`lock-held-past-its-owner` and `lock-absent-taken-for-stale` retargeted.

## Amendment: a check's job yields between its batches, on its check's turn (#2585, 2026-11-29)

A check yielded only between its jobs, and only while it had jobs still to
start. Its job of the change's mutations is one job, the longest, so it
starts first and ends last, alone at the check's tail: on #2403's branch,
582 files and 4,365 mutations at `--jobs=4`, every other job had ended
within about 9 min and that one ran on past the check's 3,600 s limit, with
three pushes waiting about 1,600 s each behind it. Inside the check the
mutation runner yields nothing: it runs in the check's lease
(`RUST_JS_LEASED`), so `holdLease` keeps no turn of its own there, and
`pushWaits` was false.

Now **the check keeps the turn, and its job pauses on it**. Only the turn's
holder ever takes the turn or lets it go, so two never hold it at once, the
hazard of #2613:

- **A check lends its turn to its jobs.** check:fast takes it with
  `holdLease("check", { relays: true })`, and its lease says so (`relays`).
  A push's own check takes no turn of its own (it runs in the push's lease),
  and the push's lease lends none, so a push's check's job never pauses: it
  would wait for a resume that nothing gives.
- **How a job learns a push waits.** A run in its holder's lease keeps the
  holder (`holdLease`'s `lent`). Its `pushWaits` is true where the holder's
  lease lends its turn and a push other than the holder waits for the turn.
  The holder's lease is written only while it holds the turn, so it lends
  nothing while it has let the turn go. The mutation runner's pool
  (`runYielding`) is unchanged: between its batches, with none running and
  their tests ended, it calls `yieldToPush`.
- **How it pauses.** In a run in another's lease, `yieldToPush` pauses
  (`pause`): it writes a mark naming its holder in `pausedStore`, beside the
  waiters' store, and waits until the mark is gone. It takes and lets go of
  nothing.
- **How the check hands the turn over and takes it back.** check:fast's pool
  asks every 250 ms while it runs, its last jobs too, after the last has
  started (`yieldWhenPaused`). Where a push waits and every running job has
  paused, or none runs, it lets the turn and its lease go, waits for the
  turn again as before (`yieldToPush`), and only then resumes its jobs by
  removing their marks. Where a job still runs, the push waits for it, as
  for any job's end. Where no push waits any more, killed or gone, the
  paused jobs are resumed at once. The pool starts no job while a push
  waits. A check that ends, killed too, ends its paused job with it
  (test/child.ts' `guarded`).
- **Limits.** The check's `--limit` already leaves out its waits for the
  turn again (`watchLimit`). A job's own clocks now do too: its stop at its
  timeout, its `ok` line and its time in the machine's job times are its run
  less the check's yields while it ran (`ranFor`). Otherwise a job paused
  1,600 s would be stopped for the push's time, and its next run given time
  by it.

So a push waits behind a check for at most the batches running in its job
of the change's mutations, and the jobs beside it, not for the job whole.
To measure on a real check: a push's line's `turn <s>` behind a check
whose mutation job runs.

Left to a follow-up, #2651:

- **A retirement's waits.** `--retire` yields between its names, never
  before its first, so its controls never yield, and a one-name retirement
  never yields at all. A name's own work, its suite (a check:fast in the
  retirement's lease, which lends it no turn), its port and its crate
  corpus, is about 700–1,000 s, the 690–993 s that four pushes waited.
- **A paused or yielding mutation run keeps its checkout's
  `target/mutants.lock`.** A push from the same checkout would wait on it,
  as it already does behind a standalone mutation run's yield.

Held by test/leases.test.ts:

- the yield test's fifth form, "... finishes its third after it (job)", a
  check whose one job is a mutation run's pool in its lease;
- "a check's paused job waits for a job beside it that doesn't pause, and
  goes on when the push stops waiting";
- "a push's own check's job never pauses for another push" (now "a push's own check never pauses for another push, between its jobs", #2651);
- "a check's job paused for a push isn't stopped by its timeout, and its
  recorded time leaves out the wait";
- "a check's job lets each of two pushes have the turn once, between its
  batches, and goes on after each, never two holding it": each mark, the
  check's job's and the pushes', is said with the turn's holder at that
  moment, and the whole order is asserted. Each push has the turn once,
  between two batches, the job paused and the check's lease let go while
  it does, and the check has it again before the next batch.
- "... let the turn go through leases' own" now also pins check:fast's
  `relays`.

Mutations `leased-run-never-pauses`, `relays-never-written`,
`pause-under-any-holder`, `job-resumed-before-the-turn-again`,
`check-yields-beside-a-running-job`,
`paused-job-never-resumed-without-a-push`, `check-starts-jobs-past-a-push`,
`check-tail-never-yields`, `check-lends-no-turn` and
`job-time-counts-its-yield`. `check-pool-never-yields`,
`push-yield-never-made` and `limit-armed-before-the-wait` are retargeted.

## Amendment: a push is refused beside a run of its own checkout, and a yielded run's checkout is in use (#2651, 2026-11-29)

Since #2585 a check, as a mutation run and a retirement did already, lets
the turn go to a push between its jobs, and waits for it again. Two things
of its checkout went unguarded while it waits:

- **A push of the same checkout ran under it.** It rebases the checkout and
  rebuilds what the run judges: its tree, which a run's tests and corpus
  are read from; `target/debug`, `std/` and the runtime; and
  `target/mutants`, where the push's own mutations remove the run's
  workspaces and write its results, beside a crate snapshot of the old
  tree. The run, once it has the turn again, went on with another tree's.
  A paused or yielded mutation run keeps `target/mutants.lock`, so where
  the push's own mutations came to it, they waited 6 h for it instead.
  Letting the lock go would only trade that wait for wrong verdicts.
- **Its stores were pruned.** A yielded run lets its lease go, and another
  checkout's pruner bounded a checkout's stores whenever none of its runs
  held a lease (`leasedIn`): a crate's project mid-build could go.

Now:

- **A waiter says its checkout** (`Waiter.checkout`), and a checkout is
  in use while a run of it holds a lease or waits for the turn (`inUse`,
  where `leasedIn` was), a run yielded to a push among them. That
  doesn't count this process or its holder: a push's own check is its
  push's. The pruner bounds another checkout's stores only where none is
  (`targetStores`).
- **A push asks first** (`busyCheckoutRefusal`), before it waits for the
  turn or takes it. Beside a run of its own checkout it is refused at once,
  exit 2, naming each run: `push: this checkout's mutations run, process
  <pid>, is waiting for the machine's turn: a push rebases this checkout
  and rebuilds what that run judges, its tree, its compiler and
  target/mutants, under it; let it end or stop it, then push (#2651)`. A
  push run again in its first's lease is its first's, and isn't asked.
  So no run yields to a push of its own checkout, and the lock is never
  let go. A run of the checkout started after the push began to wait waits
  behind it, and runs on the pushed tree.
- Waiting instead, without the push's priority, was rejected: the push
  would wait, saying nothing, for the run's whole hour.

Held by test/leases.test.ts' "a checkout is in use while a run of it holds
a lease or waits for the turn, and its stores aren't bounded then" and "a
push beside a run of its own checkout, leased or yielded to a push, is
refused at once, naming it; beside another checkout's it isn't". The
second uses a real run that holds a lease, then yields to a push stand-in,
and pins push.ts' call before its `holdLease`. Mutations
`waiter-checkout-unwritten`, `in-use-ignores-waiters`,
`push-beside-its-checkouts-run` and `pruner-ignores-a-yielded-run`;
`push-not-first` retargeted. The retirement's yields, #2651's other part,
are the next amendment's.

## Amendment: a retirement lends its turn, and a run that lends it lets it go once what it runs has paused or ended (#2651, 2026-11-29)

A retirement yielded only between its names (`yieldBetween`), never
before its first. So its controls never yielded: the compiler build, the
port, the unit tests and the crate corpus. A one-name retirement never
yielded at all. And each name's work, its suite (a check:fast in its lease)
plus the port and crate corpus beside the next name's suite, was about
700–1,000 s, the 690–993 s four pushes waited.

Now **one rule serves every run that lends its turn**, a check and a
retirement alike, and it lives in `holdLease`'s `relays`:

- **It starts nothing while a push waits.** check:fast's pool starts no
  job (`next`), as before. Each child a run starts through test/child.ts'
  `run` waits for the turn to be free first (`turnFree`). That is nothing
  to wait for, so not even a turn of the event loop, unless the run lends
  its turn and a push waits.
- **It lets the turn go once each child process has paused for it or
  ended** (`relayTick`, each 250 ms while it lives, `relayed` the
  decision). Its children are `ps`'s, but the `ps` itself and its limit's
  watcher (`childrenOf`, `limitWatcher`). A child the rule doesn't know
  of can only keep the turn from going, never let it go while work runs.
  It takes the turn again, then resumes them, as #2585's check did; its
  pool's own yielder is gone. Where no push waits any more, those paused
  are resumed at once.
- **A run in its holder's lease that relays, a retirement's suite check,
  pauses once it has no child process**: its jobs have ended and it
  starts none more. Its holder, the retirement, lets the turn go once
  that check has paused and the name before's port and crate corpus
  beside it have ended. A push's own check also relays, but its push
  lends nothing, so it never pauses.
- **A run pauses only for the holder that is its parent** (`process.ppid`).
  Every job's `RUST_JS_LEASED` names the run that holds the turn, so a
  grandchild paused for it, a job of a retirement's check or a mutation run
  a check's test starts, would wait for a holder that waits for its own
  child to pause: no push would ever have the turn. It was latent in
  #2585's protocol; the grandchild test failed on it.
- **A guarded command's watcher is no child of the command**
  (test/child.ts' `guarded` forks it twice). Each guarded command had one,
  so a retirement's check, spawned guarded, never had none, and never
  paused. Since #2637 the watcher waits on its runner's pipe rather than
  asking each second, still forked twice
  ([1211](1211-a-guarded-command-waits-on-its-runners-pipe.md)).
- **Clocks are the run's own.** `ownClock` is a run's time less what it
  spent yielded to a push. A paused run runs nothing across its pause, so
  it counts none. It sets a child's deadline (test/child.ts' `spawned`
  re-arms it for the yield), so a retirement's 40 min on its suite counts
  no push's time. It also sets a check's job's timeout, line and job time, and each
  retirement step's time (`retirePhase`).
- **`yieldBetween` is gone**: the retirement lends its turn instead, which
  covers between its names and much more. A mutation run's pool still
  yields between its batches itself (`runYielding`), and lends nothing.

So a push waits behind a retirement for its longest step that can't
pause: a compiler build, the port about 60 s, the unit tests about 100 s,
the crate corpus about 120 s, or its check's longest running test file.
Before, it waited for a whole name or all the controls.

Held by test/leases.test.ts:

- "a run that lends its turn lets it go once each child has paused or none
  runs, and in its holder's lease pauses once none runs": the decision, and
  `childrenOf` without the `ps`;
- "a retirement lets a push have the turn before its first name and between
  its suite's jobs, once what runs beside them ends, never two holding it",
  the stress test in #2585's shape. A retirement with a `--limit` runs a
  control, then a "judged" child beside a suite check of two jobs. A push
  waits during the control, and a second while the suite's first job runs.
  Every mark is said with the turn's holder at that moment, and the whole
  order is asserted. The first push has the turn after the control, before
  the name. The second has it only after the suite has paused and the
  judged child has ended. Each push has it once, and the retirement has it
  again after each.
- "a check's grandchild never pauses for it; the push has the turn once the
  job ends";
- "a child's deadline leaves out the time its parent yielded to a push";
- the pins of the retirement's `relays` and `retirePhase`'s `ownClock`.
- "a push's own check never pauses for another push, between its jobs",
  #2585's test of a push's check's job, now of the check itself. Its job
  pauses for no grandparent, and a check that paused between its jobs,
  its push lending nothing, would wait for ever.

The three process tests failed on the code before. The yield test's "names"
form is gone, with `yieldBetween`. Mutations `lent-run-pauses-beside-its-children`,
`holder-never-relays`, `pause-for-a-grandparent`,
`watcher-counted-as-a-child`, `probe-counted-as-a-child`,
`own-clock-counts-the-yield`, `deadline-counts-the-yield`,
`spawn-past-a-waiting-push`, `guard-a-child-of-its-command`,
`retire-phase-counts-the-yield`; `leased-run-never-pauses`,
`check-yields-beside-a-running-job`,
`paused-job-never-resumed-without-a-push`, `retire-never-yields` and
`child-timeout-before-io-drain` retargeted; `names-never-yield`,
`check-pool-never-yields` and `check-tail-never-yields` removed with their
sites.

## Amendment: what the leases share is what the machine has free, and a job's work its share (#2684, 2026-12-04)

The leases divided the machine's every core, so work outside rust-js, the
M5 Pros' NativeLink helper's build actions, ran beside a check that took
them all, and what each of a check's jobs started, Cargo's builds, the
mutations' tests, sized itself to the whole machine again. Now a run in
the lease sizes by the cores less what the work outside rust-js's runs
keeps busy, measured as it goes, and check:fast's pool tells each job the
cores it counts it holding: [0000](1217-a-runs-cores-are-what-the-machine-has-free.md).


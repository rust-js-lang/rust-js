# 0000. A run's cores are what the machine has free, and a job's are its share

Date: 2026-12-04.

Status: accepted (#2684). It amends
[1146](1146-concurrent-checkouts-share-the-machine.md): the leases still
divide what rust-js's runs may use among them, and now what they divide
is the machine's cores less the work outside them. A job's own work is
sized to the share its pool gives it.

## Context

`machine()` (scripts/shard.ts) answered `availableParallelism()`, every
core, and `check:fast`'s pool divided that only by the live leases. It
couldn't see two kinds of work:

- **Work outside rust-js.** The pool runner's Holodeck jobs take the
  machine's turn (stargazer-laminar-review's `turn-run.ts` calls
  `holdLease`), and the runner claims nothing while a lease or a waiter is
  live, so they never overlap a check. The M5 Pros' NativeLink helper is
  different. It runs up to 7 build actions for other Macs, its 12 GiB
  Scala.js links among them. `turn-run.ts` pauses it for Holodeck's runs
  but nothing pauses it for rust-js's. A push's check there ran at a load
  of 42 to 57 on 18 cores, and `intervals-shadow`, `lowering-functions`
  and the twin net were stopped at their limits.
- **The check's own nested fan-out.** The pool counted each job at its
  measured cores, but what a job started sized itself to the whole
  machine: `RUST_JS_LEASED` gave it `ownPart` 1, the whole machine, and
  Cargo and Rust's test harness take every core unless told. On the
  15-core Mac, quiet, a check of a compiler change that selected
  everything (5694afda4 on its parent, no test map) ran 742 s at a load of
  25 (median), 32 (90th percentile) and 34 (peak). Clippy, `cargo test` and
  the crates for WASI, each counted as about 2 cores, ran rustc on all 15,
  7 to 10 runnable threads past the pool's count for six minutes. The
  mutations' job, counted as 4, ran a test on every core beside its
  builds. A no-change `--all` was milder: a load of 19 (median) and 22
  (peak).

## Decision

**One owner, `machine()`, answers how many cores a run may use:**

1. **The cores its starter gave it.** These come in `RUST_JS_CORES`,
   which the run that starts the work sets (`coresGiven`). A malformed
   value is refused.
2. **Else, inside the machine's lease** (`RUST_JS_LEASED`, the runs that
   size themselves by the machine, ADR 1146), the machine's cores less
   what the work outside rust-js's runs keeps busy, to the nearest core.
   `othersBusy` reads `ps` and counts every process's CPU seconds between
   two readings, but not those of this run's tree, of the lease holders'
   trees (the leases count those already), or of the kernel (pid 0, the
   run's own I/O among its work). `othersWatch` reads twice, 250 ms apart,
   when first asked, then again at most every 2 s, so a run that asks as
   it goes follows the work beside it.
3. **Else, every core.** This covers a test run by hand, light beside a
   run, and a CI runner's suite, which holds no lease. `ps` is never
   read there, so none of them pays for the measurement, and a `bun test
   --parallel` file never counts its siblings as other work.

**`check:fast`'s pool:**

- **Starts each job in the cores free as it asks.** It passes
  `{ all, free: () => machine().cores }`, not a count fixed at the start.
- **Tells each job the cores it counts the job holding**, rounded up
  (`coresEnv`). The same number goes to rust-js's runners in
  `RUST_JS_CORES`, to Cargo's builds in `CARGO_BUILD_JOBS` and to Rust's
  test harness in `RUST_TEST_THREADS`. So every runner that sizes itself
  through `machine()` or `atOnce` (the mutations' tests and builds, the
  crate corpus, a test file's own compiles, parts.ts) sizes to that job's
  share.
- **Counts a job said to fan out to more than a core at least at that
  count**, whatever its last runs measured. The job starts as much as it
  is told, so measuring it down would starve it. The change's mutations,
  measured at 1.2 cores over runs of a few, were told 2 for a run of 96 in
  this change's own push. It ran two tests at once and was stopped at its
  limit. The job is now said to need half the cores, as the crate corpus
  is, or its builds if more.
- **Tells the last job to start the room nothing queued will take**, as
  well as its own count. A job started while others still wait is told its
  count alone, so the jobs never hold more between them than the room.
  Without this, a job running alone on a quiet machine was slower than
  before the caps (#2684, measured after this decision first landed). The
  crate corpus, told 7 of 15, took 21.5 s and 21.5 s where it took 20.1 s
  and 20.4 s with every core. Clippy, told 2 after a touch of
  `rust-js-program`, took 3.5 s and 3.7 s against 3.2 s and 3.1 s, and
  `cargo test` 5.7 s and 5.8 s against 5.4 s and 5.3 s. Told every free
  core, the crate corpus took 20.4 s and 20.3 s against 20.7 s and 20.7 s
  uncapped, and clippy 3.2 s and 3.1 s against 3.2 s. Within a whole check
  nothing changes but for its last job: the crate corpus's 3 min 19 s
  beside everything else, against a usual 57 s, was the work beside it,
  not its cap, since it takes 21.5 s alone capped.

**What stays on the machine's own cores** (`allCores()`):

- How the check cuts its work: corpus and net parts, and the rows a change
  names. A part's name (`corpus 3/15`) and its usual time stay the same
  however busy the machine is, and so does the selector's cost of a case
  (`costsOf`, `budgeted`).
- What a load is a multiple of (`loadScale`).
- What a test process's memory share divides by (`testShareBytes`).

**Why it isn't a knob.** The issue suggested a `RUST_JS_CORES` that people
set. Nobody would set it on the right machine at the right time. The
measured answer covers both the helper and anything else. The variable is
kept only as the channel from a pool to its jobs, the one way a share
crosses a process boundary, just as `RUST_JS_LEASED` and
`RUST_JS_LOAD_SCALE` do. Case ([0262](0262-when-rust-and-js-disagree.md)):
none. This is the development loop, not the compiler's output.

**What it doesn't do.** It doesn't pause the helper. Pausing it as
`turn-run.ts` does would need its CLI and mac-cluster's agreement to put
that in the turn's one owner, `holdLease`. A run started by hand outside
any lease doesn't measure.

## Consequences

Measured on the 15-core, 24 GB Mac, with 7 threads spinning beside the
check (about half the cores, standing in for the helper), at 3cf7d1fe4.
Two checks were measured. The first is `--all` on `main` with no change.
The second is a compiler change that selects everything, nets and
mutations included: 5694afda4 on its parent with no test map, the
mutations' record cleared before each run.

| | load median | 90th pct | peak | runnable threads 90th pct | wall | stopped at a limit |
|---|---:|---:|---:|---:|---:|---|
| `--all`, quiet, before | 19.2 | 21.1 | 22.2 | 26 | 272 s | none |
| `--all` beside the burner, before | 24.9 | 28.2 | 32.2 | 32 | 537 s | none |
| `--all` beside the burner, after | 18.6 | 20.8 | 23.4 | 25 | 599 s | none |
| the change, quiet, before (caches cold) | 25.0 | 32.4 | 34.0 | 39 | 742 s | `mutation-changes` |
| the change beside the burner, before | 26.3 | 29.2 | 31.7 | 32 | 679 s | `mutation-changes` |
| the change beside the burner, after | 15.0 | 21.5 | 24.0 | 25 | 1,107 s | `mutation-changes`, `parts` |

- **Beside the burner, the load fell from 1.7 times the cores to 1.0–1.2.**
  Before, the check took about 11 cores' worth of time, and the burner got
  only its 7 threads' share of 26. After, the pool ran in what was free
  (8 to 12 cores, 8.9 on average, for the change; 8 to 13 and 10.2 for
  `--all`) and left the burner more of its 7.
- **The check is slower beside work that keeps half the machine busy**:
  `--all` took 599 s against 537 s, and the change 1,107 s against 679 s.
  The time it lost is the time it took from the work beside it before.
  The change's own CPU, 7,600 core-seconds, needs at least 850 s on 9
  cores.
- **Two stops weren't load.** test/mutation-changes.test.ts gave its
  `mutations.ts --typecheck=HEAD` a fixed 60 s. In a check of a change to
  three mutation lists that takes 39 s alone, so it failed before and after
  alike, quiet too. It's now `underLoad`. test/parts.test.ts asked
  parts.ts for 3 parts at once of whatever machine it had. Its job's share
  is now 1, so it gives its child the 4 cores it reasons about.
- Mutations `cores-others-unsubtracted`, `cores-given-ignored`,
  `cores-others-counts-ours`, `cores-others-counts-kernel`,
  `cores-others-own-children-only`, `cores-others-read-once`,
  `cores-others-read-each-ask`, `cores-env-cargo-untold`,
  `cores-env-rounded-down`, `pool-room-counted-at-start`,
  `pool-job-untold-its-cores` and
  `pool-said-fan-out-measured-down` and `pool-unclaimed-room-kept` hold
  it.

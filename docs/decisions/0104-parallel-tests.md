# 0104. The tests run side by side, each native program built once

Status: Accepted. Extends [0017](0017-differential-testing.md) and [0088](0088-corpus.md).

Case: N ([0262](0262-when-rust-and-js-disagree.md)).

## Context

`bun test` took 285 seconds, one file after another. Bun runs test files
side by side with `--parallel`, a worker for each core, and that took 153
seconds and failed 21 tests:

- **Bun's five seconds.** A test that takes three alone takes more beside
  thirteen others.
- **Playwright refused to run.** A worker says it's Jest's
  (`JEST_WORKER_ID`), and Playwright won't run inside Jest.
- **The compiler went missing.** Each file built it, `cargo build`, and
  Cargo links `target/debug/rust-js` again even when nothing's changed,
  so for a moment it isn't there for the other files.

And the workers mostly waited: the CPUs were a seventh busy. A native
program's binary is new each run, and macOS checks each new one as it
first runs, which takes half a second where building it takes a tenth, one
at a time for the whole machine. The corpus, serde's cases and the
generated programs built each of theirs every run.

## Decision

**`bun run test` runs the files side by side** (`bun test --parallel`),
the slowest first, by how long each took last time
(`target/test-timings.json`); `bun run test:serial` runs them one after
another.

- **A test may take a minute** side by side (`test/setup.ts`, loaded
  before each file), and one after another by `--timeout`
  (`test:serial`): Bun loads the setup once then, and sets each file's
  back to its five seconds. A bare `bun test` has those five.
- **The compiler is built once for the run, before Bun starts:** `bun run
  test` and `test:serial` build it, then run Bun with it given,
  `RUST_JS_COMPILER`, so every process of the run has it from the start,
  and nothing builds it again. Set later, by a test file, a child it
  spawns wouldn't have it: Bun gives a child the environment it started
  with. A file that built nothing ran the formatter, and a file its tests
  in a `bun test` of their own, which each built it, and Cargo took it
  away from the files beside them. Found in review.
- **A bare `bun test` builds it too** (`buildCompiler`, from
  `test/setup.ts`, before any file's tests): the first file builds it,
  and the others wait for it. The build is claimed (`once`), by a
  directory of the run's own, `target/tests-build/<run>`, the run being
  its workers' parent by pid and when it started: made whole, with its
  process's pid in it, and moved into place, which only one can do. It's never taken over: a build that
  failed, or whose process ended, is an error for the others, and so is
  waiting ten minutes, and a run's claim is no other run's.
- **A native program is built once, not once a run** (`nativeBinary`): its
  binary is kept in `target/native-cache/`, named by a hash of rustc's
  version, its flags, its source and where it is, since
  `include!("cases.rs")` is of the file beside it, and the libraries it
  links; and used again while none of what it was built from changes.
  That's also what rustc says the build read, its dep-info: each file an
  `include!`, a `mod` or an `include_str!` reached, however deep, whose
  hash is checked each time, and each variable an `env!` read. A new
  build is kept beside those before, which stay: another file may be
  running one.
- **A wrapper is where its text says** (`contentDirectory`), so the same
  program is the same kept binary in any run: a corpus case's includes
  the case where it is, so what it reads beside it is found as the JS's
  compile finds it, serde's cases are copied beside theirs, and a
  generated program is written where its text says. Two files
  building one program write one source, so it's replaced whole, a new
  file moved into place (`writeWhole`), never rewritten as the other's
  rustc reads it. A binary's
  first run may take a minute, not ten seconds: it waits its turn to be
  checked.
- **A file is what runs by itself,** so one taking most of the time is
  split by what it tests: `crates.test.ts`'s Cargo tests are
  `cargo-workspace.test.ts`, `cargo-in-source.test.ts` and
  `cargo-react.test.ts`, sharing `test/crates.ts`.
- **Playwright is run without `JEST_WORKER_ID`.**

## Why

- **The time is the slowest file's, not the sum.** 60 to 70 seconds, with
  the cache warm, and 195 to 210 one after another; a first run, building
  every native program, 142.
- **A binary is the same program each time.** A native program's output
  is the oracle's, and it's run each time; only building it and its first
  check are saved, and a change to anything it's built from builds it again.

## Alternatives

- **Copying a case beside its wrapper,** so a generated program, written
  to a new directory each run, is one binary: it cut what the case reads
  beside it off, which the JS's compile still found. Found in review.
- **A lock, taken over when its holder has ended:** moving a lock aside
  can't tell whether another has just taken it over, and two held it.
  Found in review. A run's own claim is never another run's to take.
- **Replacing a kept binary with a newer build:** another file, given it,
  found it gone. Found in review.
- **Keeping each native program's output, not its binary:** it would save
  running it too, which takes no time, at the risk of an answer the
  program no longer gives.
- **Only the tests a change affects (`bun test --changed`):** Bun follows
  what the tests import, and no test imports the compiler; they run it.
- **Turning macOS's check off for the terminal:** it's the user's security
  setting, and the cache makes it matter only once.

## Consequences

- The files still wait on each other more than they compute: 180 CPU
  seconds take 60 to 70. What's left is mostly Cargo's lock of its package
  cache, and the native programs still built outside `nativeBinary`, a
  few in `crates.test.ts`, `link.test.ts` and `compiler.test.ts`.
- `target/native-cache/`, `target/native-sources/` and
  `target/tests-build/` grow with each program changed and each run; it's in
  `target/`, and removing it only costs building them again.

## Amendment: the corpus runs in parts beside the rest

The corpus is one file, `test/corpus.test.ts`, of 1,300 cases one after
another, so Bun runs it as one worker, and `bun test --shard` gives it to
one shard whole. On CI it was most of its shard's time, 787 to 1,462
seconds in the day's runs (2026-10-29, their `timings-*`), while the
shard's other files were done in about four minutes and three of its four
cores sat idle; twice running it stopped at the suite's 25-minute
deadline (`scripts/test.ts`), main red with nothing wrong. The compiler
hadn't slowed: 123 of its cases compiled in 11 and 12 seconds, by that
morning's compiler and by main's.

**`bun run test` runs the corpus in parts, each a process of its own,
beside the rest of the suite** (`RUST_JS_CASES=i/n`, `test/support.ts`),
as `check:fast` has: one for each two cores, `caseParts`, one answer for
both, and of a shard of `m`, its `1/m` of `m` times as many,
`caseShardParts` (`scripts/shard.ts`), so each part runs in exactly one
shard and what isn't a case, in the first part, in the first shard. The
rest is sharded by Bun as before, the corpus left out of it. Held by
`test/ci.test.ts`'s "each shard runs its share of a file of cases'
parts, each part once".

## Amendment: a native program is the checkout's, whichever target its tests run in (#875)

#875 asked for native programs' outputs to be kept by their sources, so a
comparison runs native Rust once. Measured on the 12-core M6 with each
binary kept, running them is not where the time is: of the corpus's 1,813
native runs took 6.1 CPU-seconds of a 28-second run in 12 parts, about
336; the points table's 105 batches 3.5 of about 156; the unwind table's
58, 1.3 of 120; the matrix's and the conformance table's slices 0.4 and
0.2 of about 110 and 70. Kept outputs would save under 2% of any of them, so
they aren't kept.

What was paid was the builds, about 0.18 CPU-seconds each, where a binary
was kept by a path that changes: `nativeBinary`'s key holds where the
wrapper is, as an `include!` of a file beside it reads there, and
`contentDirectory` put it under the tests' target, which a mutant's tests
and each test the test map records have their own of (`RUST_JS_TARGET`).
So each mutant built again every native program its tests ran: 5,804 of
the 10,782 mutations name corpus cases, 12,600 of them. And each recording
of the test map built 3,642 programs into the checkout's store, which it
shares, by paths deleted as each test ended: 2 GB left in a store held to
3 GB, evicting the programs the next check runs, which it built again,
322 CPU-seconds of the corpus's.

**The wrapper and the kept binaries are the checkout's `target/`**
(`checkoutTarget`, `test/packages-of.ts`), whatever `RUST_JS_TARGET` says:
nothing in them is the compiler's. A mutant's corpus cases run 20 to 30%
faster (one case 0.43 s to 0.34 s; seven 2.07 s to 1.49 s; sixty 16.6 s to
11.6 s), and the test map shares them as it meant to. The wrappers are a
store of their own, held to 64 MB and a week unused like the rest
(`test/kept.ts`); they grew without a bound. Held by `test/support.test.ts`'s
"a native program is kept once for any target, and built again by another
toolchain".

## Amendment: the native programs are the machine's (#1047)

The checkout's store held each worktree's builds, to 3 GB. The metamorphic
net builds about 14,000 programs, 7 GB (ADR 1104): a worktree's next
check pruned most of them, and every task, each in a worktree of its own,
built them all again, as it built the corpus's.

**The kept builds are the machine's, `~/.cache/rust-js/native-cache/`**
(`nativeCache`, `test/kept.ts`), held to 10 GB, the least recently used
going first and none kept below the disk's floor. A build is the same in
any checkout of the same sources, as `--remap-path-prefix` leaves the
checkout's root out of it; so what keys it is said from the root,
`<root>/` (`portable`): the wrapper's source and its place
(`contentDirectory`), the flags, and each file the build read. A library
a flag names, `--extern metamorph_lib=<rlib>`, is keyed by what it holds,
not its time: the net builds its `.rlib` anew on each run, so each of
`library`'s programs was built again every time. Held by
`test/support.test.ts`' "a native program is kept by what it was built
from, said from the checkout's root". The wrappers stay the checkout's,
64 MB. Below the disk's floor nothing is kept, a build there made in a fixture of the test's and used from it, a verified run not recorded (`mayKeep`); and the checkout's stores from before, `target/native-cache` and `target/corpus-cache`, are removed as the stores are pruned (`retiredStores`).

## Amendment: the files of cases through one pool, and the shard's compiler kept (2026-11-15)

Each test shard of a push's check ran its two corpus parts at once from
its start, one for each two of its four cores (`caseParts`), beside the
rest of the suite. In check 43700659375 they were each shard's longest
leg, 712–724 s: shard 1's rest ended at 396 s, and its two parts ran on
alone with two cores idle for 5.5 minutes; shard 2's rest ended at 592 s,
as long as its metamorphic sample, one file of one test at a time. The
browsers' files wait for both.

**A shard's files of cases, the corpus and the metamorphic sample, are
small parts through one pool** (`scripts/test.ts`): the corpus two parts
a core, the sample one, the sample's first, as each part of it is longer
(`casePoolParts`); as many at once as one for each two cores while the
rest runs, and every core once it has ended (`casePoolWidth`). The parts
are each shard's `1/m` of them, as before (`caseShardParts`). The
browsers' files still run after, on their own.

**The suite's debug compiler is the cache's where its sources haven't
changed**, as the release one is: `.github/actions/build-rust-js`,
`profile: debug`, keyed by build.rs's inputs, the one list of what the
compiler is made of (std/manifest.json among them, which the release key
lacked). Each shard built it again, 136 s of its longest leg, of a
checkout's new mtimes, where 38 of main's last 80 commits changed none of
its sources. `scripts/test.ts` builds the compiler only where
`RUST_JS_COMPILER` isn't given, as `buildCompiler` decides of a test.
Held by `test/ci.test.ts`.

## Amendment: the suite's shards are as many as its expected time needs (2026-11-19)

A push's check ran its suite on one machine for a small selection and on
two for anything larger, everything included. Of a change that selects
everything, that made `test` the check's longest leg: check 44459055794
(a6b13d280) ran 2 shards in 1,068 and 1,145 s, where its nets took at
most 10.3 min and its mutations 6.8. Now `plan` sizes the suite as it
sizes the mutations, by one rule, `fewestShards` (`scripts/shard.ts`):
the fewest of `TEST_SHARDS`, 1 to 6, each of whose shards, as
`scripts/test.ts` deals them, is expected within `SHARD_BUDGET_SECONDS`,
720 s.

A shard's expected time is its setup, `TEST_SHARD_SETUP_SECONDS`, 210 s,
plus its files' recorded seconds times `TEST_WALL_PER_RECORDED`, 0.49:
of everything, every suite file but the files of cases, whose pool the
factor holds, each the last run didn't time, a selection's that ran few,
by the timed ones' median.
Files are timed as they run beside each other on a shard's four cores,
with the files of cases in their pool beside them, so a shard's run is
about half their sum. Check 44459055794's shards recorded 1,826 and
1,875 s and ran in 873 and 927. Taking the recorded sum as wall time,
2e's mistake for the mutations, would plan the most. Of that check's own
times, kept as `test/fixtures/test-timings-44459055794.json`, everything
plans 4 shards, each about 663 s expected; held by test/shards.test.ts's
"a check's suite takes the machines its selection's expected time needs",
which also checks that 3 would be past the budget. Where no run's times
are kept, the count rule stands: one of at most 60 files and 400 cases,
two of more. A check started by hand, or the nightly, given `test_shards`
takes that many (`plan --test-shards=`). check.yml's test matrix is
`plan`'s `test_shard_list`, its `max-parallel` 6.

Mutations `test-shards-recorded-as-wall`, `test-shards-setup-uncounted`,
`test-shards-given-ignored`, `test-shards-of-the-timed-alone` and
`fewest-shards-any-under-budget`.

The times are the newest `TIMINGS_RUNS`, six, runs' that kept them, each
file's the newest run's that timed it (`timingsRuns`): one run's alone,
a selection's of a few files, left most untimed, and d1a21768d's check of
everything, the first sized so, planned 2 shards of the last run's. Six
runs' artifacts are about 100 KB more downloaded by `plan`, the shards
none. Mutation `test-timings-of-one-run`.

## Amendment: a shard's time is its measured parts, the pool among them (ioDG, 2026-11-19)

Check 44480685461 (896bcafd0), a selection of 394 files and 2,799 cases,
planned 3 shards at about 585 s each. They ran 516, 605 and 745 s, plus
37 to 98 s of setup. One more ran 16.8 min only because its
`playwright install` hung for 7.7 min. The deal was not at fault: the
shards ran exactly the files `plan` dealt them, 766 s of recorded time
each. The estimate was:

- **The times were lower than the files take.** Each file's time came
  from the newest of six runs that timed it, mostly checks of a few
  files, where little ran beside it. These shards recorded 3,635 s for
  the 2,298 plan expected, 1.58 times. A recorded time is a file's wall
  beside whatever ran with it, so it means nothing without that load.
- **The pool wasn't counted.** The files of cases were every shard's
  longest leg, ending 468 to 667 s into the run, 170 to 270 s after the
  rest, and the browsers' files ran 10 to 79 s after that. The 0.49
  factor had folded the pool into the files' times of one full run.
- **Setup was 37 to 98 s, not 210.**

Now each shard keeps what its run measured beside its files' times,
`shard` in its `test-timings.json` (`ShardRun`, scripts/test.ts):

- the rest's wall and its files' recorded seconds;
- each part of the pool's own seconds, the corpus's with its cases, and
  the metamorphic sample's, and the pool's wall;
- the browsers' wall and how many files ran.

A file's time is its share of its rest's wall: its recorded time times
wall over recorded, read by `testFileSeconds`. That is the mutations'
share of their shard, 2e's lesson. `plan` reads only runs that kept
these measures, `measuredOnly`; an earlier run's raw times are passed
over. Until one such run is kept, the count rule stands.

`shardFacts` gives what the pool and browsers take:

- a corpus case's seconds;
- the metamorphic sample's whole seconds;
- the pool's wall per second of its parts, as its width gives it;
- a browsers' file's wall.

A shard's expected time is `testShardSeconds`: its setup
(`TEST_SHARD_SETUP_SECONDS`, 100 s), then the longer of its rest's share
sum and its pool's expected wall, a `1/count` of the cases and of the
sample, then its share of the browsers' files. `TEST_WALL_PER_RECORDED`
is gone.

There is one deal, `testShardFiles` over `dealtByGroup`, which `bun run
test` runs and `plan` sizes by. The runner had dealt by `balanced`, which
agrees with it when every file is timed and deals untimed ones
otherwise.

Of that check's own measures, kept as
`test/fixtures/test-timings-44480685461/`, three shards are expected at
722 s each, about its runs' mean plus setup and past the 720 s budget, so
four are planned at 578 s each. Without the pool, two would have been
planned. Held by test/shards.test.ts's "a check's suite takes the
machines its selection's expected time needs" and "a test shard keeps
what its run measured beside its files' times".

Mutations: `test-shards-pool-unmodelled`, `test-shards-setup-uncounted`
(retargeted), `test-shards-browsers-uncounted`,
`test-shards-corpus-of-a-selection-alone`,
`test-shards-metamorphic-uncounted`, `test-shards-of-the-timed-alone`
(retargeted), `test-file-times-raw`, `test-times-of-unmeasured-runs`,
`shard-facts-metamorphic-of-one-shard` and `test-timings-last-wins`
(retargeted). `test-shards-recorded-as-wall` is retired with the factor
it tested. Each timings artifact is a few hundred bytes larger; no
workflow or runner changes.

## Amended: every shard is expected at the slowest pace (2026-11-19)

The first check planned from kept measures, 44493804830 (d4c76fa8b,
everything), planned 2 shards at 678 s each. They took 1,102 and 688 s.
The slow shard's runner was slow at everything: its build of the
compiler's three crates took 149 s against 88, its rest 495 s against
306 of the same 417 expected, and its pool 827 s against 499.

GitHub's standard runners come in tiers. That same build took 88 to
94 s, 104 to 125 s or 138 to 152 s in 52 test shards of main's 34
checks of 2026-11-18 and 19, and 20 of them were the slowest. So at
least one of two shards is slow 62% of the time, and a check waits on
its slowest shard.

`shardFacts` now gives a `pace` too: each kept run's pool wall over
what the runs' mean expects of its parts, the slowest of them, at least
1. `testShardSeconds` multiplies the whole shard, setup included, by
it. Over the six kept shards the paces were 0.68 to 1.48. Of
44493804830's own measures (test/fixtures/test-timings-44493804830/,
pace 1.25), 2 shards are expected at 1,032 s, within a tenth of the
1,102 s the slow one took, 3 at 724 s, and 4 are planned at 587 s. The
older fixture's pace is 1.16, and it still plans 4.

A constant factor was considered and dropped. The tiers' build times
give 1.3 of the middle, but the slow runner ran the pool 1.63 times the
model, more than its build, so a constant measured by builds would still
plan 3 shards, about 790 s on a slow runner.

Each shard also keeps its processor's name, `ShardRun`'s `cpu`, so a
later plan can tell the tiers apart rather than take the slowest of a
window. Mutations: `shard-pace-of-the-mean`, `test-shard-pace-unasked`.

Separately, no test shard had kept its JUnit reports: bun writes none
into a directory that isn't there. `junitReport` makes it, and
check.yml's `junit-<shard>` upload now fails a shard whose suite ran and
kept none. Mutation: `test-junit-directory-unmade`.

## Amended: the nightly's own files are timed, and the slowest start first (#2680, 2026-12-04)

The nightly's `check / test (2/2)` was stopped at its 25 minutes on
11-28, 11-29, 11-30, 12-01 and 12-03 (runs 46094739132, 46205289161,
46332673212, 46610535678, 47191904220), each time in the iterator
matrix's 134 batches. No test had failed. Two causes, both measured from
the runs' logs, JUnit reports and kept timings:

- **The nightly's own files were dealt by name.** `plan` reads the newest
  six runs that kept timings. Those are a day's push checks, which never
  run the 33 files only the nightly runs. On the nightlies of 11-26 to
  12-01, none of the 33 had a time. Each was dealt at the timed ones'
  median, 0.6 s, so in turn by name. Shard 2 took the iterator matrix,
  the tidy stages, three of the export net's six parts (added 11-25),
  `declarations-conformance` and `react-versions`. On 11-27 its files
  recorded 4,667 s against shard 1's 3,231 (nightly 45925877921). A shard
  stopped at its deadline also keeps no timings, so the night after had
  even fewer times.
- **The slowest file started last.** `bun test --parallel` deals its
  workers contiguous runs of files by their times and starts each
  worker's slowest first. It was given only the checkout's own timings
  file, which on CI is new and empty, so it started files by name. The
  matrix is one file of 530 to 800 s on one core, and it started 600 to
  1,092 s into its shard's run. On 12-03 the deal was balanced, every
  file timed, 1,083 s of shares each, and shard 2 was still stopped: its
  matrix started at 839 s and was at batch 113 of 134 at 1,500 s.

Now:

- The nightly's `plan`, `--nightly` (check.yml passes it to the suite's
  plan), reads the newest runs' timings, then the nightly's own runs, the
  newest first, while a file its shards' rest runs (`restFiles`) has no
  time, at most `NIGHTLY_TIMINGS_RUNS`, seven (`timingsRead`). Each file's
  time is still the newest run's that timed it. A push's plan reads the
  newest runs alone, as before. On 2026-12-04 the nightly's plan read the
  newest six and one nightly, 46914366032, as 47191904220's shard 2
  had kept none. Every one of its 494 files was timed, and each shard
  was dealt 1,180 s of shares.
- `bun run test` gives `bun test` the plan's times after its own
  (`timingsArgs`), so `--parallel` starts the slowest first. Bun writes
  every time it read back into the checkout's file, the plan's among
  them. `timingsKept` keeps bun's times of the files the run ran and what
  the file held before of the rest. Otherwise a shard's timings would
  hand the next plan the plan's times as its own, newer than the run that
  took them.

The rest's files are one function, `restFiles`, which `bun run test`
runs and the nightly's plan times. The browsers' files are not among
them. They run after, without keeping any time, so no run ever times
them, and the plan would read every nightly for them.

A third shard or a longer budget was not needed for this. The cause was
the deal and the order, not the files' own time: the matrix's slice is
the same 134 batches on green and red nights, at 2.7 to 6.7 s a batch by
runner. Even balanced, a shard is about 1,200 s of the 1,500 s budget,
since its pool of the files of cases runs 680 to 1,170 s beside the rest.
That margin is the next thing to watch.

Held by test/shards.test.ts's "the nightly's own files are timed by the
nightly's runs, so its shards are dealt by time, not by name". It uses a
push's and a nightly's kept timings (`test/fixtures/test-timings-47356218847/`,
`test/fixtures/test-timings-nightly-46914366032/`). Also by "bun test is
given the plan's times beside its own, so the slowest starts first, and
keeps only its own", which runs `bun test --parallel` itself. Mutations:
`timings-read-newest-alone`, `timings-read-older-whatever-timed`,
`timings-read-run-twice`, `timings-read-not-told-nightly`,
`timings-read-needs-the-push-suite`, `rest-files-nightly-left-out`,
`rest-files-cases-in-the-rest`, `rest-files-browsers-in-the-rest`,
`timings-planned-not-given`, `timings-kept-planned`,
`timings-kept-of-others-dropped` and `timings-kept-unwritten-dropped`.

## Amended: the nightly's suite in three shards (#2680, 2026-12-04)

The amendment above worked as designed. Nightly 47380804861 (71367acf8)
read seven runs' timings and timed all 494 files. Its plan dealt 1,180 s
of shares to each of two shards, and each shard wrote the plan's times.
On shard 2, `bun test --parallel` started the iterator matrix 7 s into
the suite step.

The room it left was still too small:

- Shard 1 took 1,282 s of the 1,500 s deadline, a 14.5% margin.
- Shard 2 was stopped at 1,500 s, with no test failed. Its rest ended at
  1,373 s and its pool of the files of cases at 1,433 s. Its four
  browsers' files had run 67 s when the deadline stopped them.
- The matrix, started first, ran under the shard's whole load: 1,236 s on
  one core, where it took 368 s on 12-02 running late and nearly alone.
  Its share of the rest's wall was 309 s, against the 117 s the plan had.
  Shard 2's rest took 1,373 s against its planned 1,180, shard 1's 1,105.

Neither shard had room for a slow runner. The lead's rule (worker-07,
2026-12-04): each of the nightly's test shards is expected within 85% of
the suite's deadline, or the nightly takes another shard. By that night's
own timings, `testShardSeconds` of `dealtByGroup`'s deal expects two
shards at 1,610 s each, past the deadline, and three at 1,105 s, within
its 85%, 1,275 s.

So nightly.yml's suite takes `test_shards: '3'`, and its `max_parallel`
is 3, so all three run at once. That also runs its rustc tests' shards 3
at a time. The Nightly still holds at most 14 runners
(`bun scripts/runners.ts nightly.yml`, test/runners.test.ts), as its
widest moment is the mutations' lane. The mutations' call says 3 too.
Each shard runs a third of the files of cases' parts: 24 corpus parts and
12 of the metamorphic sample's, 8 and 4 a shard as before.

The budget is unchanged and no test is left out. The deadline is now one
constant, `SUITE_DEADLINE_SECONDS` in scripts/shard.ts. scripts/test.ts
stops at it, and test/shards.test.ts sizes the nightly against it: "the
nightly's suite takes the fewest shards each expected within 85% of its
deadline, three, all at once", red with two. The plan reads a run of three
shards as it reads two. It downloads every `timings-*` of each run it
reads, and each file's share and the pool's measures don't depend on how
many shards ran them.

The first night of three restores no native outcomes, as each shard's
store is named by its count (`test-<k>-of-3-nightly`). It builds the
corpus's natives again once.

The stop exposed a separate bug, #2691. `bun test --parallel` starts each
worker in a process group of its own, so the deadline stop doesn't reach
them. A `next dev` the stopped run had started then failed the job's bless
re-run.

What a third shard doesn't change: the matrix is one file, and one core's
work of 368 to 1,236 s, depending on the load beside it. If it grows
again, it should be split into parts the deal can spread, as the export
net's six were.

Mutations: `suite-deadline-loosened`, `test-shard-pool-whole-on-each`.

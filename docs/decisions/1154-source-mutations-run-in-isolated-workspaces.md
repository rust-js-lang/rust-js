# 1154. Source-owner mutations execute isolated working-tree inputs

Status: Accepted (2026-11-15), independent core validated. Amends [0093](0093-mutations.md) and [1146](1146-concurrent-checkouts-share-the-machine.md). Issue #1848.

Case: N ([0262](0262-when-rust-and-js-disagree.md)). This changes development tooling, not Rust/JavaScript behavior.

## Context

Compiler mutations rebuild an isolated Rust crate and prove their tests use the supplied compiler. That does not exercise a changed TypeScript reader or source generator: tests run from the checkout and would import its original modules. Pure parser tests correctly pass with a broken Rust compiler, so that existing negative control is insufficient for source owners. A listed mutant whose file never executes proves nothing.

## Decision

The existing scripts/mutations.ts remains the only runner, selection catalog, lease, worker pools, test target isolation, logging and verdict authority. scripts/source-mutations.ts owns only independent source workspaces and actual-load proof. Each nonempty mutation list names one real existing repository source file through its file field; no src-prefix reconstruction determines ownership.

For non-crate ECMAScript/TypeScript module owners, take one unchanged template of the tracked working tree, excluding generated target, node_modules and Git stores. Clone independently writable files for each control/mutant, using filesystem copy-on-write when available and ordinary copies otherwise. Never share writable source inodes. Installed third-party dependencies are read-only inputs; every workspace package alias points to that workspace's own package, derived from the workspace manifests. A whole shared node_modules would resolve original @rust-js/typescript and is not allowed.

Append a real execution marker to the owner, preserving existing line numbers, directives and shebangs. A missing marker makes the run inconclusive. Each unchanged control must execute its owner and pass actual tests. Each mutant names the single real test that must catch it. A timeout, unloaded owner, failed prerequisite, failed control or runner failure is not caught. The existing judge remains the verdict owner. CommonJS owners are explicitly unsupported by this module instrumentation path until their own correct load form is added.

Source tests reuse a read-only compiler binary. Pure module mutants occupy the existing test-slot budget, without a compiler rebuild. Generator-chain mutants declare one prepare command and occupy an existing build worker: the generator writes its canonical Rust output in the workspace, then the real named binding test rebuilds crate metadata in that test run's own target. The workspace printer is selected explicitly through RUST_JS_TYPESCRIPT. There is no second source-rewrite or compiler-build mechanism.

The normal checkout mutation lock protects target/mutants. Leases inherited by children are unchanged. Workspaces stay alive through their tests, are removed on completion/error, and the locked run cleans orphaned source workspaces at startup and process exit before releasing its lock. Their disk peak is measured and checked against the existing development disk floor; target/mutants remains counted by disk.ts.

## Proof and costs

The first three real TypeScript owner mutants were caught through the normal runner, with executed unchanged controls and real load markers: omit construct decoding, print it as a call signature and accept an unknown Member kind. They ran together in about 22 s while another checkout was also validating. Each active workspace measured90,992,640 bytes; per-mutant preparation4.8–5.6s and tests 9.3–12s. These are initial contention measurements before the unchanged-template refinement, not an isolated performance comparison.

In the combined private Intl/model plus harness review, after the unchanged-template refinement, the normal runner caught all 15 registered owner mutants in about 62 s: four Intl generator chains, three constructor inventories, three TypeScript model rules and five source-runner guards. The template measured 91,021,312 bytes and 1.6 s; each workspace peaked at91,025,408 bytes. Generator preparation 4.9–9.5s and tests 22–28s were measured in the concurrent 15-mutant batch, not isolated per-mutant benchmarks. Real subprocess tests cover unloaded owners, already-failing controls and setup-error cleanup. The unchanged baselines pass 11 tests with 42,367 assertions. Latest-base adoption to 0ab884b passes the focused checks. The independent core passes check:fast --all on 4652f87731e98db8f21b493f74c5a2917d128fc6 in 7 min 57 s: fourteen corpus parts, eight browser files, 296 other test files, the five self-mutants, Clippy, formatting, cargo tests, Vite and matrix samples. Owner registrations for the Intl/model changes are packaged separately so the harness core can land independently. DEVELOPMENT.md and docs/dev-loop.md record these measured costs; no pre-existing equivalent harness time or isolated speed-up is claimed.

## Alternatives

README-only kill recipes are not durable CI proof. Registering JS/TS files without changing test imports would falsely judge mutants of original sources. Editing checkout sources would race other validation. A separate mutation runner would duplicate selection, scheduling and verdict policy. This design reuses those existing owners and adds the missing source-execution boundary.

## Known limits (at landing, 2026-11-15)

- **A third-party package's own imports of a workspace package** resolve
  through the checkout's `node_modules`, so they read the original
  source, not the mutant's copy. The workspace links its own packages for
  the checkout's code, not inside the third-party packages it links
  read-only. No registered mutation reaches a workspace package that way.
  A mutant whose tests reach its owner only through such a package isn't
  proved loaded by that route. The load marker still tells whether the
  copy ran.
- **A generator's preparation** is the generator alone. The js crate it
  changes is rebuilt in the mutant's test run, under that test's timeout.
  Alone in a quiet workspace it takes 18 ms, after a 1.9 s copy of the
  workspace; the template on main takes 0.01 s warm, cold and fresh. It
  first landed with a 1 s timeout, from that. Three of ten Intl mutants run
  at once then timed out at 1 s, which the quiet measurement doesn't
  explain: #1861 is finding why, a slow spot listed in docs/dev-loop.md.
  Until then the timeout is 20 s as the load makes it (`underLoad`), twice
  the 9.5 s the measured step took at most, the copy with it, in the
  15-mutant batch beside another checkout's check. Past it is a hang,
  reported as `INCONCLUSIVE: source preparation timed out after N s`,
  apart from a preparation that failed.
  The 20 s was an interim: the amendment below (#1861) found the false
  timeouts were the parent's late observation, removed it, and set the
  timeout back to a second.

## Amendment: copies leave the parent loop; queued exits are drained (#1861)

The real ten-owner trace separates child execution from parent observation. At the interim 20 s bound, eight preparations launch in 16–59 ms and run from preload to exit in 3–12 ms, but their parent notices the successful exit 1–6239 ms later. All ten mutants are caught in about 53 s. Restoring the old 1 s bound only for the confirming diagnostic produces four false timeouts: each child exits 0 within 21–25 ms, has no signal and executes its owner, but its parent notices 3388–7150 ms later. That run catches six of ten in about 39 s, which is less proof work and is not a speed-up. The source copies block the parent; the observed cases are not generator CPU starvation.

`makeSourceWorkspace` is now one asynchronous API. `scripts/source-workspace.ts` owns the existing independent-copy, workspace-alias and disk-floor policy, executing on a worker. Creation uses the existing build/test slot budget, without a second worker-pool policy. The parent waits for worker exit as well as its result, so an appended actual-load marker runs before completion is reported. The two isolation mutants move with their filesystem owner. Worker exceptions reject normally; the existing outer lifetime removes partial workspaces.

The shared child owner remains `test/child.ts`. A due timer allows one zero-delay timer turn for queued I/O exits, then records its own kill only if the child is still running. A single setImmediate was disproved by the isolated Bun-loop regression and is not a second supported form. An externally delivered signal remains distinct. No automatic preload, second runtime, lifetime parameter or guessed child-exit timestamp is introduced.

If the completion is observed past the deadline without an owned timeout kill, the result carries observedOverdueMs and the owner prints a diagnostic: a blocked parent or a slow child. The check runner labels that same diagnostic with the job, even for a passing job whose ordinary output is hidden. The observation does not prove the child itself ran late. Strict enforcement while the entire parent is blocked is not claimed; the enclosing command timeout still bounds that parent. The lead approved this single verdict path, with exact child lifetime reporting reserved for a concrete future need.

The independent core was checked on ef8807570597a4132d4442dd78315a7b39eaba06, with Intl/model changes and their P0 reproduction excluded. Both complete check:fast --all runs pass: before 7 min 29 s, after 6 min 33 s. Per-job test-name/status multisets preserve all 6,915 existing names, add five passing names and remove none; 344 baseline jobs and 345 after jobs all exit 0. The observed test lines are 6,469 pass/616 skip before and 6,474 pass/616 skip after, including repeated names; these local --all samples are not a nightly or CI recount. Six new/moved owner mutants are caught in the after gate (40 s); the three existing source-harness mutants are caught separately (about 10 s), nine of nine overall.

The timing difference is not an isolated speed-up: before starts with a 43 s build and 0 MB kept compiles, after with a 0.529 s build and 49 MB kept. Startup pruning changes from 43 s to 4.2 s. Recorded job CPU is 3,191 versus 3,127 core-seconds; cores average 84% versus 86% busy, under half busy 17% in both. The after crate sample takes 2 min 2 s versus 1 min 52 s before; its final typenum compile was active on one core. These are whole-gate/cache/contention costs, not generator execution times.

After the core check, the same ten Intl/model owner mutants run through the ordinary runner without tracing at the original underLoad(1_000) preparation bound: ten of ten caught in about 34 s, no inconclusive verdicts or observed-overrun warnings, template 1.7 s/91,377,664 bytes and peak workspace 91,381,760 bytes. The bound keeps a 1 s scheduling floor over the measured 21–25 ms launch-to-exit trace, scaled by load; the 20 s diagnostic allowance is removed. Workspace copying is outside preparation. Existing control/load/cleanup rules and all nine self-mutants remain in force. The full core gate used the interim 20 s bound; the final bound is proved by this ordinary ten-owner workload, not represented as another whole-gate run. No automatic preload, second deadline parameter or guessed child lifetime is introduced.

## Amendment (2026-11-25, #2485): the template is the working tree's files

The template was git's tracked files alone, `git ls-files`. A test the
change adds, or a helper it imports, isn't tracked until it's committed, so
it wasn't in the copy, and its mutation said "mutated source was not
executed". An agent committed, judged and amended three times to judge one.
The template is now the working tree's files, `sourceFilesOf`
(scripts/source-mutations.ts): what git tracks and what it doesn't that it
doesn't ignore, the files a change's own are read as (`since`), less those
the working tree deleted and a checkout nested in it, which git lists whole
as `dir/`, another worktree under the main checkout's `.claude/worktrees/`.
And a mutation run installs the packages first where the install isn't of
the manifests, as check:fast does (`installed`, scripts/checkFast.ts): a
fresh worktree's mutants found no `node_modules`.

## Amendment (2026-12-05, #2681): a preparation is timed by its own clock, its limit read as it starts

Nightly 46914366032's shard 8 went red on `intl-supported-options-narrowed`,
`INCONCLUSIVE: source preparation timed out after 1 s`. The limit,
`underLoad(1_000)`, was read once, as the runner's module loaded, before
any build raised the load, so it was a second however loaded the shard
was by then. And it was the runner's clock, `run`'s (test/child.ts),
whose loop the runner's own synchronous steps hold: the zero-delay drain
of #1861 sees an exit already queued, on the Mac, but nothing enforces a
child's own time while the whole parent is blocked, as #1861's
amendment says it doesn't claim.

Measured on the 15-core M5 Pro. The Intl generator alone, through
`run`: 60–110 ms quiet (20 runs), 117–174 ms at one to four busy
processes a core, 242–302 ms at six. The runner judging 82 source
mutations at once (the four Intl ones and 78 of test/compiles.ts,
scripts/attribute.ts, test/case-lists.ts, scripts/judged.ts and
scripts/select.ts), its loop's gaps timed by a preloaded 25 ms interval:
held up to 7.5 s at a time quiet, 20 gaps past 100 ms; 23.4 s at two busy
processes a core. Sampled, its main thread was in `unlinkat` (each
source workspace's removal, 0.3 s of its 11,886 files, some twenty
ending together) and `lstat` (each workspace's size walk, `bytesOf`).
The preparations, each about 0.1 s of the child's, were seen to end at
1.2–3.3 s quiet, five of eight past the second, and at up to 10.5 s
under load: a deadline of the loop's, on a Linux runner whose drain
didn't see the exit first, times them out.

**A preparation is spawned and waited for at once** (`runSync`, the
shared child owner's), so its limit is the child's own time, which Bun
enforces while the runner waits, and which no other step of the
runner's can hold; a child that ended by itself is never its timeout
(`spawnedSync`'s signal rule). The runner's loop waits out the
preparation's tenth of a second, less than each workspace's removal
holds it. **Its limit is read as it starts** (`prepareLimit`, the
load's scale then), still a second's floor: the generator's own time,
at most 0.3 s measured at six busy processes a core, is a third of it
before the load scales it. Each preparation's time, as the runner saw
it, is said on its mutation's `source` line (`prepared in .. ms`), so a
shard's own machine says whether the floor holds there. Held by
test/source-mutations.test.ts' "a source preparation's limit is read as
it starts, a second scaled by the load then, of the child's own time",
which holds the runner's loop 1.5 s as each preparation's child has run:
timed by the loop, a preparation of a `touch` was 1,520 ms. The same 82
source mutations again, quiet: the Intl preparations 72–119 ms, where
the loop was still held up to 7.8 s. Mutations
`prepare-limit-read-as-loaded`, `prepare-timed-by-the-runner` and
`preparations-unsaid`.

The removal and the size walk on the loop are a slow spot of their own
(DEVELOPMENT.md, #2692): every child's deadline in a run of many source
mutations reads them, as did a quarter of a run's time, 67 s of gaps in
a phase of 88 s. Removing four workspaces with `fs/promises`' `rm` left
the loop's worst gap at 2 ms where `rmSync` held it 1,475 ms, in 843 ms
against 1,487 ms.

**11-28's `another-builds-entry-given`, `INCONCLUSIVE: unchanged source
control did not pass` (nightly 46094739132, shard 3), isn't this
cause.** Its control's log (the shard's `mutation-logs-3`) failed in 172
ms on test/compiles.test.ts' own assertion, `expect(mine.length)
.toBeGreaterThan(0)`, `Received: 0`: its compile of a one-line crate
ended 0 and kept no entry in its run's own store (`RUST_JS_TARGET`'s,
no other run's), which `settle` declines silently on any of its rules.
No time ran out. The same control passed on 11-30 and 12-03, the
mutation caught, so it's a flake of that test, filed as #2694. #2694 found it (ADR 1099, amended): the controls of one file's
mutations run at once against the run's one compiler, and that file's
linked-again test moved the compiler's time as it ran, so the others'
compiles settled with it changed under them and kept nothing. That test
now links a copy of its own, and a compile not kept says why.

## Amendment (2026-12-05, #2692): a workspace's clone and its end leave the runner's loop

#1861 moved the copy to the worker; the clone of a template, the size walk
and the removal stayed on the runner's loop, the one every child's deadline
is read on. A workspace is 11,886 files: its `rmSync` held the loop about
0.3 s, its `bytesOf` walk as long, up to four walks a mutation, and about
twenty workspaces end together as a run's controls and mutants do.

Now a workspace's steps are `WorkspaceSteps` (scripts/source-mutations.ts):
`clone`, the template made again whole by APFS's clonefile(2), and
`retire`, what the workspace holds by `bytesOf`'s rule and then it
removed. Each is a task of scripts/source-workspace.ts' worker, as the
copy is (`WorkspaceTask`, `onWorker`), and `sourceMutation` awaits each;
a workspace a run before left is retired the same way. Every way a
mutation ends, a failed preparation, an unloaded owner, a control that
didn't pass, a verdict, now leaves the loop the same way, through its
`finally`, its peak the largest of what each step said. A test may pass
steps of its own (`sourceMutation`'s `steps`), so whether the runner's
loop turns between them is held where it can be seen.

Measured on the 15-core M5 Pro with 83 source mutations (Intl, attribute,
judged, select, case lists and test/compiles.test.ts' own), the loop timed
by a preload of its own, gaps of more than 100 ms counted after the
lists' load (one gap of 1.3–2.9 s in every run, before and after):

| | gaps over 100 ms | their sum | the worst | the phase |
|---|---|---|---|---|
| before, quiet | 18 | 100 s | 7.8 s | 1 min 40 s |
| after, quiet, three runs | 7–9 | 2.1–2.7 s | 216–326 ms | 1 min 12–13 s |
| before, 30 busy processes, two runs | 170–171 | 148 s | 3.0–3.3 s | 4 min 35–37 s |
| after, 30 busy processes, two runs | 12 | 4.2–4.5 s | 188–272 ms | 4 min 22–27 s |

83 of 83 caught in every run, none inconclusive, with #2694's fix
beside it. Held by test/source-mutations.test.ts' "a source workspace is
cloned, measured and removed by steps the runner's loop turns between"
and "a source workspace retired says what it held, as bytesOf measures
it, and is gone". Mutations `workspace-retired-on-the-loop`,
`workspace-left-removed-on-the-loop` and
`workspace-cloned-apart-from-its-steps` put the old on-loop steps back;
`workspace-retired-unmeasured` leaves a workspace's end unmeasured;
`source-setup-failure-kept` is retargeted.

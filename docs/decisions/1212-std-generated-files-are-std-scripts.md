# 1212. std/'s generated files are scripts/std.ts's, and a rebase makes them as a clean build does

Date: 2026-11-29.

Status: accepted (#2640). It builds on
[1101](1101-the-inner-check-runs-what-a-change-reaches.md)'s rule that a
push resolves some conflicts mechanically (#2259, and amendment B,
#2484). That ADR is past 1,350 lines, so this is a decision of its own,
not another amendment.

Case ([0262](0262-when-rust-and-js-disagree.md)): none. This is about the
development loop's merges, not about what the JS means.

## Context

`bun run push` already did what #2640 asked. Where a rebase step's only
conflicts were std/'s generated files, it took main's side, went on, wrote
std/ again once the round had built, and amended the top commit. The
round's selection was the same as for a clean rebase. The two stops of
#2509 were mixed conflicts instead: an ADR, `docs/guide/semantics.md`
and `std/runtime.js` at once. The push refused that rebase, as it should,
but its refusal listed `std/runtime.js` with the others as if it were the
author's to merge. The author then rebased by hand, stopped on std/ at
each step, and wrote it again by hand twice.

Reading the rule behind that path found four gaps:

- **Two lists, which disagreed.** `.gitattributes` marked `std/*.js`,
  `*.js.map`, `*.d.ts` and `std/manifest.json` as `-merge`. push.ts's
  `stdGenerated` also counted `std/compiled-std.json`, the catalogue
  `bun run std` writes. Git merged that file line by line, into a
  catalogue no compiler wrote, and the compiler builds it in
  (`include_str!`). Neither list was the owner's, scripts/std.ts.
- **Main's side wasn't taken whole.** Where main deleted a generated file
  the change had changed, `git checkout --ours` failed, and `git add`
  kept the change's copy, so the deleted module came back. `bun run std`
  never removed a generated file it no longer wrote, so std-fresh passed
  it.
- **The proof against a clean build was missing.** `std/manifest.json`
  and `std/compiled-std.json` are inputs the compiler builds in.
  `remadeStd` ran `bun scripts/std.ts` after the round's build and never
  built again. So the round's std-fresh and its React gate, which copies
  the binary right after, ran a compiler with main's manifest and
  catalogue built in, not the ones it had just written.
- **The refusal of a mixed conflict didn't say which file was whose.**

## Decision

- **scripts/std.ts owns the rule.** `stdGenerated` moves there. It names
  each `std/<name>.{js,js.map,d.ts,json}` except `package.json`: the
  runtime, the compiled modules and their maps, the manifest, the
  catalogue, the entry and the types. `stdWritten(manifest)` is what
  `bun run std` writes of a manifest. `.gitattributes` states the same
  rule as patterns (`std/*.json -merge`, `std/package.json !merge`).
  Git can't ask TypeScript, so these lines mirror the rule.
  test/push.test.ts holds them to it over every tracked std/ file and a
  module std doesn't have yet. It also holds `stdWritten` of the
  committed manifest to the generated files std/ holds.
- **std/ holds what it writes, and nothing else.** `finishStd` writes the
  entry of the manifest and removes each generated file it no longer
  writes.
- **Main's side is taken whole.** A conflicted file that main deleted is
  deleted (`git rm`), and the others are main's copy. Each step is
  judged alone: a step whose conflicts are all mechanical is resolved
  and continued, and any other step aborts the whole rebase. Commits in
  the middle keep main's std/, as #2259 accepted. Only the top commit is
  written again.
- **std/ is written again by the package's recipe.** That recipe is
  `bun run std` (`STD_REMADE_BY`), and its last step builds the compiler
  again. std-fresh then makes std/ with the rebased tree's own compiler,
  so the std/ that's pushed equals what a clean build of the rebased tree
  makes, or the push refuses. That equality is why the round's selection
  is the same as for a clean rebase. When nothing built in changed, the
  extra build is a no-op that cargo finishes in under a second.
- **A mixed conflict is still refused, in words.** `conflictRefusal`
  names the commit the rebase stopped at and the files that are the
  author's to merge. Apart from those, it names the files push resolves
  when they are a step's only conflicts, each with how to finish it by
  hand: for std/, take either side, then `bun run std` and commit; for a
  blessed baseline, its test's bless.

## Alternatives

- **A git merge driver for std/ ("take ours").** Rejected. A driver runs
  inside the merge and can't build, so all it can do is take a side, and
  its clean result hides that std/ needs writing again. Push could only
  learn of it through a record kept in `.git`, a second channel with its
  own invalidation. And in a clone whose `bun install` never named the
  driver, git falls back to a line merge, the failure `-merge` exists to
  prevent. `-merge`, with push resolving the conflict, stays the one way.
- **Making other generated files again on a conflict:** corpus snapshots,
  the guide's JS and the examples. Rejected. Each is an expectation a
  person reviews, not an output a check makes and compares mechanically.
  `crates/rust-js-program/src/runtime/std_sites.js`, which scripts/std.ts
  writes when the toolchain moves, stays merged by hand.

## Consequences

- A push whose rebase changed std/'s manifest or catalogue builds the
  compiler once more, which check:fast's own first build would otherwise
  do.
- Left out, each filed: a mixed conflict in a round after a passed check
  throws that round away, so the next push checks everything again
  (#2659); and whether a push should write a stale std/ again rather than
  refuse it is a decision of its own (#2660).
- Tests: test/push.test.ts' "std/'s generated files are what `bun run
  std` writes, and .gitattributes marks exactly them `-merge`", "std/ made
  again holds what it writes alone, a module it no longer has removed",
  "std/ is made again past a rebase by `bun run std`, whose last step
  builds the compiler again", "a rebase that conflicts in a file written
  by hand beside std/ is aborted, naming which is whose", and the std/
  conflict fixture's deletions on either side.
- Mutations: `push-std-deleted-kept-theirs`,
  `push-mixed-refusal-unsplit`, `push-std-remade-unrelinked`,
  `std-generated-catalogue-left-out`, `std-unwritten-kept` and
  `std-catalogue-unwritten`.

## Amended (2026-11-29, #2642): a driver for a ledger, ADR 1214

This decision rejected a merge driver for std/, because a clone without
it configured gets git's line merge, which can succeed and write a std/ no
compiler wrote. That objection doesn't hold for a ledger, a file nearly
every change adds an entry to. There, git's line merge without the driver
is right where it's clean, since the entries are independent, and it is a
conflict exactly where the driver would merge, which push's rebase then
merges by the same function. So the ledgers have a driver, `ledger`, and
std/'s generated files still don't.

## Amended (2026-12-01, #2660): a stale std/ is made again, in a commit of its own

Case ([0262](0262-when-rust-and-js-disagree.md)): none, as above.

A push refused a change whose std/ wasn't what its sources make, naming
the fix, `bun run std`, then commit std/. That fix is mechanical and std/
has one owner, the recipe a rebase's conflict already runs. So the
refusal only cost the author a round.

- **Each round's std phase makes std/ again** by `bun run std`
  (`STD_REMADE_BY`), past a rebase or not (`madeStd` in scripts/push.ts).
  Where std/ then differs from what's committed (std-fresh's `staleStd`),
  it is committed on top in a commit of its own,
  `chore(std): std/ made again by \`bun run std\`, …`, whose body names
  why (`stdWhy`): the rebase took main's side of the named files, or the
  change's std/ wasn't what its sources make. std-fresh then runs, so
  std/ as pushed is what the round's rebuilt compiler makes, a clean
  build's, or the push refuses. The push's line says `[std/ made again:
  <commit>]`.
- **One form, past a rebase too.** The rebase's case was amended into the
  top commit; it is now that same commit on top. A commit of push's own
  reads as push's, not the author's. A later rebase that takes main's
  side of each of its files drops it as empty, and the round makes it
  again.
- **Kept refusing (rejected).** Refusing kept a stale std/ visible to its
  author. The commit on top still shows it, in its subject and on the
  push's line, and CI's lint job still refuses a stale std/ that reaches
  `main` some other way.
- Tests: test/push.test.ts' "a round makes std/ again and commits what
  differs on top, its own commit naming why", the std/ conflict fixture's
  commit of std/ made again dropped by a later rebase, and the line's
  `[std/ made again: ..]`. Mutations: `push-std-stale-refused`,
  `push-std-made-amended`, `push-std-made-unstaged`,
  `push-std-why-unnamed`, `push-std-made-unsaid`, and
  `push-own-std-write-refused` and `push-ledgers-merged-unsaid` retargeted.

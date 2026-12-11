# 1214. A ledger merges entry by entry

Date: 2026-11-29.

Status: accepted (#2642). It builds on
[1101](1101-the-inner-check-runs-what-a-change-reaches.md)'s rule that a
push resolves some conflicts mechanically, and amends
[1180](1180-a-known-list-is-a-directory-a-file-per-issue.md) and
[1212](1212-std-generated-files-are-std-scripts.md).

Case ([0262](0262-when-rust-and-js-disagree.md)): none. This is about the
development loop's merges, not about what the JS means.

## Context

Some files take an entry from nearly every change. These are the
ledgers: a row at the top of docs/dev-loop.md's Active table, a mutation
at the end of a list in `scripts/mutations/`, a `Changed on` line at the
top of TESTS.md, a decision's line in the index, an amendment at the end
of a decision, and a known list's lines. Two changes landing at once each
add their entry at the same place. Git can't order two insertions at one
spot, so the second push's rebase stopped, and a conflicted rebase runs
the whole check again.

- docs/dev-loop.md's table conflicted on every concurrent pair: twice in
  one hour for #2472's push, and once for #2608's, which cost a whole
  extra check:fast run of about 20 minutes. Four pairs replayed from
  `main` (2bf30256f and 657f9ca6f, 9c4e4c171 and 35484e729, 36e147414 and
  f3846a798, 9d6d558dc and 98a89afcc) each conflict, as a pure insertion
  of a row on both sides with nothing in the base between.
- The mutation lists conflicted the same way:
  scripts/mutations/lower/library.ts on 2026-11-22, and
  std_impls/clones.ts on 2026-11-27, which was refused after an 843 s
  check had passed. Four test-map.ts pairs replayed (2bf30256f and
  657f9ca6f, 657f9ca6f and c467fd6f5, c467fd6f5 and 05ca18c6a, 05ca18c6a
  and dcc92499c) each conflict too.

Three mechanisms already merged some of these files, each its own way:

- push.ts' `remakeable` had a branch for each: an ADR's two amendments
  (`appendedBoth`), a known list as a line set (`mergedLineSet`), and
  TESTS.md's lines (`mergedChanges`);
- git's built-in `merge=union` merged the decisions' index. It needs no
  configuration, but it keeps both a line one side edited and the line
  it was, so a decision marked superseded beside another's new line was
  listed twice, which the architecture test then named;
- TESTS.md had its own driver, `changes-log` (#2587), configured by
  `bun install`, whose function push also called where it wasn't
  configured.

## Decision

**One catalog says what's a ledger and how it merges: `ledgers` in
scripts/ledgers.ts.** Each ledger names its paths and says what an entry
is. Everything else in the file is its frame:

| Ledger | Paths | An entry | New entries |
|---|---|---|---|
| a known list | `test/*-known.txt`, `test/known/*/*.txt`, the rustc suite's three lists | each line | main's, then the replayed change's |
| TESTS.md's `Changed on` lines | `TESTS.md` | a `Changed on ..` line with the blank line after it | the replayed change's first, the newest |
| the loop's ledger | `docs/dev-loop.md` | a table row in its Active, Dropped, Superseded and In progress sections, but each table's header and the line under it | the replayed change's first, the newest |
| a decision | `docs/decisions/[0-9]*-*.md` | (the whole file, appended to) | main's amendment, then the replayed one |
| the decisions' index | `docs/decisions/README.md` | a decision's line, `- [..` | main's, then the replayed change's |
| a mutation list | `scripts/mutations/**/*.ts` | a mutation, from the line after the one before it to the line its `,` ends, with its comments | main's, then the replayed change's |

**One function merges each: `mergedLedger(file, base, ours, theirs)`.**
Where git's own merge is clean, its result is used unchanged. Otherwise
each entry is written as one line (`E` and its text as JSON) and each
frame line as itself (`F` and the line), and git's merge (`merge-file
--diff3`) aligns them. Each conflict whose lines are all entries is then
merged as a set. An entry either side took off is gone. One either added
is kept, once where both added it, in the ledger's order. The merge
refuses a conflict that holds a frame line, or where each side both added
and took off entries, which means an entry each side changed. A decision
is merged whole, as before: the base, then main's amendment, then the
replayed one, where each side only appended to the base.

**It's reached three ways, the same rule each time:**

- `bun run push`'s rebase, where git leaves a conflict (`remakeable`,
  then `mergedLedger`). Its line names what it merged: `[ledgers merged:
  <files>]` after the selection.
- git's merge driver `ledger`: `bun scripts/ledgers.ts %O %A %B %P`.
  .gitattributes names each ledger's paths `merge=ledger`, which
  test/ledgers.test.ts holds equal to the catalog's paths. `bun
  install`'s `prepare` names the driver in git's config. A cherry-pick, a
  `git am -3` and a rebase by hand each merge by it.
- `bun scripts/ledgers.ts --resolve <file>`, by hand, where git stopped
  on a ledger without the driver. A refused rebase names it for each
  ledger file it stopped on.

**A clone without the driver configured gets git's own merge.** That is
a conflict on exactly the conflicts the driver would merge, never a merge
of its own, and push and `--resolve` merge those by the same function.
ADR 1212 rejected a driver for std/ because git's line merge, where the
driver isn't configured, can succeed and write a std/ no compiler wrote.
A ledger's clean line merge is right: its entries are independent, and a
conflict in one stays a conflict. A test runs both cases in one fixture.

**A mutation list is held to the shape the merge reads.** Each mutation
ends its own line, and the list's `]` is on a line of its own.
test/mutations.test.ts cuts every list (`listParts`), joins it back to the
same bytes, and counts the mutations it loaded. 24 lists glued two
mutations onto one line (`},  {`, `[  {` or `},];`). A commit of its own
split them, whitespace only, and a list whose lines a change moved alone
is the same list to a push (`listsUnchanged`, scripts/mutations.ts): its
type-check and its carry of verdicts past a rebase ask that, so the split
judged none of the lists' 785 mutations again.

**A merged mutation list is checked again.** A round past a merge of one
isn't carried on with its patches left out (`withoutRemade`, `patched`),
because the merge changed what the round's mutation jobs judged. The
other ledgers are left out, as before, and are checked by what reads them.

## Rejected

- **A file per entry, with docs/dev-loop.md rendered by a script.** That
  means some 300 files, a renderer and a freshness test, and the rendered
  page still conflicts on every pair and would need making again like
  std/. Every author would also write a row a new way. ADR 1180's
  per-issue files solved a different problem: a line both sides changed.
- **One mutation per line, sorted.** That is a rewrite of all 1,049 lists
  and their 16,511 mutations into lines of 500 to 1,000 characters, which
  loses their blame and the hand grouping of related mutations. Two
  entries landing in the same gap would still conflict.
- **Amendments as files of their own.** A decision both sides only
  appended to already merged (`appendedBoth`), and ADR 1213's
  `0000-<slug>` names ended clashing numbers. Its 2026-11-22 and
  2026-11-27 stops were each beside another file push couldn't merge.
- **`merge=union` for the dev-loop table and the lists.** It keeps an
  edited line beside its old one. dev-loop.md's rows are edited and moved
  between sections, and a mutation is retargeted in place.

## Consequences

- One catalog and one function replace push.ts' three branches,
  `changes-log` and `merge=union`. A new ledger is a row of `ledgers`
  and its `.gitattributes` line, which the test holds alike.
- The ratchets stay push.ts' (`lowerRatchets`): their rule is the lower
  count of a key, not a set of entries.
- docs/architecture.md's owner table, which conflicted most (4 of 19
  refused rebases logged from 2026-11-17 to 2026-11-27), isn't a ledger:
  its rows are edited, not added. It's an issue of its own.
- Measured by the times log: a refused rebase whose files are all
  ledgers should no longer appear. Before, from 2026-11-17 to 2026-11-27,
  3 of 19 logged refusals were of ledgers alone, or of a ledger beside
  std/'s generated files. The line's `[ledgers merged:
  ..]` counts the pushes it saved.

## Amended (2026-12-11, #2744): TESTS.md's corpus count is merged as what each side added

Every change that adds a corpus case recounts TESTS.md's corpus row,
`| ↳ corpus | 3,213 Rust programs ...`, so two such changes landing
together conflicted on that one number, a frame line the ledger didn't
merge, and the rebase stopped: the author merged it by hand, and the push
ran its whole selection again. The row is a count, not prose: where both
sides changed only its number, the right merge is what each added to it,
main's plus the change's less the base's, 3,212 to 3,213 and 3,214 is
3,215.

A ledger's `counted` names such a line, its first group the count; the
TESTS.md ledger's is its corpus row. `countsMerged` (scripts/ledgers.ts)
writes the summed count on both sides before git's merge, which then sees
one change. Where either side changed the row past its count, or the row
isn't there once on every side, it's left as it was, a conflict for the
author, as any frame's is.

Proof: test/ledgers.test.ts' "a conflict in TESTS.md's corpus count keeps
what each side added to it; one past its count stops", through the driver
as push's rebase calls it. Mutations `counts-merged-ours-alone`,
`counts-merged-past-the-count` and `counts-merged-unasked`
(scripts/mutations/ledgers.ts), each caught.

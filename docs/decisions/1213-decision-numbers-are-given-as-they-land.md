# 1213. A decision's number is given by the push that lands it

Date: 2026-11-29.

Status: accepted (#2641). It builds on
[1101](1101-the-inner-check-runs-what-a-change-reaches.md)'s rounds of a
push past a moving `main`, and on
[1093](1093-the-check-before-a-push-is-the-pushs-check.md)'s rule that a
push lands what it checked. It replaces `bun run adr:next` and `bun run
adr:renumber`, which no decision recorded (docs/decisions/README.md said
how to use them).

Case ([0262](0262-when-rust-and-js-disagree.md)): none. This is about the
development loop's names for decisions, not about what the JS means.

## Context

A new decision took the next number when its author wrote it: `bun run
adr:next`, one past the highest that `main` or the branch had. Two changes
written at once each took the same one. On 2026-11-27, a76aa62b4 and
657f9ca6f both landed a decision 1209, nineteen minutes apart:

- Git saw no conflict. The two files have different names, and the
  index, docs/decisions/README.md, is merged by keeping both sides' lines.
- The second push's check missed it. Its first round ran before
  a76aa62b4 landed. The round after its rebase was a sanity pass ranked
  to a 45 s budget, which left out the architecture test that says "no
  two decisions share a number". A new file also has no readers in the
  test map.
- CI found it after both had landed, and `main` stayed red until
  7eff026b9 renumbered one decision by hand: 16 lines in 12 files. The
  second commit's message still says "ADR 1209".

`bun run adr:renumber` would have rewritten every standalone number on
the branch's added lines. That isn't exact: `(?<!\d)1209(?!\d)` also
matches `#1209`, an issue's number, and a timing of 1209 in a fixture.

## Decision

**A new decision is written without its number, and `bun run push` gives
it the next number of the `main` it lands on.**

1. **The form.** A new decision is `docs/decisions/0000-<slug>.md`. Its
   slug is lowercase letters and digits joined by `-`. Wherever its
   number goes, write `0000-<slug>`: its heading (`# 0000-<slug>.
   Title`), the index's line, links (`[0000-<slug>](0000-<slug>.md)`,
   `../decisions/0000-<slug>.md`), other decisions' Status lines, code
   comments, TESTS.md, docs/dev-loop.md and commit messages. A name is
   `0000-` followed by a slug, not inside a longer word or number. A
   decision that's amended is still amended in place, and takes no new
   number. `docs/decisions/draft/` keeps its meaning: a proposal, not yet
   decided. One accepted moves up a folder as `0000-<slug>.md`.
2. **The numbering** (`scripts/adr.ts`' `numberBranch`). It is push's
   `number` phase. It runs past the rebase, its compile gate and any run
   again, and before anything reads the tree, so the tree the round builds,
   checks and pushes is numbered.
   - The numbers come after the highest of `main`'s decisions, in the
     order the branch's commits added its decisions, then by slug.
   - Each commit of the branch is made again, never merged: each file
     that names a new decision gets the number, the decision's file is
     renamed `<NNNN>-<slug>.md`, and the message is numbered. Author,
     committer and dates are kept.
   - Its two rules are one pass: `0000-<slug>.md` becomes
     `<NNNN>-<slug>.md`, and any other `0000-<slug>` becomes `<NNNN>`.
   - It refuses a change, before any build, that has:
     - a name of a new decision that the branch doesn't have, misspelt or
       dropped, in a file at its line or in a message;
     - such a name in any path other than the decision's own file;
     - a decision's slug that a numbered decision already has;
     - a merge among its commits.
3. **One way.** Push refuses a new decision numbered by hand: a decision
   whose number `main` doesn't have. It also refuses a number the change
   adds that another decision takes, main's or its own (`numberRefusal`,
   this decision's first step). `adr:next` and `adr:renumber` are gone.
   On the tree, `test/architecture-decisions.test.ts` refuses any name of a new
   decision, a file or a reference, naming each place and saying
   `bun run push` numbers it. So a decision pushed unnumbered by a raw
   `git push` turns CI red at once.
4. **Rounds.** A round past a rebase numbers again from the branch as it
   was before the push. Its numbers are of the `main` it's rebased onto
   now, and they move only where `main` took one. A round whose numbers
   differ from the round before's is checked as a first round. A push
   lands only on the base it numbered against: `git push HEAD:main` is
   fast-forward only, and push rebases and checks again where `main`
   moved. So two pushes can't land one number.
5. **Not landing.** A push that numbered and doesn't land puts the branch
   back as it was before the push, exactly. That covers a refusal, a
   failed check and a signal. A push that ended unawares (killed, or the
   machine went down) is put back at the next push's start, from the two
   refs of this worktree it keeps, `refs/worktree/push-original` and
   `refs/worktree/push-numbered`. If a commit was made on the branch
   since, or its tree has a change, push touches neither and says how to
   put the branch back.
6. **Verdicts across numbering.** The mutations judged before the push
   were judged on the unnumbered tree. They are carried across the
   numbering, under one invariant: the numbered tree differs from the
   unnumbered one only by the names and the renames. Each file is checked
   mechanically, in each commit. Its numbered text, taken back
   (`unnumbered`, each number standing alone or as `<NNNN>-<slug>.md`
   back to its name), must be what was numbered, byte for byte. A file
   for which that fails counts as changed under the verdicts carried
   (`Numbering`'s `touched`, `bun scripts/judged.ts carry`'s files), so a
   mutation that reads it is judged again. Examples: a number that stood
   alone before, such as an issue's `#1210`, or a numbering that wrote
   more than names. CI's check judges the pushed commit's whole set again,
   so a carry that's wrong turns CI red and never lands a change unjudged.

## Why

The number is chosen when it can't collide: against the `main` the
change lands on, by the one process that lands it. The renumbering is
exact because the names are written to be found. `0000-<slug>` occurs
nowhere else in the tree, and a slug tells several new decisions apart.

The incident, replayed: 657f9ca6f's change was written over 657f9ca6f^
(main with a76aa62b4's 1209) with `0000-<slug>` on each line that
7eff026b9 renumbered. Numbering it took 0.44 s and gave 1210. Each of
7eff026b9's 12 files, and the whole tree, were byte for byte what
7eff026b9 made by hand, and the message said ADR 1210 too.

Carrying the verdicts matters. In that change, every mutation of a file
that names the new decision would have been judged again: 110 of them,
77 of scripts/testMap.ts. Only TESTS.md was touched, by its `#1210`, and
no mutation reads it.

## Alternatives

- **Only refuse a number `main` took, past the rebase** (this decision's
  first step, `numberRefusal`). It keeps `main` green, but it stops the
  push rather than fixing it, on a sanity round after a whole check. The
  renumbering by hand was inexact, and two ways stayed. It is kept as the
  invariant of every round.
- **Reserve numbers on `origin` as refs.** Atomic, but it needs a write
  to the remote while the decision is being written. It also leaves gaps,
  and abandoned reservations, in a second store to clean.
- **Always run the architecture test's decision checks in push.** The
  same refusal as the first, slower.
- **A commit of push's own that numbers, on top of the change.** The
  history on `main` would keep names that no number replaces in messages
  and trees, and `git log --grep "ADR <NNNN>"` would miss the change.
- **Slugs or dates for names.** That gives up the convention of every
  decision there is.
- **Count every file numbering changed as changed under the verdicts.**
  It's sound without the invariant, but it judges a change's whole set
  again: 110 mutations in the replay.

## Consequences

- A push with no new decision runs the phase in a few git commands (a
  merge-base's commits listed and searched) and is otherwise as before.
- A push of a branch that adds a decision numbered by hand is refused.
  Branches in flight rename theirs to `0000-<slug>.md` and their
  references to `0000-<slug>`.
- On a branch, `test/architecture-decisions.test.ts` fails on the branch's own new
  decisions until push numbers them, which is by design. A check run on
  the branch before the push says so in that one test.
- CONTRIBUTING.md, docs/decisions/README.md, docs/decisions/draft/README.md
  and DEVELOPMENT.md say the form.
- Tests:
  - `test/adr.test.ts`: the names, the plan, a branch of two commits
    numbered past a `main` that took the next number, the refusals, the
    sloppy numbering that falls back to touched, and the tree's rule;
  - `test/push.test.ts`: the round's order, a branch put back, rounds
    numbered again from the branch as it was, and the carry;
  - `test/judged.test.ts`: the carry's files besides;
  - `test/architecture-decisions.test.ts`: no new decision on the tree.
- Mutations are in `scripts/mutations/adr.ts`, `push.ts` and `judged.ts`.

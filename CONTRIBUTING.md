# Contributing to rust-js

**Rust in. Readable JavaScript out.** Keep compiler code simple, preserve
Rust's checks, and treat generated JavaScript as part of the product.
These guidelines apply to contributors, maintainers, and AI coding agents.
The project's north star and principles are in [AGENTS.md](AGENTS.md); how
to set up and run its checks is there too.

## Correctness first

**A wrong answer is worse than a refusal.** Generated JavaScript either
behaves as the Rust does, or the compiler refuses the program with a clear
error that names what isn't supported. Never emit JavaScript that runs but
behaves differently, except for the deliberate differences listed in
[the semantics](docs/guide/semantics.md), each documented and tested.

- **Never bypass rustc's checks** to make a feature compile, and never
  publish partial output when compilation fails.
- **A refusal that turns into a crash or a different answer is a
  regression**, even where the feature was unsupported before. rustc's own
  tests record how each listed test fails, and fail the run when one gets
  worse ([ADR 0089](docs/decisions/0089-rustc-tests.md)).
- **Known-failure lists only shrink.** A change may take tests off
  `test/rustc-known-failures.txt`; adding one needs a reason in the change.

## Issue priority

| Label | When |
|---|---|
| `P0: wrong answer` | The JS does what the Rust doesn't. |
| `P1: crash or blocker` | rust-js panics, `main` is red, or a port is blocked. |
| `P2: refused` | Valid, idiomatic Rust is refused. |
| `P3: readability` | The JS is right but reads worse than a person would write it. |

A refusal is better than a wrong answer, so issues are worked in this order,
and every issue carries exactly one of these labels. A P0 is fixed or filed
at once, as [Correctness first](#correctness-first) says.

The exception is a `dev-loop` issue, which speeds up the development loop. It is
worked before the P0s, whatever its priority label: once the loop is faster, every
fix after it, the P0s included, iterates on faster feedback (the user,
2026-11-07). Such an issue still carries one of the labels above, for its
kind of fault.

Every issue also carries one `kind: …`, the mistake its fix corrects, one
`area: …`, the owner whose question it answered wrongly, and `regression`
where a known commit broke what worked. [docs/bug-kinds.md](docs/bug-kinds.md)
defines them, says what a filer records and who confirms the kind, and how
their counts choose the next refactor.

## Architecture principle

**Understand each piece through its responsibility and contracts.**

Organize rust-js so someone can understand and change one piece by reading
its code and the contracts it uses, without learning unrelated implementation
details. Each piece should know only the concepts necessary to do its job.

A boundary does not mean having no dependencies. It means depending on clear
contracts rather than another piece's internals. For example, a printer needs
to understand the JavaScript tree and source locations. Rust trait resolution
and choosing runtime dependencies belong to earlier work.

When contributing code:

- **Give each piece one coherent responsibility.** Make clear what it
  receives, what it produces or changes, and what it guarantees. Splitting
  files alone does not create boundaries.
- **Split a file near the cap by concept before it grows.** A compiler or
  test file is at most 1,500 lines (ADR 0572), and one over 1,350 doesn't
  grow: split it by concept, one module per concept named for it, in a
  commit of its own, then make your change. Never squeeze it to fit by
  moving imports, joining lines or cutting comments.
  `test/architecture.test.ts` fails on a file over 1,350 lines that grew
  since your change left `main`, and `bun run file-sizes` lists them (#1334).
- **Give each decision and state one owner.** Other pieces ask that owner
  through a clear API. Do not duplicate its rules or reach into its internal
  state.
- **Keep changes local.** A change to one responsibility should not require
  edits to unrelated pieces. When a change crosses several boundaries,
  explain why each affected piece needs to change. Judge the responsibilities
  affected, not just the number of files edited.
- **Pass only what the work needs.** Prefer explicit inputs and narrow
  contexts over a large compiler context that exposes unrelated capabilities.
  Query code receives facts and query capabilities; emission code receives
  emission capabilities.
- **Keep dependency direction explicit.** Follow the layers and permitted
  dependencies in [the architecture](docs/architecture.md). Put coordination
  in the piece responsible for orchestration, and name it there as an
  exception. Avoid cycles between responsibilities.
- **Code goes in its layer's crate.** The compiler is a workspace
  ([ADR 1181](docs/decisions/1181-the-compilers-crates.md)): the driver in
  the binary, `src/`, with the front end's pipeline, `src/pipeline.rs` and
  `src/pipeline/`; the rest of the front end, rustc's, in
  `crates/rust-js-jsx`, `rust-js-lower` and `rust-js-mir`; and owned output and printing in
  `crates/rust-js-program` and `rust-js-emit`, with no rustc. Name another crate's item by its crate's path,
  `rust_js_program::collections::IndexMap`; make `pub` only what another
  crate uses. Move a module between crates with `git mv`, then `bun
  scripts/move-paths.ts`; rebased onto a move, run `bun scripts/move-paths.ts
  --rebase`, which rewrites the branch's own lines alone.
- **Carry decisions forward as explicit data.** A later phase consumes an
  earlier phase's answer rather than reconstructing it from names, generated
  text, or implementation details.
- **Decided once, then read.** A fact one owner decides at one point of
  the pipeline is a type that's undecided until then, and its readers ask
  it only through what refuses an undecided one, as `InPlace` is till
  `body_queries/in_place.rs`' `decide` runs (#1327); an architecture test
  holds that only the owner decides it. A state that changes as the work
  goes is one enum whose transitions are named methods, matched
  exhaustively, never two `bool`s whose fourth combination nothing makes:
  tidy's `Again` (#872), ranges' `Settling` (#873), the runtime's
  `$closing` (#870). `test/architecture-state-flags.test.ts` counts each
  file's loose flags, a `Cell<bool>`, a struct of two `bool`s or more, a
  runtime file's properties set to `true` or `false`, and the count only
  shrinks: a new one is an enum's state, or says on the line above it why
  it isn't one, `// Flags, not a state: ..`.
- **Each answer others ask is the owner table's.** A function of the
  front end visible outside its module (`pub`, `pub(crate)`,
  `pub(in crate::…)`, a top module's `pub(super)`) that answers a question, a `bool`, an `Option` or
  an enum of answers, is named in a row of
  [the architecture's semantic owners](docs/architecture.md#semantic-owners),
  under its owner, or marked `// helper: <reason>` above its `fn`; a row
  whose answer bottoms out in one primitive names it, and only its owners
  read it. `test/architecture-owners.test.ts` holds both
  ([ADR 1175](docs/decisions/1175-the-owner-table-kept-complete.md)). A
  second module answering a row's question is filed as
  `kind: duplicated authority`, not given a row of its own.
- **Separate transformations from external effects where practical.** Keep
  compiler decisions testable from explicit inputs. Give filesystem access,
  process execution, and user-facing output clear owners; orchestration
  connects them to the transformations. Preserve rustc's established query
  and diagnostic contracts rather than forcing every function to be pure.
- **Keep boundaries small and meaningful.** Introduce an abstraction when it
  hides a real responsibility or protects an invariant. Avoid wrappers,
  forwarding APIs, and frameworks that merely move code around. Where
  forwarding is worth having, such as `shortcuts.rs`, keep it in the place
  the architecture names, and let it only shorten a call, never decide.
- **Abstract demonstrated needs.** Share code when it represents the same
  responsibility or rule. Similar-looking code with different reasons to
  change may remain separate. Do not introduce frameworks for hypothetical
  future requirements.
- **Protect semantics across boundaries.** Make evaluation order, side
  effects, representations, and failure behavior explicit in contracts.
  Architectural improvements must preserve established behavior.
- **Make important boundaries enforceable.** Use Rust's types and visibility
  where practical, [architecture checks](test/architecture.test.ts) for
  dependency rules, and behavior tests for semantic guarantees. Update the
  documentation and checks when deliberately changing a boundary.

Before finishing a change, ask:

> Can someone explain why this piece is correct using its own code and its
> dependencies' contracts? Does it know, access, or decide anything that belongs
> to another owner?
>
> If this requirement changes, how much unrelated code must change with it?

If answering requires inspecting unrelated internals, improve the boundary or
explain why that coupling is necessary.

## Making a change

Read [the guide](docs/guide/README.md), which says how rust-js is used today,
the relevant [design decisions](docs/decisions/README.md), including later
amendments, the [architecture](docs/architecture.md), which says where a
change goes, and the existing implementation and tests. Follow the
established phases and reuse evaluation-order machinery. Verify uncertain
library behavior from local source.

1. **Start with a test.** Write a small Rust example, usually a corpus case
   in `test/corpus/`, and the JavaScript it should produce. For a bug, see
   the test fail before changing the compiler.
2. **Compare with native Rust** where the two should agree: a corpus case
   runs both and compares their output. Test intentional differences
   explicitly. An operation on numbers, strings or chars also goes in its
   boundary matrix, `scripts/matrix.ts`, which tries it on each value where
   implementations go wrong ([ADR 0182](docs/decisions/0182-boundary-matrices.md)).
3. **Read the generated JavaScript.** It should read as a person would write
   it. Review every snapshot diff before accepting it with `bun run bless`.
4. **Prove the tests can fail.** For each new behavior or guard, add a
   mutation to its module's list in `scripts/mutations/`: a plausible bug
   that its tests must catch ([ADR 0093](docs/decisions/0093-mutations.md)).
   A mutation that survives means a missing test. Code no program reaches
   is held by a unit test, which its mutation names as `unitTests`, a
   `cargo test` filter, in place of `tests`. A survivor's evidence is the
   whole suite and React's port, `bun scripts/mutations.ts --retire=<name>`,
   never one suite: it names the rows that catch it, or shows its code is
   reached by none, which is then removed. A runtime helper's mutation is
   caught only by a case that reaches that helper: a chain is made in place,
   where the runtime steps it, only in some forms (of a crate's own
   iterator, where its own `next_back` is called elsewhere, ADR 0456), so
   its case forces that form, and is checked against the mutant.
5. **Record the decision.** A new semantic choice or important architectural
   tradeoff gets a design decision in `docs/decisions/`, indexed in
   [docs/decisions/README.md](docs/decisions/README.md), written without
   its number as `docs/decisions/0000-<slug>.md`, with `0000-<slug>`
   wherever its number goes, the commit's message too: `bun run push`
   gives it the next number of the `main` it lands on. Explain
   the choice, its reasons, and the alternatives and costs considered. A change to an existing decision amends
   it, saying what changed and why. A difference from native Rust also goes in
   [the semantics](docs/guide/semantics.md), with its section's other differences
   and in the list at its end.
6. **Update the guide.** [The guide](docs/guide/README.md) is how rust-js
   is used today, the one place that says what a program writes and what it
   becomes. A change that adds, amends or supersedes a decision, or changes
   what a construct compiles to, a binding's shape, a diagnostic or a
   build step, updates the page that says so, in the same commit: `bun
   run docs` writes each example's JavaScript, and `test/docs.test.ts`
   fails where a page isn't what the compiler makes. A decision says why;
   the guide says what's current.
7. **Track progress.** Update [roadmap](ROADMAP.md) items when their
   acceptance criteria are met, with evidence;
   [the crate corpus](docs/crate-corpus.md) when a change moves it; and
   [the known limitations](docs/guide/limitations.md) when a change lifts a
   refusal a person can meet, or adds one: `test/limitations.test.ts`
   fails on an example there that compiles.

Keep native and browser compiler behavior consistent, and check real
examples or the playground when the change affects integration.

## Verification and review

Push with `bun run push`, the one way (DEVELOPMENT.md, "Working on `main`"):
it rebases onto `origin/main`, rebuilds, checks `std/`, runs `check:fast
--all` and the React port's gate, holds the diff to the pushed commits'
files, and pushes only what it checked.

Use the pinned Rust toolchain and Bun for JavaScript tooling. Commands are
in [package.json](package.json).

While working, run the checks that exercise the changed responsibility: its
corpus cases, its module's mutations, the architecture test. **Before
merging, everything [the check workflow](.github/workflows/check.yml) runs,
and rustc's tests, must pass**: a change can break what it never meant to
touch, and a reformatted line can break a mutation. Run the focused checks
locally and the whole check on CI, as [DEVELOPMENT.md](DEVELOPMENT.md)
describes; [AGENTS.md](AGENTS.md) lists the exact commands. Commit any list
a check rewrites, such as rustc's known failures, with the change that moves
it. Documentation-only changes need content and
link checks.

Commit and pull request titles start with `feat(rust-js):`,
`fix(rust-js):`, `chore(rust-js):` or `perf(rust-js):`. In the pull
request, explain the problem, the resulting behavior, and how it was
verified. State any remaining limitations, and any checks that were not
run.

# 1216. A tested program's split bodies are its own: its contract offers the entry alone

Date: 2026-12-05.

Status: accepted (#2672). It amends
[1193](1193-a-checked-function-rust-calls-is-split.md): a contract names
a split function's body only where the crate's JS exports it, both asked
of one answer, `Split::offered`. It keeps
[1076](1076-each-modules-tests-are-its-test-file-for-the-crates-runner.md)'s
#597 amendment, a test build's program is the JS `rust-js build` makes,
byte for byte.

Case ([0262](0262-when-rust-and-js-disagree.md)): results change, so
Rust's behaviour is kept. Natively strsim's integration tests pass; as JS
their module failed to load, eight Crater wrong answers.

## Context

`rust-js test` builds an app's library for its integration tests as a
program that writes a contract, `--tested` (ADR 1076, #597): its analysis
is a program's, `krate.library` false, and `tests/*.rs`, crates of their
own, read the contract to call it.

ADR 1193 splits a checked function a program's own Rust calls in two, its
entry `f` and its body `f$`, and in a program keeps the body private. Two
places answered whether a consumer may call that body:

- `library/exports.rs` wrote `unchecked: split.unchecked(id)` into the
  contract for every split function, a library's or a program's;
- `split::written` exported the body only where `krate.library` and the
  entry is exported.

So a `--tested` program's contract named a body its JS never exported.
strsim's `levenshtein`, split because its own `normalized_levenshtein`
calls it, was offered as `levenshtein$`; `tests/lib.rs` imported it, and
the module failed to load: `does not provide an export named
'levenshtein$'`, 88 of 96 tests as native. Both sides came in with
1b02e5b57. A library, `--library`, agreed by chance: both sides were
true for each split function it exports.

## Decision

**Whether a crate's consumers are offered a split function's body is one
answer, `Split::offered(id)`** (`boundary/split.rs`): the body's name for
a library, which its consumers may call any of; none for a `--tested`
program. Its two readers consume it:

- the contract's `Item.unchecked` is `split.offered(id)`;
- `written` exports the body where the entry is exported and `offered`
  says so, or another of the crate's modules imports it, as before.

`written` no longer takes the library flag; `Split` carries it, decided
once in `find_split`.

A `--tested` program's JS is unchanged, what `rust-js build` makes, its
bodies private. Its integration tests call each split function's entry,
as they call every function it doesn't split, so they pay its checks.

```js
export function distance(a, b) {
  $checks("distance(a, b)", a, $checkStr, b, $checkStr);
  return distance$(a, b);
}

function distance$(a, b) { .. }
```

## Why

- **One answer, two readers.** A contract that names what the JS doesn't
  export is a load failure, wrong whatever the program computes; one rule
  read by both can't disagree again.
- **The tests run the JS you ship** (ADR 1076, #597). Exporting the body
  only for a test build would make its JS other than `rust-js build`'s.
- **The cost is the checks.** A test's call of an entry checks values the
  test's Rust made, which the checks accept: the same answer, slower.

## Alternatives

- **Export the body in a `--tested` build**, as a library does: the tests'
  calls skip the checks, but the JS they test is not the JS shipped, and
  every split function's body becomes a public export.
- **Split every function of a `--tested` program, as a library's**: more
  wrappers, and more JS unlike `rust-js build`'s.
- **Mend the contract alone**, `unchecked` read only where
  `krate.library`: the same answer, but in a second place again, beside
  `written`'s.

## What holds it

- The pair `test/crates/pairs/split_body_of_a_tested_program/`, whose
  `dep` is `//@ tested`, a new pair directive (`test/crates.ts`), built
  `--tested --manifest` as `rust-js test` builds strsim's: red before,
  `does not provide an export named 'distance$'`.
- `test/boundary-split.test.ts`, "a tested program's split body is its
  own": its JS is `rust-js build`'s byte for byte, its body private, and
  its contract names no body.
- Mutations `tested-program-split-body-offered`,
  `split-body-exported-unoffered` (`scripts/mutations/lower/boundary/split.ts`)
  and `tested-program-contract-names-its-body`
  (`scripts/mutations/lower/library/exports.ts`); `library-body-unexported`
  retargeted.
- Crater: strsim 0.11.1, 96 of 96 as native.

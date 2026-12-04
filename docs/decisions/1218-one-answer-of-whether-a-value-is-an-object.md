# 0000. One answer of whether a value is a JS object

Date: 2026-12-05.

Status: accepted (#2685). It amends
[0020](0020-structs-and-tuples.md), whose mutation set the analysis
fills, and [0147](0147-replacing-through-mut.md), whose rule of what a
`&mut` replaces in place the representation answers.

## Context

Two modules decided whether a type may be a JS object:

- **The representation**, `FnCx::is_object` and `may_be_object`
  (`representation.rs`), by the value JS holds: a struct of fields, a
  tuple, an array, a cell, a counted `Rc`, a `Vec`, a map, an enum each of
  whose variants has fields, and so on. A `&mut` to one is the object, and
  a write of the whole through it, `$assign`, changes it in place (ADRs
  0025, 0072, 0147).
- **The analysis of what's changed in place**, `object_like`
  (`analysis/mutation.rs`), by the type's kind: every ADT but a `Box`, a
  `String`, an `Option`, an `Rc` or `Weak`, a unit struct and a `TypeId`;
  every tuple but `()`, every array and slice. It decides which types go in
  the mutation set (ADR 0020), whose copies the copy policy makes.

They disagreed. #2676 (a `TypeId` is a string) had to change both: with
only the representation corrected, the analysis made noisy copies
(`{ ...tagged, id: tagged.id }`); with only the analysis corrected, a
`&mut TypeId` was `$assign(slot, { .. })`, `false false` where native
prints `true true`. Mapped whole, the two answers differed on:

| A type | `object_like` | The representation | What it did |
|---|---|---|---|
| std's struct JS holds as a number or a string: `Duration`, `PathBuf` | object | not one | **Wrong answers.** `a.d += d`, `t.0 += d`, `ds[0] += d`, `a.path.push(..)` and `grow(&mut a.path)` write the field whole, `a.d = ..`, changing the object holding it, but the place rule ("a `&mut` of a part that's its place") skipped what it took for an object, so the holder wasn't in the set: a `Copy` struct's copy, or a clone, made before changed with it |
| a `NonZeroU32`, a fieldless enum, a class's unit struct, an untagged enum of non-objects, a `MaybeUninit` of one | object | not one | Noise where something else made the holder copied: the copy copied the field again, `{ ...c, light: c.light }`; `[EMPTY; 2]` made with `Array.from`; and the wrong answers above, where nothing did |
| an `impl Trait` | never | its hidden type's | Refused as an internal error where its tuple is written in place (#2709: the copy policy reveals none; this change makes the analysis see it as the representation does) |
| a `dyn Iterator`, a pair `dyn` | never | object | No write of an unsized value is whole; unchanged in practice |
| a counted `Rc` or `Weak` | never | object | A real nuance: an object its owners share, whose `&mut` is a cell |
| an iterator JS holds as no object, a fieldless enum's, in a generic field | object | not one | A real nuance: generic code holds it in a place of its own, `{ value }` (#2255), which its step writes in place |

## Decision

**Whether a value is a JS object has one owner, the representation's
`Objects` (`representation/objects.rs`), asked of what's known before any
body is lowered: the crate's `Recognition` and its counted `Rc`s.** Its
`shape`, `is_object` and `may_be_object` are the ones the lowering's
`FnCx::shape`, `is_object` and `may_be_object` forward to, of its body's
recognition (`FnCx::objects`), as the drops' `drop_runs` is asked by the
analysis and the lowering alike.

The analysis asks it one question, **`Objects::may_be_written_in_place`**,
of each type it sees written, of each body's typing environment, so an
`impl Trait` is what it stands for. The two nuances are explicit facts on
the owner, each named:

- **`shared_by_owners`**: a counted `Rc` or its `Weak`, an object its
  owners share (ADR 0523). No write changes it in place: a `&mut` to one is
  a cell, whose `*r = v` gives the place another (ADR 0147, amended). The
  `&mut`'s form asks the same fact (`mut_ref.rs`).
- **`placed_by_generic_code`**: an iterator JS holds as no object, which
  generic code and a generic field hold in a place of its own (#2255), a
  step writing that place in place; but a unit struct's, whose one value
  no write changes (`one_valued`, #2251). It moved from the analysis, which
  asked it of a copy's and a clone's `Copy` and `Clone` bounds, to the
  owner of how a placed field is held.

So `may_be_written_in_place` is `may_be_object`, less `shared_by_owners`,
or `placed_by_generic_code` of a type of more than one value. The union
test both ask, a union of a crate rust-js compiles, is `unions.rs`'
`compiled_union`.

Case (ADR 0262): results change, Rust's kept. The wrong answers above now
agree with native Rust; the noisy copies are gone; nothing else changes:
the whole corpus passes in both builds, its one snapshot changed
`const_block_uninit_array.js`'s `Array.from({ length: 2 }, () => EMPTY)`,
a `MaybeUninit<String>`'s `undefined`, to `new Array(2).fill(EMPTY)`, as
its own comment says it needs no copy; the guide's generated JS is
unchanged.

## Consequences

- `test/architecture-objects.test.ts` holds it: no function outside the
  representation answers whether a value is an object (`object_like`,
  `is_object`, `may_be_object`, `may_be_written_in_place`,
  `shared_by_owners`), but `classes.rs`' `is_object`, the
  `#[rust_js::object]` attribute's question; the lowering's `is_object`,
  `may_be_object` and `shape` forward to `Objects`; and the analysis asks
  `objects.may_be_written_in_place` and names no lang item, unit struct,
  `TypeId` or `Rc` of its own to decide it. Each was red before.
- `test/corpus/value_written_in_its_place_changes_what_holds_it.rs` holds
  the wrong answers against native Rust in both builds, red before in both.
- Mutations of the moved rules are `representation/objects.ts`' now, with
  `written-in-place-any-struct` (the analysis's old rule put back) and
  `placed-iterator-written-unseen` new.
- Not this decision's: std's `op=` of a `Wrapping` field, `s.w += x`, whose
  holder's copy is left out though both owners agree a `Wrapping` is an
  object (#2708); and the copy policy's walk revealing no `impl Trait`
  (#2709). `copies::shareable`, whether one JS value can be every use of a
  constant, is the copy policy's question, not this one, and stays a walk
  of its own.

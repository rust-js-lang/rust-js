# 0495. A copied default asks its impl's drops in its impl's terms

Status: Accepted. Amends [0492](0492-a-kept-default-steps-its-impls-iterator.md),
extends [0098](0098-destructors.md) and [0049](0049-traits-and-generics.md).

Case: C ([0262](0262-when-rust-and-js-disagree.md)): each value dropped by
its own drop, as Rust drops it.

## Context

A copied default is given its trait's type parameters' drops, by their
indexes, `dropSelf` for `Self`, in place of the function's (ADR 0098). What
its body calls in its impl's terms, the impl's own method or a dictionary
of the impl, is given drops for the impl's type parameters, whose indexes
the trait's share: of `impl<I: Iterator> Trait for Holder<I>`, the impl's
`I` is index 0, as the trait's `Self` is. So `I`'s drop was `dropSelf`, a
drop of a `Holder`, given to what drops an `I`; a nested default's by-value
`self` was then dropped as the inside of what it is, and threw.

## Decision

**What a copied default makes in its impl's terms is asked of the impl's
drops: the arguments of the impl's own method its body calls, and the
dictionary, and its method's own evidence, of a call through the impl's
trait.** One place, `with_impl_drops`, puts the function's drops back in
the default's place while it makes them, `outer` keeping each function's
drops a copied default is lowered in.

```js
skip_one: (self) => {
  const value = holderIterator_next(self, IIterator, dropI, dropIItem);
```

## Why

- **It's Rust's**: `copied_default_impl_drops` calls an impl's `next`,
  which drops the iterator it replaces, and defaults through the impl's
  dictionary, nested and by value, of a type with a destructor, directly
  and through a `dyn`, with native Rust.

## Consequences

- **A default's body's own types are still asked in its trait's terms,
  `dropSelf`**; only what it makes in the impl's is the impl's.

## Amendment: a default's own parameters are its own, numbered after the impl's (#802, #804)

A copied default's own type parameters, `U` of `fn counted_with<U>`, were in
the impl's terms numbered as in the trait's, after `Self`, which the impl's
own parameter of that number is too: `V` of `impl<I, V> Counting for
Paired<I, V>`. So a `U` was given `V`'s drop, the impl's argument of its
index (#804). And none of its own drops, which its caller gives after its
dictionaries as the trait declares them (ADR 0163), was taken: what it was
given of a `U` was never dropped (#802). Case C of ADR 0262.

- **One mapping puts a default in its impl's terms, `traits::default_args`**:
  its trait's parameters the impl's arguments for them, its own each a
  parameter numbered after the impl's. Its lowering, its slots
  (`slot_bounds`, ADR 0478) and the analysis of what it asks (`type_facts`,
  #737) all ask it; `test/architecture-traits.test.ts` holds it.
- **One environment, `traits::default_typing_env`, where its body is
  lowered**: the impl's bounds, its own in its trait's terms, and those of
  its own parameters alone, and its `Self: Sized`, in the impl's. It
  replaces `impl_typing_env`, a second environment beside the body's, and
  the analysis's own.
- **Its own drops are its caller's**, as an impl's generic method's entry
  takes them (`own_drops_taken`), under its own parameters' numbers in
  both terms, and the impl's while it's lowered (`with_impl_drops` asks
  them there, `impl_owned`); those after the last it uses left out.

```js
counted_with(self, extra, dropU, dropUItem, dropUIntoIter) { ... }
```

Held by `test/corpus/default_own_param_drops.rs` and
`default_own_param_numbered_as_the_impls.rs`, with native Rust. A default
whose `Self`, of an impl that isn't a blanket one, is stepped as a JS
iterator is #803's.

## Amendment: a copied default's body is in its impl's terms (#803)

A default copied into an impl that isn't a blanket one, `impl<I: Iterator>
Keeping for Wrapper<I>`, read its `Self` half in its trait's terms, a type
parameter's JS iterator (`Iterator.from(self)`, `$intoIter(self)`), and
half in the impl's, the struct's own `next`, so `self.map(Some).collect()`
of a `Wrapper(Countdown(20))` gave one item, not two, and a `Paired`'s
`self.count()` counted its fields. Case C of ADR 0262.

- **Its body is lowered from its MIR in the impl's terms**,
  `Mir::in_terms_of` of `default_args`, normalized where
  `default_typing_env` knows it, and each closure in it too
  (`copied_default_args`). Nothing in it is in its trait's terms any more:
  `in_impl_terms`, the drops' trait-terms mapping, `with_impl_drops`
  (this ADR's decision) and `through_entry` (ADR 0454, #690) are gone.
- **Its environment is the impl's and its own where clause in the impl's
  terms** (`default_typing_env`), normalized there, `T::Item:
  IntoIterator` of its `Self::Item: IntoIterator`; not its trait's `Self:
  Trait`, which would be chosen over the impl that meets it. Its const
  parameters are the impl's and its own, numbered after the impl's: a
  default's `N` numbered as the impl's `K`, refused before (ADR 0135), now
  compiles.
- **It drops as the impl does, with the impl's drops**
  (`impl_drops_for_default`), its own type parameters' drops beside them
  (#802, #804), the impl's associated types' under indices past every
  parameter's.
- **Its entry takes what its caller through the dictionary gives**, in the
  trait's forms, made the impl's at the top of its body, as an impl
  method's entry makes them (`entry_forms`): `const c = self.value;` of a
  `&mut self` generic code gives in a box. One that gives back a `&mut`
  its impl holds otherwise is refused.
- The box its entry takes of a `self` is named `self`, but `boxed` where
  the `self` it holds keeps that name, one of no struct
  (`analysis::naming::self_box_name`): a box is never named as what it
  holds. Its `&mut self` given on to generic code is boxed again and copied
  back, as an impl's own method's is (ADR 0454), where it was the box it was
  given (#809, P3; `docs/readability.txt` blessed for it).
- Its `self` is named after its type, as an impl's own method's is
  (`(meters) => ..`), and what generic code needed, `$someAt`, `$held`,
  `dropSelf`, goes where the types are known.

```js
twice(self) {
  const c = self.value;
  cCounter_bump(c);
  cCounter_bump(c);
},
```

Held by `test/corpus/default_of_a_non_blanket_impl_steps_its_self.rs`, with
native Rust, its `for _ in self` too, as generic code's `for` over a
`Wrapper<I>` is since #806; about 40 snapshots move (the user's approval,
through worker-01 agent).

## Amendment: a collect in a copied default asks its types as they are (2026-11-06, #799)

Since #803 a copied default's MIR is the impl's, normalized where
`default_typing_env` knows it, so what std collects in place in, of its
iterator and items, is asked of them as they are: `collected_in_impl`,
which put them in the impl's terms, is gone, and its mutation,
`in-place-default-in-trait-terms`, with it. No case's JS changed, as a
program or a library (case N).


## Amendment: a copied default's types are asked as they are (2026-11-06, #809)

`impl_type`, which normalized a type in the impl's typing environment
where a copied default asked one, its drops', a lost `dyn`'s drop's and its
`Iterator` dictionary's, is the identity since #803 put its MIR in the
impl's terms, normalized there: made the identity, no case's JS changed,
as a program or a library, nor any lowering test. It's gone, with
`default-evidence-trait-terms`, which made it so and survived.

## Amendment: what a caller gives of a default's clause it can't meet, and a copied default's closures (2026-11-06, #828)

Since #798 an impl's slots include those each kept default's where clause
names. Generic code that calls one of a blanket impl's defaults was then
asked to give the slot of another default's clause it can't meet there,
`<<I::IntoIter as Iterator>::Item as IntoIterator>::Item` of itertools'
`intersperse`, and was refused. Such a type can't be normalized where
the clause doesn't hold, so no value of it exists there and nothing called
there reads its slot. `drops::no_type_here` is the one answer, of the
concrete case #798 made (`<u8 as IntoIterator>::IntoIter`) too: its drop
is nothing (`DropQuery`) and its facts aren't given (`gives_slot`). It
says so only of type parameters the environment bounds. A dictionary's
method's own `I`, read where its impl's bounds hold, is none of its own,
and its slot, `from_iter::<I>`'s in-place buffer (#794), is still given.

A fact of an impl's slot is found by the slot's type as the bounds here
normalize it (`given_fact_of`), so a copied default whose where clause
says `Self: Iterator<Item = T::Item>` finds the `<Self as Iterator>::Item`
slot it was given as `<T as TupleCollect>::Item` (itertools'
`collect_tuple`). `pattern_paths` follows `elt @ Some(_)`, a binding whose
subpattern moves nothing, as the whole moved into `elt`. A closure made in
a copied default is read with the default's arguments and its own generics
past them, its kind, signature and captures, as they are. Before this,
rust-js crashed on itertools' `minmax_by`'s `|_| ()`, "type parameter out
of range when instantiating".

Held by `blanket_default_beside_an_unmet_clause.rs`,
`default_matches_its_tuple_whole.rs` and
`copied_default_closure_of_its_own_generics.rs`, both builds; mutations
`impossible-alias-unsupported` (retargeted), `unmet-generic-alias-unsupported`,
`unmet-slot-fact-given`, `binding-at-whole-unfollowed`,
`given-fact-unnormalized` and `copied-closure-own-generics-dropped`.
itertools still doesn't compile. Every other default of its blanket impl
is lowered too, and about ten of them are refused (#828).

## Amendment: what a copied default's THIR makes is asked in its impl's terms (2026-11-06, #828)

Since #803 a copied default's MIR, its environment and its drops are its
impl's, but the walk of its THIR that finds what its body does with values
that drop (`drops/facts.rs`, ADR 0098) still read its trait's types: of
itertools' `sorted_unstable`, `Vec::from_iter(self)`'s `Vec<<Self as
Iterator>::Item>`, whose drop no slot of the impl's names, was refused as "a
value of an associated type, where a type may have a destructor", and as a
library itertools didn't compile. Case C of ADR 0262: each item drops as
Rust drops it, by the drop its caller gives.

- **Every type a THIR walk asks the drops of is put in the body's terms by
  one answer, `DropQuery::thir_ty`**: of a copied default, or a closure made
  in it, its type instantiated with `traits::default_body_args`, the
  default's arguments and a closure's own generics past them, the one
  mapping `mir_closure_fn` reads its closure's MIR with too; an alias in
  the impl's terms is normalized where its drop is asked, as any is. The
  facts' `holds_drops`, `taken`, a closure's and a guard's drops, a lost
  `dyn`'s, and `pattern_paths`' bindings ask it.
- What a library's copied default moves of its items a way MIR's lowering
  doesn't follow, `let [_, b] = pair;` of a `[Self::Item; 2]`, is refused
  as a generic function's is, where in its trait's terms it compiled
  (`test/diagnostics.test.ts`).

Held by `copied_default_asks_its_drops_in_the_impls_terms.rs`, both builds,
with native Rust, and mutations `thir-types-in-trait-terms`,
`thir-args-of-no-copied-default` and `pattern-types-in-trait-terms`;
`copied-closure-own-generics-dropped` moved to `default_body_args`.
itertools 0.14 compiles again (docs/crate-corpus.md); its probe is still
refused, first at "an iterator's own `last` given a dictionary of its own
type parameter", as before #828.

## Amendment: an array's parts a copied default moves are followed (#1109)

`let [_, b] = pair;` of a `[Self::Item; 2]` in a blanket impl's copied
default was refused as moving part of a value with a destructor, "as a
generic function's is"; but a generic function's, a concrete one's and a
non-blanket impl's copied default's all compiled and ran as native Rust
does, as MIR's lowering moves each part of an array out. Only the THIR
walk of a blanket impl's copy asked `pattern_paths`, whose `_` arm
refused an array's pattern. `paths_in` follows an array's pattern now,
each element by its place and a subslice, `rest @ ..`, after its prefix,
in a tuple's or a struct's field too, so the copy compiles as the generic
function does. What's left of the `_` arm binds nothing by value rustc
lets move, and a binding's subpattern, `elt @ Some(_)`'s, moves nothing
either, as rustc forbids it to: so `moves`, which asked what a pattern
moves in its trait's terms beside the copy's (`pattern-types-in-trait-terms`,
#1109's survivor), decided only that refusal, and goes with it.
`test/diagnostics.test.ts`'s library copied default moving part of its
items compiles now. Held by `array_parts_moved_in_a_copied_default.rs`, a
blanket impl's `[_, b]`, `[_, rest @ ..]`, a tuple's `(first, [_, label])`
and a struct's `Labels { tag, rest: [_, last] }` of items with a
destructor, and a `match` whose arms move part of a value and all of
it, which the THIR walk refuses and MIR's lowering, a body's own, does
right, against native Rust in both builds; mutations
`array-pattern-parts-unfollowed`, and `binding-at-whole-unfollowed`
refitted. `closure-problems-unfiltered` (`drops/parts.ts`), whose catch
was an array's pattern, catches that `match` now.

## Amendment: a copied default's type, in its impl's terms, is normalized where its drop is asked (#1109, #1337)

Case ([0262](0262-when-rust-and-js-disagree.md)): none for results. The
facts were wrong, and the outputs right by luck. `DropQuery::thir_ty`
instantiated a type a copied default's THIR names with its impl's
arguments, but didn't normalize it. `Vec<<Wrapper<I> as Iterator>::Item>`
of a non-blanket impl was then asked as that alias, which the drop slots
take for one dropping nothing. The blanket impl's `Vec<<T as Iterator>::Item>`
drops. So a part-and-whole `match` of a pair of them compiled in the
`Wrapper<I>` impl, agreeing with native Rust only by luck, while the blanket
impl's was refused, "moving part of a value with a destructor".

**What a copied default's THIR names is normalized in its impl's terms
before its drop is asked**, as the doc comment always said, so both
impls answer alike and both are refused. Facts must be true; that refusal
is #1337's to lift where MIR's lowering follows the moves (the
coordinator's decision). Corpus case
`copied_default_of_a_wrapper_normalizes_its_items_drop` (compile-fail);
mutation `thir-ty-unnormalized` (`lower/drops/types.ts`).

## Amendment: a `match` that moves a part in one arm and all of it in another is followed (#1337)

Case ([0262](0262-when-rust-and-js-disagree.md)): none. Each part drops
where Rust drops it.

The THIR walk of a copied default refused a `match` of a value with a
destructor whose arms moved parts of it, `(front, _) if .. =>`, wherever
another arm moved all of it, `both =>`: "moving part of a value with a
destructor". The arms' moves are what MIR's lowering already follows, as it
does where the copy isn't walked, a concrete function's, a generic one's:
an arm that moves a part leaves the rest to its owner, dropped where the
owner goes, after what follows the `match`; one that moves all of it drops
it where that arm leaves it; a guard binds by reference and moves nothing
where it fails; a panic in an arm drops the part it moved, then what's
left. So the rule is one: each arm's moves are followed, `pattern_paths`,
a whole binding's its root's. Corpus case
`match_moves_a_part_or_the_whole.rs` (a blanket impl's copy and a
`Wrapper<I>` impl's, generic functions' beside them, a guard that fails
after binding, a panic in an arm) and
`copied_default_of_a_wrapper_normalizes_its_items_drop.rs`, refused before,
against native Rust in both builds; mutation
`match-whole-arm-beside-a-part-refused`.

## Amendment: every environment `no_type_here` is asked in bounds its parameters (2026-11-11)

`no_type_here` said "no type here" only of type parameters the
environment bounds, so a dictionary's method's own `I`, read where only its
impl's bounds held, kept its slot (#794). Its mutation,
`no-type-of-unbounded-params`, which dropped that condition, survived on
main: a dictionary's method is read under its own bounds as well now, its
default's terms and its impl's one (#1313's `copies_of_default`, 2026-11-11),
so no environment it's asked in leaves a parameter of `ty` unbounded.

Instrumented, the condition was never false in the corpus (both builds and
as libraries), `test/libraries.test.ts`, `test/crates.test.ts`,
`test/iterator-forms.test.ts`, the crate corpus's 100 crates, or the
metamorphic net's `generic`, `generic-instances`, `default-copy`,
`library`, `opaque`, `impl-owned` and `impl-ref` rewrites of every case.
The condition and its mutation are taken off: a type of a parameter that
can't be normalized where it's read is no type there, the bounds' one
answer. The libraries test of #794's `from_iter::<I>` still holds what it
gave.

Taking the condition off left the method's bounds alone to say an entry's
facts, which mutation `entry-facts-without-the-methods-bounds` showed: with
the condition, an entry made without them was refused, and
collect_fallible_into caught it; without, its items were no type there,
dropping nothing, and the case passed by luck (main's mutations, run
42974257083). It's held now by what the method's bounds decide, corpus case
`from_iter_entry_drops_its_items`: a crate's `FromIterator` impl collecting
a `Vec` of items with a destructor through generic code's dictionary,
whose drops, and those of a step that panics, are native Rust's only where
the entry knows its items (Refs #1239).

## Amendment: a body lowered from its MIR is refused what THIR's facts refuse of it (2026-11-11)

Case ([0262](0262-when-rust-and-js-disagree.md)): none for results; no
program compiles or runs otherwise. Two mutations survived on main after
#1337 made a part-and-whole `match` compile, because that `match` was what
caught them.

`closure-problems-unfiltered` refused a MIR-lowered body everything THIR's
facts refuse, not only what they refuse of its closures. The filter kept
out what they refused of a part moved, which MIR's lowering follows. That
can't be refused any more: `pattern_paths` follows every pattern, an
array's too, since #1109, and #1337 took off the `match` rule's whole arm.
What else they refuse is a value whose drop rust-js can't run, which MIR's
lowering refuses too, or a `dyn` that a value with a destructor makes, which
MIR's bodies didn't reach. With the filter taken off, the corpus in both
builds, and rustc's `drop/`, `closures/`, `moves/` and `borrowck/` tests,
compiled and ran exactly as before. Probes compiled exactly as before:
moving part of a boxed or temporary pair, `Box`/`Rc` to `dyn Show` and
`dyn Send`, an associated type's value, and a #1320 `impl Trait` value
passed on. The only difference was one more error at a closure holding a
#1320 value, which MIR's lowering already refuses. So the facts no longer
say which problem is a closure's. `check_drop_facts` refuses each of them,
the one rule both lowerings ask. The mutation is taken off.

`thir-ty-unnormalized`, which asked a copied default's types un-normalized,
is held now by THIR's closure rule, which asks what a closure holds drops.
That is `closure_in_a_wrappers_copied_default_holding_its_items.rs`, a
compile-fail case: a `Wrapper<I>` impl's copied default making a closure
that holds its `Vec<Self::Item>` in a tuple. Un-normalized, the items are
taken to drop nothing, and it compiles by luck, where a generic function's
and a blanket impl's are refused.

## Amendment: THIR's part-move refusals are taken off (2026-11-11)

Case ([0262](0262-when-rust-and-js-disagree.md)): none for results; no
program compiles or runs otherwise. Since #1109 and #1337, `pattern_paths`
followed every pattern: it never said "none". So none of THIR's part-move
refusals could fire:

- `owner_used`'s `let`, `if let` and `match` rules, "moving part of a value
  with a destructor";
- the three temporary rules, "taking apart a temporary" and "moving part of
  a temporary";
- `follows`.

The one rule left in `owner_used`, a field moved out of what isn't a struct
or a tuple, could only fire for a union, whose fields have no destructor.

Every body these facts guard is lowered from its MIR (ADR 0364): a function,
a closure, a copied default and a generic impl's constant. MIR's lowering
moves each part out and drops what's left where its owner goes. So the
rules are taken off, with `Taken`, the facts' set of owners,
`pattern_paths`, `paths_in` and `Path`, which nothing else read. What the
facts refuse now is a closure that holds a value with a destructor, and a
value whose drop rust-js can't run.

Taken off, the corpus in both builds and as libraries still runs as native
Rust does, and rustc's `drop/`, `closures/`, `moves/` and `borrowck/` tests
give the results they gave before, test by test (180 pass, 5 fail). The
four mutations that made these rules refuse go with them: `temp-taken-apart-refused`,
`match-whole-arm-beside-a-part-refused`, `array-pattern-parts-unfollowed`
and `binding-at-whole-unfollowed`. The corpus cases that held them stay,
as run cases against native Rust: `default_method_drops`,
`match_moves_a_part_or_the_whole`, `array_parts_moved_in_a_copied_default`
and `default_matches_its_tuple_whole`.

## Amendment: a variable whose drop rust-js can't run is MIR's lowering's to refuse (2026-11-11)

Case ([0262](0262-when-rust-and-js-disagree.md)): none for results; the
same programs are refused, with one error each where they had two. Once
`check_drop_facts` refused all of what THIR's facts refuse, two places
refused a binding whose drop rust-js can't run: the facts' `visit_pat`
and MIR's lowering's `check_held_drops`, which it asks of every variable.
That made `mir-variable-drops-unchecked` survive on main (run
42998747283): without MIR's check, THIR's facts refused the `LazyCell` of
`test/diagnostics.test.ts` with the same words.

MIR's lowering owns the refusal, since it asks it of every variable, a
temporary's too. The facts' copy is taken off.

The same held for a `dyn` of a value with a destructor. The facts refused
it before MIR's `dyn_drop_lost`, the same rule asked of the same
coercion (`rvalues.rs`), was reached, so `mir-dyn-drops-lost` survived on
main for the same reason. MIR's lowering owns that one too, and the facts'
copy is taken off. rustc's `issue-25515.rs` program, an `Rc<D>` given as
`Rc<dyn Send>`, still runs as native Rust does, and a `Box<dyn Debug>` of
one is refused by MIR's check, as `test/lowering.test.ts` holds.

The facts now refuse only what a walk of the THIR alone sees: where a
closure that holds a value with a destructor is made, given and assigned.

## Amendment: a copied default's per-parameter facts are keyed by its own numbering (2026-11-22, #2273)

Case: C ([0262](0262-when-rust-and-js-disagree.md)): the results change,
so Rust's are kept.

A copied default's body is in its impl's terms, its own type parameters
numbered after the impl's (`default_args`): `T` 2 and `U` 3 of `fn f<T,
U>` copied into `impl<A, B>`. The analysis keys each per-parameter fact by
the function that declares the parameter and its own numbering: `T` 1 and
`U` 2, after the trait's `Self`. The lowering read four of them with the
frame's index, `(typeck_root(frame.owner), param.index)`:

- whether a `Some` of it is the value itself (`defined_by_its_bounds`).
  `s.f(None::<u8>, 7u32)` gave `None false`, where native gives
  `Some(None) true`, as `T` read `U`'s fact. An impl of no type parameters
  was wrong the same way, and only an impl of exactly one, whose count is
  the trait's `Self`'s, agreed;
- which copy of a function JS calls too a call takes (`called_copy`),
  which found none;
- whether it's compared by JS's operators (`param_compares_by_operator`),
  so a `U` given tuples beside a `T` given numbers was compared as text;
- whether an iterator is given as it is, or knows its back or its length,
  asked of the default's clauses (`knowing.rs`), so `items.rev()` of an
  `I: DoubleEndedIterator` was refused.

**A body's type parameter is keyed by `declared_param` alone**, beside
`default_args` in `traits/given.rs`. Outside a copied default it's the
frame's owner and the index. In a copied default, a parameter of the
default's own maps back through `default_param`, `default_args`' inverse,
read from the arguments it was copied with. One of the impl's own is
`Declared::Impls`, of which the default has no fact: it isn't unboxed or
compared by operator, and as an iterator it's its trait's, held by the
impl's type as `Self` is (ADR 0551). `declared_ty` puts a type in the
default's numbering for a question of its clauses, numbering the impl's
own past every one of the default's, so a parameter of the impl's never
reads a sibling's clause. Before, `I` of a blanket `impl<I: Iterator> Ext
for I` read `Self`'s, index 0, by coincidence.

`test/architecture-traits.test.ts` holds it: only `items.rs`,
`ordering.rs` and `representation/options.rs` read the unboxed and
compared sets, each asking `declared_param`, and the frame's owner as a
key appears only where it keys no parameter. Corpus
`default_copied_reads_its_own_params` runs impls of no, one and two type
parameters against native Rust. It covers a `Some(None)`, a comparison, a
`rev()`, a `len()` and a call of a function JS calls too.

## Amendment: what a copied default's THIR terms decide since #2490's flip (2026-11-30, #2607)

Case ([0262](0262-when-rust-and-js-disagree.md)): none for results. Only
the tests that hold this ADR's first amendment moved. #1109 held
`thir_args` and `thir_ty` with a guard held while a copied default drops
`self`. #2490's flip made `CellForms` the one decider of whether a borrow
is counted. The THIR walk no longer decides that, so both mutations,
`thir-args-of-no-copied-default` and `thir-types-in-trait-terms`,
survived their two cases.

The impl's terms still decide one thing: what the THIR walk refuses of a
closure that holds a value with a destructor (`closure_checked`,
`drops/facts.rs`). In the trait's terms a copied default's `Self` drops
nothing. So a closure in it that holds `self`, called by `&` and then by
`FnOnce`, compiled where a plain function's is refused, and `Loud`'s
destructor never ran. Native Rust prints `drop called first`. Both
mutations now run
`fn_closure_holding_self_in_a_copied_default_called_once_refused.rs`,
which shows that wrong answer, and
`closure_in_a_wrappers_copied_default_holding_its_items.rs`, which
compiles under either mutation where it's refused.

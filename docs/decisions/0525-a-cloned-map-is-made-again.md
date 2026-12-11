# 0525. A cloned `map` or `filter` is made again

Status: Accepted. Extends [0522](0522-a-closure-cloned-apart-is-made-again.md)
and [0181](0181-iterator-clones.md); accepts part of the
[iterators draft](draft/cloned-and-buffering-iterators.md).
Amended by [0984](0984-a-map-or-filter-cloned-apart-keeps-its-back.md): one
stepped from its back is made knowing it.
Amended by [0999](0999-a-compiled-copied-is-cloned-by-its-struct.md): a
`copied()` std compiles held is cloned by its struct.

Case: C ([0262](0262-when-rust-and-js-disagree.md)): a clone of an iterator
is where the iterator is, with a clone of its closure, as Rust's `Clone` of
a `Map` is; nothing reruns.

## Context

A lazy adapter is a JS iterator helper, `it.map(f)`, whose state hides in
the engine: a clone of one was refused ("cloning
`std::iter::Map<std::ops::Range<i32>, {closure}>`"). A `map` or a `filter`
holds nothing but its source and its function, though: a JS helper's
position is its source's. A clone is the helper made again of a clone of
each, as a closure cloned apart is (ADR 0522).

## Decision

**A `map` or a `filter` the crate clones is made by a function of its
source and its function, `makeMap`, and carries its clone,
`$cloning(it.map(f), () => makeMap(clone(it), clone(f)))`; `$clone(it)`
makes it again.**

```js
const makeMap = (it, f) =>
  $cloning(
    $iterator(it, $rangeNext).map((item) => f(item)),
    () => makeMap({ start: it.start, end: it.end }, $clone(f)),
  );
const it = makeMap({ start: 1, end: 4 }, counter);
const copy = $clone(it);
```

- **One owner of what's cloned**: `analysis::clones`, the types each call's
  `Clone` bounds are given, revealed through `impl Clone`, and what each
  clone clones in turn, its `Clone` impl's bounds, to a fixed point:
  `Map<I, F>: Clone` clones `I` and `F`. Closures read their part of it
  (ADR 0522).
- **One question, `iterator_cloned_apart`**: a `Map` or `Filter` of the
  cloned types, where a generic function's `Map<I, {closure}>` stands for
  each its callers clone; what's made and what's cloned both ask it.
- **Its source is cloned as it is**: an array's iterator's, a range's,
  another made again; a `copied()` is the iterator it copies (ADR 0480).
- **A closure that writes nothing it took is shared**: `clone_shares` asks
  what its captures do, not its kind, which a `map`'s bound makes `FnMut`.

Still refused, in [the limitations](../guide/limitations.md): a clone of one that
keeps a count of its own, an `enumerate`'s, a `take`'s or a `skip`'s, whose
JS helper hides it; one of items with a destructor, or lent; and one
generic code makes where its source isn't bound by `Clone`, which it
couldn't clone.

## Why

`lazy_iterator_clone` clones a `map` of a closure that counts its calls,
partly stepped, a `filter` of a `map`, one through a `T: Clone`, one a
function gives as an `impl Iterator + Clone`, and one a derived `Clone`'s
field holds, against native Rust.

## Consequences

- `docs/guide/limitations.md` loses "A clone of a lazy iterator", and gains its
  narrower remains.
- Mutations stop following impl bounds, revealing an `impl Clone`, or
  matching generic code's closure; share a source or a closure; and make
  every `map` cloned apart where a type parameter is cloned.

## Amendment: an `enumerate`, a `take` and a `skip`

An adapter that keeps a count of its own isn't made again of its source
alone: its count is state a `map`'s function isn't. A clone of one is
ADR 0542's, an explicit adapter that keeps its count where its clone
reads it (that ADR's amendment). Only a `Map` and a `Filter`, of a source
and a function alone, are made again.

## Amended (#181)

A `Chain` and a `Zip` are cloned apart too: adapters made of two parts
alone, their two sources, as a `Map` and a `Filter` are of their source
and function (`Recognition::cloned_parts`, which says which it is,
`Parted`). `makeChain(a, b)` is `$lazyChain(a, b)`, carrying its clone,
`makeChain` of a clone of each, where it is.

The other side of a `chain(..)` or a `zip(..)` is an `IntoIterator`.
Given as an iterator, it is as the receiver is: its JS value says where
it is. Given as a `Vec`, an array or a slice, it's made the array's
iterator before the maker (`$iter`), and cloned as the iterator the
adapter keeps, so a clone after stepping goes on from there. Another,
whose JS value can't say where it is, `once(x)`'s array, is refused.

And `cycle()` of an adapter cloned apart is `$cycleOf(it, $clone, $next)`:
`cycle` requires `Self: Clone`, so the crate's clones already hold it,
and each round steps a fresh clone of the original, its closures run
again, as std's `Cycle` does.

Held by `test/corpus/cloned_chains_and_cycles.rs`, against native Rust, and
by the mutations `chain-not-cloned-apart`, `zip-not-cloned-apart`,
`zip-side-array-uncloned` and `cycle-of-cloned-apart-refused`.


## Amended (#384): a `copied()` of the crate's own, or of what generic code is given

"A `copied()` is the iterator it copies" held of std's iterators, whose JS
value is their JS iterator, and not of the crate's own, which is stepped
as `$iterator(value, next)`, nor of what generic code is given, which
`$given` makes a JS iterator of where its dictionary is the crate's. A
clone of either was a clone of that JS iterator as the value it steps:
`{ ...copied }`, which threw, or `IClone.clone(copied)`, an empty clone,
`(5, 0)` where Rust gives `(5, 3)`.

Case: C ([0262](0262-when-rust-and-js-disagree.md)): the clone is where
the iterator is, apart from it, as Rust's `Clone` of a `Copied` is.

- **Of the crate's own, a clone is a JS iterator of a clone of its
  value**, stepped as it is: `copied.with({ ...copied.of })`, `$iterator`'s
  `with`.
- **Of what generic code is given, `$givenClone(copied, IClone.clone)`**:
  where `$given` made a JS iterator of the value, which it marks `given`,
  one of the value's clone, marked too, so a clone of the clone is one;
  else the value's clone, as before.
- **Refused**: one closed to drop what it steps, the crate's own with a
  destructor or one generic code is given its drop of, `$closing(it,
  drop)`; and a copy of items something changes in place, `source.map((item)
  => ({ ...item }))`, a JS iterator of JS's (`is_its_source`). Each threw
  before; each is in [the limitations](../guide/limitations.md).

Held by `test/corpus/copied_clone_of_its_own.rs`, against native Rust, and
by the mutations `copied-own-clone-spread`, `copied-given-clone-by-dictionary`,
`given-clone-of-the-wrapper`, `given-clone-unmarked`,
`copied-dropped-clone-allowed` and `copied-copying-clone-allowed`.

## Amendment: a chain's other side made an iterator (#1002)

A chain cloned apart whose other side is given as what makes an iterator,
`a.iter().chain(&b)` of a `Vec`, was refused: a clone of its parts would
make `b`'s iterator again from its start. Now its iterator, the chain's
second part, is taken where the chain is made (`as_js_iterator`), so each
part is an iterator, and a clone clones how far it's stepped. Beside a
neighbour that clones a chain of that type, one the crate never clones,
`chain(&b).sum()`, is made so too (the neighbour shuffle, #1002). Corpus
case `chain_of_a_slice_cloned_apart`, mutation
`chain-other-side-not-made-an-iterator`. Generic code's chain that's lent
or of a type parameter not bound by `Clone`, beside a neighbour that clones
one of its type, is still refused: whether the made value can reach a
clone at all is a flow question, #955's.

## Amendment: a chain cloned apart stepped from its back (#1002)

Case ([0262](0262-when-rust-and-js-disagree.md)): C, results change; a
step from the back must take the chain's last item, as Rust's does.

Once the crate clones a chain type, every chain of that type is made by
its maker, `makeChain(a, b)`, whose form no later step can read, so
`as_double_ended` couldn't make one knowing its back where it's stepped
so: `v.iter().chain(v.iter()).map(f).next_back()` beside a case cloning a
`Chain<slice::Iter<i32>, slice::Iter<i32>>` was refused, "a `Chain<..>` as
a `DoubleEndedIterator`, which rust-js can't step from its back" (the
nightly's neighbour shuffle, seed 12459000).

**A chain cloned apart is marked by the back-stepping analysis as made
knowing its back by its maker where it's stepped so: asked beneath an
adapter, a map's source, or lent to its own `next_back()` (`cloned_chain`
in `stepped_locals`). Its maker then makes `$lazyChain` of its sides made
knowing theirs, as a chain not cloned apart is, which what steps it reads
as knowing its back by that mark; a clone makes the same of its sides'
clones.**

```js
const makeChain = (a, b) =>
  $cloning(
    $lazyChain($iterator(a, $rangeNext, false, $rangeNextBack), $iterator(b, $rangeNext, false, $rangeNextBack)),
    () => makeChain({ start: a.start, end: a.end }, { start: b.start, end: b.end }),
  );
const found = $findBack(makeChain({ start: 0, end: 3 }, { start: 7, end: 9 }), (x) => x % 2 === 0);
```

Whether an adapter is cloned apart is one answer, `iterators::cloned_apart`
of the types the crate clones, which the lowering's `iterator_cloned_apart`
and the analysis both ask. No corpus case's JS changed.

Held by `test/corpus/cloned_chain_stepped_from_its_back.rs`, against native
Rust in both builds: chains of a slice's items, of ranges and of the
crate's own iterator, cloned, and another of each stepped from its back
beneath a map, a filter and as it is; and by the neighbour pair taken off
`test/neighbours-known.txt`. Mutations `cloned-chain-lent-unmarked`,
`cloned-chain-asked-unmarked` (`lower/analysis/back_stepped.ts`) and
`cloned-chain-sides-backless` (`lower/mir/iter.ts`).

## Amended: a generic adapter is a cloned one only where its bounds let it be (#955, #1002)

Generic code's adapter of its type parameters, `Map<I, F>` or `Chain<I, I>`,
was taken for any type the crate clones of that adapter: `instance_of` takes
a type parameter to stand for any type. So a generic function's
`items.map(f).rfold(..)` was refused, as cloning a `Map<I, F>` where `I`
isn't bound by `Clone`, beside another function that clones a
`slice::Iter`'s `Map`, though its `I: DoubleEndedIterator<Item = u32>` is
never a `slice::Iter<'_, i32>`: the neighbour shuffle's #955 and #1002
pairs, each case compiling alone.

**A cloned type is an instance of generic code's adapter only where its
type parameters, given what the cloned type has in their place, meet that
body's bounds, its where clauses (`copies::instance_within_bounds`): each
bound with the parameters so given that mentions no other parameter is
asked of rustc's trait solver, and one that can't hold says it isn't one.**
A parameter given two types, or given another parameter, is one it may be,
as before. The bounds are those of the body that makes the adapter, the
lowering's typing environment, and the analysis's `cloned_chain`, which
asks for each body with its own, so that the one answer is the same of
each. That's a refusal less, not a form changed: no corpus case's JS
changed. The compiler links `rustc_trait_selection` for it (and so the
WASI build).

What's left is generic code beside generic code: a `Chain<I, I>` of one
generic function stepped from its back is still taken for another's cloned
`Chain<J, J>`, as the cloned set doesn't say whose parameters its types
have, nor which values reach which clone (the guide's limitations; since
told apart by their instances where their callers are seen, below).

Held by `test/corpus/generic_map_beside_a_cloned_map.rs`, a generic `map`
and `chain` stepped from their back beside cloned ones of a slice's items,
and a generic `map` its caller clones; and
`test/corpus/generic_map_cloned_where_its_made.rs`, generic code that
cycles its own `map`, still made cloned apart; against native Rust in both
builds; and by #955's and #1002's pairs, taken off
`test/neighbours-known.txt`. Mutations `generic-instance-bounds-unasked`
and `generic-instance-unknown-bound-unmet` (`lower/copies.ts`).

## Amended: generic code's adapter is each instance its callers give it (#1119)

What #955 left: `fn last<I: DoubleEndedIterator<Item = u32>>(a: I, b: I)`'s
`a.chain(b).map(f).next_back()` beside `fn cycled<J: Iterator<Item = i32> +
Clone>(a: J, b: J)`'s `a.chain(b).cycle()` was refused, and with `Item =
i32` in both, whose bounds agree, it still was: rustc names both chains
`Chain<I, I>`, and the cloned set kept `cycled`'s as it's named, any type
its parameters may be.

**A type of generic code's own parameters is each instance its callers
give it, where every caller is seen, by #1009's instance machinery
(`instances::instances_of`), on both sides: a clone in generic code adds
each instance of what it clones to the cloned set (`cloned_types`), and an
adapter generic code makes is asked as each of its instances
(`Cloned::as_any_instance`, which the facts carry with the callers they're
answered from).** Both askers of the one question ask so: the lowering's
`cloned_apart`, by the made type's bounds, and the body facts' choice of
the adapters made in place (`body_queries::cloned_apart`), by the set; so
`cycled`'s own `a.chain(b)` it cycles is made cloned apart, a `$cloning`
maker, as generic code's own `map()` it cycles is. Where a caller isn't
seen, a `pub` function's, which JS calls, or a library's, which its
consumers do, or past `MOST_INSTANCES`, the type stays as it's named and
is asked as before, any type its parameters may be: the refusal stands.
So does a caller that gives both functions the same instance, `last(0..2,
5..7)` beside `cycled(1..3, 4..5)`, whose `Chain<Range<i32>, Range<i32>>`
is cloned apart, one form of one type, which `last` can't make without a
`Clone` bound.

Rust's behavior is preserved, ADR 0262's third case: no result changes,
a refusal less. No corpus case's JS changed: the cases are new.

Held by `test/corpus/generic_chains_cloned_by_their_instances.rs`, the two
pairs, with `chain_cycled`'s chain made cloned apart; and
`test/corpus/generic_clones_of_unseen_callers.rs`, `pub` generic code's
clones, still of any type: its `cycle()` of an `I` stands for no `map` it
isn't given, and the `filter` it gives behind an `impl Iterator + Clone`
is the one its caller clones, cloned apart; each against native Rust in
both builds; and `test/diagnostics.test.ts`'s `pub` pair, still refused.
Mutations `generic-clone-uninstanced`, `generic-cloned-apart-uninstanced`
and `generic-cloned-apart-unseen-callers-unasked`
(`lower/analysis/clones.ts`), `in-place-cloned-apart-uninstanced`
(`lower/body_queries.ts`); `cloned-param-matches-every-adapter` and
`cloned-closures-not-generic`, whose sites only a caller unseen now
reaches, are held by the second case.

## Amended (2026-11-10, #1241): what a function makes behind an `impl` is its value's

`doubled(&v).filter(..).clone()` of `fn doubled(v) -> impl Iterator + Clone
{ v.iter().map(|x| x * 2) }` threw `f[$cloneKey] is not a function`. The
crate's clone of the filter put the `Map` it held among the types it clones
apart, which each of its makers makes a function of its parts, `$cloning`.
But `doubled` made it std's struct, where it's held (ADR 0871). The filter's
clone then cloned that struct as a value cloned apart.

The user's decision (A) on #1226 holds here too: what a function of the
crate makes behind an `impl` is its value's form. `clones.rs` leaves out
std's struct a crate's function makes behind an `impl`
(`recognition::compiled_behind_an_impl`, the one answer, which
`back_stepped` asks too), so it's cloned by its own compiled `Clone`. A
library's `impl .. + Clone` is its library's to make, cloned apart where it
gives one out, as its contract says (#1032, #1202). Case C
([0262](0262-when-rust-and-js-disagree.md)): a program threw where Rust
runs. `test/corpus/clone_of_an_adapter_over_a_returned_impl.rs` holds a
filter's, a map's and a chain's clone of it, in both builds.

And a library's alike (#1242): it makes what it gives behind an `impl`,
where it's held, std's compiled struct, by the same rule the crate does
(`compiled_behind_an_impl`, for any crate's opaque type). A consumer's clone
of a filter over a library's `impl Iterator + Clone` cloned the library's
struct as one cloned apart, `f[$cloneKey] is not a function`. That struct is
never cloned apart, yet its parts are still cloned in turn: its compiled
`Clone` clones its fields, a closure among them, which its library's
contract says how (#1202).

Whether an adapter is cloned apart has one owner (#1243):
`iterators::cloned_apart`, asked of a type, the body's typing environment
and the crate's cloned set. The lowering asks it, and so do the analysis's
back facts and the body facts' choice of the adapters made in place. That
choice had its own copy, which matched a cloned type exactly where the
lowering's matched within the body's bounds. The two answered alike for
every corpus case, so no output changed (ADR
[0262](0262-when-rust-and-js-disagree.md)'s first case: nothing observable
differs). Two copies could drift apart, though, and an adapter made in place
could then be one the lowering doesn't clone apart. The checks the function
uses, `instance_within_bounds` and `is_unknown_where`, take `tcx` and the
typing environment, so the analysis asks them before a `Recognition`
exists. `test/architecture-iterators.test.ts` holds that `fn cloned_apart`
is defined in `stepping.rs` alone (since moved to `iterators/clones.rs`,
with `iterator_cloned_apart`, as stepping.rs reached the 1350-line cap).

## Amendment: the bounds are asked of `pub` generic code (#1109)

Since #1119 a private generic function's adapter is asked as each instance
its callers give it, so `instance_within_bounds`' check of its bounds is
reached only where the callers aren't all seen, and
`generic_map_beside_a_cloned_map.rs`'s private `tripled_back` and
`chained_back` no longer reached it: mutation
`generic-instance-bounds-unasked` survived main's check, as
`generic-instance-unknown-bound-unmet` did (5426a7d66). Corpus case
`generic_map_of_pub_code_beside_a_cloned_map.rs`, the case with its
generic functions `pub`, both builds against native Rust; the mutation is
retargeted to it and caught. ADR 0262's case: none, no JS changes.

## Amendment (2026-11-12, #1318): a cloned type of another function's own parameters is asked of that function's bounds

Case ([0262](0262-when-rust-and-js-disagree.md)): none for results; a
refusal lifted. The neighbour shuffle found a generic `map(Some)` of items
with a destructor, collected into an `Option<Vec<_>>`, refused beside a
`pub` generic function that cycles its `Map<I, F>`. That function's
callers may be anyone, so its clone is of any `I` and `F` its bounds
allow, `I: Iterator<Item = i32>`, `F: FnMut(i32) -> i32`, and it stays
generic in the crate's cloned types. Matching a type against it,
`instance_within_bounds` asked the bounds of the function asking, not
those of the function the cloned type's parameters belong to. With none
given there, the neighbour's `Map<I, F>` stood for any `Map`: the
victim's was taken as cloned apart, then refused for its items' drops.

`Cloned` now keeps, for each type cloned as it is of its function's own
parameters, that function (`owners_of`). A type matches such a cloned
type only within that function's bounds too, by the same
`instance_within_bounds`, asked the other way round. So a `Map` of `D`s is
no `Map<I, F>` of an `I: Iterator<Item = i32>`.

Held by corpus case `generic_map_beside_a_cloned_one_of_other_bounds.rs`
against native Rust in both builds; both pairs run as native Rust does
and are taken off test/neighbours-known.txt. Mutations
`cloned-owners-bounds-unasked` and `cloned-owners-unrecorded`.

## Amendment (2026-11-12, #1181): a `copied()` or `cloned()` the crate clones, of items whose copy isn't the item, is made apart

Case ([0262](0262-when-rust-and-js-disagree.md)): none for results; two
refusals lifted. A `copied()` or a `cloned()` of items whose copy is the
item, numbers, is its source in JS (ADR 0547), and its clone is its
source's. One of items whose copy is another value, a struct's, or generic
code's `T`, whose copy is its caller's to say, is a map of its source by
each item's copy, `src.map((item) => TCopy.copy(item))`, which hides the
source a clone has to clone. So `v.iter().copied()` cloned in generic code
(#1181), and of a concrete struct, was refused, "whose items are copied as
it steps".

Such a one the crate clones is now made apart by a function of its source,
which its clone calls again with a clone of it, as a `map` cloned apart
is:

```js
const makeCopied = (it) =>
  $cloning(
    it.map((item) => (TCopy ? TCopy.copy(item) : item)),
    () => makeCopied($iter(it.items.slice(it.at, it.end))),
  );
const it = makeCopied($iter(v));
const again = $clone(it);
```

`cloned_parts` knows a `Copied` or a `Cloned` as made of one part, its
source (`Parted::Copied`), and `cloned_apart_adapter` takes any number of
parts. `iterator_cloned_apart` says no of a copy that's its source
(`is_its_source`), numbers a generic source or the crate's own gives,
which is made as its source.

Held by corpus case `generic_copied_cloned.rs` (a clone before and after
stepping, a struct's copies changed apart, a concrete struct's, a `cloned()`
of `String`s) against native Rust in both builds, and
`copied_clone_of_its_own.rs`, whose numbers stay their source's. Guide
limitations.md loses the concrete struct's entry. Mutations
`copied-parts-unknown`, `copied-made-unparted` and
`copied-source-cloned-apart`; m6 approved the form before it was built.
`copied_clone`'s refusal of a copy whose items are copied as it steps
stays, guarding what no clone apart covers, but nothing known reaches it
now, so `copied-copying-clone-allowed`, which its limitation held, goes.

## Amendment (2026-11-12, #1506): what an adapter cloned apart holds is closed to drop it

A `Chain`, a `Map`, a `Filter` or a `Copied` cloned apart, `makeChain(a,
b)`, stepped its sources as `$iterator(a, ..)`, never closed. So the
crate's iterator with a `Drop` was never dropped: not at a temporary's
statement end, not where a clone ended. The adapter not cloned apart
holds each source `$closing(.., drop)` (ADR 0465). `cloned_apart_adapter`
refused items with a destructor, but not sources with one. Now each
`build` closes each source it steps by `closing`, as the adapter not
cloned apart does. A clone's sources are clones, closed as theirs.
Results change, so Rust's behaviour is kept (ADR 0262's third row).

Proof: the corpus case `cloned_apart_adapter_drops_its_sources`, against
native Rust in both builds. It covers a chain, a map and a filter
stepped from either end, collected, counted and cloned. The metamorphic
net's `loud` rewrite of `cloned_chain_stepped_from_its_back` found it.

## Amendment (2026-11-15, #1895): a bound of what's left holds where some type makes it

Whether a type is one a cloned generic adapter stands for,
`instance_within_bounds` (copies.rs), gives each of the cloned one's type
parameters what the type has there, then asks its body's bounds of them.
A bound still naming a type parameter after that, the type's own or one
not given, was taken to hold. So a trait default's own
`Map<vec::IntoIter<U>, {closure}>`, of `|held: U| Held { held }`, was
taken for a generic function's cloned `Map<I, F>` of `F: FnMut(i32) ->
i32`, beside it in one crate, and its clone apart refused, as its items
drop: `default_own_param_numbered_as_the_impls.rs` beside
`generic_map_cloned_beside_another_bound.rs`. What's left of the
parameters is an inference variable each now, a const's too, and an
early lifetime is erased, so a bound holds where some type makes it: no
`U` makes that closure an `FnMut(i32) -> i32`. An ambiguous bound still
may hold, so what may be cloned still is. The branch that took a bound
left with parameters to hold is gone, and with it mutation
`generic-instance-unknown-bound-unmet`, as no bound is left with one.

Held by `test/corpus/map_of_another_closure_not_cloned_apart.rs`, against
native Rust; the pair is off test/neighbours-known.txt. Mutation
`within-bounds-of-what-is-left` (`lower/copies.ts`), caught by that case
and by `generic_map_past_a_take_cloned_beside_another_bound.rs`, whose
bound left with a parameter holds.


## Amendment (2026-11-19, #2149): a chain's other side made as `into_iter()` makes it

Case ([0262](0262-when-rust-and-js-disagree.md)): C, results change; a
clone of the chain must step what Rust's clone steps.

The #1002 amendment took a chain's other side given as what makes an
iterator by `as_js_iterator`, which leaves a collection as it is: an
array, a `Vec` given by value, a `&Vec`, a `&VecDeque`. The part's clone,
of the side's iterator type, `$iter(b.items.slice(b.at, b.end))`, then
read a bare array and threw: `[1, 2].iter().copied().chain([3]).cycle()`
and `a.iter().chain(&b).cycle()` threw as their first turn ended
(`chain_of_a_slice_cloned_apart`'s `makeChain($iter(a), b)` was one, its
clone never called there). Now the side is made as its `into_iter()`
makes it, `value_into_iter`, the one maker of a collection's iterator,
`$iter(b)`, so each part is the iterator its type says. A side
`value_into_iter` doesn't make, an `Option`'s or a map's, is refused,
where `chain(Some(3))` and `chain(&btree)` of a cloned chain threw;
their explicit `Some(3).into_iter()` and `btree.iter()` are iterators
already and work.

Held by `test/corpus/chain_cloned_apart_of_a_collection.rs`, against
native Rust: a `cycle()` of a chain of an array, one stepped into its
second side, a `Vec` given by value and a `&VecDeque`, each cloned.
Mutation `chain-other-side-passed-as-it-is` (`lower/mir/iter.ts`);
`chain-other-side-not-made-an-iterator` retargeted.


## Amendment (2026-11-19, #2160): a cloned map's function with a destructor is closed to drop it

Case ([0262](0262-when-rust-and-js-disagree.md)): C, results change; each
`Map` and `Filter` drops its own closure, a clone its closure's clone.

A `map` or a `filter` cloned apart was made by `makeMap(it, f)` alone,
never closed to drop `f` as one not cloned apart is
([0485](0485-an-adapter-holding-a-function-is-closed-to-drop-it.md),
`holding_function`), so its `.return()` closed its source and dropped
nothing of its function. `vec![10, 20].into_iter().map(move |x| { let m
= &m; x + m.0 }).cycle()` of a `Loud` printed none of the three drops
native prints. Now the maker wraps what it makes in `closing_function`
with its own `f`, `$holding(it.map(f), () => $dispose(f), "after")`, and
a clone, made by the maker again with `$clone(f)`, holds and drops its
own; the back forms, `$mapEnds` and `$filterEnds`, alike.

Seen through `cycle()`, a second rule: `$cycleFrom` holds what it steps,
each fresh clone too, so it's dropped where the `Cycle` drops it, not as
it's done. Unheld, a fresh clone, or the first of a temporary cycle,
`cycle().take(5)`, closed itself as it ended, before the clone replacing
it, where `self.iter = self.orig.clone()` clones first.

Held by `test/corpus/cloned_apart_map_drops_its_closure.rs`, against
native Rust in both builds: the original dropped alone, a clone dropped
before it, a filter's clone, a cycle restarted twice held by a variable
and as a temporary taken from, and a drop that panics as the cycle
restarts. Mutations `cloned-apart-map-function-undropped`
(`lower/mir/iter.ts`), `cycle-fresh-unheld` and `cycle-first-unheld`
(`runtime/cycle.ts`); #2155's latent survivor
`cycle-replaced-drop-unwinding-keeps-old` retargeted to the case, caught;
`cycle-restart-drop-first`'s tests gain it, as `cycled_iterators.rs`
alone no longer tells the two orders apart.

## Amendment: a type that isn't `Clone` is cloned apart by none (nightly #2757)

`cloned_apart` (`iterators/stepping.rs`) takes an adapter for one of the
crate's cloned types where generic code's may be it: a public generic
function's `Map<I, F>` cloned, whose callers can't all be seen, `I` any
type, made every map of the crate cloned apart, `makeMap(..)`. One of a
`vec::IntoIter` of items with a destructor, which aren't `Clone`, so the map
isn't, lost the close that drops what its source holds: a fallible collect
stopping at a `None` never dropped the items left. Now a type rustc's trait
solver says may not be `Clone`, where it's made, is cloned apart by none,
and is made as any other adapter. Case (ADR 0262): results change, Rust's
kept. Corpus case `adapter_of_items_not_clone_beside_generic_code_cloning_one`;
mutation `cloned-apart-of-what-isnt-clone`.

## Amendment: what isn't `Clone` where it's made is never cloned apart, a `pub` chain's too (2026-12-11, nightly #2757)

With `may_clone` (the amendment before), a `pub` generic function's chain
of an `I` not bound by `Clone`, stepped from its back beside another's
clone of a chain of its own, is no longer refused as one its callers may
clone (#1119): nothing can clone it. It runs, and so does a chain or a map
such a function returns, which its caller clones as its own instance
(`generic_chain_of_what_isnt_clone_beside_a_cloned_one`).
test/diagnostics.test.ts' row of the refusal holds an `I` that's `Clone`
through `Copy` alone, whose `Clone` no dictionary gives, which is still
refused.

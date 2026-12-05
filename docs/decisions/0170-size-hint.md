# 0170. `size_hint()` where its answer is known

Status: Accepted. Extends [0164](0164-double-ended-iterators.md). Narrowed
by [0989](0989-a-rev-hints-what-its-source-hints.md): a `rev()` of what
generic code steps hints what its source hints.

Case: B, D ([0262](0262-when-rust-and-js-disagree.md)).

## Context

An iterator that wraps another passes its hint on, as utf8_iter's
`Utf8CharIndices` does:

```rust
fn size_hint(&self) -> (usize, Option<usize>) {
    self.iter.size_hint()
}
```

`size_hint()` of anything but the crate's own impl was an error, which
stopped utf8_iter, so url.

## Decision

**`size_hint()` is Rust's answer where rust-js knows it, bounds that hold
of a generic iterator, and an error elsewhere:**

| Of | JS |
|---|---|
| an iterator of the crate's that keeps std's | `[0, undefined]`, std's `(0, None)` |
| one with its own | its impl's, as before |
| std's that's an `ExactSizeIterator` over an array, `v.iter()`, `into_iter()`, `map` of one | `[n, n]`, its `len()` (ADR 0164) |
| a generic `I: Iterator`'s | `$sizeHint(it)`: exact where it steps through an array, as `$iter` gives one; `[0, undefined]` of a lazy one. (Amended: an array itself too, which a generic iterator never is; and an associated type's, smallvec's `I::IntoIter`, alike, `test/corpus/size_hint_into_iter.rs`.) |

- **A generic `I: Iterator`'s is a difference, listed:** rust-js doesn't
  keep its type (ADR 0061), so the hint is what its JS value tells. An
  array's is exact, where Rust's may be wider: an eager `filter` is an
  array of what it kept, whose Rust hint is `(0, Some(n))`. A lazy one's,
  or one of the crate's with its own `size_hint`, is `(0, None)`. Rust
  lets a hint be any bounds that hold, and these do; serde_core's
  `iterator_len_hint` sizes a buffer by it. (Amended: an error, which
  stopped serde_core; accepted as a difference.)
- **Still errors:** std's whose hint isn't exact, as `chars()`'s isn't, and
  a range's.

## Why

- **It's exact:** an `ExactSizeIterator`'s hint is its length, which std
  promises; the `size_hint` corpus case compares the crate's iterators, one
  passing another's on, and std's partly stepped, mapped and owned, with
  native Rust; a diagnostics test the refusal of `chars()`'s.
- **It's the JS a person writes:** a length, twice.

## Amendment: a range given as an `Iterator` knows its hint

A range given as an `Iterator` to generic or std code, std's `Peekable`
(ADR 0561), is the range object with `{ next: $rangeNext }`, and
`$sizeHint` found no hint of it: `(0, None)`, and `len()` panicked on
its `debug_assert` (#111). `$sizeHint` of what's given with `$rangeNext`
as its `next`, a range of numbers, is exact now, as `$rangeLen` counts
it; the dictionary stays `{ next: $rangeNext }`, as nothing else asks
it. ADR 0262's case: `len()` panicked, so Rust's. Held by
`test/corpus/peekable_range_len.rs` and the mutation
`size-hint-of-range-unknown`.

## Amendment: a `map` of the crate's iterator passes its hint on

`size_hint()` of a `map` of the crate's iterator was refused: a `map`'s
hint was known only of an array's `$iter` under it. Std's `Map` passes
its source's on, so it is now, made in place or held:

- `size_hint_of` peels each `Map` off the type as it peels each `map`
  off the JS, and asks the crate's `$iterator` under them, which has its
  impl's own `size_hint`, or gives std's `(0, None)`.
- A `$Steps`'s `map` has a `hint`, its source's, so one held in a
  variable is asked it too (`maps_the_crates_own`).
- The `$iterator` a `map` steps keeps its `size_hint`, which
  `consumed_into_iters` dropped as unasked.

ADR 0262's case: an error where Rust is fine, so Rust's. Held by
`test/corpus/adapter_size_hints.rs` and the mutations
`map-hint-of-own-refused`, `held-map-hint-refused`, `map-hint-lost` and
`map-source-hint-trimmed`.

## Amendment: a string's `chars()` hints as std's (#1186)

`size_hint()` of a `chars()` or `char_indices()` itself is std's,
`(bytes.div_ceil(4), Some(bytes))` of the bytes it has left. It was
refused while `chars()` was an array whose count was exact. A crate that
asks it makes each `Chars` the runtime's `$chars(s)`, which knows it
([1117](1117-a-strings-chars-are-lazy.md)). Corpus case
`chars_size_hint.rs`.

## Amendment: a `take` or a `filter` of a type parameter's hints as std's (#1236)

Case ([0262](0262-when-rust-and-js-disagree.md)): results changed, now
Rust's. Generic code's `i.take(2).size_hint()` of an `I: Iterator` made
`Iterator.from(i).take(2)`, JS's own adapter, which knows no hint, so
`$sizeHint` gave `(0, None)` where std's `Take` gives `(2, Some(2))` of a
`Vec`'s `into_iter()`; `size_hint()` was taken for known, `Take` a compiled
std struct of what it holds, which this `take` made here isn't. A `take(n)`
or a `filter(f)` made where its hint is asked, of an iterator `$sizeHint`
asks, a type parameter's given as a JS iterator, is std's of its source's,
`$takeHint(i, 2)` and `$upperOnly(i)`, so a generic `filter`'s, refused
before, is std's too. Found by the audit of #1170's migration 5. Held by
`take_and_filter_of_a_type_parameter_hint_as_std.rs` and the mutation
`in-place-adapter-hint-unasked`.

## Amendment: what generic code asks the hint of is made knowing it (#1236)

Case ([0262](0262-when-rust-and-js-disagree.md)): results changed, now
Rust's; the user's decision, A1, over a refusal. A std adapter a caller
makes and gives generic code that asks its hint, `hint(v.iter().filter(p))`
of `fn hint<I: Iterator>(i: I) { i.size_hint() }`, was JS's own,
`values().filter(p)`, which knows no hint: `(0, None)` where std's is
`(0, Some(4))`. The caller didn't know its callee asks it. Now a body's
`size_hint()` of a type of its type parameters asks it of each instance
its callers give (`hint_asked.rs`, the callers' instances' carrier's
`seen_instances_of`, `Fact::Marked`: each caller seen marks what it
gives), and a library's generic function's iterators, whose body the
crate can't see, are asked so too. Of what steps an array's items, whose
JS, `values()` and its own adapters, knows none, each is made in
rust-js's form, which knows std's hint as its back: a map's or a filter's
`$mapEnds` or `$filterEnds` of `$iter(v)` (the back's own makers, `typed`),
a `take(n)`'s, a `skip(n)`'s or a `step_by(n)`'s `$taking`, `$skipping`
or `$stepBy` (`hinted`). A range's, the crate's own iterator's and std's
compiled ones are `$Steps` already, whose own adapters know it. The fact
is the "made knowing" machinery's beside the back's, and #1180's capacity
questions can ask it too. Held by
`std_adapter_given_to_generic_code_that_asks_its_hint.rs`, the crate pair
`library_hint_asked_of_what_its_given`, and the mutations
`hint-asked-unmarked` and `library-callee-hint-unmarked`.

Still `(0, None)`: an iterator JS gives, a JS iterator's, which knows no
hint, the guide's difference 14.

## Amended (2026-11-10, #1244): a hinted `skip` closes its source

A `skip(n)` or `take(n)` that generic code asks the hint of is made
`$skipping` or `$taking` of its source, whose hint is std's (#1236). Its
source wasn't closed to drop what it holds, as the same adapter made
knowing its back is. Elsewhere in the crate, `ds().into_iter().skip(1)
.last()` of items whose drop panics then stopped dropping at the panic,
where `IntoIter`'s drop goes on. The two had the same type, so the one
made for its hint was made so everywhere. The source is closed now, as the
other's is. `test/corpus/skip_hinted_closes_its_source.rs` holds it.

## Amended (2026-11-10, #1240): what generic code makes and gives on

Generic code that makes an adapter of its own type parameter's iterator
and gives it to code that asks its hint, `hint(it.take(2).map(f))` of
`fn first_two<I: Iterator<Item = u32>>(it: I)`, made it JS's own,
`Iterator.from(it).take(2).map(f)`, `(0, None)`, where std's is
`(2, Some(2))`. The callers' instances' carrier (`instances.rs`) gave up
where a caller gives a type it makes of its own parameters,
`Map<Take<I>, F>`. It now follows such a type through that caller's own
callers, and keeps each one with its maker. `hint_asked.rs` marks what the
maker makes of its parameters, `Map<Take<I>, F>` and `Take<I>`, as made
knowing its hint in that function alone (`Hinted::knowing_in`,
`counted_in`): `Take<I>` is the same type in every generic function whose
parameter is `I`, and another's isn't asked its hint. It marks them where
one of its instances steps an array's items, or where callers it can't
see, a library's consumers, may give one. A type parameter itself is never
marked. The maker makes `$mapEnds` and `$taking` of `$given(it, IIterator)`
or `$closing(it, drop)`, as a JS iterator of what it's given, whose hint
`$given` and `$Steps` know, its source closed as #1244's is.
`as_double_ended` leaves as it is a type of generic code that its own
bounds don't make double-ended, `I` or `Take<I>` of an `I: Iterator`:
nothing can step it from its back, here or where it's given
(`may_hold_by_bounds`). Held by
`adapter_made_in_generic_code_asked_its_hint.rs` (a map, a take and a
skip of a slice's, a range's and a `Vec`'s iterator; a range given with its
dictionary; another generic function's `take` of items whose drop panics,
still dropping the rest), the crate pair
`library_adapter_made_in_generic_code_asked_its_hint`, and seven
mutations.


## Amended (2026-11-11, #1357): a std source an adapter holds hints as std's

`repeat_n(2u32, 4).peekable().size_hint()` was refused, "`size_hint()` of
a `Peekable<RepeatN<u32>>`, from its MIR", and so were a `fuse`, `zip`,
`chain`, `skip`, `map` or `enumerate` of it under a `peekable()`, and
`repeat(x).take(n)`'s, clippy's `manual_repeat_n`'s own form. A
`repeat_n(x, n)` alone was std's `(n, Some(n))`, but `held_hint_known`,
the one answer of what a held iterator's hint is, knew no std source.
`source_hint_kept` (`recognition/adapter_types.rs`) says which std
sources' runtime forms give std's own hint: `repeat`'s `$repeating` and
`repeat_with`'s `$repeatingWith`, `(usize::MAX, None)`; `repeat_n`'s
`$repeatingN`, what it has left both ways; `successors`' `$successors`,
`(1, None)` while it holds one, else `(0, Some(0))`; `from_fn`'s
`$fromFn`, a `$Steps`, std's `(0, None)`. `once`'s, an array made in
place, stays refused under a `peekable()`.

A wrong answer found on the way (P0): an explicit adapter, a `Take` a
struct's field holds, is known by `explicit_adapter` whatever it holds, and
`$successors` and `$repeatingWith` knew no hint, so `$takeHint` of them
was `(0, Some(n))` where std's is `(1, Some(n))` and `(n, Some(n))`, in
both builds. Each form now carries std's hint, as `$repeating`'s does.

Held by `repeat_n_hint_held.rs` (each adapter under a `peekable()`, a
peek, a `Vec`'s collect's capacity, `from_fn`'s, `successors`' and
`repeat_with(f).take(n)`'s) and `source_hint_where_an_adapter_holds_it.rs`
(explicit `Take`s of `successors`, of one made of `None` and of
`repeat_with`, stepped, chained and collected, and a held `Peekable` of
`successors`), against native Rust in both builds, and the mutations
`source-hint-unkept`, `source-hint-of-successors-unkept`,
`successors-hint-unknown` and `repeating-with-hint-unknown`.
`held-size-hint-refused` survived the whole corpus once a `Take` of a
`repeat` was a source's: `held_explicit_adapters_hint.rs` holds it again
with a `Take` of a `once`, which only the explicit adapter's rule knows,
and with a held `Take` of a type parameter's. Neither case prints
`repeat(x)`'s hint alone: its `usize::MAX` is wasm32's, rust-js's target,
where the host's native run's is wider. `repeat_n_hint_held.rs`'s
`generic-instances` rewrite, a `capacity()` after generic code's collect,
is #1263's.

## Amendment (2026-11-11, #1375): `once` and `once_with` hint as std's

Case ([0262](0262-when-rust-and-js-disagree.md)): none for results;
refusals lifted. `size_hint()` of `iter::once(x)` and `iter::once_with(f)`
was refused, "from its MIR". So was a `peekable()` of either, and a `Vec`
that a crate reading capacities grows by a chain of `once_with` with what
isn't `TrustedLen`. Std's hint is exact for both: `(1, Some(1))` until
stepped, then `(0, Some(0))`.

`once(x)` is `[x]`, an array of items, as an `Option`'s `into_iter()` is.
So it joins `iterates_items`, the one answer of which std iterators' JS
values are their items' arrays, and is made `$iter([x])` where its hint is
asked. Where nothing asks it, it stays `[x]`: `[3].map(f).reduce(..)`.

`once_with(f)` is `$onceWith`. It now carries std's hint by whether it
still holds `f`, which it still calls only when first stepped. It joins
`source_hint_kept` (#1357), the sources whose forms give std's hint.

Held by corpus case `once_and_once_with_hint.rs`, against native Rust in
both builds: each hint before and after a step, a `peekable()` of each,
one peeked, and a chain's and a zip's collect with its capacity.
Mutations `once-no-array-of-items`, `once-with-hint-unkept` and
`once-with-hint-after-stepped` are new; `once-with-calls-f-where-made` and
`once-with-calls-f-each-step` are refitted to the new form.

## Amendment: a held `skip_while`, `take_while`, `map_while`, `scan` and a dropping `filter`; adapters made in place inside another (2026-11-12, #1169, #1427)

Case ([0262](0262-when-rust-and-js-disagree.md)): none for results. One
refusal lifted, and two wrong answers made refusals.

**Lifted (#1169).** In the build that makes adapters in place, a held
`skip_while`, `take_while`, `map_while` or `scan` is always the runtime's
`$Steps` (`$lazySkipWhile` and the others), and a `filter` of items with a
destructor is `$filterDropping`'s `$Steps` filter. Each has std's hint,
`(0, upper)` of its source's, and `take_while`'s is `(0, Some(0))` once it
has stopped. Their `size_hint()` was refused. `asks_its_sources_hint` now
names the four, beside `decode_utf16`'s and `cycle()`'s, and
`adapted_hint_known` names the dropping filter, each asking its source's.

**Wrong answers, now refused (#1427).** `adapted_hint_known` judged an
adapter's sources by `held_hint_known`. That answers a `skip`, a `take`, a
`map` or an `enumerate` as std's struct, which knows its hint. But a source
given to an adapter the recognizers make is made in place too (ADR 0871),
JS's own over an array's items, `xs.values().drop(1).filter(f)`, which
keeps no hint. So a held `skip(1).filter(..)` hinted `(0, None)` where Rust
gives `(0, Some(2))`, and a held `map(..).cycle().take(2)` hinted
`(0, Some(2))` where Rust gives `(2, Some(2))`. Such a source is now judged
by its own sources (`made_in_place_of`), but not a `rev()`, whose in-place
`$rev(..)` or `$iter(xs.toReversed())` keeps its source's hint. The
refusal says so and names #1427, which tracks making those shapes know
their hint.

Held by corpus case `held_lazy_adapters_hint.rs` against native Rust in both
builds, `size_hint_of_adapters.rs`'s held `rev().filter(..)`, and two
diagnostics rows; guide limitations.md.

## Amendment (2026-11-12, #1333): a concrete adapter made knowing its hint by the function that makes it

Case ([0262](0262-when-rust-and-js-disagree.md)): none; readability. A
`take(n)`, `skip(n)` or `step_by(n)` of a type of no type parameter that
generic code asks the hint of (#1236) was marked by its type alone
(`Hinted::types`): one function asking made every one of that type in the
crate `$taking`, a `v.iter().take(2).sum()` that no one asks too. Now
`hint_asked.rs`, the one owner of the question, keys it by each function
that makes one whose value may leave it, `may_leave`: the type held in
what the function returns, takes or captures (fields of the crate's
structs and revealed opaque types included, an unrevealed one taken to),
in an argument of a call of what isn't std's, in what a closure it makes
captures, or unsized into a `dyn`. Values of one type move between
functions (#721), and each way out is one of those. Lowering reads the
fact, `counted_in` by its function (`made_knowing_its_hint`); `types` is
the analysis's scratch, empty once the crate is read. One made and
stepped where it's made is JS's own adapter: `v.slice(0, 2).reduce(..)`.

Returned or captured, a `take` is held, std's compiled struct (ADR 0871),
which knows its hint whether it's marked or not, so those two of
`may_leave`'s questions change no output today: they keep the analysis
true of itself should what's held change (#1458), and have no mutation.

Held by corpus case `takes_made_knowing_where_they_leave.rs` (consumed in
place, given back, given to a function of the crate's, captured by a
closure that asks, given to the asker where made) against native Rust in
both builds; no other snapshot changed. Mutations
`take-made-knowing-crate-wide` (snapshots), `take-left-unmarked`,
`take-passed-unmarked`.

## Amendment: a `take(n)` of a JS iterator that knows no hint (2026-11-13, #1691)

Generic code that asks a hint is given, where it's made, a form that knows
std's hint (`mark_hint_knowing`, #1236), but only for what steps an array's
items. JS's own iterator, `values()`, and its own adapters knew no hint, so
they were left as they were. That's right of every adapter of a source
whose hint is `(0, None)` but one: std's `Take` bounds its upper bound by
`n` whatever its source says. So `take(3)` of a binding's JS iterator behind
a `Box<dyn Iterator>`, the tables' `js values` source (ADR 1136), hinted
`(0, None)`, JS's own `take`, where native hints `(0, Some(3))`.

A `take(n)` of a `dyn Iterator`'s is now made knowing, `$taking` of its
source as it is, wherever generic code may ask its hint. Case (ADR 0262):
results change (a hint, and what a `Vec` reserves by it), so std's hint is
kept. Corpus case `take_of_an_iterator_with_no_upper_bound_hints_its_count`,
failing before, against native in both builds; #1691's two table rows off
`test/iterator-matrix-known.txt`; mutations `dyn-take-hint-unknown` and
`dyn-take-source-unseen`, caught.

## Amendment: an adapter made in place over items is made knowing its hint where it's asked (2026-11-14, #1427, #1572, #1573)

Case ([0262](0262-when-rust-and-js-disagree.md)): results change, so
Rust's hint is kept, or the program refused.

Amended above (#1169), a held `filter` of a `skip(1)` made in place,
JS's own `xs.values().drop(1)`, which knows no hint, was refused where
its hint was asked, and a `Vec` grown by a `take(5)` of a `cycle()` of a
`map` of an array's items was refused in a crate that reads a capacity
(#1572), and so were neighbours of either (#1573). Now each adapter an
iterator holds made in place inside another, of a kind std's struct is
where it's held, whose own source is an array's or a collection's items,
JS's own `values()` or an array made of them, is made knowing its hint,
where its hint is asked, `size_hint()` of it, or std asks it, a `Vec` grown
by it in a crate that reads a capacity: a `skip(1)`'s `$skipping`, a
`map`'s `$mapEnds`, and its source, `$iter`. In the function that asks,
and in each whose value of its type may leave it (`may_leave`, #1333), so
one made in another function and asked in this is made knowing there too;
a `map`, by each maker of its type. Not of a `$Steps`, a range's, whose own
adapters keep std's hint (ADR 0542), nor of an exact-sized iterator, which
a `Vec` grows by its length; nor of a `zip`'s parts under a `cycle()`
(#1572). One with a `rev()` in it was refused here too, as `$skipping`
then knew no back; it steps from its back since #2141, so one is marked
as any other (#1427, below). `hint_asked.rs`'s
`mark_in_place` marks them; `knowing.rs` takes an array's iterator so made
as knowing its hint.

Held by `test/corpus/held_adapter_hints_of_adapters_made_inside.rs`,
`held_hint_of_adapters_made_in_another_function.rs` (which a first draft,
marking only the function that asks, got wrong: `(0, None)` where Rust's
is `(0, Some(2))`) and `vec_grown_by_a_take_of_a_cycle_of_a_map.rs`,
each against native Rust; the diagnostics' refusals of what's left; and
the mutations of `mark_in_place` and `knowing.rs`'s exception, each caught.
The neighbour pairs of #1572 and #1573 run as Rust does, off
`test/neighbours-known.txt`.

## Amendment (2026-11-17, #1998): a copy made in place is marked as its holder's part

`mark_in_place` makes each adapter an iterator holds made in place
knowing its hint where the hint is asked (#1427): a `skip(1)`'s
`$skipping`, a `map`'s `$mapEnds`, its source `$iter`. It took only
`HELD_COMPILED` parts, std's struct where it's held. A `cloned()` or
`copied()` is never that in the plain build: it's made in place, JS's own
`values().map(clone)` of an array's items, which keeps no hint. So
`size_hint()` of a compiled `scan()` or `filter()` over one, lent through
a function, `pass(a.by_ref()).size_hint()`, was refused.

A copy that isn't std's compiled struct is now such a part too, and its
source is made `$iter`: `iterator_scan($iter(v), 0, f)`.

In the copy matrix's `size_hint` cells of each adapter over a `cloned()`
or `copied()`, lent by `pass` or `by_ref`, 114 refused cells now compile
and match native, and none moves the other way. #1998's own cells are
among them: an array's, a `Vec`'s and strings' items, `filter` and
`scan`. Other refusals remain, under other causes:
- a generic source's `DoubleEndedIterator`/`ExactSizeIterator`;
- a `chain` with a `vec::IntoIter` side;
- a `zip` reading a copy by index.

Three diagnostics rows compile now, each matching native in both builds,
and become rows of the corpus case:
- a `Vec` grown by a `take(4)` of a `cycle()` of a zip of copies, and one
  of a `take(5)` of a map's, capacity std's (#1572's diagnostics shape;
  #1572's neighbour pairs are other shapes);
- a `peekable()` of copies' hint, peeked or not;
- #1987's lent `scan()` of a `map` beside one of a `cloned()`.

The refused `Peekable` hint row is now a peekable map of a string's
`chars()`, still refused. Mutations that named the moved rows are
retargeted, each caught:
- `held-hint-of-lazy-adapter` to that peekable row;
- `adapted-hint-of-arrays` to "size_hint of a held rev of a copied of a
  skip";
- `hint-kept-through-an-arrays-map` to "a Vec collected of a chain of a
  skip where a capacity is read".

Corpus case `size_hint_of_a_lent_copy_of_items` holds:
- a scan of cloned items, and a filter of copied ones stepped first;
- a filter of cloned strings;
- a lent `skip(1)` of a `Vec`'s cloned items, with a destructor;
- the moved rows above.

It matches native in each build and through every metamorphic rewrite.
Mutation `copy-in-place-hint-unmarked` (`analysis/hint_asked.ts`) is
caught. docs/readability.txt is blessed with the case alone.

## Amendment (2026-11-21, #2209): made knowing its hint is never made knowing its back

What generic code asks the hint of was made knowing it by the makers of
what's stepped from its back. `hint_asked.rs`'s crate-wide set joined
`back_stepped.typed`, and its per-function set, `knowing_in`, was one
of `stepped_from_its_back`'s answers. A back form knows its hint, but it
also needs a back at every level beneath. A flatten of the crate's
iterators that have no `next_back` was made `$flattenEnds` beside another
of its type whose hint was asked. `$flattenEnds` steps each inner by
`$iter`, so the first `next` threw `an iterator stepped as an array's,
which doesn't know its back`.

The two are now apart:
- `stepped_from_its_back` answers from the back facts and MIR alone.
- `made_knowing_its_hint` (iterators/back_facts.rs) is the one answer of
  what's made knowing its hint: `counted_in`, `knowing_in` and
  `Hinted::typed`, `hint_asked.rs`' facts. It never says a value is
  stepped from its back.
- A maker that makes a value knowing its hint alone uses the form the
  in-place forms' owner gives (`hint_knowing_of`, `hint_knowing_form_of`,
  `in_place_forms.rs`). Each such form is printed as a `hint` row of
  `in_place_forms.txt`. It's a pair the net runs over every source
  (`Always`), so the type-keyed fact that chooses it chooses between
  forms alike correct. None steps what it holds from its back: a
  flatten's is `$flatMap`, whose `$flatHint` asks each inner's hint.
- `as_hint_knowing` (iterators/knowing.rs) remakes what the std adapters'
  maker made in that form, asking its sources no back.
- `hint_asked.rs`' list of adapters made knowing their hint asks that
  owner (`hint_knowing_std`). It no longer mirrors back_facts.rs's.
- The held flip's readability policy (`keeps_hand_written`) is given
  `Hinted::typed` beside `back_stepped`'s own types, as it read them
  merged before.

ADR 0262 case: results change (a throw against Rust's answer), so Rust's
behavior is preserved. Hint-only values lose the back dictionaries they
were given for nothing, `$knowing(it, nextBack, ..)` of std's compiled
structs. Four snapshots move, all shorter. Corpus case
`flatten_made_knowing_its_hint_asks_no_back` holds:
- a flatten of the crate's iterators, with and without their own
  `size_hint`, beside one whose hint is asked;
- given to generic code that asks its hint, mapped, filtered and chained.

`as_double_ended` still names its back forms itself, not by the
in-place forms' owner.

docs/readability.txt is blessed with this change. The shares that grow
(`$iter`, `return;`, `renamed x$1`, role fallbacks) grow by the new case's
lines, and by those of the cases added since its last bless (#2205,
#2207, #2210, #2212, 82646ce5d). The four moved snapshots read shorter.

## Amendment: a held `rev()` of an adapter made in place knows its hint (2026-11-21, #1427)

`mark_in_place` passed over an iterator with a `rev()` in it, since a
`skip(1)` made knowing its hint, `$skipping`, knew no back then: a held
`v.iter().skip(1).copied().rev()` whose hint was asked was refused. Since
#2141 `$skipping` steps from its back as std's `Skip` does, its
`next_back`, `nth_back`, `try_rfold`, `rfold` and `advance_back_by` its
source's less what it skips, so the exclusion is gone and such an
iterator is marked as any other. ADR 0262 case: results change (a refusal
where Rust gives an answer), so Rust's behavior is preserved, now
compiled. No snapshot moves; corpus case
`held_rev_of_an_in_place_skip_knows_its_hint` holds a held `rev()` of a
`skip` of an array's items through `copied`, `cloned`, `filter_map`,
`take`, `step_by`, `enumerate`, `map` and a `Vec`'s `into_iter()` of
values with a destructor, its hint, `len`, `next`, `next_back`,
`nth_back`, `rposition`, `rfold` and a `skip` of the `rev()`, against
native. What stays refused under that message is generic code's, which
marks no adapter made in place over a type parameter's items (#2265).


Amended (#2265): generic code's too. The hint asked of a held iterator
in generic code, of a type of its type parameters, marks its adapters
made in place over a type parameter's items, `v.iter().skip(1).copied()`
of a `&[T]`, as a known type's are: a generic body is lowered once, its
`T` a parameter, so the mark `(maker, Copied<Skip<slice::Iter<T>>>)` is
what its lowering asks, and only parts whose source is an array's or a
slice's iterator are marked, whatever `T` is. Corpus case
`size_hint_of_adapters_made_in_place_over_a_type_parameters_items` holds
callers of several `T`s, from each end and through a filter, against
native in both builds, the iterator forms and every metamorphic rewrite.

Corrected (#2281): the refusal's cause, "which holds an adapter made in
place inside another, as JS's own, which keeps no hint", was removed with
#2265 on the word that nothing reached it, from a sweep of 320 shapes
whose every compile had failed to run (`--library` without
`--manifest`). Run as it should be, 296 of them compile, and of the rest
an `enumerate()` of a `skip_while`, `take_while`, `filter_map`,
`map_while` or `scan` of a slice's items is refused with that cause,
generic and not, as `hint_asked` makes none of those knowing. The cause
is said again, naming #2281, and test/diagnostics.test.ts holds it.

Amended (#2281): an `enumerate()` of a `skip_while`, `take_while`,
`filter_map`, `map_while` or `scan` made in place knows its hint. Its JS
is a `map` of its items with their index, which `size_hint_of` peels, and
it took the hint as known only where what's left is an array's `$iter`;
a `$lazyScan` over a range, or over a type parameter's items made `$iter`,
was refused though it knows std's hint, `(0, upper)` of its source's.
`size_hint_of` now peels an `enumerate()` to its source's type as it
does a `map`, and takes the hint as known where that type's JS knows it
as it's made (`hint_known_as_made`), the unmapped one's own judgement.
The refusal's cause, "which holds an adapter made in place inside
another", is gone with the five shapes that reached it: counted sweeps of
480 shapes over a slice's items (476 compile, none refused) and of 990
over other sources (402 refused, none with that cause, each by its
source's own hint: a B-tree's, a deque's or a hash map's iterator, a
string's `chars`, `char_indices` or `split`) reach it nowhere.
`test/corpus/size_hints_of_while_and_scan_adapters_made_in_place.rs`
holds each adapter's hint fresh, part-consumed and exhausted, its
`enumerate()`, over an infinite source, over a range and of a type
parameter's items, against native in both builds, the iterator forms
and every metamorphic rewrite.


## Amendment: a crate's own `FromIterator` or `Sum` asks it too (2026-11-23, #2376)

`collect()` into a collection of the crate's, or `sum()` into its own
`Sum`, gives what it steps to the crate's impl inside std's body, and an
impl that asks `size_hint()` there gets std's hint: what the callers'
carrier is told of it (ADR 1115, amended). A fallible `collect()`'s shunt,
the runtime's `$tryProcessing`, answers std's `GenericShunt::size_hint`:
`(0, Some(0))` once a residual is kept, else none at least and its items'
at most.


## Amendment: what a library's impl is given to step (2026-11-23, #2384)

A library's impl that asks the hint of what it's given, `from_iter` of
its `Hinted`, `sum` of its `Room`, is one its consumer never compiles
itself (`instances::consumer_compiles`: a trait's or an impl's method, a
dictionary's), so the consumer's analysis can't see it ask. So the
consumer makes what it gives such a function to step, each iterator a
type parameter of its own is given, by name, `Hinted::from_iter(it)`, or
by a std consumer's call, `collect()`'s (`crate_impl_called_by`), knowing
its hint, as if it asks (`hint_asked::given_a_library_unseen`).

A form that knows its hint is right wherever it's made, so this is
always correct; its cost is readability, `$mapEnds($iter(xs), f)` where
`xs.values().map(f)` was. Measured: the React port is byte-identical; the
crate corpus marks 61 places, smallvec's and arrayvec's `from_iter` and
`extend`, which reserve by the hint, so those are fixes, and
`proc_macro`'s `TokenStream`'s, either's and indexmap's, harmless. A
library's free function or inherent method is compiled by its consumer
where it's given more (ADR 0914), its questions the consumer's own, so
it needs none of this; a binding's is JS's. The alternative, a contract
fact of each library's pub impls' parameters whose hint they ask, is
precise but a new field and an ABI change, for no case measured.

Case ([0262](0262-when-rust-and-js-disagree.md)): results change, so
Rust's.

Held by `test/libraries.test.ts`' "what a library's impl is given to
step knows its hint", a library and its consumer against native Rust,
called by name, by `collect()` and by `sum()`, and the metamorphic net's
`library` rewrite of `hint_asked_by_a_crates_own_collect_and_sum.rs`,
off its known list. Its mutations `library-impl-given-unmarked` and
`library-impl-by-collect-unseen` were retired (2026-11-24): since #2515 a
consumer compiles every library impl whose method takes an iterator of a
type parameter of its own, and its own analysis of that impl marks what
it's given, so this marking is that answer again where it's reached.


## Amendment: what generic code gives an impl its callers choose (2026-11-24, #2512)

Generic code's `collect()` into a `B: FromIterator`, `sum()` into an `S:
Sum` or `product()` into a `P: Product`, or `B::from_iter(it)`,
`S::sum(it)`, `P::product(it)` or `into.extend(it)` of a type parameter,
reaches an impl its callers choose, which the crate can't name where the
call is: `crate_impl_called_by` resolves none. Where a caller gives the
crate's own impl, which asks `size_hint()` of what it's given, an
iterator generic code makes itself, `v.into_iter().skip(1)`, was JS's own
`values().drop(1)`, `(0, None)` where std's `Skip` gives `(2, Some(2))`;
and as the call's own code is std's, `may_leave` took the value to stay
in the function, so no mark of its type reached its maker.

So `recognition::impl_called_unresolved`, beside `crate_impl_called_by`
in `recognition/consumer_impls.rs`, answers which trait method and
arguments such a call reaches where its impl is unknown, and the hint
analysis asks the callers' instances of the impl's type, each resolved:
where one gives the crate's own impl whose body asks `size_hint()` of
what it's given itself (`ask_the_hint_themselves`; one that gives it on
to its own function that asks is the callers' carrier's, as before), or
a library's impl, whose body the crate can't see, what generic code makes and gives it is made knowing its
hint where it's made, as if it asks (`mark_given`). Not where every
caller gives std's, `Vec`'s, nor the crate's own impl that only gives
what it's given on to std's, `Vec::from_iter(iter)`: std asks a hint
there for a capacity, which a program may never read, #2468's question,
as any `collect()` asks it, so `from_iter_entry_drops_its_items.rs`,
whose `from_iter` does just that and reads no capacity, keeps JS's own
`map`. `may_leave` counts the call as one that runs what isn't std's own
code. An iterator of generic code's own type parameters is each instance
its callers give, which the impl each reaches asks itself through the
callers' carrier, as before. Always correct, as a form that knows its
hint is right wherever it's made; its cost is readability where an impl
asks it on a path the program never takes. Not `partition()`'s or
`unzip()`'s `extend`, which steps a `Some` of one item, whose hint std's
`Option` knows.

Case ([0262](0262-when-rust-and-js-disagree.md)): results change, so
Rust's.

Held by `test/corpus/hint_asked_by_an_own_impl_generic_code_collects_into.rs`
against native Rust (`collect`, `sum` and `product` into the crate's own
impls, by a std consumer and by name, an `extend` by name, an impl that
asks through its own function, a `pub` function whose callers a library
can't see, and generic code given an iterator of its parameters), and
mutations
`unresolved-impl-made-unknowing`, `unresolved-impl-stays-in-its-function`,
`unresolved-by-name-unseen`, `unresolved-consumer-unseen`,
`unresolved-of-stds-made-knowing`, `unresolved-own-impl-taken-to-ask`
(`from_iter_entry_drops_its_items.rs`' snapshot) and
`unresolved-own-ask-unseen`. A library's `pub` function, of callers it
can't see, marks where the library's own impl of the trait asks, which
a consumer may give it (the metamorphic net's `library` rewrite of the
case); a consumer's own impl given there is #2518's, whose compile stops
in the debug build's check of what std reaches, left as main has it, as
test/libraries.test.ts' library `gather` of
`from_iter_entry_drops_its_items.rs`'s shape holds.

## Amendment: an impl asks through what it gives on to (2026-11-24, #2521)

#2512's impl that asks was one whose own body calls `size_hint()` of what
it's given (`ask_the_hint_themselves`); one that gives it on to its own
function that asks, `Room::sum`'s `hint_of(&items)`, was left to the
callers' carrier, which never gives that impl what generic code's
unresolved `S::sum(..)` makes: `(0, None)` where std's `Skip` gives `(2,
Some(2))`. #2512's corpus case held that path only by chance, its
`Take<vec::IntoIter<u32>>` marked crate-wide by another call's impl that
asks itself; with `step_by(2)` it printed `0 None`.

**Which of the crate's functions ask the hint of what they're given is one
set, `asking`: those that call `size_hint()` of it, and those that give it
on to one that does, to the fixed point of the crate's bodies.** Not one
that only gives it to std's `Vec::from_iter` (#2468). It replaces
`ask_the_hint_themselves`, and is the one answer `impl_asks` reads, of
what generic code makes knowing its hint here and of whether a consumer
compiles a library's function itself (ADR 0914's amendment of #2518).

Case ([0262](0262-when-rust-and-js-disagree.md)): results change, so
Rust's. Held by `test/corpus/hint_asked_through_an_impls_own_helper.rs`
(by reference, by value, through `IntoIterator` and two helpers down, each
of an adapter no other call makes) against native Rust; mutation
`asking-of-themselves-only`; #2512's `unresolved-own-impl-taken-to-ask`
and `unresolved-own-ask-unseen` follow `impl_asks`.

## Amendment: what its maker holds is never said made knowing (2026-12-06, #2734)

What's made knowing its hint is marked by type in the function that makes
it (`counted_in`, `knowing_in`, `typed`), and the in-place adapters
([0871](0871-rev-is-stds.md)) are decided by call: a `skip(1)` a variable
holds and clones, `let c = s.clone()`, is std's compiled struct, as its
compiled `Clone` clones it. Its type was still marked, as what asks the
hint holds it, `c.copied().size_hint()`, so the lowering took a
`copied()` of it to know its length and asked `it.len()` of std's struct,
which has none: `it.len is not a function`, in a generic function and in
one of a known type alike, of a `take(2)` and a `rev()` too, where native
Rust prints `(2, Some(2))`.

**A type a function makes held, std's struct, where its readers see it as
itself, is never said made knowing its hint there** (`Hinted::made_held`,
told by the in-place adapters' second stage, `decide_held`'s
`hold_made_held`, of both stages' calls by the function's root, before
anything asks): held by a `let`, a `Box`, an `Option`, a tuple or a
closure's arguments, cloned, copied or lent. Not one given where it's
stepped (`stepped_where_given`): to a method of std's iterator traits, an
inner link of a held chain, `v.iter().skip(1).step_by(2)`'s `skip(1)`,
which only the struct that holds it steps, or to a function of the
crate's or a library's, whose own body asks what it asks, lent there too,
`dep::hint(&chain)`, through the borrow and the call's reborrow; so the marks of
its type hold of its other makes. Of one seen, `made_knowing` answers none, so `size_hint()` asks
std's struct its own hint, `$sizeHint`. As
the mark is the type's, each other call of that function that makes one
of a type it's marked to make knowing is held too, std's struct, from its
source outward, never one given an adapter made in place, which is
refused: a `skip(2)` made in place beside the held `skip(1)` was made
JS's own `drop(2)` once unmarked, `(0, None)`. Of a body of MIR alone,
and of the build of std's structs, nothing changes. Case
([0262](0262-when-rust-and-js-disagree.md)): a program that threw runs as
Rust does; no other result changes. Held by
`test/corpus/size_hint_of_a_clone_of_a_held_adapter_over_items.rs` against
native Rust in both builds, and mutations `made-held-unread`,
`made-held-untold`, `made-held-of-the-closure-not-its-root`,
`made-held-of-every-held-call`, `held-given-unseen`, `held-lent-seen`
and `held-beside-left-in-place`.

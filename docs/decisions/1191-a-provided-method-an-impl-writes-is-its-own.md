# 1191. A provided method an impl writes is its own, through generic code too

Status: Accepted (2026-11-24, the lead's decision for #2414, step 1, decided
for the user overnight). Amends [0185](0185-library-trait-defaults.md)
and [0561](0561-std-bodies.md).

Case ([0262](0262-when-rust-and-js-disagree.md)): R. Which impl's method a
call runs is observable, so the call runs the one Rust's dispatch picks.

## Context

A std trait's provided method compiled into `@rust-js/std` (ADR 0561),
called on a type parameter or a `dyn`, was that default function over
`Self`, `bufRead_readLine(r, buf, RBufRead, ..)`, whatever impl the value's
type had. That holds only where no impl writes its own. Rust's dispatch
picks the impl's own where it writes one, and many do:

- a crate may write any stable provided method: a reader's `read_line`, a
  `Seek`'s `rewind`, an iterator's `partition`. Generic code ran std's
  default: `read_line` read the buffer where the override ran, `rewind` left
  the position, `partition` gave std's sides (#2414);
- std's own impls write `Extend`'s unstable `extend_one`, `extend_reserve`
  and `extend_one_unchecked`: a pair's, which splits each item between its
  sides, a `Vec`'s `reserve`. std's compiled `unzip()` (#2395) reached them
  through `default_extend` and recursed, as a pair's default `extend_one`
  is its `extend`.

## Decision

**One owner says whether an impl in reach writes its own of a provided
method; where one does, a call on a type parameter or a `dyn` is Rust's
dispatch.**

- `recognition/overrides.rs` `overridden_in_reach(tcx, provided)`: whether
  any impl rustc loads, std's, the crate's or a library's, writes it,
  `impl_item_implementor_ids` of each of its trait's impls. A crate built on
  this one, which may write one too, is #2414's second step (amended
  below: that crate compiles the function itself, no manifest fact).
- `in_std_dictionary` asks it, of the methods compiled into `@rust-js/std`,
  so each dictionary of the trait carries the method its impl writes: the
  crate's own (impls.rs's library-default path) and std's compiled impls'
  (`tuple2Extend`'s). A hand-made dictionary of a std collection carries
  what its std impl writes observably: `extendReserve`, its `reserve`
  (`traits/dictionaries/extend_entries.rs`), only where rustc says the
  impl writes `extend_reserve`, refused for a type with no form of it.
  std's `extend_one`, a collection's `push` or `insert`, is what the
  default, `extend(Some(item))`, does to it, so it carries none.
- traits/calls.rs asks it too. Where it says no, the call is the default
  over `Self` as before. Where it says yes, `$provided(dictionary, key,
  entry, () => default)` (`provided_call`): the dictionary's own where its
  impl writes one, given `entry`, what that entry takes
  (`through_dictionary`'s, or a `dyn`'s pair and its rest, `dyn_entry`'s);
  else the default's call, made only then, of what it takes
  (`compiled_default_args`, the one list of it), as what it converts may
  change what it's given: `Iterator.from` arms a `$Steps` to close (amended
  below). `key` is `bindings::fn_name`, the naming owner's name of the
  entry. The entry list is names, dictionaries and drops.
- `DICTIONARY_METHODS` stays the one list of what a byte source writes;
  `$readerDefaults` and `$seekDefaults` are untouched.

**What isn't here.** An `Iterator`'s provided method: generic code holds an
iterator as a JS iterator (ADR 0061), with no `Iterator` dictionary, and
in-place consumers, `$partition`, never reach traits/calls.rs. A crate
iterator's own steps ride on its value (`OwnMethods`), so #2414's
`partition`/`peekable` case is #2112 Change A step 3 phase 3's: `OwnMethods`
carries each provided method `overridden_in_reach` names.

## Why

- **Rust's rule, one owner.** Which impl runs is what rustc says of the
  impls it loads; nothing restates it per trait.
- **Output moves only where something writes its own.** Where nothing does,
  the call is the default over `Self`, as it was.
- **One helper of the dispatch alone.** `$provided` encodes "the impl's own,
  else the default", no std body: std's defaults stay compiled from std.

## Alternatives

- **Every dictionary of the trait completed with std's default.** The
  runtime's hand-made dictionaries can't import `@rust-js/std`'s compiled
  defaults, so it meant runtime copies of std's bodies or a third list.
- **Every stable provided method through the dictionary.** Sound, but every
  generic `it.peekable()` and `r.read_line(..)` would move in every program.

## Consequences

- std's forwarders write `read_line`, `read_until`, `skip_until` and
  `rewind` (`&mut B`, `Box`, `Empty`, `Chain`, `StdinLock`, `Arc`), so
  generic code's calls of them are `$provided` in every program.
- std's compiled `SpecExtend::extend` calls `$provided` of its collection's
  `extendReserve` and `extendOne`.
- Corpus, against native: `provided_methods_a_type_writes_are_its_own` (a
  crate's `read_line`, through a type parameter and a `dyn`),
  `rewind_a_type_writes_is_its_own`,
  `provided_io_methods_of_std_readers_by_generic_code`,
  `extend_reserve_of_sides_generic_code_fills` (capacities of a `Vec` and a
  `VecDeque` side, of a `TrustedLen` and a `filter`),
  `extend_reserve_of_an_endless_source_panics_in_order` (hashbrown's room
  check before a `Vec`'s, and after), and
  `hash_set_extend_reserves_half_once_it_holds_items` (wasm32: hashbrown's
  `div_ceil(2)` of a set that holds items). Its empty-set branch, the whole
  lower bound, can't be told from half against native, as wasm32 aborts on
  the panic and a 64-bit native has room for either: so the rule is pinned
  to hashbrown's source where it's mirrored, a `std-source-pin` line in
  `extend_entries.rs`, which test/std-specializations.test.ts checks as it
  checks `OBSERVABLY_DEFAULT`'s rows.
- Mutations: `provided-overridden-nowhere`, `overridden-provided-not-in-dictionary`,
  `provided-overridden-shortcut`, `provided-key-not-its-entry-name`,
  `provided-dyn-receiver-its-box`, `provided-always-the-default`,
  `extend-reserve-entry-never`, `hash-extend-reserve-whole`,
  `hash-extend-reserve-unchecked`.

## Amended: an iterator's own, on its value (2026-11-24, #2414, #2112 Change A step 3e)

Generic code holds an iterator as a JS iterator (ADR 0061), with no
`Iterator` dictionary, so an `Iterator` provided method a crate's iterator
writes itself, `partition`, `peekable`, has no dictionary to ride on. Its
value does: `$iterator(..)` carries the crate's own steps already
(`OwnMethods`), and now, as its last argument, each provided method
compiled into `@rust-js/std` that an impl in reach overrides and its impl
writes (`own_provided`), under `own<Name>` (`own_provided_key`, of the
naming owner's name, as `$ownStep` names `ownCount`, never JS's own `map`
or `filter`), each bound to its value as `self`; and its `Iterator`
dictionary carries each by its entry's name, `partition`, as it carries
its own `fold` beside the value's `ownFold`. A call of one on a type
parameter is Rust's dispatch, as `provided_dispatch` says (traits/calls.rs,
the one owner): `$provided` of the dictionary it's given, given `self` and
what follows; or, given none (`evidence_for` none), of the value, given
what follows `self`. In traits/calls.rs, and where the recognizers lower a
combinator, by `provided_on_value`, which spills what's given only there.
Its own consumes and drops `self`, so generic code drops the value after
only where it didn't run: `dropped_consumed` ands in `provided_took`,
`!it.ownPartition` or `!$took(IIterator.partition, iter)`. A `&mut I` and
a `Box<I>` pass none on, as std's don't, and their lends carry no `own*`
key; a `rev()` and an adapter pass none on.

Each entry, the value's and the dictionary's, is `provided_entry`'s
(traits/evidence.rs, beside `own_evidence`, the one owner): a function of
what the call gives, its values, then the trait method's own evidence
(`own_slots_through`, `own_evidence`'s list, its bounds normalized to the
type's terms, `B: Extend<u32>`), which gives the impl's function what it
takes after its values by `evidence_args_given`: an impl with type
parameters of its own its impl's evidence first, `(iterator, f, BDefault,
BExtendU32) => wIterator_partition(iterator, f, counterIterator, BDefault,
BExtendU32)` of a `W<Counter>`'s; an impl whose method asks fewer bounds
than the trait's, `B: Default` alone, only those; `counterIterator_partition`
itself where it's given just what the call gives. A const's or a fact's
slot, which none of `Iterator`'s methods has, is refused. `evidence_args_given` matches a given bound to the impl's however each is spelled, normalized: `B: Extend<Self::Item>`, either's, is `B: Extend<u32>`. A call through
a dictionary gives its entry its receiver as generic code holds it, the
impl's own value, never the form std's compiled body steps `self` in
(`through_dictionary`, #2423).

`$provided`'s default is its call in a thunk, `() => default`, made only
where it runs, one shape for every call, a dictionary's and a value's; the
io cases and std's calls moved to it.

Corpus `iterator_provided_methods_a_type_writes_are_its_own` (own
`partition` and `peekable` through a type parameter, given no dictionary
and given one, `impl Into2<I>`, each dropped once; std's through a `&mut`,
a `&mut I` generic code holds, a `Box` and a `filter`) and
`generic_iterator_writing_partition_given_to_generic_code` (a `W<L>`'s
own of a range, a `W<Counter>` and a `W<W<Counter>>`, each forwarding to
what it wraps; one given to generic code that never calls it; an impl's
`partition` asking `B: Default` alone) agree with native.
Mutations: `iterator-provided-unbound`, `own-provided-uncarried`,
`own-provided-undictionaried`, `provided-never-on-the-value`,
`provided-dictionary-taken-for-the-value`, `provided-on-a-lent-value`,
`provided-took-dropped-again`, `provided-default-made-first`,
`provided-entry-given-none-of-its-bounds`, `provided-entry-bounds-unnormalized`,
`provided-entry-never-eta-reduced`, `entry-receiver-crossed`,
`given-bound-matched-as-spelled`.

Left (#2421, the lead's form): a provided method std's lowering writes
itself (`position`, `any`, `find`, `max`..), which a crate's override
never reaches through generic code; and a value crossing the two holdings,
generic code given a dictionary handing it to generic code given none, or
back, which runs std's. Both by one holding, a `provided` object
`$iterator` and the dictionary carry and `$given` passes on, and one
dispatch on the steps generic code holds.

## Amended: one holding, one dispatch, every provided method (2026-11-24, #2421)

The amendment above covered the provided methods compiled into
`@rust-js/std`, dispatched at three places (traits/calls.rs, the
combinators' lowering, and the drop after a consumer, `provided_took`),
the value carrying its own and the dictionary its own apart. A crate's own
`position`, `any`, `find` or `max`, which rust-js lowers itself, ran std's
through generic code; and a value handed from generic code given its
dictionary to generic code given none, or back, lost its own.

- **One rule** (recognition/overrides.rs `dispatched_override`): a provided
  method of `Iterator` an impl not std's writes, and none of the steps a
  JS iterator carries of its own already (`OwnStep`'s, `size_hint`). std's
  own impls' are what their JS forms step as and give the default's
  result, so they ask none. `collect` is left as it was, undispatched,
  pending the user's decision of whether an impl's own `collect` is ADR
  0262's exception or its entry carries the facts it asks (#2430):
  itertools writes it for its generic adapters, whose entries ask a fact of
  `T::Item` a generic maker's dictionary doesn't carry.
- **One holding:** the impl's own of each, `provided: { ownPosition:
  counterIterator_position }`, the object `$iterator` takes, which the
  crate's iterator's dictionary carries too and `$given` passes on to the JS
  iterator it makes: so a value crossing between the two holdings keeps
  its own.
- **One dispatch,** where every call MIR lowers is asked
  (`dispatch/provided.rs`, `mir_call_values_dispatched`): where `Self` is
  a type parameter (`provided_dispatches`), `$provided(steps, "ownX",
  [..], () => { ..; return v; })`, `steps` the JS iterator generic code
  steps (`provided_steps`: the value given no dictionary, else `$given(it,
  IIterator)`; of a `&mut I` given as a value, a `by_ref()`'s, what it
  lends, `$referent`'s, as Rust's `I::position` runs on the `I`), and the default std's lowering of the call,
  `mir_call_values_of`'s, statements and all, unchanged, made only where it
  runs: what it drops after it too, so the impl's own, which drops what it
  consumes, is never followed by a second drop. traits/calls.rs's Iterator
  branch, the combinators' dispatch and `provided_took` are gone.
- Each entry is `provided_entry`'s; one the call gives drops after its
  values that the impl's function takes none of names none of them, so it's
  the function itself.

Output moves only where an impl not std's writes one of them: of the
corpus, `std_method_of_a_mut_to_a_held_mut`, whose iterator writes `find`.

Corpus `iterator_overrides_std_lowers_itself` (own `position` through a
type parameter, a `&mut I` and a `by_ref()`; `any`, `find`, `max`; a
`map` of it, std's; both crossings) agrees with native. Mutations:
`provided-never-dispatched`, `provided-default-made-before`,
`dispatched-override-of-its-own-steps`, `provided-on-a-lent-value`,
`provided-dictionary-taken-for-the-value`, `own-provided-undictionaried`
retargeted; `provided-lend-asked-as-it-is`, `referent-stops-at-the-lend`. `$referent`
walks a lend of a lend to its end, but no mutation of that can be caught on
this path: `$lent` makes a `&mut` of a `&mut` the lend itself, so a
`by_ref().by_ref()` is one lend. `provided-never-on-the-value` and `provided-took-dropped-again`
retired with their sites.

## Amended: the facts an override's entry takes, one calling convention (2026-11-24, #2430, staged)

An override's entry took the trait method's own evidence and refused a fact
slot, so an override whose own body asks a layout fact of what the call
knows, an itertools adapter's `collect` of `T::Item`, couldn't be made
where only a generic maker holds it. Now (traits/evidence.rs
`provided_fact_convention`) each provided method has one calling
convention for its overrides' entries: of its own fact slots, those some
override in reach, an impl not std's that writes it, asks of the same type,
in the method's slot order, decided once. Every entry takes exactly those
(`provided_entry`, matched to the impl's own facts by type through
`GivenEvidence`'s `facts`, normalized as bounds are), and the call passes
exactly those (`own_evidence_keeping`), or is refused there, naming the
override that asks the fact it can't name. A fact only std's default asks,
its `Vec`'s growth, isn't in the convention: std's runs in the thunk by its
own lowering, which gives it itself. No argument is ever an `undefined` no
one reads (the lead's rule).

`collect` stays excluded, and #2430 open: itertools' own `collect_vec`,
`fn collect_vec(self) -> Vec<Self::Item> { self.collect() }`, would pass
its overrides the `FromIterator` dictionary of `Vec<Self::Item>`, which
needs the item's layout, which generic code over `Self` doesn't carry; so
dispatching it would refuse itertools. That's #2442 (dictionaries and
generic code carrying associated types' facts), which blocks #2430; the
convention is what #2430 builds on once it's done. No output moves. Of the
methods dispatched today no override asks a fact the trait's own slots
name, so the convention is empty for each and no mutation of it is caught
by output yet; #2430's case will (a crate's own `collect` through generic
code, `target/` until then).

## Amended: an impl's own `collect` is dispatched (2026-11-24, #2430)

Case: C ([0262](0262-when-rust-and-js-disagree.md)): a crate's iterator
that writes its own `collect` ran std's where generic code collected it,
and printed what Rust's dispatch doesn't.

With #2442 the entry of a std collection's `FromIterator` asks its caller
what it collects by, so `collect` leaves `dispatched_override`'s
exclusion: generic code's `it.collect()` of a type parameter is
`$provided(it, "ownCollect", [BFromIterator], () => ..)`, std's collect in
the thunk, the override given the call's own `B: FromIterator`
dictionary. Whether a call dispatches is one answer,
`recognition::dispatched_call` (`Self` a type parameter and
`dispatched_override`), which the lowering's `provided_dispatches` and the
facts analysis's `collects_run` both ask: a dispatched `collect()` gives
its override's entry that dictionary, so what the dictionary's `fromIter`
collects by is asked of the caller, where std's own collect, lowered in
place, gives none. Without that, itertools' `collect_vec`, `fn
collect_vec(self) -> Vec<Self::Item> { self.collect() }`, was refused its
items' alignment, which the crate corpus caught.

No program's JS but the new case's moved: the corpus, the crate corpus
(itertools' rows too) and React's port are as they were, as none of them
writes its own `collect`. Held by `iterator_own_collect_through_generic_code.rs`
(a crate's own `collect` through generic code into a `Vec` and a
`BTreeSet`, std's through a `&mut` of it and a `map` of it) and the
mutations `entry-collects-of-a-dispatched-collect-unasked` and
`provided-on-a-lent-value`, which moved with the rule to
recognition/overrides.rs.

An override's own ask of a fact of the method's own type parameters, an
own `collect`'s `size_of::<B>()`, isn't in the convention, which holds
only the fact slots the method itself has, std's `collect` none of `B`'s.
Its entry can't be given it, so it's refused where it's made, naming the
override and the fact (`provided_entry`), never asked of what the entry
can't name: a refusal of valid Rust, never another program's output,
until generic code's dispatch gives an override those too (#2449, the
lead's decision). Held by
`iterator_own_collect_asking_its_outputs_size_refused.rs` and the mutation
`provided-entry-own-parameters-fact-unrefused`.

## Amended: an override is given what it asks of the method's own parameters (2026-11-24, #2449)

Case: C ([0262](0262-when-rust-and-js-disagree.md)): an own `collect`
that asks `size_of::<B>()` was refused, where Rust runs it.

The calling convention holds, after the method's own fact slots some
override asks, each fact an override in reach asks of a type built of the
method's own type parameters alone, `B` of `collect<B>`
(`recognition::given_by_dispatch`), which only the call knows. Its facts
trail the call's own evidence, before its drops, as `Expr::optional_args`
lays them out, and every entry takes them there: one position rule, of
which the own-slot facts are part, no longer passed in their slots. The
call gives each of what it instantiates, `$provided(it, "ownCollect",
[BFromIteratorU8, BSize], ..)`; and the facts analysis asks a caller each
fact a dispatched call (`dispatched_call`) gives an override of its own
types, so a generic caller whose `B` it is takes `BSize` too. Which
overrides are in reach is one list, `recognition::overrides_in_reach`, of
the convention's and the analysis's. #2430's refusal of it goes: the
convention now holds every such fact of every override in reach.

No program's JS but the case's moved. Held by
`iterator_own_collect_asking_its_outputs_size.rs` (concrete and generic
callers, a `map` of it running std's, and an impl of no parameters'
`max`, whose instance's arguments are none: each override's impl type is
its own, `Override::self_ty`, never read from them, which a first version
did and panicked on), against native, and the mutations
`given-by-dispatch-none`, `dispatched-overrides-unrelayed`,
`convention-own-parameters-dropped` and `override-self-from-its-instance`.

## Amended: a library's generic code given an impl it never saw (2026-11-29, #2414 step 2)

A library is compiled before its consumers, so `dispatched_override` of its
compile sees none of their impls: its generic `it.partition(..)` on its `I`
runs std's default, and a consumer's iterator that writes `partition`, or
`position`, gave std's answer (`([2], [1, 3])` where native's own gives
`([], [])`). Results change (ADR 0262), so Rust's dispatch holds.

**The consumer compiles that function itself (ADR 0914's compiled-here
path), where its body reaches an impl's own provided method.** One owner,
`recognition/overrides.rs` `reaches_an_override(tcx, typing_env, (callee,
args))`, walks the callee's MIR as the call instantiates it: the closures it
makes, the library's and std's functions and impls' methods it calls, each
once. A call of a `dispatchable` method of `Iterator` (none of the steps a
JS iterator carries) on what's a type parameter there reaches an override
where it resolves to an impl's own that isn't std's, or stays generic, the
consumer's own `I` passed on, where an impl not std's writes the method
(`written_not_by_std`). `instances/needed.rs` `gives_more` asks it, only of
a call given a type not std's or a type parameter, so the consumer's copy
is compiled, whose own call then dispatches (`$provided(it,
"ownPartition", ..)`), and so are the private functions it calls.

- **Bounded:** past `OVERRIDE_WALK_BOUND` (4096) bodies the answer is
  `OverrideReach::TooFar`, a compile error naming the function, never an
  answer from part of the walk.
- **No manifest fact:** the walk reads what the library's metadata keeps
  (ADR 0914), with the call's own arguments, as #2518's
  `chooses_an_asking_impl` does. Where the library already dispatched,
  having an override in its own reach, the copy is needless but runs the
  same.
- **Not yet:** a std adapter that forwards a provided method to what it
  holds, `Fuse::find` its inner's, reaches the consumer's override in the
  walk, so the function is compiled here, but the adapter's value carries
  no `ownFind`, so its `$provided` runs std's default: #2653, by the same
  owner.

Proof: crate pair `library_generic_code_given_an_iterator_writing_its_own`
(a library's `partition`, `position` and `find`, through a private and a
public function, through the consumer's own generic code, a `count` taking
the export) against native; mutations `override-reach-never-found`,
`override-reach-stops-at-the-callee`, `override-reach-generic-never-given`,
`override-shortcut-never-compiled-here` and
`override-shortcut-of-std-types-alone`.

## Amended: what std's body forwards is refused until its form carries it (2026-11-29, #2653, a stopgap)

`dispatched_override`'s premise, that std's own impls step as their JS
forms do and give what the default does, is false of three: std's
`Fuse`, `Rev` and `Chain` write their own `find` and `rfind`, which
forward to what they hold (`Fuse::find` its `find`, `Rev::find` its
`rfind`, `Chain`'s each side's). Where that's the crate's iterator's own,
Rust runs it; rust-js's forms carry no `ownFind`, and std's compiled
bodies, built where no impl but std's is in reach, never dispatch, so
`C(0).fuse().find(p)` gave `Some(2)` where native runs `C`'s own and
gives `Some(88)`. And `DoubleEndedIterator`'s `rfind` was never
dispatched: generic code's `it.rfind(p)` of `C` ran std's default. A
neighbour found by the same check: a call of std's provided method whose
default calls another the iterator writes, `C(0).is_sorted()` of a `C`
that writes `is_sorted_by`, ran std's default `is_sorted_by` (`true`
where native gives the own `false`).

ADR 0262: results change, so Rust's behavior; until it's run, a compile
error, but for generic code's `rfind` (below). One owner answers it, `recognition/overrides.rs`
`forwarded_override`, which every call MIR lowers asks
(`refuse_forwarded_override`, in `mir_call_values_dispatched`):

- **Called:** the call resolves to std's body, and `reaches_an_override`
  of it, instantiated, finds an impl's own not std's, `is_sorted`'s
  `is_sorted_by`, or `Fuse<C>::find`'s `C::find`.
- **Made:** what the call makes is std's type whose impl writes its own of
  a `forwardable` method that reaches one, `Fuse<C>`'s `find`, so generic
  code given it, which dispatches, would find no `ownFind` on it. Refused
  where it's made, as a value of it may reach any generic code.
- **Not refused: generic code's `rfind`.** Its call on a type parameter
  where an impl not std's writes `rfind` still runs std's default, a
  wrong answer left open on #2653: refusing it refused either, whose
  `Either` forwards `rfind` to what it holds, and itertools with it, which
  the crate corpus runs. It's lifted by dispatching it, (d) of #2653's
  design, not by a refusal.

`forwardable` is `dispatchable` and `DoubleEndedIterator`'s provided
methods that aren't a JS iterator's own steps, `rfind`; the walk asks it,
so `Rev::find`'s `I::rfind` is seen. Where no impl of the crate's writes
a `forwardable` method (`any_written_by_the_crate`, once a session),
nothing is walked, so no other program's compile pays for it. What a call
is given must hold a type not std's or one left generic
(`may_hold_an_override`, the one rule `shortcuts_an_override` asks too).

**Only the crate's own overrides are refused** (`Writers::TheCrate`; the
library-export walk of #2414 counts any not std's, `Writers::NotStd`).
Counting a library's too refused either's probe, a `rev()` of an
`Either`, whose `rfind` forwards to what it holds, and itertools' generic
`rev()` of its `I::IntoIter`, which may be an `Either`: both run as
native, as a forwarding override gives what the default does. A
library's override with effects of its own, inside one of these adapters,
is left open on #2653 with generic `rfind`.

Adapters that forward neither, `peekable()`, `skip()`, `take()`,
`enumerate()`, `by_ref()` and a `Box`, compile and run as native, and so
does generic code's dispatched `find` (corpus
`find_an_iterator_writes_through_adapters_that_dont_forward_it`).

Still to build, the approved design on #2653: the adapters' forms carry
the inner's own `ownFind`/`ownRfind` as std's bodies forward them,
std's build dispatches where its forwarding bodies call them, and
`DoubleEndedIterator`'s `rfind` joins `$provided`; each refusal here
lifts as its case runs.

Proof: diagnostics rows (a `fuse()` of an own `find`, a `rev()` of an own
`rfind`, `is_sorted()` of an own `is_sorted_by`), the
guide's limitations line, the corpus case above against native in both
builds; mutations `forwarded-override-never`, `forwarded-made-never`,
`forwarded-called-never`,
`forwarded-walk-front-only` and `forwarded-override-unasked`;
`override-shortcut-of-std-types-alone` follows `may_hold_an_override` to
overrides.rs.

## Amended: `DoubleEndedIterator`'s `rfind` is dispatched (2026-12-01, #2653, (d))

The stopgap above left one wrong answer open: generic code's `it.rfind(p)`
on `I: DoubleEndedIterator`, given the crate's iterator whose impl of
`DoubleEndedIterator` writes its own `rfind`, ran std's default,
`$findBack(it, p)`, `Some(2)` where native runs the own and gives
`Some(44)`. A library's generic function compiled by its consumer
(#2414 step 2) did too, as its copy's call didn't dispatch either.

ADR 0262: results change, so Rust's behavior. Part (d) of #2653's design:
`DoubleEndedIterator`'s provided methods join the dispatch, by the one
rule that already named them for the walk. `dispatchable` is now
`Iterator`'s and `DoubleEndedIterator`'s provided methods that aren't a
JS iterator's own steps (`OwnStep`) or `size_hint`, which is what
`forwardable` was; `forwardable` is gone, so what a call dispatches, what
a value carries and what an override walk looks for are one rule.
Of `DoubleEndedIterator`'s provided methods that leaves `rfind`, and
`advance_back_by`, which no stable crate writes.

- **The call:** `$provided(it, "ownRfind", [p], () => $findBack(it, p))`,
  as `find`'s, where an impl not std's writes `rfind`.
- **The value:** `own_provided` asks the impl of `DoubleEndedIterator`
  for `DoubleEndedIterator`'s methods (`own_back_method`), so the crate's
  iterator's `provided` carries `ownRfind` beside `ownFind`, in its
  `$iterator(..)` and in its `Iterator` dictionary, which `$given` passes
  on. A `&mut`, a `Box` or a `peekable()` of it passes none on, as std's
  impls for them write no `rfind`.

Either's `Either`, whose `DoubleEndedIterator` impl writes `rfind`, now
makes generic code's `rfind` dispatch in a program that loads it, which
gives what the default does there: the crate corpus's either and
itertools run as native. std's regeneration doesn't move: std's build
loads no impl that isn't std's.

Left on #2653: the adapters' forms carrying what they forward, (a)–(c)
and (e), which lift the stopgap's refusals of `fuse()`, `rev()` and
`chain()`.

Proof: corpus `rfind_an_iterator_writes_given_to_generic_code`, against
native in both builds, and the pair
`library_generic_code_given_an_iterator_writing_its_own`, which gains a
library's `rfind`, each failing first; mutations
`dispatched-override-front-only`, `own-provided-back-left-out` and
`own-provided-back-asked-of-the-front`, and `forwarded-walk-front-only`
retargeted to `dispatchable`.


## Amended: std's own bodies dispatch what they call on what they hold (2026-12-01, #2653, (a) and (b))

`@rust-js/std` is compiled once, by a build that loads no impl but std's,
so `dispatched_override` there said no call dispatches: every compiled
body that calls a provided method on what it holds ran std's default.
Their premise was that std's own impls give what the default does. They
don't: `Filter::next` is its source's `find`, `SkipWhile::next` too,
`FilterMap::next` its `find_map`, `Filter::next_back` its `rfind`,
`Fuse::find` its source's `find`, `Rev::find` its `rfind`, `Chain::find`
each side's. Generic code's `it.next()` of `Counter(0).filter(p)`, given
std's compiled `Filter`, gave `Some(2)` where native runs the counter's
own `find`, `Some(88)`; nothing refused it.

ADR 0262: results change, so Rust's behavior.

- **(a) std's build dispatches every one it may.** In the build of std's
  bodies (`--std-bodies`, the session's `std_bodies`), whose consumers'
  impls it can't see, `dispatched_override` is `dispatchable` alone: each
  such call is `$provided(.., "ownFind", [..], () => default)` of what it
  holds. `dispatchable` now leaves out a provided method that isn't
  stable, `advance_by`, `advance_back_by`: no impl a stable toolchain
  compiles writes one, so asking for it is dead output (it moved fifteen
  `advance_by` calls and nine `advance_back_by` ones before; none of a
  crate's build moves, as none was dispatched there). std/iter.js moved
  in fifteen calls of fourteen bodies: `find` in `Filter::next` and
  `SkipWhile`'s `next`, `fold` and `try_fold` (its own `next` inlined),
  and in `Rev::rfind`; `rfind` in `Filter::next_back` and `Rev::find`;
  `find_map` in `FilterMap::next`; `for_each`, twice, in `Vec`'s
  `SpecExtend::extend`; and `map` and `fuse` where `Cloned`'s `fold` and
  `rfold`, `Filter::count` and `flatten`/`flat_map` make their adapters
  of what they hold. Restricting it to the three adapters' forwarding
  bodies, as #2653's design first said to where others moved, would have
  left `Filter::next`'s wrong answer above in place: each moved call is
  one Rust dispatches.
- **What's asked, made of nothing where it carries none.** `$provided`
  asked what the dictionary steps, `$given(it, IIterator)`, which makes a
  JS iterator of a crate's value: once a step in `Filter::next` it made a
  held filter's loop 65% slower (968 ms to 1,600 ms over three million
  items, `--std-iterators`). It asks `$owned(it, IIterator)`, `$given`'s
  where the dictionary carries the impl's own (`provided`) or `it` is a
  JS iterator, which carries its own; else `undefined`, which `$provided`
  reads as none, so it runs the default. Generic code's dispatch asks the
  same, one form: `$provided($owned(it, IIterator), "ownRfind", ..)`.
- **The default's cleanups guarded.** The default is an arrow no tidy
  pass sees, so a `catch` in it that drops and rethrows, `Vec::extend`'s
  inlined `for_each`, ran its drop unguarded, where a drop's panic as a
  panic unwinds must abort (#847). `guarded_cleanups`, tidy's last pass,
  moves to the drops' owner (`drops/parts.rs`) and guards the default's
  statements too (`provided_call`).
- **(b) The forwarding bodies are compiled.** `COMPILED_STD` gains
  `Fuse`'s and `FuseImpl`'s `find` and `rfind`, and `Chain`'s `find` and
  `rfind` (`Rev`'s were). A `rfind` of std's compiled `Chain` a crate
  holds, `chained().rfind(p)`, is its compiled body,
  `chainDoubleEndedIterator_rfind(..)`, where it was `$findBack($knowing(..), p)`
  over its back's steps, as a call is where std compiles its impl's own;
  tree shaking leaves the rest out of a bundle that doesn't call them.

Still open on #2653: the concrete calls and the adapter values of
`fuse()`, `rev()` and `chain()` reach these bodies, (c) and (e), which
lift the stopgap's refusals and a library's iterator's wrong answer.

Proof: corpus `next_of_an_adapter_given_to_generic_code_runs_its_sources_own_find`,
failing first; `returned_impl_ends` and `generic_chain_of_into`, whose
snapshots show the compiled `rfind` (`Some(2)`, `Some(0)`), against native in both builds;
`test/std-package.test.ts` holds std/ to what the compiler writes;
mutations `dispatched-override-std-bodies-unseen`,
`dispatchable-unstable-too`, `owned-carries-nothing` and
`owned-of-no-js-iterator`.

## Amended: a `rev()` and a `fuse()` carry what they forward (2026-12-01, #2653, (c) and (e) of `Rev` and `Fuse::find`)

With std's bodies dispatching (above), what was left was reaching them: a
concrete `C(0).rev().find(p)` was JS's own `find` over the adapter's steps,
and generic code given `C(0).rev()` dispatched on a value that carried
nothing. A library's iterator, which the stopgap didn't count, gave
`Some(2)` where native runs its own `rfind`, `Some(44)`, unrefused.

ADR 0262: results change, so Rust's behavior.

- **The value carries what its impl writes, as a crate's iterator's
  does.** One rule, `own<Name>` on the value, which `$provided` reads, for
  every form of the adapter:
  - std's compiled struct (`$stdIterator`, both builds' `Fuse`, the
    meaning build's `Rev` and `Chain`) carries `steps.provided`, each of
    `Iterator`'s and `DoubleEndedIterator`'s provided methods its impl
    writes that `@rust-js/std` compiles, made where std's maker makes it
    (`std_own_provided`): `iterator_fuse`'s `ownFind`, `iterator_rev`'s
    `ownFind` and `ownRfind`, `iterator_chain`'s `ownFind`.
  - The crate's iterator stepped from its back, `rev()`'s `$iterator`,
    carries its own `rfind` as `ownFind` and its `find` as `ownRfind`
    (`reversed_provided`, the one table of what `Rev` forwards as what).
  - `$rev(it)`, of a JS iterator, carries `it.ownRfind` as its `ownFind`
    and `it.ownFind` as its `ownRfind`.
  - `$closing(it, drop)`, the same value closed to drop it, passes on what
    `it` carries: each of these says which it carries, `ownProvided`. The
    metamorphic net's `loud-drop` rewrite found it: generic code's
    `it.rev().find(p)` of an `I` that drops ran std's `find`.
- **The call dispatches on the value.** Where `forwarded_override` says a
  call runs std's body that reaches an impl's own (`Called`), and every form
  of that adapter carries it (`forms_carry`: a `Rev`'s `find` and `rfind`,
  a `Fuse`'s `find`), the call is generic code's dispatch on its value,
  `$provided(rev, "ownFind", [p], () => $lent(rev).find(p))`: output moves
  only where an override is reached.
- **A library's impls count there.** The dispatch counts any impl not
  std's (`Writers::NotStd`), so `dep::C(0).rev().find(p)` runs the
  library's own. A refusal, of what the forms don't carry yet, still
  counts the crate's alone (`Writers::TheCrate`): counting a library's
  refused itertools' `chain()` of its generic `I`, as either's `Either`
  writes `find`. So a library's iterator inside a `chain()`, or its own
  `rfind` inside a `fuse()`, still runs std's default: #2653 stays open
  for those.

Tree shaking: `iterator_fuse`, `iterator_rev` and `iterator_chain` now
name their compiled `find` (and `Rev`'s `rfind`), so a bundle that makes
one carries those bodies, as it carries their `nth`, `last` and `count`
already. The use site couldn't give them instead: a value made by a
library's function its consumer only receives would carry none.

Still refused for the crate's own: a `Fuse`'s `rfind`, whose back a use
site gives (`$knowing`), and the generic code given it by a
`DoubleEndedIterator` dictionary of `Fuse<C>`, which carries no `provided`;
and a `chain()`'s, whose in-place form, `$lazyChain`, carries nothing.

Proof: corpus `find_an_iterator_writes_forwarded_by_rev_and_fuse` and
`rev_of_an_iterator_writing_its_own_find_stepped_from_its_back`, and the
pair `library_iterator_find_forwarded_by_std_adapters`, each against native
in both builds (the pair's rows gave `Some(2)` on main); diagnostics rows
now a `fuse()` of an own `rfind` and a `chain()` of an own `find`; the
crate corpus's either and itertools run as native; mutations
`forms-carry-no-rev`, `rev-carries-no-own-find`, `reversed-provided-none`,
`forwarded-dispatch-the-crates-alone`, `std-struct-carries-no-provided`,
`rev-knowing-carries-nothing` and `closing-passes-no-own-provided`.

## Amended: what the call is given is dropped by the one that runs (2026-12-02, #2669)

The one dispatch above made its default of `mir_call_values_of`, but the
drop of a function or value a std call takes by value (ADR 0470's
`mir_call_values_given`) was made around the dispatched call, after
`$provided` whichever ran. So generic code's `it.find(move |x| ..)` of a
closure owning a `Loud`, where the impl's own `find` ran, dropped it twice:
in the own, which drops what it's given as Rust's does, and in the caller.
Std's compiled bodies did too, `Rev::find` over an own `rfind` and
`Fuse::find`. Case R: the drop count is observable.

Whether the call dispatches is now asked first (`call_dispatches`), and a
dispatched call's default is `mir_call_values_undispatched`, the call with
those drops, so they are the default's alone, where std drops them: after
it returns and as it unwinds. The own drops what it's given itself. The
decision is this ADR's own; only where its drops are made moved.

Proof: corpus `provided_method_dispatched_drops_a_moved_closure_once`
(own `find`, `position` that drops first, `any` that calls it, `fold`,
`for_each`, `reduce`, `all` that panics; nested generic callers; a closure lent by `&mut`; std's
`Rev::find` of a known type and in generic code; `by_ref()`; an own
`count` and `last` of an iterator with a destructor; each beside a range's
default), against native in both builds; `std/iter.js` made again;
mutation `provided-default-drops-nothing`.

## Amended: a `chain()` and a `fuse()`'s back carry what they forward (2026-12-05, #2653)

After the amendment above, a library's iterator inside a `chain()`, and a
library iterator's own `rfind` inside a `fuse()`, still gave std's
default, `Some(2)` where native runs the own `Some(88)` or `Some(44)`, and
the crate's own were refused. Probed against native, plain and
`--std-iterators`, the forms that carried nothing were three: `$lazyChain`,
the plain build's chain in place; a compiled struct's back, which its use
site gives (`$knowing`), not its maker, so the maker's `steps.provided`
had `Iterator`'s alone; and a compiled struct given by its `Iterator`
dictionary, in a generic field's `W<Fuse<C>>` or inside std's compiled
`Rev`, `Fuse` or `Chain`, which `$owned` asked of a dictionary that
carried no `provided`.

ADR 0262: results change, so Rust's behavior.

- **`$lazyChain` forwards to its sides, as std's `Chain` does.** Where a
  side carries `ownFind` (`ownRfind`), the chain carries one that runs
  std's `Chain::find` (`Chain::rfind`): the side ahead's own, or std's
  default over its steps, given `p` by `&mut`; where that finds nothing the
  side is let go, closed, as `and_then_or_clear` clears it; then the other
  side's, given `p`, which it drops. The side behind is kept, as
  `b.as_mut()?.find(p)` keeps it. `p` is dropped once, by whichever takes
  it last, or as the side ahead unwinds. A side's default drops each item it
  passes over, so the chain is given its items' drop, `$lazyChain(a, b,
  dropItem)`, where std's type forwards an override
  (`forwards_an_override`), both where the lowering makes the chain and
  where the MIR call does.
- **A compiled struct's back carries its `DoubleEndedIterator` provided
  methods, given where its back is.** `knowing_held` passes
  `std_own_provided(ty, DoubleEndedIterator)` as `$knowing`'s last
  argument, which `$stdIterator`'s `knowing` installs as its maker's are
  (`carrying`). `std_own_provided` takes the one trait it's asked, and
  std's maker asks `Iterator`'s alone: `iterator_rev` no longer carries
  `ownRfind` from its maker, which its back's use site gives now.
- **A compiled struct's `Iterator` dictionary carries them too.** Of a
  type `is_compiled_std_iterator` says, the dictionary's `provided` is its
  `DoubleEndedIterator`'s `std_own_provided`. `$owned` of a JS iterator
  given as it is puts those beside it, each called of the value; `$given`
  doesn't count `provided` as a step of a JS iterator, so the value is
  still stepped as it is, its own steps kept.
- **Only what can reach an override is carried.** `std_own_provided`
  skips a body that can't reach an impl's own not std's
  (`may_forward_an_override`), so a `Fuse<Range<u32>>` carries nothing and
  runs as before; in `@rust-js/std`'s build, any.
- **Generic code's `find` dispatches where an impl writes its `rfind`.**
  `Rev::find` is its source's `rfind`, so generic code's `find` of a
  `rev()` of an iterator that writes `rfind` alone runs it:
  `dispatched_override` counts the method `reversed_provided` names too.
- **`forms_carry` covers `Chain` and `Fuse`'s `find` and `rfind`**,
  beside `Rev`'s. The forms pass a call on as it's given, `p` and its
  drop, so an own entry that asks a fact of what it's given
  (`provided_fact_convention`), `size_of::<P>()`, is still refused, its
  message saying so; as is `is_sorted()` of one that writes
  `is_sorted_by`. #2653 stays open for those two refusals; no wrong answer
  of its table is left.

Proof: corpus `find_an_iterator_writes_forwarded_by_chain` (concrete,
held, generic, a side that finds nothing let go, closures that drop, items
that drop, a field's and std's adapters around it) and
`rfind_an_iterator_writes_forwarded_by_fuse` (likewise, and generic code's
`find` of a `rev()`), each against native in both builds; the pair
`library_iterator_find_forwarded_by_std_adapters` gains a library's chain
and fuse rows, each against native in both builds; diagnostics rows of a
chain whose own `find` asks a fact, called there and given to generic
code; the metamorphic net's rewrites of the cases agree; `std/iter.js`
made again. Mutations `chain-find-unforwarded`,
`chain-rfind-front-first`, `chain-side-kept`,
`chain-side-default-drops-nothing`, `chain-found-closure-undropped`,
`knowing-provided-untold`, `given-provided-a-step`,
`std-iterator-knowing-carries-nothing`, `owned-dictionary-provided-unset`,
`knowing-held-provided-ungiven`, `std-struct-dictionary-unprovided`,
`std-own-provided-unreached`, `forms-carry-no-chain`,
`dispatched-override-unreversed`, `forwards-an-override-never`,
`forwarded-entries-taken-plain` and `chain-forwarding-undropped`, each
caught; ten retargeted.

## Amended: `is_sorted()` is the call std's default makes (2026-12-06, #2653)

`is_sorted()` of an iterator whose impl writes `is_sorted_by` was refused
where it was called of it, and generic code's gave std's default: `true`
of a `C` whose own `is_sorted_by` prints and gives its own answer, both
builds. Std's `Iterator::is_sorted` is `self.is_sorted_by(|a, b| a <=
b)`, so Rust runs the impl's own.

ADR 0262: results change, so Rust's behavior.

- **The call is the one std's default makes.** `default_calls_own`
  (recognition/overrides.rs) reads it from std's body: the call
  `is_sorted`'s default makes of another method of `Self`'s trait, in the
  caller's terms, its closure std's own. MIR's `default_call_of_own`
  (mir/dispatch/provided.rs) gives it its items' `<=` (`in_order`, what
  `$isSortedBy` was given already) and lowers that call in the place of
  `is_sorted()` (`mir_call_values_given`), so whether it dispatches is
  asked of it: called of the impl's type it's its function,
  `countedIterator_isSortedBy(c, (a, b) => a <= b)`; in generic code
  `$provided(it, "ownIsSortedBy", [le], () => $isSortedBy(it, le))`; of
  std's types, a `&mut I` or a `Box<dyn Iterator>`, std's default, as
  std's impls of those pass none on. What the own asks of what it's given
  is std's closure's: of no size, nothing to drop, named
  `<C as Iterator>::is_sorted::{{closure}}` where its type is known, and
  refused in generic code, which can't name it (#2442). Where no impl not
  std's writes `is_sorted_by`, the call is std's default as before, its
  JS unchanged.
- **`is_sorted_by_key` is untouched.** Std's is `self.map(f).is_sorted()`,
  a `Map`'s, whose `is_sorted_by` is std's default: it runs none of the
  iterator's own, as rust-js's runs none.
- **Still refused:** a call of std's default that reaches an impl's own
  another way, `is_sorted_by()` of one that writes `all`, which std's
  `is_sorted_by` calls. Its diagnostics row replaces `is_sorted()`'s.
- **An own `find` or `rfind` that asks a fact of what it's given, inside
  std's `chain()`, `fuse()` or `rev()`, is still refused**, a design
  question: std's adapters give what they hold another type than they're
  given, `Chain::find` its front side `&mut P` (natively `size_of` 8 where
  `P`'s is 12, `type_name` `&mut ..`, and `&mut &mut P` of a chain of
  chains), and their JS, compiled once into `@rust-js/std`, passes on `p`
  and its drop alone. Running it would need the facts a consumer's
  overrides ask to travel through std's compiled bodies, and of each type
  they make of `P`.

Proof: corpus `is_sorted_runs_the_is_sorted_by_an_iterator_writes`
(called of it, by generic code, by `&mut`, `by_ref()` and a box, numbers
and strings, `is_sorted_by_key`, one that writes none, the own asking the
size of what it's given) and the pair
`library_iterator_is_sorted_runs_its_is_sorted_by` (a library's iterator
called of it and by generic code, and the library's generic code given the
consumer's), each against native in both builds, refused or `true` where
native prints the own's before; the diagnostics row of `is_sorted()`
becomes `is_sorted_by()` of an own `all`. Mutations
`default-calls-own-never`, `default-calls-own-in-its-own-terms`,
`default-call-of-own-of-another-method` and `default-call-undispatched`,
each caught; `forwarded-called-never` retargeted to the new row.

## Amended: `is_sorted_by`'s `all` is the call std's body makes (2026-12-06, #2738)

Generic code's `is_sorted_by()` and `is_sorted()` of an iterator whose
impl writes `all` gave std's default, `true` where native prints the
own's line and gives its `false`, in both builds; a library's generic
code given one, and a consumer's call of a library's iterator that
writes one, likewise; called of the crate's iterator it was refused.
Std's `Iterator::is_sorted_by` takes its first item by `next`, then is
`self.all(check(&mut last, compare))`, so Rust runs the impl's own.

ADR 0262: results change, so Rust's behavior.

- **The call is read from std's body**, as `is_sorted`'s is:
  `default_calls_own` reads the call std's default makes of another
  *provided* method of `Self`'s trait, so `next`, a required one, which
  every form steps as the iterator's own already, is passed over.
  `runs_an_own` (recognition/overrides.rs) says whether that call runs
  an impl's own not std's: resolved to one, or generic code's dispatched
  (`dispatched_call`); not of a `&mut I` or a `Box<dyn Iterator>`, whose
  impls write no `all`.
- **`$isSortedBy` is given that call.** Where it runs an own
  (`sorted_by_own_all`, mir/dispatch/provided.rs), MIR's call lowers it
  of `self`'s place as a function of `check` (`sorted_rest`), and
  `$isSortedBy` gives it `check`, std's closure, past its first item, in
  place of its own loop, std's default `all`:
  `(check) => countedIterator_all(iter, check)`, or in generic code
  `(check) => $provided($referent(it), "ownAll", [check], () =>
  $lent(it).every(check))`. The place is made once, a cell of an enum
  JS holds as no object (`own_steps_place`), and the steps step it too,
  so the own `all` sees what `next` took. What the own asks of what it's
  given is `check`'s, of its size, `&mut last` and the comparison's,
  given as any call's facts are. The call goes through the forwarded
  check no more, as it's made as Rust's. Where no impl writes `all`, the
  JS is as before.
- **`check` carries the comparison's drop.** Std's `all` drops `check`,
  holding `compare`, before `is_sorted_by` drops `last`: `$isSortedBy`
  gives the own `check` carrying what drops with `f` (`$dropping`), run
  where the own drops it, as it returns, passes it on or unwinds, never
  again at its end. And where the items drop and the iterator's type
  doesn't, what `f` holds is now the fold's to drop
  (`keeps_a_dropping_key`), as `last` outlives it: it was dropped after
  `last`, a wrong order of std's default too, found beside it.
- **Still refused:** std's default that reaches an own another way,
  `max_by()` of one that writes `reduce`, whose diagnostics row replaces
  `is_sorted_by()`'s; its generic code's gives std's default, filed apart.

Proof: corpus `is_sorted_by_runs_the_all_an_iterator_writes`, run natively
on wasm32 (called of it, by generic code, by `&mut`, `by_ref()` and a
box, a `map()` of it and a range, numbers, strings, items with a
destructor, an own `all` asking the size of what it's given, one that
passes `check` on, an enum held in a cell, one that writes
`is_sorted_by` too, and one that writes no `all` whose comparison drops)
and `is_sorted_by_of_an_iterator_whose_own_all_unwinds` (the own `all`
and the comparison panicking), each against native in both builds,
refused before; the pairs `library_generic_is_sorted_by_runs_a_consumers_own_all`
(a library's generic code compiled where no `all` was written, given the
consumer's) and `library_iterator_is_sorted_by_runs_its_own_all` (a
library's iterator called of it and by generic code, the library's
generic code given either), each against native in both builds, `true`
where native runs the own before. Mutations
`default-calls-own-of-a-required-method`, `runs-an-own-never-of-its-type`,
`runs-an-own-never-dispatched`, `sorted-by-own-all-of-another-method`,
`sorted-by-own-all-forwarded`, `sorted-rest-lent-its-value-not-its-place`,
`sorted-rest-steps-another-place`, `is-sorted-by-all-ungiven`,
`is-sorted-by-keeps-no-dropping-item`, `is-sorted-by-check-drops-nothing`,
`is-sorted-by-ends-after-check` and `is-sorted-by-own-all-unrun`, each
caught; `forwarded-called-never` retargeted to `max_by`'s row, and ten of
`$isSortedBy`'s and its lowering's moved with its code, each caught.

## Amended: `max()`, `min()`, `max_by()` and `min_by()` are the `reduce` std's default makes (2026-12-11, #2742)

Generic code's `max()`, `min()`, `max_by()` and `min_by()` of an
iterator whose impl writes `reduce` gave std's default, `Some(3)` where
native prints the own's line and gives its `None`, in both builds;
called of the crate's iterator, `C(0).max_by(..)` was refused (the
forwarded check above). Std's `Iterator::max` is `self.reduce(Ord::max)`
and `max_by(compare)` is `self.reduce(fold(compare))`, a closure of
`cmp::max_by(x, y, &mut compare)`, `min` and `min_by` alike, so Rust
runs the impl's own.

ADR 0262: results change, so Rust's behavior.

- **The call is read from std's body**, as `is_sorted`'s is
  (`default_calls_own`), and made in its place where it runs an impl's
  own (`runs_an_own`), called of the iterator or dispatched: generic
  code's is `$provided(it, "ownReduce", [arg], () =>
  $reduce(Iterator.from(it), arg))`, a call of it `cIterator_reduce(c,
  arg)`. Where no impl writes `reduce`, the JS is as before, `$max`,
  `$maxBy`, which step an own `fold` already.
- **What the default gives `reduce` is std's.** `max()`'s `Ord::max` is
  that function as a value, its own where the type writes one
  (`fn_value_in_generic_forms`), `(n, other) => Math.max(n, other)` of
  numbers; `max_by(compare)`'s fold is `$maxByFold(compare)`, the later
  of two equal items kept for `max`, the earlier for `min`, the one passed
  over dropped, both dropped where `compare` panics, as std's
  `cmp::max_by` does, `compare` held once, before `self` is stepped.
- **The fold carries `compare`'s drop.** Std's closure holds `compare`,
  and the own `reduce` drops what it's given, so of a `compare` that
  drops, `$maxByFold` is given its drop and carries it (`$dropping`, ADR
  0484), which the own's `$dispose` runs as it returns.
- **Still refused:** std's default that reaches an own another way,
  `ne()` of one that writes `eq`, whose diagnostics row replaces
  `max_by()`'s. Generic code's `ne()` and `lt()` of one that writes `eq`
  or `partial_cmp` are refused as #2421's drop of what isn't the own's
  type parameter, no wrong answer.

Proof: corpus `max_and_min_of_generic_code_reduce_by_an_iterators_own`
(generic code's and a call's `max`, `min`, `max_by` and `min_by` of an
own `reduce` that ignores what it's given and of one that folds with it
from its back, items with a destructor and equal keys, comparators that
drop, moved and borrowed, and std's iterators given the same generic
code), against native in both builds, `Some(3)` and refused before; the
121 corpus cases naming an extreme, `reduce` or `is_sorted`, in both
builds. Mutations `default-call-of-own-max-unread`,
`default-call-of-own-max-by-as-min-by`,
`default-call-of-own-not-asked-runs-an-own` (its snapshots compared),
`extreme-fold-compare-undropped` and `extreme-fold-passed-over-kept`,
each caught; `default-call-of-own-of-another-method` and
`forwarded-called-never` retargeted, the latter to `ne()`'s row, caught.

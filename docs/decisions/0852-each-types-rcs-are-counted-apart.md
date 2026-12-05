# 0852. Each type's `Rc`s are counted apart

Status: Accepted. Amends [0844](0844-a-library-that-reads-no-count-counts-no-rc.md),
whose library counted every `Rc` or none, and whose contract said which,
`counts_rcs`; [0523](0523-libraries-share-one-counted-rc.md), whose crate
a counting library handed an `Rc` counted every one; and
[0494](0494-a-generic-rc-is-counted-where-it-may-drop.md), whose generic
`Rc` of a type parameter's value that may drop counted every `Rc`, and
was found through what a body read behind a reference too. Amended: a
library counts another library's type's `Rc`s as that library does, below.

Case ([0262](0262-when-rust-and-js-disagree.md)): A for an `Rc` of a type
nothing counts, which can't tell it's the value itself; C for one whose
count is read or whose last owner runs a destructor, counted as Rust
counts it; D, refused, where a crate would count an `Rc` a library hands
it as the value itself.

## Context

The maintainer decided this one: make whether an `Rc` is counted a
decision per type, so that one generic function doesn't change how every
other `Rc` is represented.

React's port added `use_context`, as upstream writes it, of any `T`:

```rust
pub fn use_context<T>(context: &ReactContext<T>) -> T { /* .. */ }
```

The function only reads its context. But ADR 0844 counted every `Rc` in a
library once any one was counted. A body "held" an `Rc` of a type
parameter's value that may have a destructor, which made every `Rc`
counted. That `Rc` was found through `&ReactContext<T>`'s fields, behind
the reference. `ReactConsumerType<T>`'s `Rc` counted too, because its
`T` was taken to be owned, although only a `Weak` holds it. So
`react-isomorphic`'s `createContext` became the counted box again:
`{ value, strong, weak }`, `$downgrade`, and a `try` for every
statement. React's tests broke. The port had written `T: Copy`, which
upstream's `useContext` doesn't have, to dodge it.

Two faults combined. A crate counted every `Rc` or none, so one counted
type made every type counted. And what a body was taken to own included
what it only reads through a reference, and what a `Weak` points at.

## Decision

**Whether an `Rc` is counted is decided by what it points at. An `Rc`
is counted where it's of a type whose count the crate reads, or whose
last owner runs a destructor, or a type that may be one of those. Generic
code's `Rc<Slot<T>>` stands for every `Rc<Slot<_>>`, and an `Rc<T>` for
every `Rc`. A library's contract lists the types it counts, and a crate
it hands an `Rc` counts it exactly where the library does.**

```rust
pub fn use_context<T>(context: &ReactContext<T>) -> bool {
    let consumer = context.consumer.take();
    let found = consumer.is_some();
    context.consumer.set(consumer);
    found
}

pub fn share<T>(value: T) -> (Rc<Slot<T>>, Rc<Slot<T>>) {
    let slot = Rc::new(Slot { value });
    (Rc::clone(&slot), slot)
}
```

```js
export function createContext(defaultValue, TCopy) {
  const context = {
    value: TCopy.copy(defaultValue),
    // These are circular
    provider: null,
    consumer: null,
  };
  context.provider = context;
  context.consumer = {
    context,
  };
  return context;
}

export function share(value, dropT) {
  const slot = { value: { value }, strong: 1, weak: 0 };
  // ..
}
```

- **One owner**, `counted_rcs` (`analysis/rc_counts.rs`). It answers
  `Counted::counts(pointee)` for lowering, drops and declarations, as
  before. It starts from what reads a count, what a body owns, and what
  a library hands the crate counted. Then it runs to a fixed point: a
  pointee whose drop runs a destructor is counted, and so is every type
  the crate has that `may_be` one already counted.
- **What may be one type** (`may_be`, of each type's `head`): either
  type is a type parameter or a projection, or both have one constructor
  and each of their arguments may be the other's. This says "may" more
  often than rustc's unification does, never less. So a generic body's
  `Rc<Slot<T>>`, which is one JS function for every `T`, gets the same
  answer as each `Rc<Slot<X>>` it's given. A counted `Rc<Cell<f64>>`
  leaves an `Rc<Cell<u32>>` the value itself. `all` remains for a
  counted `Rc` of a bare type parameter's value, which may be any type.
- **What a body owns** (`owned_dropping`): a generic `Rc` is counted
  where a body owns one of a type parameter's value that may have a
  destructor, not a `T: Copy`. A body doesn't own what's behind a
  reference or a raw pointer, nor a place it reads through a deref,
  `*context` and its fields, nor what a function's type names,
  `Vec::<Rc<Item<T>>>::len`'s arguments' types, of which it holds no value. It doesn't own what a `Weak` points at,
  since a `Weak`'s drop drops nothing of it. Fields of the crates'
  types a body owns are owned, as `Holder<T>`'s `Rc<T>` is.
- **The contract lists the types counted**, `counted_rcs`. Each is a
  shape: its constructor's key, rustc's `DefPathHash` for an item and a
  name for a primitive, and the shapes of its arguments. A shape with no
  `of` is any type. A library that counts none lists nothing. A consumer
  asks of each `Rc` or `Weak` in a library item's declared signature or
  fields, instantiated as it uses the item, whether one of the library's
  shapes may be it. If so, it counts that type as the library does. If
  not, and it would count the type itself, it's refused: "this crate
  counts an `Rc<dep::Context<i32>>`, .., but `dep`, a rust-js library
  that counts none of them, hands it one, which both share as the value
  itself". An `Rc` reached only through a type parameter the consumer
  gives isn't the library's. The library reads it only through the
  consumer's dictionaries.
- **No library counts every `Rc` because it counts one.** ADR 0844's
  all-or-none rule was there so that consumers agree with the library.
  The listed types give the same agreement, one type at a time.

## Why

- **It's what the maintainer decided**, and it's upstream's JS: React's
  `createContext` stays the plain context beside any generic `Rc` its
  crate counts, and `use_context<T>` needs no `T: Copy`.
- **Correct within a crate**: a generic body's `Rc` and every type it may
  be given get one answer, because `may_be` covers every instantiation.
  A counted type stays counted wherever its count or its last drop can
  be seen.
- **Correct across crates**: a library and its consumer read each `Rc`
  they share the same way. Either both count it, or the consumer is
  refused.

## Alternatives

- **Only the precision, keeping ADR 0844's all or none**: `use_context`
  alone would count nothing again. But the first generic `Rc` a library
  owns of what may drop, such as `share<T>`'s, would turn every context
  back into the box. Rejected, as the maintainer asked.
- **Classes by outermost constructor, every `Rc<RefCell<_>>` as one**:
  simpler and sound, but a program counting one `Rc<RefCell<Logger>>`
  would count all its cells. Rejected: `may_be` compares arguments too.
- **A library counts every type it hands out once it counts any**: this
  would keep a consumer's `strong_count` of a library's `Rc<String>`
  working. But `share<T>` would count React's context again. Rejected. A
  consumer reads the count in the library instead, which then counts it.

## Consequences

- `three crates: rc_shared` read `Rc::strong_count` of `dep::tag`'s
  `Rc<String>`, though `dep` reads no count of one. Under ADR 0844 `dep`
  counted every `Rc` because it counted `Noisy`'s. Now `dep` counts only
  `Noisy`, and such a consumer is refused. The case now prints the tag
  without reading its count, and `test/crates.test.ts` checks the
  refusal. This is a program that compiled before and is now refused.
- A program's per-type counting is unchanged where it has no generic
  `Rc`. Where it has one, only the types that generic code may be given
  are counted, not every type.
- The library contract's `counts_rcs` is now `counted_rcs`. Its version
  is unchanged: a dependency's manifest must come from this compiler
  build (its compiler identity), and `@rust-js/std` counts none, as its
  field's absence says.

## What holds it

- `test/crates/pairs/rc_per_type`: React's context, `use_context<T>` of
  any `T`, a counted `share<T>` of a consumer's `Loud`, and a shelf of
  `Rc<Item<T>>`s read through a reference, run against native Rust.
  `test/crates.test.ts`, "a library counts each type's Rcs apart, and its
  consumer as it does", checks their JS, the contract's one shape, and
  the two refusals, of the context's count and of `rc_shared`'s
  `Rc<String>`'s.
- `test/corpus/rc_counted_per_type.rs`: a counted `Rc<Cell<f64>>` beside
  an uncounted `Rc<Cell<u32>>`, a generic `Rc<Slot<T>>` counted with
  the ones whose counts are read, and a generic `Rc<Pair<T, u8>>` that
  may be a counted `Rc<Pair<bool, u8>>`, counted, and with it the
  `Rc<Pair<f64, u8>>` it's given, run against native Rust.
- `test/manifest.test.ts`: the host validates `counted_rcs`' shapes.
- Mutations in `scripts/mutations/lower/analysis/rc_counts.ts`
  (`library-counts-every-rc`, `borrowed-place-owned`, `fn-item-owned`,
  `weak-owns-pointee`, `may-be-ignores-arguments`, and the earlier ones,
  rewritten), `scripts/mutations/lower/library.ts` (`library-shape-any`,
  `library-rc-unreached`, `uncounted-library-rcs-unseen`),
  `scripts/mutations/lower/analysis.ts` (`consumer-rcs-uncounted`) and
  `scripts/mutations/library.ts` (`contract-counts-unread`).

## Amendment: a library counts another library's type's `Rc`s as that library does

Case ([0262](0262-when-rust-and-js-disagree.md)): none where it compiles,
each `Rc` counted where Rust's count or drop can be seen; D, refused, for a
crate that would give such an `Rc` a value whose drop runs.

React DOM's bindings depend on the reconciler, which `rust-js build` then
compiles as a library (ADR 0360), and it was refused: "this crate counts an
`Rc<react_isomorphic::react_context::ReactContext<..>>` .. but
`react_isomorphic`, a rust-js library that counts none of them, hands it
one". Built as the app it compiled. Its `read_context_for_consumer<T:
Clone>` keeps an `Rc::clone(context)` of an `Rc<ReactContext<T>>`, and a
library's type parameters are taken to be given a drop by its unseen
consumers, so a generic `Rc` a body owns of one that may have a destructor
was counted, `ReactContext<T>` and with it every context. `react`, whose
`create_context` takes a `T: Copy`, counts none.

**A library's generic `Rc` of another library's type is counted as that
library counts it: it's counted for the consumers it can't see only where
that library counts one that may be it** (`Foreign::counts_no_rc_of_its_type`).
Where that library counts none, a consumer that would count one, of a type
parameter given a value whose drop runs, is refused by the rule above: the
`Rc` it holds is one the libraries hand it as the value itself. Its own
calls are still seen: a library, as a program, gives a type parameter a
drop where its crate's calls give one (`drop_params`, ADR 0914), so a
library whose own call reads another's context of a `Loud` counts it, and
is refused. Of its own types, and std's, a library still counts the `Rc`s
of any type parameter its consumers may give, as before: their `Rc`s share
its counts, which its contract lists.

So the reconciler, a library, reads `react`'s context as the app did:

```js
function readContextForConsumer(consumer, context) {
  const value = isPrimaryRenderer ? context._currentValue : context._currentValue2;
```

### Why

- **One owner of a type's counts across crates**: the library whose type it
  is decides, in its contract, for each of its consumers, which is what this
  decision's "a crate it hands an `Rc` counts it exactly where the library
  does" says. A second library guessing for consumers it can't see could
  only disagree with it.
- **Still correct**: whichever crate gives the type parameter a value whose
  drop runs holds the `Rc` of it, or calls a library function whose
  signature does, and is refused; the library's own calls are found as a
  program's.

### Alternatives

- **The library compiled as the app**: two answers for one crate's JS, by
  which package `rust-js build` was given.
- **`react` counting every context**: `{ value, strong, weak }` contexts,
  which upstream's JS isn't, for consumers that give none a destructor.

### What holds it

- `test/crates/triples/rc_context_read_generically`, run against native
  Rust; `test/crates.test.ts`, "a library counts another library's Rcs as
  that library does, refusing what would count one": the library's
  `readContext` is `const value = context.currentValue;`, its contract
  counts none, and a consumer, and the library's own call, giving the
  context a `Loud` are refused.
- Mutations `library-type-rcs-counted-for-unseen-consumers`
  (`lower/library.rs`) and `library-rcs-of-own-calls-unsettled`
  (`lower/analysis.rs`).

## Amendment: an `Rc` made of a counted one is counted (#458)

A P1 found writing rd515's corpus case. As a library, a closure pushed as
`Rc::new(move |v| ..)` into a `Vec<Rc<dyn Fn(&str) -> String>>` inside an
`FnMut` was counted, `{ value, strong: 1, weak: 0 }`: its closure's `Rc`
holds what a library may drop. The `Rc<dyn Fn>` it's made, by an unsizing
coercion, wasn't, so its caller called the object, `callback("x")`:
`TypeError: callback is not a function`. The two were one allocation
whose representations two answers gave: the counting spread from an
`Rc` made another's to what it's made of (`Rc<RefCell<dyn Listener>>`
counted makes `Rc<RefCell<Logger>>` counted), not the other way.

Case ([0262](0262-when-rust-and-js-disagree.md)): results change (a
crash), so preserve: one allocation, one representation.

**An `Rc` made of a counted one, by an unsizing coercion, is counted too**
(`rc_counts::counted_rcs`, `made_others` both ways): `Rc<{closure}>`
counted makes the `Rc<dyn Fn>` it's made counted, so every call through
it reads its `value`. Each pair of the coercion shares one answer of
`Counted::counts`, the one owner.

Held by `test/corpus/rc_fn_made_of_a_counted_rc.rs`, `library-differs`,
in the program build (nothing counted) and the library build (both
counted), against native Rust. Mutation `rc-made-of-counted-uncounted`
(`analysis/rc_counts.rs`).

## Amendment: an impl's header names an `Rc` too (#949, 2026-11-08)

Case ([0262](0262-when-rust-and-js-disagree.md)): R. A `TypeError` where
native Rust ran.

What the crate's `Rc`s point at was read from its bodies and its types'
fields. An impl whose header alone names one, `unsafe impl<T: ?Sized>
StableDeref for Rc<T> {}`, has no body, but its dictionary holds `Rc<T>`'s
`Deref` and drop, each asking `counts(T)`. Where the crate counted another
`Rc`, an `Rc<dyn Fn>` whose `ptr_eq` it asks (ADR 0959), `T` may be it, so
the dictionary read `x.value`; `T` itself wasn't among the pointees, so
nothing made every `Rc` counted, and `total(Rc::new(vec![5, 6]))` gave the
plain array. Its `.value` was `undefined`, and `.iter().sum()` threw. Each
case ran alone; the neighbour shuffle (#853) found the two side by side.

**Each impl's self type is read as a field's is**: the `Rc`s its header
names are pointees, so `Rc<T>` of a `T` that may be a counted type is
counted, and with it every `Rc`, `counted.all`, as an `Rc<T>` a body holds
already was. No corpus snapshot changed. Corpus case
`rc_of_an_impls_parameter_counted_as_any.rs`; the pair is off
`test/neighbours-known.txt`. Mutation `impl-rc-pointees-unread`
(`lower/analysis/rc_counts.ts`).

## Amendment: a type parameter's `Rc`, of what its callers give (#1001, #1003)

An `Rc` of a type parameter's value counted made every `Rc` counted
(`Counted.all`), since the parameter may be any type. Beside a neighbour's
`fn count<T>(rc: &Rc<T>) -> usize { Rc::strong_count(rc) }`, a class's
constructor giving `Rc<Self>` was refused (#1001). Now, where each function
that holds an `Rc` of a bare type parameter is seen given its types
(`given_types`, through a caller's own parameter passed on), the `Rc`s of
those types are counted, and the parameter stands for no other.
`instances::calls_of` names each call of a function and each use of it as a
value. Unresolved, so the parameter is still any type and every `Rc` is
counted:
- a trait's or an impl's method, called through a dictionary;
- a `pub` function, which JS or a library's consumers call;
- an `Rc<T>` a field or an impl holds;
- a caller that gives what holds a type parameter, but isn't one.
A `dyn Fn` may now be another only where it takes what the other does
(`head`), so a neighbour's `ptr_eq` of an `Rc<dyn Fn(u32) -> u32>` no
longer counts an `Rc<dyn Fn()>`, which made a closure holding one drop
(#1003). Corpus cases `rc_counted_by_a_generic_beside_a_class`,
`rc_counted_by_a_trait_method` and `rc_dyn_fn_counted_by_its_signature`;
mutations `rc-param-resolution-unasked`, `rc-param-impl-method-resolved`
and `rc-dyn-fn-any-other`. The `pub` and field cases guard callers outside
the crate, which no one-crate case shows: they have no mutation.

## Amendment: a `dyn Fn` is another only where it gives what it gives too (#1056)

A `dyn Fn` may be another only where it takes what the other takes
(#1003), but `head` compared its arguments alone, so an `Rc<dyn Fn()>`
was one an `Rc<dyn Fn() -> u32>` may be. A consumer that compiles a
library's `reads`, whose `Rc<dyn Fn() -> u32>`s of a cloned closure it
compares and so counts (#1052), was refused by this ADR's rule when
another library function, `listener`, handed it an uncounted `Rc<dyn
Fn()>`: one type to `may_be`, counted here and not there. No coercion
makes a `dyn Fn` of one result another of another result, so the two are
never one type. **A `dyn Fn`'s head is what it takes and what it gives,
its `Output`.** The library's contract names its heads so too (library ABI
23). Case ([0262](0262-when-rust-and-js-disagree.md)): C, nothing
counted is left uncounted; it lifts a refusal.

Held by the pair `library_fn_dyns_of_two_results`, against native Rust,
and the mutation `rc-dyn-fn-output-uncompared` (`analysis/rc_counts.ts`);
`rc-dyn-fn-any-other` now drops the output too.

## Amendment: generic code's `Rc`, of each type its callers give (#1009)

The amendment for #1001 narrowed a bare `Rc<T>` alone, and only where every
function holding one was resolved; an `Rc<Slot<T>>` still counted every
`Rc<Slot<_>>`, and a trait method's `Rc<T>`, called through a dictionary,
every `Rc`, so one case's generic code made a neighbour's `Rc` counted, and
an untagged enum's `Rc` variant beside it refused (#1036, found by the
neighbour shuffle). Counted-ness is now a fact of each instance:

- **Each pointee that holds a type parameter has its origins**: the
  functions it's in, a body's, a parameter's or a count read's, or `None`
  of a field's or an impl's header, which any type may be given.
- **Its instances are each type its callers give put in its parameters'
  places**, `Slot<T>` each `Slot<u32>` its namings give, through generic
  callers in turn (`given_types`, `instances_of`): of a trait's method, or
  an impl's of one, its own parameters each naming gives, the trait's
  method's or the impl's, `count_of::<Item>` though `Self` is a
  dictionary's. It may be any type, a wildcard as before, where an origin
  is a field's or an impl's, where a function is `pub`, JS's or a
  consumer's to call, or its trait is, std's among them, where its `Self`
  or an impl's own parameter is the dictionary's, where a caller gives
  what's resolved no further, or past 64 instances.
- **One fixed point, one representation**: a counted generic pointee
  whose instances are seen counts each of them and no other type, and is
  counted where one of them is; one that may be any type counts every type
  it may be, as before. `Counted::counts` answers exactly of a resolved
  one (`resolved`), and a library's manifest names its instances, never the
  resolved generic, which a consumer would take for any type.

`rc_counted_by_callers_instances.rs` holds it: generic code's counted
`Rc<Slot<T>>` and a trait method's `Rc<T>` beside an untagged enum of an
`Rc<Slot<String>>` and an `Rc<Label>`, refused before, now told apart, run
against native Rust. No snapshot of the corpus changed. An impl's header's
`Rc<T>` keeps its wildcard, `unsafe impl<T> StableDeref for Rc<T>`, whose
instances are the dictionaries made where it's used, not callers: #1060's
refusal is that one's, still listed. Where callers can't all be seen, a
`pub` trait's methods, the wildcard's rules are held by
`rc_counted_where_callers_unseen.rs`, `rc_dropped_where_callers_unseen.rs`
and `rc_dropped_in_a_closure_where_callers_unseen.rs`, each refused or
wrong without its rule, whose cases the resolved instances had come to
cover elsewhere. Mutations put back each wildcard:
`rc-param-resolution-unasked`, `rc-param-impl-method-resolved` and
`rc-public-callers-seen`. An impl's own parameter is the dictionary's by
construction, and stays a wildcard: `rc_counted_by_an_impls_parameter.rs`
runs it through generic code, but no program of one crate tells it from a
method's own, as each dictionary its namings resolve names the impl's
method with its parameter's type too, so no mutation holds that line.

## Amended (2026-11-10, #1227): a pointee whose instances are seen and none counted is uncounted

Case ([0262](0262-when-rust-and-js-disagree.md)): results changed, now
Rust's. `counts` asks whether an `Rc` of a type is counted: one in
`types`, or one that may be one of them. Of a pointee that holds a type
parameter whose callers are all seen (#1009), only its instances are what
it may be; but `resolved` kept only those counted, so one whose instances
none is counted was asked as any type it may be. Generic code's `Rc<F>`,
`Rc::new(f)` of an `F` its callers give a fn item and a closure, made an
`Rc<dyn Fn>`, beside an `Rc<u8>` a generic `strong_count` counts, was
counted, as `F` might have been `u8`, and the `Rc<dyn Fn>` its callers call
wasn't: `a is not a function`. `seen` keeps every such pointee, counted or
not, and `counts` asks one of them for itself alone. Found by #1204's
context rewrite `fact-rc-counts` of `dyn_fn_addresses_of_rcs.rs`. Held by
`rc_of_functions_uncounted_beside_a_counted_one.rs` and the mutation
`seen-uncounted-may-be-any`.

## Amendment: a program's `pub` generics are called by what it sees (2026-11-12, #1112)

Case ([0262](0262-when-rust-and-js-disagree.md)): none, Rust's behavior
kept; a refusal beside a neighbour lifted. A `pub` function's callers, and
a `pub` trait's method's, were taken as unseen (`Fact::Shared`'s
`seen_whole`), so its `Rc<T>` could be any `Rc` and counted every one in
the crate: `rc_dropped_where_callers_unseen.rs`'s `Keep::keep` made a
neighbour's class constructor's `Rc<Self>` (#1228) an `Rc::new` of a type
parameter a counted class may be, refused, and `untagged_ref_cells.rs` and
`dyn_fn_addresses_of_rcs.rs` went wrong beside their neighbours the same
way (#1060's and #1343's rows).

Whether an `Rc` is counted is now its own fact, `Fact::Counted { library
}`. Nothing compiles its own copy for it either, but what JS gives a
program's generic drops nothing and reads no count (ADRs 0289, 0914), so
only a consumer's call, of a library's, can give what's counted. A
program's callers are its own calls: a `pub` function's, and a trait's
method std or a library calls by its dictionary, `Debug::fmt` of `{:?}` or
`Hash::hash` of a `HashSet`'s, given a type the program names where it
makes that dictionary. A library keeps the wildcard. A stored place and a
clone apart keep `Fact::Shared`: what JS gives them may be an object that
counts.

Tests: the neighbours net's three rows run as Rust does, off
test/neighbours-known.txt, and are its regressions (seed 47's group 1,
12459000's, 12460800's group 99), #1112's block gone;
`rc_counted_where_callers_unseen.rs`'s program build counts its `Other`'s
`Rc` no more, its snapshot blessed and its comment saying which build
counts what; `rc_in_an_impl_std_calls.rs`, generic impls of `Debug` and
`Hash` std calls through an `Option`, a `Vec` and a `HashSet`, whose
`Rc<T>`s stay counted, against native Rust. Mutations
`program-pub-rc-callers-unseen` and `library-pub-rc-callers-seen`, caught.

## Amendment: a library's `pub` function counts what its own calls give (2026-11-12, #1234)

Case ([0262](0262-when-rust-and-js-disagree.md)): none, Rust's behavior
kept. A library's `pub` function took its callers as unseen, `Fact::Counted
{ library: true }`'s wildcard, so a counted `Rc<T>` there was any `Rc`: the
library counted every one, and its `counted_rcs` shape `Rc<T>` made each
consumer count every `Rc` that may be a `T`.

A library's function a consumer can compile, its own copy where its call
gives more than the export takes (`instances::consumer_compiles`: a
function, not a trait's method nor an impl's, which a dictionary calls, nor
a binding), now counts what its crate's own calls give, as copies are
(ADR 0914). Its export marks each type parameter whose `Rc` its JS counts,
`ParamFact::Counted` (library ABI 31), from `rc_counts::params_counted`:
of the `Rc` and `Weak` pointees its optimized MIR's locals hold, each that
holds the parameter, whether it's counted: a closure's type holds what it
shares with its caller, and an `Rc` its body alone makes crosses to no one,
so a closure's body isn't read (a mutation reading none of it survived). A consumer
compiles its own of the function (`needed::counts_otherwise`) where it
counts one of them as the call instantiates it while the export counts
none, or none while it counts one, in either direction: a `get<T>(r:
&Rc<T>)` that reads no count still reads a counted `Rc` otherwise. One mark
can't say each of two pointees of one parameter, `Rc<T>` and
`Rc<Slot<T>>`, so where the export counts one of two or more, a consumer
always compiles its own. A pointee of the function's type parameters is
then no longer one the library hands its consumer counted or not
(`Foreign::holds_rcs`); a concrete one, `Rc<Data>`, still is. The
pipeline's restart with each new instance settles the consumer's counts
with its copies in.

A trait's method and an impl's keep the wildcard: a dictionary calls them,
and no consumer compiles its own of one (#1233's ground).

On the way: a copy compiled here is MIR alone, and `counted_rcs` read its
count reads (#1332) but not its `Rc::ptr_eq` of an `Rc<dyn Fn>` nor its raw
pointers to a `dyn Fn` (ADR 0959), which a body's THIR gives: latent while
the library counted every `Rc`, wrong once it didn't (crate pair
rc_fn_identity's `same`). `mir_identity_reads` reads them of its MIR, for
`counted_rcs` and `reads_fn_identity` alike.

Measured: the crate pairs' JS, a library and its consumer each, 152 pairs,
`strong: 1` 39 to 40, `$rcClone` 29 to 30, `$rcDrop` 233 to 231, 531,815
bytes to 531,784. Each `Rc` of a type the consumer doesn't count is no
longer counted as it runs (rc_returned_by_a_librarys_generic_fn's `Plain`,
ref_cells_counted's list), and a consumer carries its own copy where it
counts otherwise; the corpus's 281 cases with an `Rc` built as a library
are unchanged, their functions private or a program's.

Tests: crate pairs rc_counted_by_a_consumers_call (the export counts no
`T`, the consumer counts its `u32`'s, `get` included),
rc_counted_by_its_librarys_call (the library's `count` reads a count, so
its `peek` counts too; the consumer's `i8` not), rc_two_pointees_of_one_parameter
(`Rc<Slot<T>>` counted beside `Rc<T>`) and
rc_returned_by_a_librarys_generic_fn (a returned `Rc<T>`), each against
native Rust, with types that copy themselves, so no copy compiles them
first; rc_counted_by_its_library_alone now hands an uncounted `Note` beside
its counted `Data`, which holds `contract-counts-unread` and
`library-shape-any` once its generic pointees are decided by call; and the
test of a library counting another library's `Rc`s refuses a trait
method's too, whose callers stay unseen, which holds
`library-rcs-of-own-calls-unsettled`; rc_per_type's and ref_cells_counted's
assertions say the new contract and output.

## Amendment: a field's `Rc<T>` is a wildcard only of a type a consumer can reach (2026-11-14, #1816)

Case ([0262](0262-when-rust-and-js-disagree.md)): none, Rust's behavior
kept; a refusal lifted. A port of vercel-ui's undo stack compiled as a
library, and its tests, built by `rust-js test`, were refused: `History<State>`'s
field `Vec<Rc<State>>` gave `State` a field's origin, which may
be any type (#1009's wildcard), and the tests' `Rc::ptr_eq` of an
`Rc<i32>` counts it (ADR 0582), so `State` may be the counted `i32`, was
counted itself, and as a bare parameter counted every `Rc`
(`Counted.all`): the settings' untagged
`UndoStackSettings::Options(Rc<UndoStackOptions>)`, which nothing counts,
couldn't be told apart (ADR 0214). The library, whose code compares no `Rc<i32>`, counted none.

**A field's `Rc<T>` is a wildcard only of a library's type another crate
can reach** (`library::reachable`), whose values a consumer may make of
any `T`. A program's types, and a library's that no consumer can name,
hold only what the crate's own bodies make, which `found` already reads,
each holding with its type's arguments and a type parameter's by the
function that holds it; JS gives nothing that counts, as #1112 says of a
program's `pub` functions. A test build is a program (`program: tested`),
so it counts the `Rc<i32>` its tests compare and the `Rc<State>` its
`i32`, no other; the library build counts nothing, as before. An impl
header's `Rc<T>` keeps its wildcard, whose instances are dictionaries.

Held by corpus cases `rc_field_of_a_parameter_beside_an_untagged_rc`, the
undo stack as a program against native Rust (as a library, its `pub
Stack<State>`'s fields are a consumer's to make: refused there, its
`library-refused`), and
`rc_field_of_a_private_parameter_beside_an_untagged_rc`, a private
`Entries<T>` both ways; test/test-files.test.ts'
"a test build's Rc counted by ptr_eq counts no other type a field's
parameter may be", run by Node's runner. Mutations `program-field-rc-any`
and `library-private-field-rc-any` (`analysis/rc_counts.ts`), caught.

## Amended (2026-12-05, #2728): an `impl Trait` is counted as the type it hides

Case ([0262](0262-when-rust-and-js-disagree.md)): results changed, now
Rust's. What's counted was recorded of a body's types as written, so a
function's `Rc<impl Fn>`, counted where its closure holds a value with a
destructor, put its `impl Trait` in `types`. That has no constructor
(`head`), so `may_be` takes it for any type, and `counts` answered every
`Rc` not of a pointee whose instances are seen counted: `main`'s
`Rc::new(7u32)` was `{ value, strong, weak }`. But generic code's `Rc<T>`
whose callers are seen (#1009, #1227) is settled by its instances, `u32`
and the rest, none of them in `types`, so it was uncounted, and its `{:?}`
handed `T`'s `Debug` the cell: `[object Object]` for `7`, `(undefined,
undefined)` for `(1, 2)`, and a derived `Debug`'s `s is not iterable`. A
generic `Rc<Slot<V>>` read its field `value` one level short. Found by
the nightly's neighbour shuffle (47461891655), `rc_counted_where_callers_unseen.rs`
beside `rc_of_impl_fn_returned.rs`.

Every type `counted_rcs` records, and every type `Counted` is asked of, is
now keyed by `pointee_key`: its lifetimes erased and each `impl Trait` in
it the type it hides, `type_of` its opaque, revealed in turn where that
hides another (`fn forwarded() -> Rc<impl Fn> { plain() }`), as rustc knows
after type checking ([0061](0061-generic-iterators.md)). The instances a
caller gives a generic pointee are keyed alike, so an `Rc<impl Debug>`
given to generic code is its struct's, not a type that may be any. An
`Rc<impl Fn>` is so one representation with the closure's `Rc` it's made
of, counted as that is, and the crate's other `Rc`s are counted as their
own types say. The queries are keyed too, so a lowering that asks of an
`impl Trait` gets its hidden type's answer; no program was found where that
side alone decides (a mutation of it survived and isn't listed).

Held by `rc_of_an_impl_trait_counted_beside_generic_formatting.rs`, in both
builds: the issue's rows, generic code's `{}` of an `Rc<D>`, `{:?}` of an
`Rc<O>` by value, a `&&Rc<L>`, a `Vec<Rc<I>>`, an `Option<Rc<M>>`, an
`Arc<A>`, a nested generic call, a `&dyn Debug` made of one and `{:#?}`,
and a generic `Rc<Slot<V>>`'s field, each red before; a `Weak` upgraded,
concrete `Rc`s, and `impl Trait`s counted and not, whose last clone drops
what they hold where native does. Mutations `rc-key-keeps-impl-trait`,
`rc-key-reveals-one-level` and `rc-instances-unkeyed`
(`analysis/rc_counts.ts`), caught.

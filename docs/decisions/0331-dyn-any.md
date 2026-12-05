# 0331. A `TypeId` is its type's name, and a `dyn Any` a pair

Status: Accepted. Extends [0141](0141-std-trait-objects.md) and
[0145](0145-type-facts.md); counted by
[0314](0314-std-data-structures.md). Amended by
[0660](0660-catch-unwind-catches-what-js-throws.md): what unwound is a
`dyn Any`, a panic's message a `String` to a downcast as well as a `&str`.
Amended by [1054](1054-a-crate-is-stds-by-the-lang-item-it-defines.md):
a type of a crate named as another the session sees is, the crate
compiled too, a program's `core` beside std's, has its hash beside its
name; std's own never do.

Case: A ([0262](0262-when-rust-and-js-disagree.md)), but D for what JS
can't keep: a `TypeId`'s hash, a closure's type, and an order of types.

## Context

A `dyn Any` was an error (ADR 0141), and so was `TypeId`, whose std holds
a pointer. `Box<dyn Any>`, a downcast, a map of `TypeId`s and a trait
whose supertrait is `Any` are how Rust keeps values of types it decides
at run time: an event's payload, a plugin's state, a type map.

## Decision

**A `TypeId` is its type's name, rustc's own `type_name`, the same in each
crate rust-js compiles; a `dyn Any` is a pair, as a `dyn Display` is
(ADR 0141), of its value and `Any`'s dictionary, `{ type_id: () => "i32"
}`.**

```rust
let items: Vec<Box<dyn Any>> = vec![Box::new(5i32), Box::new(Point { x: 1 })];
if let Some(n) = items[0].downcast_ref::<i32>() { .. }
```

```js
const items = [
  { value: 5, impl: { type_id: () => "i32" } },
  { value: { x: 1 }, impl: { type_id: () => "lib::Point" } },
];
const n = items[0].impl.type_id() === "i32" ? items[0].value : undefined;
```

| Rust | JS |
|---|---|
| `TypeId::of::<T>()`, `x.type_id()` | `"i32"`; a `dyn`'s `d.impl.type_id()` |
| `is::<T>()`, `downcast_ref::<T>()` | `d.impl.type_id() === "T"`, and `? d.value : undefined` |
| `downcast_mut::<T>()` | the pair for a number or text, the box its `value` is (ADR 0074), or its object |
| `Box<dyn Any>`'s, `Rc<dyn Any>`'s `downcast::<T>()` | `Ok` of its value, or `Err` of itself |
| `==`, a map's key | `===`, a string key |
| a `T: Any`'s, a `T: 'static`'s | its dictionary, `TAny.type_id()`, or its caller's `TId`, a type fact (ADR 0145) |

- **A trait under `Any`**, `trait Component: Any`, has `Any`'s dictionary
  as a supertrait's, so `&dyn Component` upcast to `&dyn Any` downcasts,
  and `(*c).type_id()` is its value's.
- **A binding's `&dyn Any`, any JS value, is given the value**, not the
  pair: webapi binds WebIDL's `object` so. So is each in a slice, an
  array or a `Vec` of them (ADR 0334).
- **`{:?}` of a `dyn Any`** is `Any { .. }`, as std's, and `$debugAny(made())`
  of one made where it's shown, which runs what makes it.
- **Refused, loud**: a closure's `TypeId`, as closures share a name; `{:?}`
  of a `TypeId`, its hash; `<` of `TypeId`s and a `BTreeSet` of them, by
  their hashes' order; a counted `Rc<dyn Any>`'s downcast. A type whose name doesn't tell
  it apart has its hash beside its name: a `dyn` or a function pointer,
  whose higher-ranked lifetimes a name leaves out, `dyn for<'a> AsStr<'a,
  'a>` and `dyn for<'a> AsStr<'a, 'static>`, and a type of a crate linked
  at two versions. (Amended: rustc's `any-lifetime-escape-higher-rank.rs`
  found the `dyn`'s.)

## Why

- **It's the same program**: a downcast finds what Rust finds, and a
  `TypeId` is equal where Rust's is.
- **It's the JS a person writes**: a type's name, compared.
- **It's tested**: the `dyn_any` and `dyn_any_generic` corpus cases run
  downcasts of numbers, strings, structs and `Option`s, `downcast_mut`,
  `Box`'s and `Rc`'s `downcast`, a failed one given back, `TypeId`s
  compared and as map keys, a trait under `Any`, `T: Any` and `T:
  'static` in generic code and a `dyn Any + Send`, against native Rust;
  compile-fail cases refuse a closure's `TypeId`, its `{:?}` and a counted
  `Rc`'s downcast. Mutations copy `downcast_mut`'s number, leave a `None`
  unboxed, give the value back, skip the closure check, give a binding the
  pair, ask a dictionary for `5i64.type_id()`, and compare deeply.
- `docs/std-coverage.txt`: `Box` 5 of 17, `Rc` and `Arc` 12 of 23.

## Amendment: a `TypeId` shown, and a closure's

- **`{:?}` of a `TypeId`**, its hash, which rust-js doesn't keep, is its
  error where it's shown, as a pointer's address is (ADR 0407), not where
  it's written: `assert_eq!` of two `TypeId`s, which shows them only if
  they differ, compiles and runs. A runtime test shows one.
- **A closure's `TypeId`** is its name and rustc's hash of its type, as a
  function pointer's or a `dyn`'s is: its type holds its signature, a
  function pointer, and each crate agrees on the hash. Two closures differ,
  one is itself each time, and one made a `dyn Any` is its type's: the
  `closure_type_ids` corpus case against native Rust. One made of a type
  parameter, in generic code, is still refused, as any type made of one is.
- rustc's `unboxed-closures/type-id-higher-rank.rs` passes.

## Amendment: a `TypeId` in a static

A `static` of a `TypeId`, whose value rustc keeps as its hash, is its
initializer's, as a `String`'s is: its type's key, a string, which every
use shares (`copies::shareable`). A constant of one, a tuple of them too,
was already. The `type_id_statics` corpus case compares them; rustc's
`consts/const-typeid-of-rpass.rs` passes.

## Amendment: a nullable parameter's `&dyn Any` is its value too (rd170)

A WRONG ANSWER: webapi's `animate(keyframes: Option<&dyn Any>, ..)` and
`KeyframeEffect`'s `set_keyframes`, whose `keyframes` is
`#[rust_js::nullable]`, were given the pair, `element.animate({ value: {
opacity: [0, 0] }, impl: { typeId: () => ".." } })`, as `binding_arg`'s
nullable rule wrote `null` for `None` and took the value as it was, never
asking `any_given_to_js`. Now it does, `element.animate({ opacity: [0,
0] })`; of an `Option`'s `map` to one, `o != null ? { value: o, impl } :
null`, each arm's value, `o != null ? o : null`; and a `None` already
`null` is itself, not `null?.value`.

`&dyn Any` stays WebIDL's `object`, a parameter of any object (35 of
webapi's, Node's `captureStackTrace`'s target): any `'static` value, as
`any`'s `impl IntoUnknown` is any value, each given as it is. TypeScript's
`object` excludes primitives, which no Rust bound can say of every type, so
`Any` is as close as Rust gets; a cast of an `&Unknown` to it, `k as &dyn
Any`, is its value too.

Case ([0262](0262-when-rust-and-js-disagree.md)): none: JS is given the
value it was given.

Held by corpus `any_given_to_a_nullable_parameter` against native Rust, and
the mutations `nullable-any-given-its-pair` (`lower/mir/calls.ts`),
`any-pair-of-a-conditional-kept` and `any-none-null-read`
(`lower/std_types/any.ts`).


## Amendment: a `dyn Any`'s `{:?}` made where it's shown is ADR 0060's rule (2026-11-09, #1063)

Case ([0262](0262-when-rust-and-js-disagree.md)): no difference. What
`$debugAny(made())` did, make the value and show `Any { .. }`, is now what
every `{}` and `{:?}` does of a value its text doesn't read (ADR 0060,
amended): `(made(), "Any { .. }")`, by the user's choice of a comma
sequence. One rule, so `$debugAny` and its mutation `debug-any-unrun` are
gone; `dyn_any_generic` holds it as `text_of_a_value_made_by_a_call` does.

## Amendment: a `dyn Error` downcasts by its dictionary's `type_id` (2026-11-11, #1400)

Case ([0262](0262-when-rust-and-js-disagree.md)): A where the dictionary
says its type; D, rust-js's error, of a downcast to a type of a generic
`Error` impl. The user's decision (2026-11-11), relayed by worker-01 agent.

A `dyn Error` is a pair too (ADR 0141), but its dictionary kept no type,
so its downcasts were refused, and rand_core 0.5's `raw_os_error`, which
downcasts its inner error to an `io::Error`, with them. **Each `Error`
dictionary carries `typeId`, `Error`'s own hidden method, which std's
downcasts call: its type's `TypeId` key, `typeId: () => "lib::Mine"`.**
std's error dictionaries take theirs from the compiler, the one owner of a
key, `$ioErrorDyn("core::io::error::Error")`, a parse error's naming it
too; a message's, std's private `StringError`, which no program names, has
a key no type's name is. **A `dyn Error`'s `is`, `downcast_ref`,
`downcast_mut` and `Box<dyn Error>`'s `downcast` are a `dyn Any`'s, of its
dictionary's `typeId`**, asked optionally, `e.impl.typeId?.()`: a generic
impl's dictionary has none, as its key would be made of its caller's types
(an `Id` composed of its parts' isn't rustc's of a part hashed), so its
value is of no type a downcast may name, and a downcast to a type of a
generic impl is refused (`error_impl_has_type_id`, the one rule).

Held by `dyn_error_downcast.rs` against native Rust in both builds (the
crate's errors, `io::Error`, a parse error, a message, a generic impl's
value, `downcast_mut` and `Box`'s `downcast`), by diagnostics' refusal of
a downcast to a generic impl's type, and by mutations.

## Amendment: a key carries its crate's stable id, in every crate (2026-11-23, #2353)

Case ([0262](0262-when-rust-and-js-disagree.md)): results change, so
Rust's behavior is kept, as the lead decided.

A `TypeId`'s key was rustc's name for the type, with rustc's hash of it
added only where the compile at hand linked two crates of a part's
name. So two crates could key one type two ways. rand_core 0.5, which
links one getrandom, boxed `getrandom::Error` keyed
`getrandom::error::Error`. An app that links getrandom 0.1 to 0.4 downcast
it as `getrandom::error::Error#f37f..`, and found it to be no
`getrandom::Error`, `None` where Rust gives `Some` (found by #2326's
property program). **A key is computed the same way by every crate,
whatever the compile at hand links. Of each crate but std's that names a
part of the type, the key carries the first 32 bits of that crate's
stable id, which each crate that sees it reads alike:
`lib::Mine#1a2b3c4d`.** Std's types keep their plain keys, one std a
program (ADR 1054). A function pointer's, a `dyn`'s or a closure's keeps
rustc's hash of the whole type, as before. `recognition::keyed_crate` is
the one answer of which crates a key carries. `type_id_key` writes it.

25 corpus snapshots and one guide example read the new keys, nothing else
of them moving. `test/registry-crates.test.ts` boxes errs 0.1's `E` in a
crate that links one errs and downcasts it in an app that links errs 0.1
and 0.2, against native Rust. The mutation
`type-id-key-crate-only-when-linked-twice` puts the old rule back, and
`std-type-ids-hashed-beside-their-name` is retargeted to a key of std's
carrying its crate.

## Amendment: a key carries the crate of each occurrence, whole (2026-11-29, #2646)

Case ([0262](0262-when-rust-and-js-disagree.md)): results change, so
Rust's behavior is kept.

The amendment above listed each crate a key names once, in the order
`Ty::walk` first met it, and `Ty::walk` visits a part it has seen before
once. Two crates named `sealed`, a program's two versions of one, each
have an `X` that prints `sealed::X`. So `(v1::X, v2::X, v1::X)` and
`(v1::X, v2::X, v2::X)` were both `(sealed::X, sealed::X,
sealed::X)#<one>-<two>`, one type in JS and two natively. **A key now
lists the crate of each part an item names, once for each time the part
occurs, in the order rustc's `TypeVisitor` visits them, and each crate's
whole 64-bit stable id: `lib::Mine#1a2b3c4d5e6f7a8b`.** Two types with
one name have one shape, so their parts are visited in the same order,
and a part from another crate changes the list. The first 32 bits alone
could also give two crates one id. `type_id_key` writes the key;
`KeyedParts` in `std_types/any.rs` visits the parts, asking
`recognition::keyed_crate` for each, as before. A function pointer's or a
`dyn`'s type still keeps rustc's hash of the whole type.

25 corpus cases' snapshots and the guide's example read the longer keys.
Nothing else in them moves except the lines the printer now wraps.
`test/crates-type-ids.test.ts` compiles two `sealed` crates with `-C
metadata=one` and `two`, and compares five `TypeId` equalities against
native Rust.
The mutation `type-id-key-crate-once` restores the deduplicated list, and
`type-id-key-crate-truncated` restores the 32-bit ids.
`higher-ranked-by-name` is retargeted to the visitor.

#2648 is a separate problem: two items of one path in one crate, such as
a struct in each of two blocks, also share a name, and still share a key.

## Amendment: a key carries an id of each item, of its crate and its path (2026-11-29, #2648)

Case ([0262](0262-when-rust-and-js-disagree.md)): results change, so
Rust's behavior is kept.

`type_name` prints neither a path part's disambiguator nor its kind.
So in one crate, a struct in each of two blocks of a function, a struct
in each of two `const _: () = { … };`, and `mod f`'s `S` beside `fn f`'s
`S` each print one name. A crate's id, as the amendment above gave it,
can't tell such items apart: each pair was one type in JS, and two
natively. **Each occurrence's entry in the key is now the item's own id:
a 64-bit hash of its crate's stable id and each part of its path within
the crate, with the part's kind, name and disambiguator as rustc's
`Debug` writes them, `lib::Mine#1a2b3c4d5e6f7a8b`.** It is one rule for
every item, with no exception for paths whose disambiguators are 0. It
does not rely on `type_name` printing different items differently.
`item_key` in `std_types/any.rs` writes the id, and
`rust_js_program::stable_hash::parts_hash`, the FNV-1a of
length-prefixed parts that `crate_identity` uses too, computes the hash. It has one
owner, and `crate_identity` now calls it.

rustc's own `DefPathHash` was considered instead and rejected. rustc
seeds its root's local hash with the `StableCrateId`
(rustc_hir_id/src/definitions.rs), so even its local part carries
Cargo's path-derived `-C metadata`. The path part of the id here is of
names and disambiguators alone, the same wherever the crate's files are.
The crate part is still rustc's `StableCrateId`, as before. Cargo makes
it of a path dependency's path, so until #2616 swaps in
`recognition::std_crates::crate_identity` (#2647), a key is the same
across checkouts only for crates whose `-C metadata` is.

The key keeps its length: one 16-digit id an occurrence. 25 corpus cases'
snapshots and the guide's example move, their keys' text alone.
`test/corpus/type_ids_of_items_printed_alike.rs` compares the three
shapes against native Rust. `test/crates-type-ids.test.ts` builds one
crate from two directories with one `-C metadata`, and its keys are the
same. The
mutations `type-id-item-key-crate-only`, `type-id-item-key-without-kinds`
and `type-id-item-key-by-where` put back an id of the crate alone, of
the names without their kinds, and of where the source is.
`type-id-key-crate-once` and `type-id-key-crate-truncated` are
retargeted.

## Amendment: a `TypeId` has no fields in JS, whatever std's are (2026-12-03, #2676)

Case ([0262](0262-when-rust-and-js-disagree.md)): results change, so
Rust's behavior is kept.

The representation owner's `shape` (representation.rs) answered a
`TypeId` as std lays it out, an object of a `data` array, though its JS
value is its type's key, a string. So in a crate where an array of a type
parameter is lent mutably, `DerefMut` of a `[T; N]` say, any array may be
changed in place, and a copy of a `TypeId` copied its `data` too, `{
...id, data: id.data.slice() }`, which threw reading `slice` of a string;
and a `&mut TypeId` was an object, `*slot = id` written `$assign(slot, {
...id })`, a copy a string's characters, compared `false` where Rust
gives `true`, in any crate. The neighbour shuffle found the first
(`type_ids_of_items_printed_alike` beside `deref_projection_generic`).

**A `TypeId` is `Shape::Other`, as a path is (ADR 0173)**: it has no
fields to copy and isn't an object a `&mut` is, but a value a `&mut` holds
in a cell of its own, as a `String`'s is. Its copy is the string, and a
copy of what holds one leaves it out. The analysis's `object_like`
(analysis/mutation.rs), which decides what a write through a `&mut`
changes in place, asks the same fact, so `*slot = id` puts no `TypeId`
among the types changed in place, and what holds one is copied as
`{ ...tagged }`, not `{ ...tagged, id: tagged.id }`. The fact has one
owner, `recognition::is_type_id_type`, which `Recognition::is_type_id`,
`shape`, `object_like` and `copies::shareable` ask, where `shareable`
named the lang item itself.

Considered: a `shape` of `Other` for every struct of std's. Rejected, as
std's ranges, `Utf8Error` and the structs compiled std builds (ADR 1206)
are objects of their fields; the probe of std's other `Copy` structs with
named fields, `Duration`, `Location`, `RangeTo` and `Utf8Error`, beside a
generic array lent mutably and written through a `&mut`, agrees with
native.

`test/corpus/type_id_copied_where_a_generic_array_is_lent_mutably.rs`
compares a `TypeId` copied, one of a tuple a function gives back, one in
a struct and an array copied, and one written through a `&mut`, against
native Rust. Mutations `type-id-shaped-as-std-lays-it-out` and
`type-id-written-as-an-object`; `type-id-static-unshared`,
`unit-struct-object-like`, `rc-written-through-mut-changed-in-place`,
`path-shape-object`, `number-shape-fields` and `never-falsy-duration`
follow the lines beside theirs.

## Amendment: a key is of no path, its crate's identity and its lifetimes (2026-12-06, #2616)

Case ([0262](0262-when-rust-and-js-disagree.md)): no result changes; a
key's text moves, the same now in every directory.

An item's id carried its crate's `StableCrateId`, and a function
pointer's, a `dyn`'s or a closure's type carried rustc's `type_id_hash`,
itself of each item's `StableCrateId`. rustc makes that of Cargo's `-C
metadata`, which hashes a path dependency outside the workspace by its
directory, so the same files built in two checkouts keyed their types two
ways: `sealed::Email#9758ad0d303e5a4f` in one, `#96d2aa04a0e60d1a` in the
other. Not a wrong answer, each build agreeing with itself, but no output
is to carry where its files were (ADR 1196, amended). **An item's id is
now of its crate's identity, `recognition::crate_identity`, a brand's
(ADR 1196, amended), in place of its `StableCrateId`, and a type that
holds a function pointer or a `dyn` has one hash, `parts_hash`'s, of its
items' ids, in order, and its lifetimes, in the order rustc's visitor
meets them, its free ones erased and its bound ones numbered, as rustc's
own hash has them: `fn(&'_ lib::Mine) -> usize#1a2b3c4d5e6f7a8b`.**
Its name leaves those lifetimes out, `for<'a> fn(&'a str) -> &'a str` and
`.. -> &'static str` printing alike, which is why rustc's hash was kept.
`KeyedParts` now visits through a function pointer and a `dyn`, listing a
`dyn`'s traits as items, its principal, its associated types and its auto
traits, so `Box<dyn v1::T>` and `Box<dyn v2::T>`, of two crates of one
name, are two, as `fn(v1::X)` and `fn(v2::X)` are; a type of neither
keeps its key's form, `name#id-id`.

Where keys are equal and where apart: a crate's identity is the same in
every crate of one build that names it, the crate's own compile writing it
in its contract and each consumer reading it there, so one type has one
key in every crate of a program, `test/registry-crates.test.ts`' errs
across a crate and an app among them. What an identity can't tell apart
is two packages of one name, version and source kind with no other mark:
two `path` packages of one name and version, or two vendored copies of
one. Cargo refuses the first in one build, and a program that would hold
two crates of one identity is refused, naming both
(`recognition::refuse_shared_identities`), so no program rust-js compiles
gives two types one key. Two such crates in two programs share keys, which
no program sees. A crate rustc alone built is still keyed by its
`StableCrateId`, of no path for a registry's crate, the only crates rust-js
leaves to rustc.

`test/cargo-workspace.test.ts`' "a brand's key is the same of every build
of rust-js and every directory" gives its libraries a `TypeId` of a type of
theirs, of a function pointer and of a `dyn` of it, built from two
directories: red before (each key's hash moved), byte for byte the same
after. `test/crates-type-ids.test.ts`' two `sealed`s gain `fn(v1::X)`
against `fn(v2::X)`, `Box<dyn v1::T>` against `Box<dyn v2::T>`, and
`for<'a, 'b> fn(&'a X, &'b Y) -> &'a X` against `.. -> &'b X`, which print
alike, against native. 28 corpus
cases' snapshots and the guide's example move, their keys' text alone,
every case running as before. Mutations `type-id-item-key-of-stable-crate-id`,
`type-id-lifetimes-unread`, `type-id-fn-pointer-parts-unvisited` and
`type-id-dyn-traits-unkeyed` are new; `higher-ranked-by-name` and
`type-id-key-crate-once` are retargeted.

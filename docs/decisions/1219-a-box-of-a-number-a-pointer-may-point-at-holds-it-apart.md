# 0000. A box of a number a raw pointer may point at holds it apart

Date: 2026-12-05.

Status: accepted (#2717). It amends [0023](0023-strings-references-shared-state.md),
whose `Box` is the value it holds, [0320](0320-counted-rcs.md), whose
`Rc`s are counted where their counts are read, and
[0562](0562-a-pointer-is-a-place-and-an-address.md), whose pointer is a
place and an address.

## Context

A `Box<T>`, and an `Rc<T>` or `Arc<T>` nothing counts, is the value it
holds in JS (ADR 0023). Of an object that's Rust's model too: the object is
an allocation of its own, and the slot holding the box holds a reference to
it. Of a value JS holds as itself, a number, a `bool` or a `char`, it
isn't: `(Box::new(8u32), 6u8)` was `[8, 6]`, the number in the tuple's
slot, so a pointer to what the box holds was the slot's own place.
`&*number.0 as *const u32 as usize == &raw const number.0 as usize` was
`true` where native Rust gives `false`, and so was every row of the same
kind:

- a box in an array's item, a struct's field, a variant's field, nested
  tuples, a `Vec` of boxes that grows, of each width, a float, a `bool`
  and a `char`;
- a box moved through a function or into a `Vec`, whose pointer stayed
  with the old slot;
- two clones of one `Rc<u32>` or `Arc<u32>`, two values in two slots, so
  `&*pair.0 == &*pair.1` was `false`;
- `Box::into_raw` and `Box::from_raw`, which gave a cell of their own;
- generic code's `&**b` of a `Box<T>` it's given a `Box<u32>`, `$ptrTo(b)`
  of a number, refused as it ran;
- a struct's field holding a box, refused as it ran: "address of a field
  of a type its caller lays out".

## Decision

**A `Box` of a value JS holds as itself, where a raw pointer the crate has
may point at what it holds, holds it apart, `{ value }`; an `Rc` or an
`Arc` of one is counted, `{ value, strong, weak }` (ADR 0320), which its
clones share.** What it holds is then an allocation of its own, apart
from the place that holds the owner, and kept as the owner moves, as
Rust's is.

- **Decided by what it points at** (ADR 0852): `HeldApart`
  (`analysis/rc_counts/held_apart.rs`), beside `Counted`, of the crate's raw
  pointers' pointees and its `Box`es' pointees, a type parameter's by the
  instances its callers give (`instances_of`); a `Box<T>` of generic code
  is held apart where any instance of it is, and then every instance is,
  so generic code has one representation. "A value JS holds as itself" is
  `Objects::held_as_itself`: no object, no type parameter, no function,
  sized and not zero-sized. The decision is recorded as `box-held-apart`
  (`apart`, `itself`).
- **One lowering question**, `Objects::boxed_apart(ty)`, the pointee of a
  `Box` held apart; `is_object` is true of one. Every `Box` operation that
  reads what it holds reads its `value` (`std_types/boxes.rs`): a deref
  (`places.rs`' `project_mir`, and `through_own_box`, which every question
  of whether a box's deref is its local's value asks), `Box::new` and
  std's other calls that give the value (`box_apart_same`), a clone, a box
  of its own (`clones.rs`), `==`, `!=`, `cmp` and `partial_cmp`, `{}` and
  `{:?}`, a default, `Box::leak` (the box itself, the cell its `&mut` is),
  and a map's or a set's lookup by what it holds through its `Borrow`,
  `get(&9)` (`map.rs`), boxed as its keys are.
- **A pointer to what it holds** is `$ptr(b, "value", 0)`, the box's own
  `value` property; never recorded inline in the place that holds the box
  (`lent.rs`' `object_within`, a box's being `Elsewhere`). A local holding
  one, whose address is taken, is a cell of its own (`pointed_locals`), so
  `&raw const alone != &raw const *alone`. `Box::into_raw` is that
  pointer; `Box::from_raw` the box it points into, `$boxOf`, or a box of
  what's there of a pointer that went through another form, a cast's
  bytes' view.
- **A crossing to another crate's JS is refused**, naming #2717: a
  library's export whose signature names a `Box` held apart, or a call of
  one a library exports, as each crate decides by its own raw pointers and
  the other may hold it as the value (`check_box_crossing`).

Case (ADR 0262): results change, Rust's kept.

## Why

The box's value is an allocation in Rust's model, which a pointer
observes: its address isn't the slot's, it keeps its address as the box
moves, and the clones of one `Rc` share it. Only a place of its own gives
that. It costs an object per box, so it's made only where a pointer may
point at what a box holds; every other crate's JS is unchanged.

The design asked only of crates that ask an address (`asks_addresses`,
ADR 0562). We took every raw pointer instead: `ptr::eq(&*a, &*b)` of two
clones of one `Rc<u32>` was wrong in a crate that asks none, as it
compares places, so the rule is any crate whose raw pointers may point at
the type.

## Alternatives

- **Refuse a pointer to what a box of a number holds.** Simple, but it
  refuses `Box::into_raw` and `&raw const *b`, which real crates use for
  intrusive lists and FFI-shaped code, where a place of its own answers
  them as Rust does.
- **Hold every `Box` of a number apart.** One rule, no analysis; but every
  crate's JS would change, `Box::new(5)` made `{ value: 5 }`, for a cost
  only a pointer can observe (the `every-box-apart` mutation).
- **Record the box's value in its slot** (`$stored`), as an object a
  struct holds inline is (#1113). Wrong: Rust's box holds a pointer to
  it; its address is never the slot's.

## Consequences

- `test/corpus/address_of_what_a_box_of_a_number_holds.rs`, run natively
  on wasm32, holds every row above in both builds, red before in both;
  and, as guards, a box alone, `into_raw` and `from_raw`, a clone, `==`,
  `<`, a hash, `{:?}` and `{}` of boxes held apart, and generic code's
  pointer to a box of an object.
- Three snapshots changed: `address_of_what_a_box_in_a_tuple_holds.js`'s
  box of a number, `raw_pointers.js`' `Box::into_raw` of a number and
  `tagged_pointers.js`' `into_raw` and `from_raw` of a `u16` through a
  tagged address. A crate that boxes numbers and asks no address, such as
  `box_as_mut_and_ref.rs`, is unchanged.
- Mutations: `boxed-number-its-slot`, `box-apart-generic-unseen`
  (`analysis/rc_counts/held_apart.ts`), `every-box-apart`
  (`representation/objects.ts`), `rc-pointer-uncounted`
  (`analysis/rc_counts.ts`), `box-clone-shares-its-cell`
  (`std_impls/clones.ts`), `boxed-eq-by-identity` (`std_impls.ts`) and
  `box-cell-recorded-inline` (`lent.ts`); and `box-made-as-its-value`,
  `box-apart-deref-its-local` and `box-crossing-unrefused`
  (`std_types/boxes.ts`), the last held by test/libraries.test.ts' "a Box
  held apart crossing to a library's JS or from it is refused".
- A `Box` held apart crossing to a library's JS is refused, not converted:
  a library's contract could say it, as it says which `Rc`s it counts
  (ADR 0852), if a crate needs it.

## Amendment: a box held apart made a `dyn` is the pair (#2747)

Case ([0262](0262-when-rust-and-js-disagree.md)): results change, Rust's
kept. A P0 regression of the decision above: a crate with a raw pointer to
a `u8` anywhere, even in a branch that never runs, holds every `Box<u8>`
apart, and what read a box as its value still did. `Box<dyn ToString>` of
`7u8` was `{ value: { value: 7 }, impl }`, a pair around the box, so its
`to_string` gave `[object Object]`, and `downcast_mut::<u8>()` gave the
pair as the `&mut u8`'s cell, whose write `*n += 1` replaced the box with
a number, `Some(0)` where Rust gives `Some(8)`. A `catch_unwind`'s payload
of generic code's box, `as_deref()` of an `Option<Box<u8>>`
(`Some([object Object])`) and of a `Result`'s, `as_deref_mut()`'s write,
and `Box::new(r)` of a reference held apart, `Box<&mut [u32]>`, compared
through the reference so the box was the array, were each wrong alike.

- **A box held apart made a `dyn` is itself the pair**, `{ value, impl }`
  (`box_apart_as_dyn`, `std_types/boxes.rs`, asked by `unsize_trait`): one
  made there, `{ value: 7 }`, is made with its `impl`; another is given it
  in place, `$dynCell`, as a `RefCell` made a `dyn` is (ADR 0397), as the
  box is moved into it. Every `dyn`'s method, its downcasts and a write
  through `downcast_mut` read and write the pair's `value`, as of any pair,
  and that is what the box held, so a pointer taken to it before is still
  to it, as Rust's allocation is the same one.
- **`Box<dyn Any>::downcast::<T>()` of a `Box<T>` held apart gives the pair
  back** as the box (`box_of_dyn`), the one place; another `T`'s, what the
  pair holds, as before.
- **`box_apart_same` reads what a box held apart holds in an `Option`'s
  `Some`, `o?.value`, and in a `Result`'s `Ok`**, `as_deref()`'s; it
  compares through references, but one a box holds, `Box<&mut [u32]>`'s,
  is its own (`apart_step`), and a `&mut` to what a box held apart holds
  is the box, the cell it is. `as_deref_mut()` of an `Option` of one is
  the box itself (`option_as_mut`, `rust-js-mir`'s `known_calls.rs`), not a
  handle on the `Option`'s place.

Not narrowed: every raw pointer's pointee still decides, as above, so a
pointer in code that never runs holds its type's boxes apart. Narrowing
it to reachable pointers wouldn't make a reader that forgets the box
right, only rarer.

`test/corpus/box_held_apart_made_a_dyn.rs`: `ToString`, `Display`,
`Debug`, a trait of the crate's of a `u8`, `u32`, `f64`, `bool` and
`char`, `Any`'s downcasts with writes, `downcast()` and what it gives back,
a payload thrown and caught, `as_deref()` and `as_deref_mut()`, a box of a
reference, and a box made a `dyn` whose content's address was taken
before; red before in both builds, as native after in both. Mutations
`box-apart-dyn-a-pair-around-it` (`traits/dyns.ts`),
`box-apart-made-a-dyn-wrapped`, `box-of-dyn-its-value`,
`as-deref-of-a-box-apart-the-box`,
`result-as-deref-of-a-box-apart-the-box` and
`box-of-a-reference-made-as-its-referent` (`std_types/boxes.ts`) and
`as-deref-mut-of-a-box-apart-a-handle` (`mir/dispatch/known_calls.ts`);
`box-made-as-its-value` and `option-as-mut-same` retargeted.

## Amendment: std's function given as a value, and std's own calls, cross to no library (#2750)

Case ([0262](0262-when-rust-and-js-disagree.md)): results change, Rust's
kept. `v.iter_mut().map(Option::as_deref_mut)` of a `Vec<Option<Box<u8>>>`
panicked, `Cannot create property 'value' on number '1'`, in a crate with
no raw pointer: the arrow a std function given as a value is (ADR 0125)
took its signature unnormalized, `Option<&mut <Box<u8> as
Deref>::Target>`, which names no `&mut` the call makes, so its call wasn't
`option_as_mut`'s but read the handle's `value`. Beside it, with boxes held
apart, `Option::map` by `Result::as_deref` was taken for the option
itself, `Ok([object Object])`, and any `iter().map(..)` of such boxes was
refused as "a library's export": `Iterator::map` is an item `@rust-js/std`
lists, though its call is a JS iterator's own `map`.

- **A function given as a value takes its signature as MIR's call of it
  does** (`called_sig`, items.rs): instantiated, its bound regions erased,
  normalized where it can be. `mir_called_value`'s arrow and `std_fn_value`
  ask it, so `as_deref_mut`'s arrow is the method call's,
  `(option) => option.value == null ? undefined : option`.
- **A `&mut` to what a handle's `Option` holds unboxed is the handle**
  (`option_as_mut`), as of a local's place, not a getter and setter of its
  `value`; one snapshot moves, `as_mut_through_a_handle`.
- **A call that's its argument is the same JS value only where no box held
  apart is between them** (`held_alike`, beside `box_apart_same`, which
  `call_gives_its_argument` asks for `Option::map`'s `maps_to_itself`).
- **The crossing has two halves.** A library's, `check_box_crossing`, is
  asked of every call from MIR, as before, and now of a function value's
  arrow, whose call no terminator checks, `map(plain::give)`: without it,
  narrowing the second half would have let it give `{ value: 4 }` to the
  library. `@rust-js/std`'s, `check_std_box_crossing`, is asked once
  dispatch knows the call runs the body std compiled, not where it's
  lowered as std's own: `Peekable`'s body is still refused, naming it;
  a box reached only through a type parameter there is filed as #2751.

`test/corpus/option_as_deref_mut_given_as_a_function.rs` and its
`_beside_a_raw_pointer` pair, red before in both builds (the panic; the
refusal, and `Ok([object Object])`), as native after in both. Guards: test/
diagnostics.test.ts' "a Box held apart given to a body @rust-js/std
compiled" and test/libraries.test.ts' row of a library's function given to
`map`. Mutations `std-box-crossing-as-a-librarys`,
`std-box-crossing-unrefused` (`std_types/boxes.ts`),
`maps-to-itself-across-a-box-apart` (`std_types/option.ts`),
`called-sig-unnormalized` (`items.ts`), `std-box-crossing-unasked`,
`fn-value-box-crossing-unasked` (`mir/dispatch.ts`) and
`option-as-mut-of-a-handle-a-handle-on-its-value`
(`mir/dispatch/known_calls.ts`); `box-made-as-its-value`,
`as-deref-of-a-box-apart-the-box` and
`result-as-deref-of-a-box-apart-the-box` retargeted to `apart_reading`.

## Amendment: std's half asks only of the `Box`es its declared signature names (#2751, #2750 reopened)

Case ([0262](0262-when-rust-and-js-disagree.md)): a refusal lifted,
Rust's results kept. In the build of std's iterator structs
(`--std-iterators`, ADR 0908), #2750's own
`option_as_deref_mut_given_as_a_function_beside_a_raw_pointer.rs` was
refused at `v.iter_mut().map(Option::as_deref_mut)`: there `Map` is the
body `@rust-js/std` compiled, and `check_std_box_crossing` walked the
instantiated signature, so a `Box<u8>` reached only through a type
parameter, `Map<IterMut<'_, Option<Box<u8>>>, F>`'s, counted as crossing,
as `v.iter().peekable()`'s did in both builds (#2751). #2750's check ran
the case in the default build alone.

- **A body std compiled is generic code over its type parameters.** It
  moves a parameter's value and gives it to what the caller gives, its
  closures and its impls' dictionaries, the crate's own, which read the box
  as the crate holds it. Only a `Box` the declared signature names is one
  the body makes or reads as std's, its value: `check_std_box_crossing`
  walks the declared signature's `Box` parts, each instantiated
  (`Named::Declared`); a library's half still walks the whole instantiated
  signature (`Named::Anywhere`), as a library holds its own boxes as its own
  raw pointers decide.
- **No program reaches std's half today.** The bodies `@rust-js/std`
  compiles, iterator adapters, `io`'s readers, ranges' indices, declare no
  `Box<T>` of a type held apart, a number, `bool`, `char`, text or an
  `Option` of one: compiled with a probe of each declared `Box`, the 437
  corpus cases naming `Box`, in both builds, reached none. The half is kept
  as the rule's edge, should std compile such a body; its mutations
  `std-box-crossing-unrefused` and `std-box-crossing-unasked`, held by
  diagnostics.test.ts' `Peekable` row, which now compiles, go with that row.

`test/corpus/box_held_apart_given_to_a_body_std_compiled.rs` is new: the
issue's `Peekable`, `peek_mut` written through, `next_if` given the crate's
closure, `iter_mut().map(Option::as_deref_mut)` through a slice, and
`cloned`, `filter`, `rev`, `map`, `enumerate` and `max_by_key` of boxes
held apart; refused before in both builds, as native after in both, as is
#2750's pair in the build of std's iterator structs. Mutation
`std-box-crossing-through-a-type-parameter` (`std_types/boxes.ts`) is new.
Found beside it: `Rc::from` and `Arc::from` of a box held apart hold the box
as their value, `[object Object]`, a wrong answer on main, filed as #2753.

## Amendment: std's half is deleted, and a test holds that std's bodies declare no `Box` (#2750)

The amendment before kept `check_std_box_crossing` as the rule's edge,
should std compile a body whose declared signature names a `Box`, though no
program reached it; its mutations `std-box-crossing-unrefused` and
`std-box-crossing-unasked` were retired as surviving, which kept a
survivor by its code being unreachable, not by a test. The half is deleted
now, with its call in `mir_call_values_undispatched` and `Named`: the
crossing is a library's alone, `check_box_crossing`, which walks the whole
instantiated signature as before.

- **What the half refused is held where it can be seen.** The compiler
  writes each function of every group of std's bodies, the base and each
  `MEANING_ONLY` adapter's, with its declared signature (`--std-signatures`,
  `declared_signatures` in `recognition/compiled_std/stored.rs`), and
  test/compiled-std.test.ts' "no body std compiles declares a Box, which no
  crossing of std's refuses" finds none that names a `Box`, a parameter's,
  the output's or `Self`'s (`boxesDeclared`, scripts/std.ts), of any `T`, as
  a held-apart type can't be named without a crate. A body that did would
  make or read the box as std's, its value: the test's message says the
  crossing refusal must come back before std compiles such a body. Shown
  red by a `Box::new` added to the walk's functions, as the compiler writes
  it, which the test's own control reads too.
- **The retirements are of code gone.** `std-box-crossing-unrefused` and
  `std-box-crossing-unasked` mutated code that no longer exists, as does
  `std-box-crossing-through-a-type-parameter`, removed with it.
  `std-box-crossing-as-a-librarys` and `box-crossing-unrefused`, of the
  library's half, stay, caught.

Mutations `declared-signatures-of-the-base-alone`
(`recognition/compiled_std/stored.ts`) and
`boxes-declared-read-of-the-path` (`std-script.ts`) are new, caught.

## Amendment: a function's JS is never held apart, and std's boxes are made and read as decided (nightly #2757)

Nightly #2757's metamorphic net found three wrong answers of boxes held
apart, each fixed where its rule is owned:

- **A `Box<dyn Fn>` is a function.** `held_as_itself`
  (`representation/objects.rs`) excluded closures and functions, which `===`
  tells apart (ADR 0653), but not what's one: a `dyn Fn`, and a reference,
  a `Box` or an uncounted `Rc` of one (`is_function_value`). A
  `thread_local!` of a `Box<dyn Fn>` makes a raw pointer to one, so a box of
  such a box was held apart, `{ value: f }`, and made a `dyn Fn` it was
  called as the function: "own is not a function", where native calls it.
  Now no box of a function's JS is held apart; a function's place is its own.
- **std's `Hash` of a box writes what it holds.** `Hashed::Pointer`
  (`std_types/hash.rs`) read through references and counted `Rc`s, not a
  box held apart: `Box::new(0u8).hash(h)` gave the box to `write_u8`,
  "Cannot convert [object Object] to a BigInt". It reads `box_held` now.
- **std's boxes are made as their type is decided.** Generic code's
  `Box<T>` beside a raw pointer to a `T` its callers can't all be seen to
  give holds every box that may be its `T` apart (ADR 0852), `vec![..]`'s
  own `Box<MaybeUninit<[T; N]>>` too: `Box::new_uninit()` made `undefined`,
  so `vec![1, 2]` wrote `undefined.value`. Now `new_uninit()`,
  `new_zeroed()`, `new_uninit_slice()`, `Box::write`, `Box::take` and
  `Box::map` make `{ value }` of a box held apart (`box_apart_made`,
  `std_types/uninit.rs`), `vec![..]` reads its `value` (rust-js-mir's
  `std_calls.rs`), and a box as another box of the same JS value, a
  `Box<MaybeUninit<u8>>`'s `assume_init()`, which may be decided otherwise
  as each is by what it holds, is read or boxed between them
  (`apart_step`). `Box::write` gives `{ value }` made of the value, not the
  box given, written: the box is moved into the call, so no pointer taken
  before may read it after (Stacked Borrows' retag of a `Box` argument),
  and the two can't be told apart.

Case (ADR 0262): results change, Rust's kept. Where every box is held
apart, `vec![1, 2]` reads `let tmp = [1, 2]; const w = tmp;`, which tidy
doesn't fold yet; a crate without such generic code is as before.

## Amendment: an `Option` of an `Option` of a box held apart compares what it holds (2026-12-11, nightly #2757)

Two `Option`s of `Option`s held as their payload (ADR 1017), compared,
`Some(&a) == Some(&b)` of `Option<Box<u32>>`s, are `===` where the payload's
own `==` is (`nested_equality`, rust-js-mir's dispatch/equalities.rs), which
took a `Box` for what it points at (ADR 0023). A box held apart is
`{ value }`, an object of its own, so two boxes of the same value were
unequal: `nested_option_held_as_payload` beside `box_held_apart_made_a_dyn`
counted 4 runs where native counts 3. Now a box held apart is not seen
through there: `eq_value` compares the two, reading each one's `value`, as it
does every box held apart. Case (ADR 0262): results change, Rust's kept.
`test/corpus/nested_option_of_a_box_held_apart_compared.rs`.

Amended (2026-12-11, nightly #2757): a box of a function is never held
apart, where every box is too. Beside generic code's `Box<T>` over a `T` a
raw pointer may point at, whose `T` may be any type, `held_apart` holds
every box apart, a closure's too: the metamorphic `dyn-fn` rewrite of
`box_made_uninit_held_apart`, which boxes a closure as a `Box<dyn FnMut>`
and gives it through generic code, made it `{ value: f }` and called it as
the function, "through(...) is not a function". `held_as_itself` kept a
function from deciding a box apart (`is_function_value`), but nothing kept
one from being decided by another that may be any type. Now
`Objects::holds_apart` (representation/objects.rs), which `boxed_apart` and
`FnCx::holds_apart` (std_types/boxes.rs) both ask, answers no for a
function's box: its JS is the function, which `===` tells apart as it is
(ADR 0653). Case (ADR 0262): results change, Rust's kept.
`test/corpus/boxed_function_beside_generic_code_holding_every_box_apart.rs`.

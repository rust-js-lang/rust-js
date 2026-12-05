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

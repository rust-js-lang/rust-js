# 0099. A `&mut` held in a variable names its place; one kept elsewhere is a handle

Status: Accepted in part (amended by [1114](1114-a-reference-a-pointer-may-leave-with-is-its-places-pointer.md), 2026-11-10: a `&mut` of a number given to a function that may let it out as a raw pointer is its place's pointer, not a box of a copy; amended 2026-11-02: a `&mut` read from where one's kept is the object's, not its slot, #466; and a box a function was given is given on as it is, reborrowed or not, #472): a `&mut` in a variable, the index loop, a
generic `&mut T`, a `&mut` to a closure, a `&mut dyn Trait` of the
crate's, and handles of a `&mut` to a value JS can't change in place, and
to a temporary. A generic `&mut T` to
an object inside what a generic function takes or gives, and a handle to
an object replaced whole, are to come. Extends
[0049](0049-traits-and-generics.md), [0025](0025-vec-loops-refcell-mut.md), [0033](0033-enums-with-fields.md) and [0074](0074-mut-boxes.md).
Extended by [0897](0897-an-element-a-guard-reaches-is-its-place.md): an
element at a parameter's index, and one a `RefCell`'s guard reaches, is
its place; amended by [1086](1086-a-mut-refs-js-form-is-mut-ref-forms.md): what a `&mut` to a type is, box or object, is `mut_ref_form`'s one answer.

Case: A, C, D ([0262](0262-when-rust-and-js-disagree.md)).

## Context

A `&mut` to a JS object is the object (ADR 0025), and a `&mut` to anything
else, a number say, is a box `{ value }` when it's a parameter, copied back
after the call (ADR 0074). A `ref mut` binding of a field names the field
(ADR 0033). Any other `&mut` to a value that isn't an object is an error:
one held in a variable, kept in a struct or a `Vec`, or returned.

It's the value rustc's tests stop at most: 70 of them. By the type they
stop at:

| `&mut` to | Tests | Like |
|---|---|---|
| a number, `()`, a `&x`, a `Box` of one, a `String` or an `Option` | 37 | `let y = &mut x; *y = 5;`, `for i in &mut ints { *i += 22 }` |
| a type parameter, or `Self` in a trait | 13 | `fn to_refs<T>(list: &mut List<T>) -> Vec<&mut T>` |
| a `dyn Trait` | 12 | `let w: &mut dyn Write = &mut out;` |
| a closure or a future | 6 | `fn call<F: FnMut()>(f: &mut F) { f() }` |
| a struct or a union of the test's own | 3 | |

In most, the `&mut` never leaves the function that made it: a variable
holds it for a few lines, or a loop gives one for each item. The rest keep
it, in a `Vec` or a struct, or return it.

## Decision

(Amended: a place reached through a `&mut` or a raw pointer, `e.n` of an
`e: &mut N`, isn't a stable one, read as it is later: what's done
meanwhile writes it through the same reference, as `<p>{e.n}{{ e.n = 5; 1
}}</p>` did, reading 5. It's read first.)

**A `&mut` a variable holds names its place,** as a `ref mut` binding does
(ADR 0033). `*r` is the place, read or written:

```rust
let mut x = 3;
let y = &mut x;
*y = 5;
println!("{}", *y);
```

```js
let x = 3;
x = 5;
console.log(`${x}`);
```

- **It's exact.** While `y` lives, Rust lets nothing else use `x`, so a
  write through `y` is a write to `x` that nothing can tell apart.
- The place is fixed where it's borrowed: an index is evaluated then,
  once, `let r = &mut v[i]` keeping `i`'s value if `i` could change, and a
  place through an object keeps the object, not the variable that held it.
- It holds for a variable bound once, by `let`, to `&mut` of a place or a
  reborrow of one, and used as `*r`, a method's receiver, or passed on, as
  `&mut *r` is. Passed on, it's the place given to a call, boxed as ADR
  0074 boxes one.
- `*r = v` replaces the whole value, an object's too, which ADR 0025
  refused: it's `x = v`.

**`for x in &mut v`, of values that aren't objects, is an index loop,** and
`*x` names `v[i]`:

```js
for (let i = 0; i < ints.length; i++) {
  ints[i] += 22;
}
```

For an array, a `Vec` or a slice, and `iter_mut()` of one. Of objects it
stays `for (const todo of s.todos)` (ADR 0025).

**A `&mut` kept anywhere else is a handle:** in a struct, a `Vec` or an
`Option`, in a variable that's assigned again, chosen by a branch, or
returned. It reads and writes its place:

```js
{ get value() { return x; }, set value(value) { x = value; } }
```

- It has a box's `value` (ADR 0074), so a function taking a `&mut` reads it
  the same way whichever it's given.
- Its place is fixed when it's made, as a variable's is: `&mut list.value`
  keeps the `list` object of that moment, `const o = list;`, so moving
  `list` on doesn't move the handle.
- A call that can keep its parameter's borrow, one whose return type, or
  another parameter's, names the borrow's own lifetime (not what it
  refers to's: `take_word<'a>(input: &mut &'a [u8]) -> Option<&'a [u8]>`
  gives back a slice, keeping nothing of the borrow), is given a handle,
  not a box: the box is copied back when the call returns, and the borrow
  outlives it. `keep<'a>(v: &mut Vec<&'a mut u32>, x: &'a mut u32)` keeps
  `x` in `v`, and `hold(&mut self, x: &'a mut u32)` of a `Holder<'a>` in
  `self` (`test/corpus/mut_ref_escapes.rs`); a box of either gave a
  wrong answer, the writes through it after the call lost.
- A reborrow of a reference reassigned after, `&mut *x` before `x = z`,
  named where it's used, `x.value`, is of what `x` was, held where `x` is
  reassigned, `const x$1 = x`: `add(&mut *x, { x = &mut q; 10 })` added to
  `q`, a wrong answer (`test/corpus/mut_ref_reborrow_reassigned.rs`).
  (Amended: held only where it's read past the write, by MIR. One that
  isn't, the `&mut found` that `if let Some(found) = &mut found` tests,
  read by the branch it matched and dead in the `else` that writes
  `found = Some(..)`, held nothing there, but the branches share what's
  read in place, so the `if`'s branch, lowered after, read the `else`'s
  `const found$2 = found` it never declared: `found$2 is not defined`, a
  throw where Rust gives a value. Now nothing's held, and the branch reads
  `found` (`test/corpus/if_let_mut_else_assign.rs`). Case C.)
- Of an object, a handle's `value` is the object, and changes through it
  are the object's; only a `&mut` to an object that's kept, and replaced
  whole through, needs one.
- **A cell compared, matched or shown is what it points at:** `p == q`,
  `p < q`, `{p}`, `{v:?}` of a `Vec<&mut i32>`, its `sort` and its
  `contains` are of the numbers. JS's `===` and `<` of two cells would
  compare the objects, and `${p}` show `[object Object]`.
- **A std call's own `&mut` is the item itself, not a cell:**
  `m.get_mut(&k)`'s, `iter_mut()`'s items'. std's JS gives the value,
  not a place. A pattern matching the call takes it apart, `Some(v) => *v
  + 1` reading the item; kept, passed on or given to a closure, it's an
  error, and so is `v` as a value, which would be a handle on the
  binding's copy. A `&mut` a std call only passes on, `refs.pop()` of a
  `Vec<&mut i32>` or `o.unwrap()`, is still the crate's cell: one its
  arguments or its type's parameters hold. (Amended: used as a value, a
  std call's `&mut` to a number or a string is a handle on the item, ADR
  0152.)

**A `&mut` to a temporary is to a `let` of its own:** `&mut 3`, `&mut
f()`, `let r = &mut 0;`. The temporary is `let tmp = 3;`, and the `&mut`
names it, as rule 1's does, or is a handle on it where it's kept. Given
to a function, it's a box, `{ value: 3 }`, not copied back: nothing else
can see it.

**A generic `&mut T` is a box or a handle whatever `T` is.** A generic
function is compiled once, and its `T` might be a number, so `*r` is
`r.value` in it. A caller whose `T` is an object gives it a box too, and
takes the value back after. Kept or returned, a generic `&mut T` is a cell
too, as a `&mut` to a number is, and a caller whose `T` is a number has
it as one. For a caller whose `T` is an object, whose own `&mut` to one is
the object, a `&mut T` returned is what's in the cell, `pick(..).value`.
One inside what a generic function takes or gives, a `Vec<&mut T>`, an
`Option<&mut T>`, a field of the crate's own type or a closure's
parameter, is an error for an object `T` for now: nothing converts it.

- **A trait's `&mut self` method, through its dictionary, takes a box** (ADR
  0049), since generic code calls it with its `&mut T`: an object's impl's
  entry takes what's in it, `bump: (self) => cBump_bump(self.value)`. A call
  that knows the impl calls its method as it is, given the object.
- **A trait's default, copied into an impl, takes its `&mut self` as a
  box too:** it's in the dictionary. Calling the impl's own methods, it
  gives an object's what's in the box.
- **A `&mut dyn Trait` gives its `&mut self` methods a box, its pair
  itself:** a trait object's methods are its impl's dictionary's, and its
  pair, `{ impl, value }` (ADR 0049), has a box's `value`. `d.bump()` is
  `d.impl.bump(d)`, and a `&self` method is given `d.value`. Of a `&mut`
  to a number, the pair reads and writes its place, as a handle does:
  `{ impl: i32Counter(), get value() { return n; }, set value(value) { n =
  value; } }`. Of an object, it's `{ value: c, impl }`, and a `&mut` to a
  `dyn` is the pair, as one to an object is the object. A `&mut dyn Sub`
  as a `&mut dyn Super` is a pair on the first's `value`.
- **Not a type parameter that's a JS function or a JS iterator already:**
  one bound by `Fn`, `FnMut` or `FnOnce`, whose `&mut` is the closure, or
  by `Iterator` (ADR 0061).

**A `&mut` to a closure is the closure,** a type parameter bound by `Fn`,
`FnMut` or `FnOnce` too: calling a JS function changes what it captured,
as calling it through the `&mut` does in Rust. `f()`, not `f.value()`.
Assigning a new closure through one is an error.

**Not here:** a `&mut dyn` of std's traits, `Write` or `Iterator`, raw
pointers, and a `&mut` in a `static`.

## Why

- **It's what a person writes.** `x = 5` for `*y = 5`, and an index loop to
  change an array's numbers. A handle, where one's needed, is the object a
  person would make to pass a variable around: React's `useRef` is one.
- **It's exact.** Each form is the place, for as long as Rust lets the
  `&mut` be used, and the borrow checker keeps anything else from using
  the place meanwhile.
- **It's small where it's common.** Most of these tests only hold a `&mut`
  for a few lines, which needs no new shape at all.

## Alternatives

- **A handle for every `&mut`:** one rule, but `y.value = 5` for `*y = 5`,
  where the place itself reads as the Rust does.
- **Boxing every variable a `&mut` is taken to** (`let x = { value: 3 }`):
  ADR 0025's alternative, with every read of `x` a `.value`.
- **A place as a pair,** `[object, "key"]`: small, but `r[0][r[1]] = 5`
  reads worst of all, and a variable isn't a key of anything.
- **A copy of each generic function for each `T`:** `*r` would be the
  place for an object and a box only for a number, but rust-js compiles a
  generic function once, given what depends on the type (ADR 0049).

## Consequences

- **The first two rules are in,** each with its corpus cases, compared
  with native Rust, and its mutations:
  - `mut_ref_local`: a number, a `String`, an `Option` and a field
    through a `&mut` in a variable, one passed on and one reborrowed; an
    index fixed where it's borrowed, `const at = $at(v, i);` and then
    `v[at]`. Reached through a reference that can be assigned again, one
    anywhere but an immutable variable (a `let mut`, a field, an element,
    behind another `&mut`), the place is in the object of that moment,
    kept: `const o = cur;` for `&mut cur[0]`, `const o = h.list;` for
    `&mut h.list[0]`, `const o = refs[0];` for `&mut refs[0][0]`. Rust
    freezes the rest of the path while it's borrowed, but not where a
    reference is.
  - `mut_ref_loop`: `&mut v` and `iter_mut()` of a `Vec`, an array and a
    slice, `continue` and `break`. The loop keeps the collection it starts
    with, `const items = cur;`, if what holds it is assigned again. Of
    `&mut v[a..b]`, it runs from `a` to where `$sliceEnd` says it ends,
    which panics as `$slice` does (`mut_ref_loop_bounds`).
- **A `ref mut` binding of a `let` variable writes it too,** as a `&mut`
  in a variable does, for a value that isn't an object: `if let Some(n) =
  p { *n += 1 }` is `o += 1`. Of an object, its variable may be a `&mut`
  itself, and assigning it wouldn't replace what it points to: that stays
  an error.
- **A trait's `&mut self` method on a number or a `String` is called as a
  function taking one is:** its impl's method takes a box (ADR 0074), so
  `n.bump()`, which resolves to it, boxes `n` and takes it back after
  (`trait_mut_self_value`).
- **A generic `&mut T` given as a parameter is a box** (`generic_mut_ref`):
  `twice(&mut c)` of an object boxes `c` and takes it back, `set(x, v)` is
  `x.value = v`, `t.bump()` of a generic `t` boxes it for the dictionary,
  and a default copied into two impls takes a box in each. Of rustc's 15
  tests stopping at a `&mut T` or a `&mut Self`, the two with a default
  `&mut self` pass; the rest return or keep one, which is a handle's.
- **A `&mut` to a number given where a `T` goes is a box too** (ADR 0074,
  `mut_ref_as_generic`), and one already in a box is the box: an impl for
  `&mut i32`, taking it by value, changes the number. Found by rustc's
  `issue-55809.rs`, which stopped when only a declared `&mut T` was boxed.
- **A `&mut` kept is a handle** (`mut_ref_handle`, `mut_ref_kept`): in a
  struct, written through as it's dropped, chosen by a branch, in a `let
  mut` assigned again, in an `Option` and a `Vec`, returned, and from a
  user `IndexMut`. It's a new kind of JS expression, `Handle(place)`,
  printed as the getter and setter above: its place is read when it's
  used, never before. A `&mut` to one of these values, as a value, is a
  cell, a box or a handle: `*r` of a variable holding one, a field keeping
  one, a branch or a call of the crate's giving one back, is `r.value`. A
  std call's isn't one: `v[i]`'s `index_mut` is the item itself. A call
  whose return type names a parameter's lifetime, `pick(&mut a, &mut b)`,
  is given handles, not boxes copied back before its result is used. A
  `&mut` in a variable (rule 1) kept is a handle on its place. `for r in
  refs` of a `Vec<&mut i32>` isn't an index loop: its items are cells. Of
  rustc's 45 tests stopping at such a `&mut`, 8 pass; one that then
  compiled and gave another answer, `issue-25515.rs`, had an `Rc<dyn Send>`
  of a value with a destructor that never ran, which is refused now, as
  `Box<dyn>` of one is.
- **A cell is what it points at wherever it's compared or shown**
  (`mut_ref_compare`): a variable's place, a box, a handle and a
  temporary's box, alone and in a `Vec`, an `Option` and a struct.
  Formatting, `==`, `Ord`, `sort`, `max` and `contains` look through
  each `&mut` that's a cell, and the fast paths, JS's `===`, `<` and
  `includes`, aren't taken with one. `&y` of a `let y = &mut x` is a
  handle on `x`, as `y` is, and so is `contains(&y)`, which Rust
  reborrows as `&*&y`. `match r { v => *v += 1 }` keeps the cell, and a
  `&v` pattern looks through it. `dedup` and `binary_search` of cells are
  errors for now. Found in review of the handles: each compared or showed
  the cell itself, and gave another answer than Rust's, with no error.
- **A std call's `&mut` is its item** (`mut_ref_std_items`, and the
  diagnostics test): found by rustc's `nll/process_or_insert_default.rs`,
  which passed before the handles and gave another answer after, its
  `Some(value)` of `map.get_mut(&key)` read as `value.value`. The handles
  had also let `get_mut` kept or passed on, `iter_mut().next()`,
  `for_each`, `collect()` and `values_mut()` compile, each reading the
  numbers as cells; these are errors again. An operator's call, `v[i]`'s
  `*index_mut(&mut v, i)`, which THIR marks as not the source's, gives
  its item where it's read or written, as before.
- **A `&mut` to a temporary is a `let` of its own** (`mut_ref_temporary`):
  `&mut 3` in a variable, a pattern's subject, kept, and given to a
  function, which gets a box it doesn't give back. `f::<isize>(&mut
  None)` of rustc's `regions-lifetime-static-items-enclosing-scopes.rs`
  then compiled, and showed `assert_eq!(*o, None)` of a box comparing the
  box: a tuple's parts, `assert_eq!`'s and `match (a, b)`'s, looked
  through `&*o` to `o`. They look through the `&` only now
  (`mut_ref_box_parts`).
- **A `&mut` to a closure is the closure** (`closure_mut_ref`): of a type
  parameter bound by `FnMut`, an `impl FnMut`, a `dyn FnMut` and a function,
  `&mut square`. `f()` calls it, and `call(f)` passes it on. A `dyn FnMut`
  isn't a box (ADR 0072): it's a function, not a value JS can't change.
  Assigning a new closure through one is an error. The 8 of rustc's tests
  stopping at one pass.
- **A `&mut` to an object in a variable is still the object** (ADR 0025),
  and `*r = v` of one still an error: replacing an object whole through a
  `&mut` comes with handles.
- **A generic `&mut T` kept or returned is a cell** (`generic_mut_ref_kept`,
  and the diagnostics test): `result.push(&mut list.value)` of rustc's
  `nll/mutating_references.rs`, `pick(c, a, b)`, `&mut v[0]`, and a
  `DerefMut` of the crate's. `pick(..).value` for a caller whose `T` is an
  object; a `&mut T` to one inside a parameter or the result, found by
  probing, is refused: a generic struct's field built by the caller, a
  `Vec` or an `Option` of them, and a closure's, which generic code gave
  a box of the object, and whose change went to the box, before this.
  `o.as_ref()` and `o.as_mut()` of an `Option` are the `Option`, through
  its cell, and `push_str` writes through a call's cell as `+=` does.
  Found by rustc's tests once they compiled: a `DerefMut` resolved to the
  crate's impl wasn't taken for the crate's, and a default copied into an
  object's impl made `&mut self` a handle on its local, which is refused
  again. Of the 12 tests stopping at a `&mut T`, 8 pass.
- **Anything else stays an error:** a generic `&mut T` to an object inside
  what a generic function takes or gives, and a `&mut dyn` of std's traits.
  (Amended: an object replaced whole through a `&mut` is ADR 0147's, in
  place, without a handle.)
- Most of the 37 tests of `&mut` to a value that isn't an object need the
  first two rules only, and those come first; handles, generic `&mut T`
  and closures follow, each with its corpus cases and mutations.
- **A `&mut dyn Trait` of the crate's is its pair** (`dyn_mut`): of an
  object and of a number, a parameter, a variable, a temporary, one made
  `&dyn`, and upcast to a supertrait: probing found an upcast writing a
  copy of the `value`. A `Box<dyn Trait>` owns its pair's `value`, which its
  `&mut self` methods write. The traits test's mutable `dyn` receiver,
  once an error, compiles. Of rustc's 10 tests stopping at a `&mut dyn`,
  4 pass; 4 are of std's `Write` and `Iterator`.
- Each test that gets further may stop at something else, as rustc's tests
  do; the known failures say where.

## Since

- **Preparation writes a handle**, `{ get value() { .. }, set value(v) { ..
  } }`, its setter a `Prop::Setter`, its parameter `value`, or `newValue`
  where the place reads `value` (`handle_named_value`); the printer prints
  the object. (Amended: the printer wrote it, choosing that name.)


## Amendment: a trait's `&mut self` method as a value

A trait's method of a `&mut` to an object, `Tally::bump` as a `fn(&mut
Tally, i32) -> i32`, was an arrow that gave the method the object as it
is, `(arg0, arg1) => tallyCounter().bump(arg0, arg1)`, where the method
takes a box of it, `{ value }`: a default's `self.value` read `undefined`,
and crashed. Such a method as a value is now the arrow of its call as MIR's
lowers it, which boxes the object, and copies the box back in the arrow
once the call returns, as a call's are after it: a default that replaces
the whole of `*self` replaces the object's contents. One of a `&mut` to a
number, a cell already, a box, is the direct arrow, given as it is. An
arrow that only calls a function of the crate's by name, given its
parameters as they are, is that function, wherever it's made, as
`called_by_name` says: not a runtime helper's, whose arrow names what it's
given by its type. The `mut_method_pointer` corpus case calls a default's
and an impl's, of an object changed in place, replaced, and of a number,
with native Rust.

## Amendment: a `&mut` of one value, and a cell a place holds

- **A `&mut` to a type of one value**, a zero-sized type's (`()`, a unit
  struct, `[S; 1]` of one, `has_one_value`), given where its place isn't
  fixed, an item of what a call gave, `call_and_ref(..)[0].mutate()`, was
  refused, as a box of it couldn't be copied back. None needs to be: no
  write changes one. It's a box of the value, evaluated once, not copied
  back. This replaces the test of a `()`'s place, which it covers.
- **A reborrow of a cell a place holds**, `&mut **u` of a `ref mut u` into
  an `Option<&mut T>`, is that cell, as a variable's is: `return o.value`,
  not a new handle on `o.value.value`. Which places hold a cell, a
  variable's or one a reborrow found, is one list, `cells`, which
  `value_expr` asks.
- The `option_as_mut_generic` corpus case gives a unit struct's `&mut`;
  `ref_mut_of_mut_payload` returns a reborrowed cell.

## Amendment: a `&mut` a call gives inside what it gives

**A `&mut` generic code has as a cell, given back inside what a call
gives, `store.lm_get_mut(i).unwrap().1` of an `Option<(&K, &mut V)>`, is
that cell, kept or handed on as it is**: a part of the call's result,
through fields and constant indices, `$unwrap(..)[1]`, made there once,
as the call's own result is. litemap's `get_mut` hands one on so.

## Amendment: a `&mut` shown is what it points at

Case: A ([0262](0262-when-rust-and-js-disagree.md)): the text is the same;
only the JS reads better.

**A `&mut` formatted, `println!("{r} {r:?}")` of `let r = &mut n`, shows
`n`**: `${n} ${n}`, where it was a handle on `n` held in a variable named
`value` and read through its getter. Two parts make it so:

- A format argument is read as it's shown where it's made, a handle the
  place it's on: through its references, and its pins, counted `Rc`s and
  guards (`shown_through`, the one place `{}`, `{:?}` and a format argument
  all ask; `format_value`'s own read through references went with it). A
  pointer's `{:p}` is its address, as it is.
- A shared borrow of a kept `&mut`, `&r`, which `format_args!` takes, is
  held as a handle on its place, read where it's used, as a shared borrow
  of a place is. Only a shared one: a `&mut` given on, `f(&mut *t)`, is the
  cell it is, not a new handle each time it's read.

`mut_ref_local`, `mut_ref_compare` and `pin_box` show a `&mut` and a
pinned `&mut` so; `function_given_for_a_mut_param` gives a reborrow twice.
Mutations `fmt-arg-through-refs`, `format-without-cells`,
`held-shared-ref-handle` and `held-mut-ref-handle`; `rc_counts` shows a
counted `Rc`'s `to_string()`, which `rc-debug-box` mutates.

## Amendment: a returned `impl FnMut` is its function too

`is_boxable` read a closure's type as it's written, and one returned as
`impl FnMut` is an opaque type, not the closure: its `&mut`, lent to
generic code or to a `&mut dyn FnMut`, was a box of it, `{ value: f }`,
which was called as the function, "f is not a function" (#105). The type
is revealed first, so a returned closure's `&mut` is the function, as a
closure made here is. ADR 0262's case: it threw, so Rust's. Held by
`test/corpus/impl_fn_mut_lent.rs` and the mutation
`boxable-opaque-unrevealed`.

## Amendment: a `&mut` of a field or an item reached another way

`inc(&mut es[0].n)` and `fn first(v: &mut Vec<(i32, i32)>) -> &mut i32 {
&mut v[0].0 }` were refused (#120): the place, `$index(es, 0).n`, isn't a
fixed one, so a box of it couldn't be copied back, nor a handle made.
The object holding the field or the item is the same however it's
reached, and Rust reaches the place where it's borrowed. Given, that
object is named there, `const item = $index(es, 0)`, and the place copied
back through it; kept or returned, it's `$handleOn(object, key)`, the
object reached once, where it's borrowed, the same while the borrow
lasts, so an index past the end panics there, as Rust's does. Held by
`test/corpus/mut_field_given.rs`.

## Amendment: a handle a call made is a place reached another way

Once a field or an item reached another way is named where it's borrowed,
a handle's `value` a call made, `*first_mut().unwrap()`'s, is one of
them: its object, the handle, named there, so the place is fixed. The
branch that gave such a handle on as it was, `h.value`'s `h`, was then
never reached: no place is still a member or an item that isn't fixed
once that's done. It's gone, and a `&mut` of a place that still isn't
fixed, one neither named nor a member or an item, is refused as before.
Its mutation, `mir-handle-boxed-by-value`, went with it. `bump(
row.first_mut().unwrap())` is still `bump($unwrap($mutAt(row, 0)))`:
what MIR moves, the handle, is given as it is before any place is asked.

The `&mut` nothing reads, `let _ = &mut p.y` through `deref_mut`, would
now be made too, `$handleOn(derefMut(p).value, "y")`, where only
`derefMut(p)` is needed; that it isn't is how it reads, so its mutation,
`mir-unread-ref-handled`, is checked by `unread_mut_through_deref`'s JS.

## Amendment: a `&mut` held before a later argument (#280)

`add_to(&mut lanes[index], { index += 1; 10 })` holds its first argument
before the second changes `index`. The held `&mut` became a handle,
`const value = { get value() { .. }, set value(v) { .. } }`, and the call
boxed that handle as if it were the element's object: `$apart(value)`,
then `$assign(value, place.value)`. That threw `TypeError: Cannot use 'in'
operator`, where Rust gives `[0, 10, 0, 0] 2`. A wrong answer, so ADR
0262's "results change" case: Rust's behavior is kept.

A held `&mut` to an item or a field is now its place, fixed where it's
borrowed. The object it's reached through is named once (`fixed_place_of`),
and the place is kept as a reference is, so the call boxes it and writes it
back: `const item = $index(ps, i); i++; const place = { value: item.x };
addTo(place, 5); item.x = place.value;`.

- `test/corpus/mut_arg_before_its_index_changes.rs` checks a `Vec`'s, an
  array's and a field's against native Rust.
- The mutations are `flushed-mut-ref-a-handle` and
  `flushed-mut-ref-unfixed`.

## Amendment: a compound assignment through the `&mut` a call gives (2026-10-29)

`*first(&mut v) += &five`, an operator of a borrowed operand, which MIR
calls, `AddAssign::add_assign(&mut *first(v), &five)`, read and wrote the
place the call gave as written: `first(v).value = (first(v).value + five)
| 0`, so `first` ran twice, printing twice where Rust prints once. A
wrong answer, so ADR 0262's "results change" case: Rust's behavior is
kept. The primitive `*first(&mut v) += five` named the handle already.

What holds such a place, where it isn't fixed and its reading has effects,
is now named where it's reached (`fixed_place_of`), before the operand:
`const item = first(v); item.value = (item.value + five()) | 0;`. A
handle's arm beside it, of a `&mut` given as a value rather than a place,
reached nothing: MIR reborrows every `&mut` it gives the operator, `&mut
*x`, so its place is a reference's; the arm went, with its mutation
`mir-assign-op-handle-refused` (the corpus, with snapshots, and React's
port compiled with a probe in it reached it nowhere).

- `test/corpus/assign_op_through_a_call.rs` checks an `i32`'s `+=`, `-=`
  and `*=` and a `String`'s `+=` of a `&str` and a `&String` through a
  call's `&mut`, a held one and a parameter, against native Rust.
- The mutation is `mir-assign-op-call-place-twice`.

The readability ratchet's `renamed x$1` share rose with it, 668.3 to
668.5 per 10,000 lines, blessed: every one of the nine is the new case's,
whose `main` reaches six places through a call's `&mut`, five compound
assignments and a `bump(first(&mut v), ..)` whose argument is boxed and
written back, each its own `const item`, so five are `item$1` to
`item$5`, as six `*first(&mut v) += five`s already give `value` to
`value$5`. The name is the one `fixed_place_of` gives a place's object;
a program that does one in a scope gets `item`.

## Amendment: a `&mut` read from where one's kept is the object's, not its slot (#466)

`*accounts.get_mut(key).ok_or_else(..)? = Account { balance: 42 }` left
the map's entry as it was: native Rust gives `42`, the JS `0`. MIR moves
the `&mut` out of the `Result`'s payload, `_7 = move (_4 as Continue).0`,
and its JS is that slot, `result._0`; the write was `result._0 = { balance:
42 }`, the payload replaced, the object it holds untouched. So for a
`&mut` in a tuple, `*t.0`, a `Vec` of them, `*refs[0]`, a struct's field,
`*holder.account`, a nested one, `*outer.inner.account`, an `Option`'s
field, `if let Some(r) = slot.current`, one returned in an `Option` by a
method, and `**slot.current.as_mut().unwrap()`: 17 forms, of objects and of
`Copy` structs, gave the old value. A wrong answer, ADR 0262's "results
change" case: Rust's behavior is kept.

The cause was #349's change to [0147](0147-replacing-through-mut.md)
(4bfa4dea9): whether `*r = v` writes the place, `target = v`, or makes the
object `v`, `$assign(target, v)`, was asked of `target`'s JS, any member or
index written as a place. Before it, MIR's answer was asked, `state.refs`;
a member or an index is as much a slot that holds a reference as a place.
MIR answers it again, once for each body: `LocalFacts::place_reference`
(`mir_place_references`) says a `&mut` is the place of what it refers to
where each way it's made is a borrow of a field or an item, `&mut (*x).f`,
a call of `index_mut` or `deref_mut`, `v[i]`'s and a guard's `value`, or a
move or a reborrow, `&mut *r`, of another such. One moved or reborrowed out
of a field, a payload or an item is the reference read from where it's
kept; a parameter's and another call's are the object alone. Only such a
place is written as one, and only where its JS is one, a member or an
index: of a place whose JS is a variable, `if let Some(a) = &mut o` of an
`Option` JS holds as the object, `a = v` would write nothing it refers to.

`v[i] = p` keeps its output, `names[$at(names, 0)] = first`, as do
`lock_destructors`, `dyn_ref_cells` and `generic_deref_mut`.
`mut_assoc_through_dictionary`'s `*first(&mut h) = vec![9]`, a generic
function's `&mut`, is `$assign(first(..).value, [9])` again, as before
#349: a call MIR can't say gives a place, so its object is made `[9]`,
which is the same answer.

- `test/corpus/mut_ref_held_written_whole.rs` checks the 17 forms, a
  direct `Vec` item, an `Option`'s binding and a block's reborrow of a
  field's `&mut`, `*{ &mut *h.account } = ..`, against native Rust.
- The mutations are `held-reference-written-as-its-place`,
  `place-reference-written-as-a-variable` (`mir/assign.rs`),
  `held-reference-a-place`, `reborrow-of-held-a-place`,
  `moved-reference-a-place`, `index-mut-not-a-place` and
  `deref-mut-not-a-place` (`mir/local_facts.rs`), beside
  `place-ref-written-in-place`.

## Amendment: a box a function was given is given on as it is, reborrowed or not (#472)

A function given a box for a `&mut` to what JS can't change in place, a
generic `&mut Self` or a `&mut u32` (ADR 0074), gives it on as it is where
what it calls takes one: MIR built of the crate's own reborrows it,
`items(move _3)` of `_3 = &mut (*_1)`, whose place is the box's `value`,
and `boxed_args` gives the box itself. A library's optimized MIR, the one
a consumer compiles its code from (ADR 0914), has no reborrow:
`items(copy _1)`, the `&mut` itself, which `boxed_args` took for an object
to box, and boxed again, `SelfBounded.items({ get value() { return self; }
.. })`. So a consumer's instance of a library trait's `&mut self` default,
arrayvec's `try_push` as rust_decimal or a program compiles it, read
`items` of that box's box: `undefined.length` threw where native Rust runs.
A wrong answer, ADR 0262's "results change" case: Rust's behavior is kept.

**A copy or move of a box the function was given is a `&mut` to its place,
the box's `value`, as its reborrow is:** given where a box goes, the box,
`SelfBounded.items(self)`, `addOne(n)`; where an object goes, its
`value`.

- `test/crates/pairs/library_default_mut_self_instance`, against native
  Rust: a library trait's `try_push(&mut self, ..)` calling `self.items()`,
  and a `&mut u32` given on to a private function, each compiled by a
  consumer that gives a value with a destructor.
- Mutation `given-box-boxed-again` (`mir/assign.rs`).

## Amendment: any `&mut` to a cell held as a value is given on as the box it is (#476)

The amendment above gave on as it is only a box the function was given, by
its name (`naming.boxes()`). smallvec's `extend`, which a consumer giving
it a value with a destructor compiles from smallvec's optimized MIR (ADR
0914), destructures `triple_mut()`'s `(ptr, len_ptr, cap)` and gives
`len_ptr`, a `&mut usize`, to `SetLenOnDrop::new`: `move _7` of a local
that holds the box, no parameter's. `boxed_args` boxed it again as if it
were the place, `SetLenOnDrop.new({ .. set value(value) { lenPtr = value;
} })`, and the program threw, "Assignment to constant variable", where
native Rust runs. ADR 0262's "results change" case: Rust's behavior is
kept.

**A value given for an argument whose type is a `&mut` to what's a cell
(`is_cell_pointee`), a generic `&mut Self` or a `&mut usize`, is the box
itself, a `&mut` to its place, the box's `value`, as its reborrow is**, by
the argument's type, whatever holds it: one the function was given, a
tuple's field, a call's result. The rule by the box's name is gone, as
this covers it.

- `test/crates/pairs/mut_ref_of_tuple_given_on`, against native Rust: a
  library's `extend` giving a tuple's `&mut usize` to a guard that writes
  through it as it's dropped, compiled by a consumer; and
  `library_default_mut_self_instance`, as before. The crate corpus's
  smallvec probe runs the same as native.
- Mutation `given-box-boxed-again` (`mir/assign.rs`), retargeted to the
  rule, held by both pairs.

## Amendment: a copied default's generic `&mut self` (2026-11-06, #815)

The rule that gave a resolved impl method's `&mut` of a type parameter
that's a JS iterator or function the place itself is gone, with its
mutation `generic-iterator-ref-boxed-for-impl`. A copied default's `Self`
is its impl's, lowered in its terms (#803), and the rule changed no JS
anywhere. The copy-back a `&mut` method made a value runs in its arrow
changes only JS (`mut_method_pointer.rs`): the callee changes the object
in place, so `$assign(a, self.value)` copies an object onto itself. Whether
to drop it is a choice of output form, left to the user.

## Amendment: a write from MIR to text a `&mut` gives writes the cell's value (#1026)

Case ([0262](0262-when-rust-and-js-disagree.md)): R. Results changed: a
body lowered from its MIR alone, a library's impl its consumer compiles
(ADR 0914), given a `&mut String` as it is, `copy _1` of `push(&mut
self)`'s receiver, wrote `string += "<"`, the cell's variable, where its
THIR writes `string.value += "<"`; and `Display::fmt(&x, self.0)` of a
`Formatter` a struct holds, `Quoted`'s `write_str`, wrote `quoted[0] +=
..`. What a library's `impl AddAssign<Tag> for String` pushed and what
`Quoted` wrote were lost. Both read the place they write through its
references (`text_place`), as a value of its type is. Pair tests
`library_string_pushed_through_a_reference` and
`library_writers_given_options`'s `Message`; mutation
`text-place-through-a-cell-unread` (`lower/mir/std_calls.ts`).

## Amended (2026-11-10, #1109): a held box is given on by the one route that gives a value as it is

#472's box a function was given, held as a value, `items(copy _1)` of a
library's optimized MIR, was made a `&mut` to its place, `box.value`, so
the call found the box again (`box_of_place`) or, where it didn't, made
another of the place and copied it back: a library's function as a value,
`let add = dep::add_to::<u8>`, gave its arrow's box as `{ value:
total.value }`, copied back once the call returned. Since an object's
`&mut` where generic code has its box is an in-place cell (ADR 0454,
amended), a value that's neither is given as it is, so the box is given
on as it is with no step of its own: `(a, b) => Dep.addTo(a, b, ..)`.
Case ([0262](0262-when-rust-and-js-disagree.md)): no difference; no
snapshot changed, the corpus and every crate pair agree with native Rust.
The crate pair `fnvalue` now keeps the value, called twice and given on.
The mutation `given-box-boxed-again`, of the conversion, and
`called-value-copy-back-outside`, of the arrow's copy back, which no
arrow makes now (its arguments are its parameters' values, never a
place), are retired; one that made a place to copy back would be an
internal error, asserted, not a copy back nothing reaches.

## Amended (2026-11-11, #1309): a method std's impl for a `&mut W` passes on is `W`'s

A std trait's method called on a `&mut` to a local that holds a `&mut`,
`let r = &mut by; r.write_str("a")` of `by: &mut String`, is MIR's
`<&mut String as fmt::Write>::write_str(copy r, ..)`: its `Self` is the
`&mut String`, its receiver the `&mut &mut String`. The recognition
peeled `Self` to `String` and wrote to the receiver's place, `by`, one
dereference short: `by += "a"` replaced the cell `by` holds with text,
and `s` was never written (a wrong answer), and a `&mut &mut Vec<u8>`'s
`write_all` threw `result.push is not a function`. std's impls of
its traits for a `&mut W`, `impl<W: Write + ?Sized> Write for &mut W`
and `Read`'s, `BufRead`'s, `Seek`'s, `fmt::Write`'s, `Hasher`'s and
`Iterator`'s, pass each method of `&mut self` they write on to
`(**self)`'s, its other arguments as they are. So a call of one, a std
trait's method of `&mut self` whose `Self` is a `&mut W` and that
resolves to a method std's impl writes (`passed_through_mut_ref`), is
`W`'s, given `*self`, the `&mut W` its receiver is of: `by.value +=
"a"`, `held.push(122)`. A method the impl leaves its trait's default,
`find`, which runs of the `&mut W` itself, stays the impl's; so does one
of `self`, an iterator's `fold`, which std's impl makes of `I`'s
`try_fold`, and one of `&self`, `len()`'s, `cmp`'s and `eq`'s, whose
receiver, a `&&mut I`, the lowering reads as it is, and whose `other`
std passes on as `*other`, as the corpus's `by_ref_lends`,
`ordered_searches` and `mut_ref_compare` showed where they weren't.
Case ([0262](0262-when-rust-and-js-disagree.md)): results change, so
Rust's behavior. Corpus case `std_method_of_a_mut_to_a_held_mut` (a
`String`, a `Vec<u8>`, a struct's field, an `Option`'s payload, a reader
of bytes, an iterator, and a crate's iterator's `fold` through a `&mut`
and its `find` through a `&mut` to a `&mut`, each of which writes its
own); mutations `passed-on-receiver-not-read-through`
(`lower/mir/dispatch.ts`), `passed-on-of-shared-self`,
`passed-on-of-any-self` and `passed-on-a-default`
(`lower/recognition/std_items.ts`).

## Amended (2026-11-11, #1278): a std iterator method of a `Box<I>` is `I`'s

`next()` of a `Box<I>` of a sized `I`, `let mut it =
Box::new(v.into_iter().map(f)); it.next()`, is MIR's `<Box<I> as
Iterator>::next(&mut it)`. Its receiver, the `&mut Box<I>`, is a place's
handle, `{ get value() { return it; } .. }`. The lowering stepped that
handle as the iterator and threw `it.next is not a function`, where
native Rust runs. `size_hint()` and `next_back()` were refused, and the
trait's defaults of a box's value, `boxed.take(2)`, threw `boxed.take
is not a function`. Case ([0262](0262-when-rust-and-js-disagree.md)):
results change, so Rust's behavior.

A `Box<I>` is its `I` in JS. std's `impl Iterator for Box<I>`, and its
`DoubleEndedIterator` and `ExactSizeIterator`, pass each method they write
on to `(**self)`'s, as std's impls for a `&mut W` do (#1309 above). So a
std iterator method whose `Self` is a `Box<I>` of a sized `I` is `I`'s
(`passed_through_box`, recognition's, beside `passed_through_mut_ref`;
both ask `std_impl_writes`). Of `self` and `&self` that holds of the
trait's defaults too, `take(n)`, `map(f)`, `sum()`, as the box's value is
`I`'s. Of `&mut self` it holds only of what std's impl writes, not
`by_ref()`. And a method of `self` whose `Self` is a `&mut Box<I>`,
`(&mut boxed).take(1)`'s, is the `&mut I`'s. The dispatch,
`mir_call_values_of`, gives `I`'s method the receiver as `I`'s: a box or
a `&Box<I>` as it is. A `&mut Box<I>` is given as what the box holds, its
cell's `value` (read beneath a `$lent`, `read_beneath_lending`, the
iterators' owner's), where a `&mut I` is that value, an iterator's or an
object's: `$rangeNext(boxed.value)` of a `&mut Box<Range<i32>>`
parameter. It isn't rewritten where a `&mut I` is a cell. A `Box<dyn
Iterator>` is left as it was.

Left as it was: `by_ref()` of a `Box<I>` lends the box's `&mut`, the cell,
as an iterator, so `boxed.by_ref().take(2)` throws. A `&mut Box<I>` is a
cell where a `&mut I` is the iterator itself (ADR 1086's #1222: a box's
`&mut` is written whole as a cell), and that form is a decision of its
own, not this one's. Since decided: ADR 1086's amendment of #1314, a
`&mut Box<I>` of an iterator is what a `&mut I` is.

Corpus case `boxed_iterator_stepped_as_what_it_boxes`: a `Box<Map<..>>`'s
`next`, the crate's own iterator's `next`, `size_hint` and `nth`, a
range's `next_back`, `(&mut boxed).take(2)`, a generic `Box<I>`, a
`Chars`' `last`, `take`, `map`, `for` and `sum` of a box, a `&mut Box<..>`
parameter, and a `Box<dyn Iterator>`, against native Rust in both builds.
The rest of the corpus is unchanged. Mutations
`box-iterator-not-passed-through`, `box-iterator-defaults-not-passed-through`,
`box-iterator-of-a-mut-ref-not-passed-through`
(`lower/recognition/std_items.ts`) and `box-receiver-cell-unread`
(`lower/mir/dispatch.ts`); `passed-on-a-default` refitted.

## Amendment: a `&mut` of a `&mut [T]` is a cell of its view (#1282)

A `&mut [T]` is a view of its array's items (ADR 0335), and a `&mut` to it
was left out of the cell form: a slice "may be a view of part of an array,
split through a held `&mut` as it is". So `&mut &mut [u8]` was refused,
1,050 of the Crater's tests (bytes, miniz_oxide, httparse), though it's
std's own idiom for a cursor over a buffer: `Write for &mut [u8]` writes
its slice and re-points it, `*buf = &mut take(buf)[n..]`. It's a cell now,
as a `&mut &[T]` was: `{ value: view }`, a write through it writes what
the view's over, `b.value[i] = v`, and a write of the whole re-points it,
`b.value = $view(taken, n)`, each the caller's, its box copied back as any
cell's. Case C of ADR 0262.

## Amendment (2026-11-13, #1601): a `Box` of the crate's iterator passes on what std's does

Case ([0262](0262-when-rust-and-js-disagree.md)): preserve. #1278 passed
each method of a `Box<I>` taken by value or by `&self` on to `I`'s, a
default's too, `count()`, `fold()`, `sum()`: right of std's iterators,
which write none of those apart from their `next`'s, and wrong of the
crate's, whose own `count` and `fold` std's `impl Iterator for Box<I>`
never calls. It writes `next`, `size_hint`, `nth` and `last`, and
`next_back`, `nth_back` and `len` (alloc/src/boxed/iter.rs); the rest
are the traits' defaults, stepped by `next`. `Box::new(Up(0, 3)).count()`
called `Up`'s own `count`, `sum()` its own `fold`; and generic code's
`Box<I>` was given `Up`'s value as it is, which it stepped as plain data,
`count()` of its two fields, `2` where native Rust gives `3`.

`recognition::iterator_held` is the iterator a type steps, through
references and `Box`es, the one answer of which impl its steps reach,
and `BOX_PASSES_ON` what a `Box` passes on to it: `own_method` finds the
crate's own of no other through a `Box`, so `Box::new(Up(..))` is
`$iterator(value, upIterator_next)`, its `nth` and `last` its own, its
folds and `count` std's by `next`. `passed_through_box` passes a
default on to `I` only where `I` isn't the crate's iterator; generic
code's `Box<I>` is given the box of it as a JS iterator, as an `I` is
(`given_iterators`), not held as it is (`given_as_it_is`'s `inside`).
Held by `test/corpus/boxed_iterator_steps_as_std_box_does.rs` against
native Rust in both builds, every other snapshot unchanged; mutations
`box-user-iterator-default-passed-through`, `box-passes-on-every-own-step`,
`box-iterator-not-held`, `box-param-not-given-a-js-iterator` and
`box-param-held-as-it-is`; `box-iterator-defaults-not-passed-through` and
`given-as-it-is-not-in-input` re-anchored.

## Amendment (2026-11-13, #1611): generic code's `Box<I>` of an `I` held as it is

Case ([0262](0262-when-rust-and-js-disagree.md)): preserve. Of generic
code's `Box<I>` whose `I` it holds as it is with its dictionary, as an
`impl Is<Box<I>>` gives it (#966's shape), a default, `count()`, was
passed on to `I`'s, its caller's dictionary's own `count`; and the
analysis, which found no step of `I` through the box, gave it no
dictionary, so its value was stepped as a JS iterator it isn't, `count()`
of `Up(0, 3)` its two fields, `2` where native Rust gives `3`.

A step of a `Box<I>` is a step of its `I`, as the analysis now reads it
(`iterator_held`); a `Box<I>` of an `I` held as it is is held as it is
too (`iterator_given_as_it_is`), stepped by `I`'s dictionary limited to
what std's `Box<I>` passes on (`iterator_evidence`,
`boxed_iterator_dictionary`, `BOX_PASSES_ON`): `$given(b, { next:
IIterator.next, sizeHint: IIterator.sizeHint, nth: IIterator.nth, last:
IIterator.last })`; and `passed_through_box` passes no default on to a
type parameter, whose caller's dictionary may carry the crate's own.
Held by `test/corpus/boxed_iterator_steps_as_std_box_does.rs`, its
`impl Is<Box<I>>` calls, against native Rust in both builds, and the
metamorphic net's `impl-owned` rewrite of it, off
`test/metamorphic-known.txt`; mutations `box-param-default-passed-through`,
`box-param-evidence-unmade`, `box-param-not-held-as-it-is`,
`box-step-of-its-param-unrecorded` and `box-dictionary-passes-folds`; 2
re-anchored.

## Amendment: a `&self` method std's `&mut W` impl passes on (2026-11-14, #1709)

`finish()` of a `&mut` to a hasher, which Rust finds in std's `impl Hasher
for &mut H` as it takes `&self`, went through that impl's dictionary,
`$throughBox`, generic code's reading of a `&mut` as its box: where the
caller knows the type, the `&mut` is the hasher itself, and the call threw
a `TypeError`, for the crate's own hasher in any build and for std's where
its recognizer is off. `passed_through_mut_ref` now passes on a method of
`&self` too, where no other input nor the output names `Self` (not `cmp`'s
`other`) and the trait is no iterator's (`len()`'s `&&mut I` the lowering
reads as it is, ADR 0061), and the dispatch takes it only where the `&mut
W` reads as `W` itself, an object's, not a number's cell. The call is `W`'s
own, `fnvHasher_finish(r)`. Held by corpus
`own_hasher_finished_through_its_mut`, native-compared; mutations
`shared-receiver-not-passed-through` and
`shared-receiver-passed-through-a-cell`, caught, and `passed-on-of-any-self`
and `passed-on-of-shared-self` retargeted, caught. A `&mut &mut` to the
crate's own hasher, whose `&mut` is a cell, is still refused, as before
(#1724).

## Amendment: through each `&mut` std's impl only forwards (2026-11-14, #1724)

`finish()` of a `&mut &mut` to the crate's own hasher finds std's `impl
Hasher for &mut H` twice over, and was refused: the pass-through went one
`&mut` deep. `passed_through` (`mir/dispatch/passed_on.rs`) now peels each
`&mut` whose impl is std's forwarding one, as `passed_through_mut_ref`
says at each level, and the call is that of the deepest `W` it can be:
of `&self`, where the `&mut W` reads as `W` itself, or, where `W` is a
reference, the crate's own `impl Hasher for &mut Tally`'s, the `W` the
place holds, whose `&W` is the `W` itself, never a copy. It never peels
past an impl that isn't std's: that impl is the call's. A `&self`'s
receiver, a temporary `&` of the `&mut`, `_10 = &_3`, read through more
than once, is read from what it borrows, `_3` (`lent_by`), not through the
temporary, which read one `.value` too many; read through once, it's read
through the temporary as before, as `_3` may be no JS name (the `&mut`
matrix's `{:?}` of a struct a closure captures). Held by corpus `hasher_finished_through_a_mut_of_its_mut`,
native-compared; mutations `passed-on-one-level-only`,
`shared-receiver-read-through-its-temporary`, `reference-w-not-passed-on`,
`lent-place-read-through-once-only` and `lent-place-read-through-always`,
caught, and `passed-on-receiver-not-read-through` and
`shared-receiver-passed-through-a-cell` retargeted, caught. Generic code
given the crate's own `&mut Tally` hasher, `"text".hash(&mut t)`, is still
refused (#1730).

## Amendment: a `&self` method through a `&mut` to a `Box` of an object (2026-11-18, #2037)

`finish()` of a `r: &mut Box<DefaultHasher>`, a local's `&mut` or a
parameter's, finds std's `impl Hasher for &mut H` of `H` the box, of
`&self`. The pass-through (#1709) took it only where the `&mut W` reads as
`W` itself, and a `&mut` to a `Box` of a hasher is a cell of the box
(`MutRefForm::Box`), so it was refused, naming #2037 since #1493.

#1724's test already takes a cell where the `W` its place holds is never
a copy: a reference, whose `&W` is the `W` itself, read once more through
`lent_by`. A `Box` whose `&mut` to what it holds reads as that itself, an
object's, is the same: in JS the box is the object, so the place's `*r`
is the hasher, never a copy. `passed_through`'s `deepest` takes it, and
std's `Box<H>` then passes the call on to `H`'s own (`passed_through_box`,
ADR 0463, amended). A `Box` of what a `&mut` holds in a cell, a number's,
isn't read through.

Case C of ADR 0262: results change. Corpus case
`hasher_written_through_a_box` gains `r.finish()` of a local's `&mut`, a
`&mut Box<DefaultHasher>` parameter's, and the crate's own `Tally` in a
`Box`, whose `finish` reads the sum and count written through the `&mut`,
`6002`, then `15003` through a parameter and after it, which a copy would
have left at `0`. It runs against native in both builds.
`hasher_finished_through_a_mut_box_refused` goes, as does the refusal and
its mutation `box-hasher-mut-finish-unnamed`. Mutation
`box-hasher-shared-not-read-through` is new, and caught.

## Amendment: `max` and `min` of `&mut`s give one of them back (2026-11-20, #2188)

`ra.max(rb)` of two `&mut i32` printed `undefined` where native prints
`2`, and `*rc.min(rd) += 10` threw a `TypeError`. `x == &mut 1` and `p > q`
of cells compare what they point at by calling the pointee's method with
what each points at, `Ord::max::<i32>` here, which `Math.max` lowered of
the handles themselves. That's right of a method that reads them through
`&self`, `cmp` and `lt`, and wrong of `max`, `min` and `clamp`, which take
the `&mut`s themselves and give one back: std's `Ord for &mut A`, whose
`max` is `other < self`, compared through the references, the chosen one
given.

A comparison of cells is now `cells_compared`'s
(`mir/dispatch/cells_compared.rs`, split from the dispatcher, whose
`mir_call_values_of` it shortens to 202 lines). One `ordering_call`
recognises as `max` or `min` is written in place by it,
`(rb.value < ra.value ? ra : rb)`, with no dictionary, whose `PartialOrd`
of a `&mut` would read it as generic code's box. Recognition takes a
`Self` for a number's own method past its shared references alone,
`mut_refs::past_shared_refs` (the rule `adapted_part` held, renamed for
it): a `&mut`'s JS is its handle. `ordering_call` and `classify_trait_method`
both ask it, one answer to one question; `classify`'s is read today only
where nothing tells `MaxOf` apart from none, so it has no mutation of its
own: one would survive, not caught by any output. `cmp::max(&mut a, &mut
b)` is the same. `clamp` of cells, whose helper is given their
`PartialOrd`, is refused where it's called: "rust-js does not support
`clamp` of `&mut` references yet: it gives one of them back, which its
helper can't". An object's `&mut` and a generic function given `&mut`s
are refused, as before.

Case C of ADR 0262: results change. Corpus case `ord_of_mut_refs` runs
`max`, `min`, `cmp`, `cmp::max` and `cmp::min` of `&mut` numbers, and
`min` of `&mut String`s, against native; diagnostics' "clamp of &muts to
numbers is refused where it's called" and the guide's limitations hold
the refusal. Mutations `max-of-mut-refs-their-pointees`,
`clamp-of-mut-refs-given-its-helper` and `ord-of-a-mut-ref-a-numbers` are
new, and caught; `mir-cell-compare-handles` follows the block to
`cells_compared.rs`.

## Amendment (2026-11-24, #2191): `clamp` of `&mut`s compiled

`clamp` of `&mut`s to cells, std's `Ord for &mut A`'s default `clamp`,
gives back the chosen `&mut` as `max` and `min` of them do: `$clampBy` is
given the three handles and an order of what each points at, `{ le, lt,
gt }`, each an arrow comparing their pointees by `operator_value`, as
`max` and `min` compare them (`ordering.rs`' `cell_order`). Its bounds the
wrong way round panic as the default does, `assertion failed: min <=
max` at std's `ordClamp` line, of a `&mut char` too: `Ord for &mut A`
writes no `clamp`, so a `char`'s own message isn't its. The refusal, its
diagnostics test and the guide's limitation go. Corpus
`clamp_of_mut_references_gives_back_the_chosen`, native in both builds
and under every metamorphic rewrite; mutations
`clamp-of-cells-compares-handles`, `cell-order-lt-is-gt` and
`clamp-of-mut-char-shows-a-char`, and `clamp-of-mut-refs-given-its-helper`
retired with the refusal it held.

## Amendment: a `&mut` to a function is the function at any depth (2026-12-06, #2704)

Generic code declaring `f: &mut &mut F` of an `F: FnMut(..)` was refused
where it's declared, "values of type `&mut &mut F`", whatever it was
given, a plain closure too; and so a `&mut &mut dyn FnMut`. A `&mut F` of
a function-bound `F` is the function (above, and ADR 0454's #1909 and
#2698), but `is_callable` (`representation.rs`), asked what's a JS
function, answered of `F` and not of the `&mut F` a second `&mut` is to,
so `unsupported_in` (`support.rs`) found no form for the outer one.

Now a `&mut` to a function is a function, `is_callable` of `&mut T` being
`T`'s, at any depth: `fn call_deep<F: FnMut(u32) -> u32>(f: &mut &mut F)
-> u32 { f(4) }` is `function callDeep(f) { return f(4); }`, given the
closure as it is, `callDeep(closure)`. What's given for it through a box,
`call_deep(&mut &mut boxed)` of a `Box<dyn FnMut>`, is the function read
through each boxed `&mut`, as ADR 0454's `called_param` names `F` of `F`,
`&mut F` and now `&mut` to that at any depth (`mut_refs/given.rs`): so
`call_deeper(&mut &mut lent)` of a `lent: &mut Box<..>` and a
`&mut &mut &mut F` is `callDeeper(lent.value)`. Where `F` escapes, given
back as a `&mut F`, the box is refused as #2698's is.

A write of the whole through more than one such `&mut`, `**f = g` of
generic code's `f: &mut &mut F`, can't be kept: each `&mut` is the
function, which has no place JS could write, as `*f = g` of an `f: &mut F`
has none and is refused (above). It's refused too, "assigning a whole
value through a `&mut`" (`mir/assign.rs`): a place written whole that's
two or more `Deref`s each through a `&mut` its form says is the value
itself (`MutRefForm::is_the_value`), whose JS is a variable. Not one
`Deref` of a variable that names another's place, `*rr = &mut c2` of an
`rr = &mut r`, which writes `r`, as before. The same rule refuses a wrong
answer found beside it, outside generic code: `**rr = make(100)` of an
`rr: &mut &mut` to a closure gave `r`, the `&mut` it went through, the new
function, and the closure kept the old one, printing `1` where native
prints `100`, in both builds. A struct's field of a `&mut` to a closure
written whole, `*h.f = g`, writes the field's in-place cell and is lost
alike, a `$cellOf(c1)` and not a `Deref` of a variable: filed as #2740.

ADR 0262's case C: results change, Rust's kept. Held by the corpus case
`fn_mut_ref_of_a_mut_ref_in_generic_code.rs`, refused on main in both
builds and native-equal after in both: the issue's program; `&mut &mut F`
and `&mut &mut &mut F`; a `FnMut` with state, seen after; `Fn` bounds, of
`&mut &mut F` and of `&mut &F`; an `FnOnce`'s given the `&mut`; a reborrow
given on through a chain of helpers; called in a closure, inside an
`Option`, and given back; given a closure, a function item, a `fn`
pointer, a `Box<dyn FnMut>`'s `&mut` and one a `&mut` holds, a `&mut dyn
FnMut` and generic code's own `&mut F`; and a `&mut &mut dyn FnMut`. The
pair `library_fn_through_a_mut_ref_of_a_mut_ref`, a library's generic code
given its consumer's closure, function and boxed function, was refused
before. `fn_written_whole_through_a_mut_ref_of_a_mut_ref_refused.rs`
(refused before at its signature) and
`closure_written_whole_through_a_mut_ref_of_a_mut_ref_refused.rs` (the
wrong answer before) hold the refusal. Mutations
`mut-ref-to-a-function-not-callable`, `fn-called-param-one-mut-ref-deep`
and `whole-write-through-values-unrefused` are new; #2698's
`fn-mut-ref-of-f-given-its-box` and `mir-whole-assign-through-mut` are
retargeted; all caught. A `&mut &mut
I` of an `I: Iterator` is no function and stays as it was.

## Amendment: a whole write through a `&mut` with no place to keep it, wherever the `&mut` is held (2026-12-06, #2740)

A struct's field holding a `&mut` to a closure, written whole through,
`*h.f = make(100)`, gave the closure's variable nothing: the field, generic
code's box (#1405), held the closure's in-place cell, `$cellOf(c1)`, whose
`value` set `$assign`s the function and changes nothing, so `c1` kept the
old function, `1` where Rust prints `100`, in both builds. The rule above
refused `*r = g` only where the JS written was the `&mut`'s own variable,
and #2704's where the place was all `Deref`s: a JS shape, which missed
each other holder of the `&mut`. Probed beside it, each a wrong answer in
both builds: a non-generic struct's `&mut fn` field, which holds the
function itself, `h.f = hundred`; a nested struct's field; a tuple's part,
`t[0] = ..`; an `Option`'s payload bound by `if let Some(f) = o`, `o = ..`
of a `const`; and generic code's `*h.f = g` of an `F: FnMut`. And a
`RefCell`'s guard written whole through a field's or a tuple's `&mut`,
`*h.g = b.borrow_mut()`, which released the first cell and gave the field
the other guard while the variable still guarded the first: a panic,
"already mutably borrowed", where Rust writes the other cell.

Two ways were open: refuse the write, as the variable's `*r = g` is; or
make the field's cell one whose `value` set writes the caller's variable.
The second has a precedent, a `&mut Box<dyn FnMut>`'s cell of its
variable, but it would be a new form of a `&mut` to a function for every
holder, a field of a non-generic struct holding the function itself, a
tuple's part, an item, an `Option`'s payload, each made where the `&mut`
is taken, and calls through it read through a cell; and the guard's has
no such cell. So it's refused, the rule made one, keyed on the form and
on what the walk of the place reached, never on the JS written:

- `MutRefForm::written_whole_has_no_place` (`representation/mut_ref.rs`)
  says of which forms a whole write through a `&mut` read as a value has
  no place JS could keep it in: the value itself, a function or what's
  stepped as itself, and a guard, its cell's object (ADR 0328); a box's
  `value`, an object written in place and a value given as it is have one.
- `mir_place_reached` (`mir/places.rs`) says, beside the place's JS,
  whether the `&mut` its last `Deref` goes through is read as the place
  it's to: `Value::Ref`, an alias `r` names `c` by, a closure's capture of
  its variable's place, `|| g = make(100)`; or a `&mut` MIR makes as its
  referent's place (`place_reference`, #466) held as that place's JS, not
  read as a variable of its own (`read_local_value_by`, temporaries.rs),
  `*held.borrow_mut() = other` of a `RefCell` of a type parameter's
  iterator, `held = other`. A `let r = &mut s.f` is MIR's place too, but
  its variable holds the function read, so `*r = make(100)` is refused,
  as before.
- `mir_assign` (`mir/assign.rs`) refuses a whole write, "assigning a whole
  value through a `&mut`", through a `&mut` of such a form not read as its
  place, wherever the `&mut` is held: a variable, a field, a tuple's part,
  an item, a payload, or another `&mut`. It replaces both the variable's
  check and #2704's all-`Deref`s one, which it covers.

ADR 0262's case D for the writes refused: Rust's behaviour can't be kept
in JS's form of these `&mut`s. Calls through each holder, a `Box<dyn
FnMut>` written whole through a field's or a tuple's `&mut` (a box, which
writes its variable), an iterator object's written in place, and a
closure's write of the function it captures, compile as before.
Generic code of an unbound `T` writing a function's `&mut` whole, `*r = v`
of a `&mut T` given `$cellOf(c)`, is a box's write in generic code, its
loss at the crossing, which gives the function an object's in-place cell:
filed as #2743.

Held by seven corpus cases, each compiled on main in both builds to a
wrong answer, refused after: `closure_written_whole_through_a_fields_mut_ref_refused.rs`
(the issue's program), `..._a_nested_fields_mut_ref_refused.rs`,
`..._a_tuples_mut_ref_refused.rs`, `..._an_options_mut_ref_refused.rs`,
`fn_written_whole_through_a_fields_mut_ref_refused.rs`,
`closure_field_written_whole_in_generic_code_refused.rs` and
`guard_written_whole_through_a_fields_mut_ref_refused.rs`; by
`closure_written_whole_through_a_fields_borrow_refused.rs`, refused before
as after; and by `fn_mut_refs_held_and_called_beside_whole_writes.rs` and
`iterator_in_a_ref_cell_given_generic_code.rs`, native-equal before and
after, of what's kept. Mutations `held-mut-ref-reached-as-its-place`,
`whole-write-through-its-place-refused`,
`place-reference-held-as-its-place-refused`,
`place-reference-read-by-name-as-its-place` and
`written-whole-guard-has-a-place` are new; `mir-whole-assign-through-mut`
and `whole-write-through-values-unrefused` retargeted, and the finds of
`field-value-always-spilled` and `pointed-local-value-whole` follow their
lines; 9 of 9 caught.

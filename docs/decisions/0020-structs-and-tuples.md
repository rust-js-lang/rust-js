# 0020. Structs are objects, tuples are arrays

Status: Accepted. Extends [0013](0013-fieldless-enums.md) to types with fields.
(Amended: an array of what's changed in place contains it too; amended
again: what React keeps and gives again is copied where it's changed, #1723.)
Amended by [0443](0443-a-value-a-caller-may-leave-out-is-an-option.md): a `()`
as a `dyn` JS is given the value of is an array too, `useEffect(f, [])`.
Amended by [0775](0775-a-unit-given-to-js-is-undefined.md): a `()` given to
JS is `undefined`, as everywhere, and `[]` only where it's a list of none,
rest arguments' or a hook's dependencies'.
Amended by [0674](0674-a-struct-literals-fields-are-in-the-order-written.md): a
struct expression's object lists its fields as written, then what `..base`
fills, the order Rust evaluates them in, so none is set aside to keep it.

Case: C, A, B, D ([0262](0262-when-rust-and-js-disagree.md)).

## Context

Structs and tuples need a JS form. ReScript's answer, checked in its compiler
tests (rescript-lang/rescript at `5b00bcf`), is one rule: **use the plainest
JS value that the type checker already makes unambiguous**. Types are erased,
so a value only needs enough shape to tell cases apart at runtime:

| ReScript | JS |
|---|---|
| record `{x: 1, y: 2}` | `{x: 1, y: 2}` |
| tuple `(1, "a")` | `[1, "a"]` |
| variant without payload, `Red` | `"Red"` |
| variant with payload, `Circle(1.)` | `{TAG: "Circle", _0: 1}` |
| `None`, `Some(5)` | `undefined`, `5` |

Rust adds a problem ReScript doesn't have. **Rust structs are values; JS
objects are references.** In ReScript, records are immutable unless a field
is marked `mutable`, and sharing one is ML semantics. In Rust:

```rust
let a = Point { x: 1, y: 2 };   // Point: Copy
let mut b = a;                  // a copy
b.x = 5;                        // `a.x` is still 1
```

The naive JS, `let b = a; b.x = 5;`, changes `a` too.

## Decision

**Representation.**

| Rust | JS |
|---|---|
| `struct Point { x: i32, y: i32 }`, `Point { x, y }` | `{ x, y }`, fields in the order written (ADR 0674) |
| `struct Size(u32, u32)`, `(a, b)` | `[a, b]` |
| `struct Marker;` | `undefined`, like `()` |
| `p.x`, `t.0` | `p.x`, `t[0]` |
| `p.x = v`, `p.x += v` | `p.x = v`, `p.x = p.x + v \| 0` |
| `Point { x, ..base }` | `{ x, y: base.y }`: every field written out |

The declarations themselves emit nothing, as for enums (0013).

**Patterns.** A struct or tuple pattern tests each field: `Point { x: 0, .. }`
is `p.x === 0`. An immutable variable bound into a subject that can't
change while it lives doesn't get a JS variable. It just names the place
it matched, as in ReScript: `Point { x, y } => x + y` becomes `p.x + p.y`.
Other variables get their own `const` or `let`.

A subject can't change if it's a `const` holding the scrutinee, or an
immutable variable that is `Copy` or holds nothing changed in place.
Immutable alone isn't enough, because a move can hand the object to a
`mut` variable:

```rust
let Rect { origin: Point { x: before, .. }, .. } = r;
let mut s = r;       // same JS object as `r`
s.origin.x = 0;      // `before` must still be the old value
```

So there `before` is `const before = r.origin.x`, read before the move. `match (a, b)` tests `a` and `b`
directly, without building the array. `let` and parameters take the same
patterns: `fn f((x, y): (i32, i32))` is `function f(param)`, reading
`param[0]`.

**Value semantics.** Fields are changed in place. Rust's copies are made
explicit, but only where they would be visible:

1. **A move never copies.** After `let s = r;` with a non-`Copy` `r`, Rust
   forbids using `r` again, so sharing the object can't be observed.
2. **A read of a `Copy` value copies it** (`{ ...a }`, `[t[0], t[1]]`, with
   nested structs copied in turn) **only if its type contains a type whose
   objects are changed in place somewhere in the crate.** An array does
   when its items' type does: `[P; 2]` of a `P` whose `x` something
   changes is copied item by item, or a closure given its items by value,
   `into_iter().map(|mut p| ..)`, would change the array they came from, as
   JS gives a callback the items themselves. (Amended: an array counted
   only when an index of it was assigned.) A value shown,
   `format!("{q:?}")`, is only read, through the reference `format_args!`
   takes, which nothing can change before it's shown: it isn't copied.
   (Amended: it was, `pDebug_fmt({ ...q })`.) `a.b.c = ..`
   changes the object `a.b`, so it's `a.b`'s type that counts. Every other
   type's objects never change after they're built, so sharing them is
   the same as copying them. The type can be inside an `Option`, since
   `Some(p)` is `p` (`o == null ? o : { ...o }`), or inside a `Copy` enum's
   variant (`e.TAG === "At" ? { ...e, _0: { ...e._0 } } : e`).
3. **Returning a local variable, or a field of one, doesn't copy it**,
   because every local dies at `return`. (`return (p, p)` still copies:
   that builds a new tuple from two reads.) A place reached through a
   reference, like `r.origin` for `r: &Rect`, or a closure's capture,
   outlives the call, so returning it is a read like any other.

Why this is enough: an object can only be changed through a `mut`
variable, and every path by which a value of a changed type reaches one (a
`let`, an argument, a field of a new struct) is a read, which copies it.

**Evaluation order.** Rust evaluates struct fields in the order they're
written; the object listed them in declaration order (amended: it lists them
as written, ADR 0674, so this is only where a struct's fields aren't an
object's). If that reorders two
expressions with effects (calls, or divisions that can panic), both go into
`const`s first, named after their fields:

```js
const y = $div(100, a, -2147483648) | 0;   // Point { y: 100 / a, x: 100 % b }
const x = $rem(100, b, -2147483648) | 0;
return { x, y };
```

## Why

- **Readable at both ends.** The JS reads like hand-written JS, and a JS
  caller passes `{ origin: { x: 0, y: 0 }, size: [3, 4] }` with no wrapper
  or constructor to learn.
- **One shape per type.** Declaration order means every `Point` is built
  with the same keys in the same order, so JS engines give them one hidden
  class, and property access stays fast. (Amended by 0674: a literal lists them
  as written, as JS written by hand does.)
- **Writes stay writes.** `p.x += 1` is one field store, not a new object.
  That is also what `&mut` will want: a reference to a struct can be the
  object itself.
- **Copies only where they matter.** A crate that never assigns a field
  never copies anything, and in one that does, only the affected types
  are copied.

## Alternatives

- **Never change objects** (`p = { ...p, x: p.x + 1 }`): trivially safe,
  and ReScript's default. But it allocates on every write, reads worse,
  and leaves `&mut` nothing to point at.
- **Copy on every `Copy` read**, like MIR's `Operand::Copy`: simplest, but
  puts `f({ ...a })` everywhere, for types that are never changed.
- **Classes** (`new Point(1, 2)`): a place for methods later, but a JS
  caller couldn't just write an object literal. Methods can be plain
  functions, as ReScript does.
- **Tuple structs as objects** (`{ _0: a, _1: b }`): arrays are what tuples
  already are, and a tuple struct is a named tuple.
- **Erase single-field structs** (`struct Meters(f64)` as the bare number,
  like ReScript's `@unboxed`): attractive, and possible later. It changes
  which object a field write touches, so it needs rule 2 to look through
  erased types.

## Consequences

- A JS caller that passes an object to a function taking it by value (moved,
  or into a `mut` parameter) may see the function change it. In Rust, the
  caller gave it up. Not React, which keeps what it gives a component or a
  reducer and gives it again: such a function copies what it changes of
  it (amendment below, #1723).
- Copying is decided per type, for the whole crate: once any `Point` field
  is assigned anywhere, every `Point` read copies, even where the source is
  never used again. Knowing a read is a variable's last use would remove
  most of those copies. We don't do that yet.
- Derived impls (`#[derive(Clone, Copy, PartialEq, ..)]`) are skipped, since
  `Copy` needs one. `==` on structs is `$eq` (ADR 0026), and `.clone()` of
  a type that's never changed in place is the value itself (ADR 0052).
- Not supported yet: unions, `..base` where `base` isn't
  a variable or field, default field values. Enums with fields follow
  ReScript (`{ TAG: "Circle", _0: 1 }`, and `Option` erased): ADRs 0030
  and 0033.
- When references arrive, rule 2 must count `&mut place` as changing
  `place`'s type in place.
- oxc prints an object with more than one field across several lines.
  ReScript's output does the same.
- **`[x; N]` is `N` copies of `x`, which runs once,** even for none:
  `new Array(N).fill(x)` where copies can't be told apart, `[0, 0, 0]` for
  a few of a literal, and each its own where something changes them,
  `Array.from({ length: N }, () => item.slice())`, so `[[0; 3]; 2]`'s rows
  are two. A generic length, and a value that isn't `Copy`, are rejected.
  33 of rustc's 46 tests that stopped here pass (`array_repeat.rs`).

## Amended by

- [0246](0246-function-parameters-need-no-copy.md): A type parameter of a function needs no copy of its own
- [1084](1084-a-field-named-proto-is-refused.md): A field whose JS name is `__proto__` is refused, as an object's `__proto__` is `Object.prototype`'s accessor

## Amendment: a value is compared with itself field by field

`$eq` returned `true` of one JS object compared with itself, `a === b`,
before looking at its fields, so `p == p` of a struct, a `Vec`, a tuple,
an array or an enum that holds a NaN was true, where Rust's derived
`PartialEq` compares each field and NaN isn't equal to NaN (#107). The
same object was compared this way where a clone nothing changes is the
value itself, `v == v.clone()`. `===` decides only of what isn't an
object now; an object is compared by its fields, itself or not. ADR
0262's case: results would change, so Rust's. Held by
`test/corpus/nan_self_eq.rs` and the mutation `eq-of-itself`.

## Amendment: a type compared with another

A crate's `PartialEq<Other>` was asked by `a == b` alone: through
references, `&a == &b`, of `Vec`s or arrays of the two, and in generic
code given `A: PartialEq<B>`'s dictionary, the type was compared with
itself field by field, `$eq(a, b)` and `{ eq: $eq }`, false (#129).
`eq_values` asks the crate's impl of `PartialEq<Rhs>` where `Rhs` isn't
`Self`, and a dictionary's `eq`, `eq_fn`, is of both sides. ADR 0262's
case: results would change, so Rust's. Held by
`test/corpus/partial_eq_other_type.rs` and the mutations
`eq-of-other-type-derived` and `eq-dictionary-of-self`.

## Amendment: what an owning iterator gives is its own (#141)

A `Copy` value read where it's held is copied where its type is changed
in place, so a loop over an array by value, `for mut p in [(0, 5), (7,
0)] { bump(&mut p); }`, copied each item it took, `const p = [value[0],
value[1]];` in a `while` over `$next(iter)`, where nothing else held
it. **An item an owning iterator gives, `(_9 as Some).0` of its
`next()`, or a part of one, an `enumerate()`'s, is taken as it is**
(`operands::owned_item`, `recognition/owners.rs`'s `gives_owned_items`):
an owning iterator's, `owned_items`' answer, the one its drops ask, a
`Vec`'s, an array's, a map's or a `drain(..)`'s, which own what they were
given by value, moved or copied as it was given; a `Copied`'s or a
`Cloned`'s, a copy made as each is given; or an `Enumerate`, a `Rev`, a
`Skip`, a `Take`, a `StepBy` or a `Fuse` of one. One read through a
reference it gives, `for &(mut p) in refs`, is copied. Case A: no other
holder sees the change. Another iterator's item is copied as before,
though each rust-js lowers copies what it gives where it's read, so no
case yet fails beyond them. Held by `test/corpus/owned_items_uncopied.rs`
against native Rust, an array read after its loop as it was, and the
mutations `owned-item-*` (`mir/operands.ts`).

## Amendment: what a `Box` holds, lent `&mut`, is changed in place (#967)

A `Box`'s value is the object it holds, so `&mut *b` is the object
itself, and what's given it, `AddAssign::add_assign` of `*c += v` of a
`Box<Wrapping<u32>>`, writes it whole in place, `$assign(c, ..)`, where a
variable's `&mut` is a box copied back, which gives the variable another
object. The type wasn't counted as changed in place (`mutated_types`),
so a copy read out of it before, `let d = Box::new(*c)`, was the same
object, and changed with it: native `15 5`, JS `15 15`. A `&mut` of what
a `Box` holds counts its type as changed in place now; a whole
assignment, `*b = v`, gives the variable another object, as a variable's
does, and counts nothing. Found by the metamorphic net's `boxed` rewrite
(#939).

Case ([0262](0262-when-rust-and-js-disagree.md)): results change;
Rust's preserved. Held by corpus `boxed_copy_written_whole`
(native-compared, both builds) and the mutation `boxed-whole-write-unseen`
(`lower/analysis/mutation.ts`).

## Amendment: a capture's write through a box (#997)

A closure that writes a `Copy` struct it took through a box, `|w|
(*frame).size = Size { w }`, takes the place `(*frame).size` by reference.
Its write is in place, `$assign(captured, ..)`, as through a variable it
took. `written_through_capture` followed only fields to the captured place,
so it stopped at the box's deref and didn't count the type as changed in
place. A copy read out before, `Box::new((*frame).size)`, then shared the
object the write changed. A box's deref is now a step like a field's,
matched against the capture's `Deref` projection: the box is the value it
holds. Results changed ([0262](0262-when-rust-and-js-disagree.md)), so
Rust's copy is kept. Held by the corpus case `boxed_copy_captured_written`
and the mutation `capture-written-through-a-box-unseen`.

## Amendment: std's `op=` through a reference (#1020)

`*r += v` of a `Wrapping` a reference refers to, `*c.as_mut().unwrap()`
of an `Option<Wrapping<u32>>`, a parameter's `w: &mut Wrapping<u32>`, or
`iter_mut()`'s item, is std's `AddAssign::add_assign` of `&mut *r`, which
writes the value whole where `r` refers, `$assign(value, ..)`, as #967's
box's content is. Only a variable's own `&mut`, `w += v`, rebinds the
variable. The type wasn't counted as changed in place, so a copy read out
before, `Some(*c.as_mut().unwrap())`, shared the object the write changed:
native `15 5`, JS `15 15`. A `&mut *r` through a reference given to std's
`op=` (`assign_operator`) of a std type that's an object counts it as
changed in place now; the crate's own types' `op=` impls write fields,
counted where they're written. Found by the metamorphic net's `option`
rewrite (#1008).

Case ([0262](0262-when-rust-and-js-disagree.md)): results change;
Rust's preserved. Held by corpus `wrapping_written_through_a_reference`
(native-compared, both builds) and the mutation
`op-assign-through-a-reference-unseen` (`lower/analysis/mutation.ts`).

Its one cost in readability, accepted by the user (2026-11-08): copies
are decided per type (ADR 0052), so `wrapping_assigned_through_a_ref`'s
`mix`, which never writes a `Wrapping` through a reference, now copies
each one it reads (`wrapping$1`, `wrapping$2`), and the corpus's renamed
share rose from 515.9 to 516 in 10,000 lines. Those copies are consumed
at once by by-value operators, so they can't be shared; #1039 removes
them.

## Amendment: a closure's parameter's pattern changes what it binds a part of (#1076)

Case ([0262](0262-when-rust-and-js-disagree.md)): results change, so
Rust's. A type is changed in place where a `ref mut` binding of a part of
it may be written (`analysis/mutation.rs`'s `ref_mut_holders`): a `let`'s
pattern's, a `match`'s, a `for` loop's. Not a closure's parameter's, `|(i,
(a, b))|` of `iter_mut().enumerate()`'s items given to `for_each`, whose
`*a *= 2` changes the tuple as the `for` loop's did; so `[(1, 'a');
3].to_vec()` was `new Array(3).fill([1, "a"])` and a shallow copy, its
three items one, `[(4, 'z'), ..]` where native Rust prints `[(2, 'z'),
..]`. Each parameter's pattern of each body is read so now, a closure's or
a function's. The metamorphic net's `for-each` rewrite of
`enumerate_mut_patterns` found it. Held by the corpus case
`for_each_changes_items_in_place` against native Rust; mutation
`closure-param-binding-unchanging` (`lower/analysis/mutation.ts`).

## Amendment: what custom MIR changes in place, and gives (#1396)

A body written in custom MIR (`injection_phase`) has a THIR of the
`mir!` macro's calls, not of its writes, so `mutated_types` read nothing
it changes: its write to an enum variant's field, `(_2 as A).0 = 9`,
which Rust can't write of an enum but its MIR may, left the `Copy` enum
uncopied, `_5 = _2` one object in JS, the write changing both. Of such a
body, what it changes in place is read from its MIR (`analysis/mutation.rs`'
`custom_mir_writes`): each object a write through a projection goes
through, and what a `&mut` or `*mut` is made of. And `assign`'s hand-over
of what the function gives uncopied, a variable nothing reads after,
which rustc's MIR writes last, isn't made of custom MIR, which may write
the variable after: `RET = _5` then `(_5 as A).0 = 7`. Rustlantis's seed
1646 printed `_2 = -64` where Rust's is `0`; now as Rust.

## Amendment: what React keeps and gives again is copied where it's changed (#1723)

Case ([0262](0262-when-rust-and-js-disagree.md)): results change, so
Rust's behavior is kept.

The consequence above, that a JS caller giving an object by value may
see the function change it, holds of a caller that gives it up, as Rust's
does. React doesn't. It keeps a component's props and renders it again
with the same object: twice for each render in `<StrictMode>`, again for
an element it kept, a memo's, a state's or `children`, and again for a
render concurrent React set aside. It keeps a reducer's action, and
`<StrictMode>` calls the reducer twice with it; and an initializer's
argument, which it may call twice with. Rust's component is called once
with props it owns, and its reducer with an action it owns, so what one
changes in place no call after sees. Its JS changed React's object:
`let mut at = props.at; at.x += 1.0;` was `const at = props.at; at.x++;`,
and `<Moved at={{ x: 1 }} />` showed 3 under `<StrictMode>` where Rust's
gives 2; a reducer pushing to its action's `Vec` gave 12 where Rust's
gives 11.

**The react bindings say which functions React gives again what it
kept, `#[rust_js::gives_again]`, once:**

- on the `Rendered` trait, bare: each function whose return is one, an
  `Element` or an `Option` of one, is a component's, as React's
  `ComponentType` takes any `Fn(P) -> R` where `R: Rendered`. A component
  given in JSX and one exported to hand-written JS alike; a closure
  `forward_ref` renders too. A function of the crate's that gives an
  element and is only called by Rust is counted too: it copies what it
  changes of what it owns, which no one can tell from its own.
- on a binding, naming its callbacks: `use_reducer`'s and
  `use_optimistic_with`'s `reducer`, `use_reducer_with`'s `reducer` and
  `init`, `use_action_state`'s `action`. Its state, given by `&`, Rust
  changes nothing of, nor an updater's (`update(|v| ..)` is `Fn(&T) ->
  T`), whose clone copies (ADR 0052).

`analysis/given_again.rs` reads them, and `copies/kept.rs`, the copy
owner's, answers what's copied. A function's parameter given by value,
not a reference, is kept by React. Where its body changes it in place,
a field written or lent as a `&mut`, it's copied first, `props = {
...props, at: { ...props.at } }`, and a part its pattern takes, `({ at })`,
`at = { ...at }`. Where it changes a part it moved out, followed through
each move and each value made of one, or gives one by value to the
crate's own code, which owns it and may change it, the part's copied
where it's moved: `const at = { ...props.at };`. Given on to React or any
JS unchanged, `<Moved at={props.at} />`, it isn't. The copy shares
nothing that may change in place with React's: a struct's parts that
may, a `Vec`'s `slice()` or its items' copies, an `Option`'s `Some`'s, an
enum's variant's. What it can't copy, a map JS holds in a form of its
own, changed in place, is refused, as is a reducer rust-js can't see,
a function pointer or a `dyn Fn`, given an object: both are #1727.

Held by `test/react-kept.test.ts`: each kind, props moved out and changed,
changed themselves, taken apart, a `Vec`'s items, a reducer's action, an
initializer's argument, a `forward_ref` render's props, rendered in real
React under `<StrictMode>` to Rust's answer, React's objects unchanged,
and the updater's clone; props given on unchanged not copied; the refusal.
Thirteen mutations, each caught.


## Amendment: a value given to a function that only reads it isn't copied (#1801)

Whether a type is changed in place is the crate's (`mutated_types`), so
once one function wrote a `Controls` field, every later `Copy` of one was
`{ ...c }`, `incidenceAt({ ...c }, y)` too, though `incidence_at` only
reads its fields. A copy is a snapshot no one can tell from the shared
object where neither side changes during the call, so a call's argument
is given uncopied (`copies::given_uncopied`) where both hold:

- **the callee only reads that parameter** (`Mutated::params_only_read`,
  `analysis/mutation.rs`, of its MIR): it never changes it in place,
  moves it, nor borrows it, a closure capturing it so neither. A shared
  borrow counts, as `ptr::eq(&a, b)` tells a copy by its address, a
  closure's `.bind()`. Each other way the value leaves it, `let d = p`,
  `return p`, a capture by value or another call's argument, is a copy
  decided where it's made;
- **nothing changes the caller's value while the call runs**: a local of
  the caller's or a part of one, not read through a reference or a
  static, which the caller never borrows `&mut` or raw, so a closure given
  the call that changes it, `spread_around(d, || d.high += 1.0)`, a `&mut`
  held beside it, or a raw pointer to it keep the copy.

The callee is the crate's function the call resolves to; a `fn` pointer, a
`dyn`'s method or a library's is copied for, as before. The argument is
the temporary MIR gives the call, `_4 = copy _1; f(move _4)`, or a copy
read at the call itself.

Case (ADR 0262): none, sharing can't be told from copying under these
conditions. Proof: corpus case copy_given_to_a_function_that_only_reads_it
against native Rust in both builds and its metamorphic rewrites, of each
condition (a callee that changes its parameter, one copied into what's
made beside the call, a closure, a `&mut` and two raw pointers that change
the caller's value); bitwise_operators', mut_ref_to_object_impl's and the
numbers snapshot lose their copies; copied_closures_lent_to_generic_code
keeps its `.bind()`. Mutations param-changed-taken-as-only-read,
param-borrowed-taken-as-only-read, given-uncopied-though-lent,
given-uncopied-though-pointed, given-uncopied-through-a-reference and
given-uncopied-never, caught.

## Amendment (2026-11-18, #1882): an array's identity `map` is the array, copied where it may be told apart

`["Share", "Copy"].map(String::from)` printed `.map((s) => s)`: `String::from`
of a `&str` is the same JS string, so the map changed nothing but made a
new array. An array's `map` whose function is the identity in JS
(`Expr::is_identity`: `String::from` of a `&str`, `|x| x`, `Into::into`
between types of one representation) is now the array, with the copy JS's
`map` gave asked of this policy (`mapped_as_itself`, `copies.rs`):
- the array itself where no one can tell the two apart: one just made,
  `[..]` or a `.slice()`; one moved, of a type that isn't `Copy`; or one
  neither of whose types, the mapped array's or the result's, anything
  changes in place;
- else its copy (`copy`). `[&str; 2]` mapped into `[String; 2]` is two
  types: a `Copy` array stays usable after its `map`, and a write of the
  result, `d[0] = String::from("z")`, would write it too where they share
  one array.

Case C of ADR 0262: a shared array where Rust has two changes results.
Corpus case `array_map_of_an_identity` runs against native in both builds:
`String::from`, `|x| x` and `Into::into` maps, each result written after,
`push_str`, `d[0] = ..`, `m[0] = 5`, its source printed unchanged; a moved
`String` array; and one nothing writes. test/lowering-collections.test.ts
holds the JS, `return ["Share", "Copy"];` and `const d = c.slice();`.
Mutations `identity-map-shared-though-written` and
`identity-array-map-kept` are caught.

## Amendment (2026-11-18, #2096): a recursive type's kept copy is a function that calls itself

Case ([0262](0262-when-rust-and-js-disagree.md)): results change, so
Rust's behavior is kept; and the compile must end.

The kept copy above was written out in place, each part's copy inside
its parent's. Of a type inside itself, a `Row` whose `children` are a
`Vec<Row>`, that never ended: `rust-js build` of a component changing
`props.row.children[0].children` hung, the copy of a `Row` writing the
copy of its `Row`s, and theirs. A finite Rust tree is copied by walking
it, as its clone is.

So a recursive type's kept copy is a function of its module, made once
by the owner of functions that call themselves (`recursive_fns`, as
`cloneRow` is), each place that copies one calling it:

```js
function copyRow(row) {
  return { ...row, children: row.children.map((item) => copyRow(item)) };
}
```

Through an `Option<Box<Link>>`, `next: link.next == null ? link.next :
copyLink(link.next)`, and an enum's variant, `copyTree`, alike. It's
never the type's clone, which may run the program's own `Clone`, nor
does it need one. test/react-kept.test.ts renders a `Vec`'s, an
`Option<Box<..>>`'s and an enum's under `<StrictMode>`, Rust's answers,
its compile bounded; mutation `kept-copy-recursive-in-place` is caught.

## Amendment (2026-12-05, #2708): std's `op=` of a part changes what holds it

std's `op=` of a value it writes whole, `s.w += Wrapping(10)` of a
`Copy` struct's `Wrapping` field, is lowered as the part written whole,
`s.w = [(s.w[0] + 10) & 255]`, which changes `s` in place. The place
rule (`analysis/mutation.rs`: `a[i] = ..`, and a `&mut` of a part that's
text or a number, change what holds it) skipped `&mut s.w`, a `Wrapping`
being an object, and #1020's rule counted the written type only of
`&mut *r`, through a reference. So neither `S` nor the `Wrapping` was
counted, and `let t = s;` before was `const t = s`, changing with it:
native `S { w: 4, n: 1 } S { w: 250, n: 1 }`, JS `S { w: 4, n: 1 } S {
w: 4, n: 1 }`, in both builds. A tuple's field, `t.0 <<= 15`, an
array's index, `a[i] *= ..`, a nested field, a field through a `&mut S`,
a `Saturating`'s each `op=`, and a `Duration` field's, `a.d += d`
(a number in JS that analysis's `object_like` takes as an object,
#2685), were wrong the same way.

The rule is extended, not doubled. `written_whole_by_std_op` names the
place std's `op=` of a std type writes whole, its `&mut` operand's, which
#1020's rule asks (`&mut *r` through a reference: the type itself,
written in place by `$assign`) and the place rule takes as a place of
its own (a field or an index: what holds it). A variable's own `&mut`,
`w += x`, is neither, the variable rebound (#396). A crate's own type's
`op=` stays its impl's body, whose writes are counted where they're
written.

Case ([0262](0262-when-rust-and-js-disagree.md)): results change;
Rust's preserved. No corpus snapshot but the new case's changed. Held by
corpus `std_op_assign_of_a_part_copied_before` (each row's struct a type
of its own, so no row's copy is decided by another's write; red in both
builds before, native-compared in both after) and the mutations
`op-assign-of-a-part-unseen` and `op-assign-operand-unstripped`
(`lower/analysis/mutation.ts`), with #1020's
`op-assign-through-a-reference-unseen` still caught.

Found beside it, filed apart: a closure's `op=` of a `Wrapping` part it
captures alone, `|| p.0 -= Wrapping(2)`, rebinds its captured variable
and never writes the part (#2712, a wrong answer, the lowering's); a
`Vec`'s element's, `v[i] += Wrapping(6)`, refused (#2711); and generic
code's `op=` given a `Wrapping`, refused (#2710).

## Amendment: the analysis asks the representation whether a type is an object (2026-12-05, #2685)

Which types the mutation set holds, a write of one changing an object in
place, is the representation's answer, `Objects::may_be_written_in_place`
(ADR [0000](1218-one-answer-of-whether-a-value-is-an-object.md)), never the
analysis's own rule of a type's kind, which took a `Copy` struct's
`Duration`, a number, for an object, so `a.d += d` left out the struct's
copy.

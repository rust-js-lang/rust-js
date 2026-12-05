# 0023. Strings, references and shared state

Status: Accepted. Extended by [0034](0034-strings-and-chars.md): more string
methods, `char`, and `format!`. Amended (2026-11-02): a reference read
through one a field holds is read where Rust reads it, below.

Case: A, D ([0262](0262-when-rust-and-js-disagree.md)).

## Context

An imperative web program needs three more things:

- **Text**: `&str`, `String`, and numbers turned into text.
- **References**: `&Element` handles, `&str` arguments.
- **State shared by event handlers.** Every handler must own what it
  captures, so two buttons changing one count is `Rc<Cell<i32>>` in Rust:
  `Rc` to share it, `Cell` to change it through a shared reference.

std's `String`, `Rc` and `Cell` are built on raw pointers and `unsafe`, so
we can't compile their source. We don't need to: each has an obvious JS
meaning.

## Decision

| Rust | JS |
|---|---|
| `&str`, `String`, `"hi"` | a JS string, `"hi"` |
| `&T` | the `T` itself |
| `*r` | `r` |
| `Box<T>`, `Box::new(x)` | `T`, `x` |
| `Box<dyn Fn..>` | the JS function (ADR 0022) |
| `Rc<T>`, `Rc::new(x)`, `rc.clone()` | `T`, `x`, `rc`: the same object |
| `Cell<T>`, `Cell::new(x)` | `{ value: x }` |
| `c.get()`, `c.set(v)` | `c.value`, `c.value = v` |
| `n.to_string()` (integers, `bool`) | `String(n)` |
| `s + &t` (`String`) | `s + t` |
| `s.to_string()` (`&str`, `String`) | `s` |
| `Deref` of `String` or `Rc` | the value itself |

rust-js recognizes these std items by their rustc diagnostic items and lang
items (`box_new`, `to_string_method`, `deref_method`, `Rc`, `Cell`,
`CloneFn`, `Add`), not by name. Anything else from std is reported as not
supported, with its path.

## Why

- **A shared reference can't change anything**, so it doesn't matter
  whether JS copies or shares what it points to: it's just the value.
- **`Rc` is what a JS reference already is.** The garbage collector does
  the counting, so `Rc::clone` shares the object, as it does in Rust.
- **`Cell` needs a slot everyone can see**, and `{ value }` is the smallest.
  Since `Rc` shares the object, every handler holding the `Rc` sees each
  `set`.
- **JS strings are immutable**, and so is everything we support on them,
  so `String` and `&str` can both be the JS string. `String(n)` prints
  integers and `bool` exactly as Rust does.

## Alternatives

- **Strings as UTF-8 byte arrays**, matching Rust's representation:
  faithful to byte indexing, but every DOM call would need a conversion.
  Rust code that indexes bytes is rare in UI code and can be addressed
  when needed.
- **`Rc` as `{ value }` too**: faithful to `Rc::ptr_eq` and friends, but
  one more object and `.value` for nothing.
- **Compile std**: it's `unsafe` pointer code all the way down.

## Consequences

- `f64::to_string` isn't supported: JS writes `1e21` where Rust writes
  `1000000000000000000000`, and `Infinity` for `inf`.
- `&mut` references aren't supported yet, except through closure captures
  (ADR 0022). A `&mut` to a struct could be the object itself, but a `&mut`
  to a local number needs a place to point at.
- Growing a `String` (`push_str`), `RefCell`, `Vec` and the rest of std come
  next, the same way: one known item at a time, each with its JS meaning.

## Amended by

- [0288](0288-cell-fields.md): A `Cell` in a field is the property it holds
- [1219](1219-a-box-of-a-number-a-pointer-may-point-at-holds-it-apart.md): A `Box` of a number a raw pointer may point at holds it apart, `{ value }` (#2717)

## Amendment (2026-11-02): a reference read through one a field holds is read where Rust reads it

A wrong answer, found working on React's Flight server (rd579). A shared
reference a temporary holds is read where it's used, as borrowck keeps
its place the same while it's borrowed. Not a reference read through
one a field holds, `_2 = &(*(*inner).s)` of a `&str` field, or a
`&dyn Fn` one is called through: borrowck keeps what it refers to the
same, not the field, which the program may write before the reference
is read. `both(inner.s, { inner.s = "new"; 1 })` printed `inner.s =
"new"; return both(inner.s, 1);`, `new1` where Rust prints `old1`, and
`(inner.f)({ inner.f = other; n })` called `other`.

**Such a reference is held in a `const` where a path from it to its read
writes the place it was read through, `const s = inner.s; inner.s =
"new"; return both(s, 1);`** (`mir/assign.rs`, asking
`queries::through_held_reference` and `written_before_its_read`, which
follows each path until the temporary is assigned again, a loop's next
turn). Case: results changed (0262's third): Rust's.

Held by the corpus's `references_read_before_their_field_is_written`,
against native Rust: a `&str` field, a `&dyn Fn` and a fn pointer, each
written while what their call is given is made. Mutations
`held-reference-place-rewritten` (`mir/assign.ts`),
`write-through-reference-unseen` and `held-reference-of-field-unseen`
(`mir/queries.ts`).

## Amendment: what a place is the value of has one owner (#980, #997, #1000)

A box is the value it holds, so `*b = v` writes `b` as `b = v` does.
Each check of whether a local is written asked that again, of the local
alone, and three read a box written through as unchanged: P0s #980, #997
and #1000, found by the metamorphic net's `boxed` rewrite. Four more built
the same map of what each local is assigned once, each its own copy.

Now `body_queries/values.rs` owns the question. Its `through_box` is the
one step through a box, which `value_local` (the local a MIR place is the
value of), `assigned_once` and `FnCx::through_values`, behind `whole`,
take. Of THIR, a variable set or lent through any deref is `changes`'s,
which `unmet_in` asks. An architecture test
(`test/architecture-writes.test.ts`) refuses a count or a map of whole
assignments, or a THIR scan of `v = ..` by its `VarRef`, outside them, a
site that counts by another rule listed with why.

## Amendment (2026-11-22): a `Pin<Box<T>>` from its `Box<T>` is the box (#1452)

std's `impl From<Box<T>> for Pin<Box<T>>`, `Pin::from(b)` or `b.into()`,
was refused as an open conversion, tagged #1452. It converts as
`Box::into_pin` does, and a pin of a box is that box in JS: it is
`Std::Same`, one arm of `classify_conversion` (`recognition/conversions.rs`),
the catalog of std's conversions. ADR 0262 case: no observable difference;
the value and its drop are the box's. Corpus case
`pin_from_a_box_is_the_box` holds it against native: what it holds read
and changed through `as_mut`, a `dyn`'s method, `Pin::into_inner`, and
values with a destructor dropped where the pin is, in Rust's order. The
other half of #1452, an `Into` to another crate's type through that
crate's `From`, stays refused under it.

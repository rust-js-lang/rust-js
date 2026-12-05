# 0327. Cells', locks', a `VecDeque`'s, `char`'s and arrays' other methods

Status: Accepted. Extends [0025](0025-vec-loops-refcell-mut.md),
[0144](0144-locks.md) and [0152](0152-std-item-handles.md); counted by
[0314](0314-std-data-structures.md). Amended by
[0971](0971-an-escape-is-the-array-of-what-it-gives.md): an escape is the
array of its `char`s. Amended by 0144's amendment (#1438): a lock's
`is_poisoned()` and `clear_poison()` are std's, as a panic poisons it.

Case: C ([0262](0262-when-rust-and-js-disagree.md)), but for what a ring
buffer's layout or a borrow's state says, D: refused.

## Context

ADR 0314's count had `Cell` at 6 of its 13 methods, `RefCell` 7 of 13,
`VecDeque` 34 of 55, `char` 30 of 38 and arrays 3 of 5: a cell's
`get_mut` and `swap`, a deque's `get` and `front_mut`, `char`'s escapes,
`encode_utf8` and `decode_utf16`, and an array's `each_mut` were refused.

## Decision

**Each is std's, on the cell's `{ value }`, the deque's JS array, and a
`char`'s or a `str`'s text.**

| Rust | JS |
|---|---|
| a cell's `get_mut()` | the cell, the `{ value }` box a `&mut` to a number or text is (ADR 0074), or its object |
| `a.swap(&b)`, `c.update(f)` | `$cellSwap(a, b)`, `c.value = f(c.value)` |
| a lock's `is_poisoned()`, `clear_poison()` | `false`, nothing |
| a deque's `get(i)`, `get_mut`, `front_mut`, `back_mut`, `range(r)` | a slice's (ADR 0152 for the `&mut`s) |
| `swap_remove_back(i)`, `swap_remove_front(i)`, `pop_front_if(f)`, `pop_back_if(f)` | `$dequeSwapRemove`, `$popFrontIf`, `pop_if`'s |
| `retain_mut(f)`, a `Vec`'s and a deque's | `$retainMut(v, f, handles)`, `f` given a handle on a number or text |
| `escape_default()`, `escape_debug()`, `escape_unicode()` | `$escapeDefault`, `$escapeDebug`, `$escapeUnicode`: text, which `{}` shows and a loop goes over |
| `c.encode_utf8(&mut buf)`, `char::decode_utf16(units)` | its bytes in `buf`, and `{ value: c }`; each `Ok` or `Err` of the code |
| `c.make_ascii_uppercase()`, an array's `each_ref()`, `each_mut()` | `c = $asciiCase(c, true)`; the array, `$mutItems` of its numbers |

- **A lock is never poisoned**: a panic that holds one ends the program,
  as nothing catches it (ADR 0035).
- **`escape_debug` is `{:?}`'s, `$debugChar`, both quotes escaped**: a
  `str`'s escapes a combining mark only first, a `char`'s always.
  `$debugStr` shows each `char` by it too.
- **Refused, loud**: a `VecDeque`'s `as_slices`, whose split is its ring
  buffer's layout, which a JS array hasn't; `char::encode_utf16`, whose
  `&mut [u16]` is part of its buffer, a sub-slice a JS array can't be; and
  `try_borrow`, `try_borrow_mut`, `try_lock`, `try_read` and `try_write`,
  which ask of a borrow's or a lock's state, which rust-js doesn't keep
  (ADR 0025). (Amended by ADR 0328: a `RefCell` counts its borrows, and
  `try_borrow` and `try_borrow_mut` answer as std's do.)

## Why

- **It's the same program**: each reads and writes as std's does.
- **It's tested**: a corpus case runs each against native Rust, numbers
  written through `get_mut`, `retain_mut` and `front_mut`, a swapped
  `RefCell`, escapes of control, quote, accented, emoji and combining
  `char`s, a UTF-8 buffer and an unpaired surrogate. Mutations escape a
  later combining mark, leave non-ASCII raw, write no bytes, split a
  surrogate pair, swap from the back, keep what `retain_mut` rejects, give
  numbers without handles, and copy `get_mut`'s number.
- `docs/std-coverage.txt`: `Cell` 9 of 13, `RefCell` 9 of 13, `VecDeque`
  45 of 55, `char` 37 of 38, arrays 5 of 5.

## Since

- **A deque's `range_mut(r)` is a slice's `iter_mut()` of `&mut d[r]`**
  (2026-10-10): `$mutItems($view(d, a, b))` of numbers or text, the view
  itself of objects, checked as `&mut d[a..b]` is, whose panics are
  `slice::range`'s. It was refused. The `deque_range_mut` corpus case
  runs, against native Rust, numbers after a `push_front`, strings,
  tuples, a kept one stepped, and a range of one; `deque_range_mut_panic`
  one past the end. Mutations give numbers for handles, and refuse it.
  `docs/std-coverage.txt`: `VecDeque` 49 of 55.

## Amendment: an escape stepped as an iterator

An escape is its text in JS, which shows it, but an iterator method of
one, `'é'.escape_default().collect::<String>()`, `.count()`, was called
of the string, `.toArray()` and `.reduce(..)`, which it hasn't, and
`flat_map(char::escape_unicode)` gave `.flatMap` a string, which it
refuses (#137). `as_js_iterator` steps an escape as its `char`s,
`Iterator.from(text)`, as JS's string steps by code point, and
`flat_map`'s `inner_iterable` asks it. Held by
`test/corpus/escape_iterators.rs` and the mutations
`escape-stepped-as-text` and `flat-map-escape-as-text`.

## Amendment: `as_slices()` and `as_mut_slices()`

A `VecDeque`'s `as_slices()` was refused. A `VecDeque` is one JS array
(this ADR), so its two halves are that array and none, `[d, []]`, and a
write through the first of `as_mut_slices()` is the deque's own. Where std
splits them is its ring buffer's, which it doesn't promise: a program that
prints `a.len()` after a rotation can see std's split differ. Case (ADR
0262): rare and harmless, JS's; listed among the guide's differences
(`semantics.md`, 19). Held by
`test/corpus/deque_slices.rs` and the mutation `deque-slices-swapped`.

## Amendment: `decode_utf16` decodes as it's asked (#1151)

`$decodeUtf16` stepped its whole source, then decoded it, an array of
results: `for r in char::decode_utf16(units.map(print))` printed every step
before its first `char`, where std's `DecodeUtf16` steps one unit, or two
of a pair, as each is asked (the consumer net, ADR 1090). And its
`size_hint()` was refused.

**`char::decode_utf16(units)` is `$decodeUtf16`'s `$Steps`, std's
`DecodeUtf16`**: each `next` steps one unit, or two of a surrogate pair,
a unit read past an unpaired leading surrogate kept for the next step, as
std's `buf` is; closing it closes its source; an array's units stepped by
`$iter`. Its hint is std's, half its source's lower bound rounded up and
its upper, each with the unit it kept, so `size_hint()` is
`adapted_hint_known`'s of its source's, an array's items' among them
(`is_decode_utf16`, `adapted_iterators`). It's one of the runtime's
iterator helpers, so `cell_deque_char_methods.js` loses the
`Iterator.from` around it. A `decode_utf16` of what holds a value with a
destructor is refused, as before.

Held by `test/corpus/decode_utf16_steps_as_asked.rs` against native Rust
in both builds. Mutations `decode-utf16-unit-past-lost`,
`decode-utf16-hint-unhalved`, `decode-utf16-array-hintless`
(`runtime/char_escape.ts`), `decode-utf16-hint-of-held-unknown`
(`lower/iterators/knowing.ts`) and `decode-utf16-unadapted`
(`lower/recognition/iterators.ts`) new; `decode-utf16-unpaired-pairs` and
`adapted-hint-of-params` refitted.

## Amendment (2026-11-15, #1888)

A `char`'s Unicode questions, `{:?}`'s escapes, `trim` and
`split_whitespace`, and `to_uppercase` and `to_lowercase` are asked of
Rust's own tables, made of the pinned toolchain's std, not the JS engine's
`\p{..}` and `toUpperCase()`, whose Unicode version may be another:
`$isAlphabetic(c)`, `$toUppercase(s)` ([1163](1163-unicode-is-rusts-tables.md)).
`is_control()` stays `/^\p{Cc}$/u`.

## Amendment: the free `std::char::decode_utf16` (2026-11-25, #2599)

`std::char::decode_utf16(units)`, the free function that `char::decode_utf16`
supersedes but doesn't deprecate, is the same operation, recognized by its
path (`StdPath::CharDecodeUtf16Fn`, `classify_fn`). It was refused, "does
not support calling `std::char::decode_utf16` yet". Held by
test/corpus/decode_utf16_free_function_is_the_associated_ones.rs and the
mutation `decode-utf16-free-function-unknown`.


## Amendment: the units of the crate's own iterator (2026-12-06, #2598)

`$decodeUtf16(units)` steps its units as JS steps an iterable, and was
given the crate's own iterator's object as it is: `char::decode_utf16(it)`
of a `struct Units` that implements `Iterator` threw `units[Symbol.iterator]
is not a function`, in both builds, where native decodes. Its units are
now the JS iterator of what it's given, the crate's own stepped by its
`next` and one given as it is by its dictionary (`iterable_js_iterator`);
a collection's, an array's or a std iterator's are as they were. A
`DecodeUtf16Error` is its code wherever it's made, std's compiled
`DecodeUtf16`'s too (`Recognition::transparent`, ADR 1203, amended). Held
by test/corpus/decode_utf16_of_the_crates_own_iterator.rs and the pair
`library_decode_utf16_of_a_consumers_iterator`; mutation
`decode-utf16-units-unstepped`.

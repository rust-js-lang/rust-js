# 0392. A writer of bytes, `io::Write`, generic and `dyn`

Status: Accepted, amended by [0462](0462-io-error-values.md): an
`io::Error` is a value. Amends [0132](0132-std-odds.md); extends
[0180](0180-generic-writers.md), [0141](0141-std-trait-objects.md) and
[0108](0108-generic-operators-and-into.md). Amended: a writer of bytes of
the crate's, `impl io::Write`, arrayvec's `ArrayVec<u8, CAP>`, has a
dictionary too: its `write` and `flush`, and std's `write_all` and
`write_fmt`, `$ioWriteAll(write)` and `$ioWriteFmt(write)`, its `write` till
all's written, as `fmt::Write`'s defaults are made of its `write_str`. An
`io::Error` is a type it names, `io::Result<usize>`, of no value: no write
of rust-js's fails, and one of the crate's that writes none, or fails, is
rust-js's error where it does (case D), as an `io::Error`'s `{:?}` is a
compile error. A write to one of known type, `write!(v, ..)` of an
`ArrayVec<u8, 16>`, is its dictionary's, `Std::UserIoWrite`; and a write's
result's `unwrap_or(())` is `()` (`test/corpus/io_write_impl.rs`).

Case: C ([0262](0262-when-rust-and-js-disagree.md)): the bytes written are
the program's output, so they're Rust's, as they are.

## Context

Code that writes output takes a writer of bytes, `W: io::Write` or `&mut
dyn Write`, and is given standard output, a buffer, or a box of either:

```rust
fn render<W: Write>(out: &mut W, n: u32) -> io::Result<()> {
    writeln!(out, "n = {n}")?;
    out.write_all(b"bytes\n")
}
fn shout(out: &mut dyn Write, text: &str) { .. }
```

ADR 0132 wrote to a standard stream whose type was known; a generic or
`dyn` writer, `write_all`, `write`, and a `Vec<u8>` as a writer were
errors. Five of rustc's tests failed on them. `ok()` of the `io::Result<()>`
a write gives, which ADR 0132 holds as nothing, read a `TAG` it hasn't: a
miscompile.

## Decision

**A `W: io::Write` is given a dictionary, as a `W: fmt::Write` is (ADR
0180), of `write`, `write_all`, `write_fmt` and `flush`; a `dyn io::Write`
is the pair of the writer and it, as a `dyn Error` is (ADR 0141). Where the
writer's type is known, the write is in place.**

| Writer | Its dictionary | Known, in place |
|---|---|---|
| `Vec<u8>` | `$vecWriter`: bytes added to the box's `value` | `write!` is `$writeText(v, text)`, `write_all` `$extend(v, bytes)` |
| `Stdout`, `Stderr`, their locks | `$stdoutWriter`, `$stderrWriter` | `write!` is `print!`'s (ADR 0132), `write_all` `$printBytes(bytes, 0)`, `write` `Ok` of its count |
| `Box<dyn Write>` | `$dynWriter`: through the pair it holds | |

```js
function render(out, n, WWrite) {
  WWrite.write_fmt(out, `n = ${n}\n`);
  return WWrite.write_all(out, [98, 121, 116, 101, 115, 10]);
}
shout({ value: buf, impl: $vecWriter }, "héllo");
```

- **Bytes to a stream are written as they are**: Node's stream is given
  them, so one that's no text, `0xFF`, is that byte, as Rust's is. Where
  there's no `process`, they're decoded as text, a character split between
  two writes kept till its end comes, and printed as `print!` prints.
- **A write never fails** (ADR 0132): `write` is `Ok` of all it's given,
  and the others nothing. The methods of a write's result, `fmt::Result`'s
  and `io::Result<()>`'s alike, are answered by `fmt_result_values`, one
  place: `unwrap()` `()`, `is_ok()` `true`, and now `ok()` `Some(())`.
- **Which writer a type is, is recognition's `io_writer`**, asked by the
  dictionary and by what's in place; `classify_io_write` says what's in
  place, out of the dispatcher.
- **A `dyn` method's receiver made where it's called, `{ value, impl }`,
  is held**, as one with effects was: it's read twice.

## Why

- **It's the program's output, byte for byte**: the corpus's
  `io_writers.rs` writes through a generic writer, a `dyn` one and a
  `Box<dyn Write>`, to a buffer, to standard output and to standard error,
  text that's not ASCII, a character split between two writes and a byte
  that's no text, compared with native Rust; four rustc tests pass.
- **It's ADR 0180's and ADR 0141's**: a dictionary for generic code, a
  pair for a `dyn`, the writer in a box.

## Consequences

- A writer of the crate's own, `impl io::Write for MyWriter`, `io::Cursor`,
  and `write` of a known `Vec<u8>` are still errors.
- A stream held in a variable is `undefined` held, `const err = undefined`,
  and one given to a generic writer is boxed and copied back, which does
  nothing: a stream holds nothing, as `()` doesn't, but isn't left out as
  `()` is yet.

## Amendment: an `io::Write` given by `&mut`

`W = &mut Vec<u8>` of an `io::Write` got the `Vec`'s own dictionary,
`$vecWriter`, as `io_writer` takes a `&mut` off, and generic code, which
boxes its `&mut self` again, wrote to the box: "w.value.push is not a
function" (#130); and `&mut W` of a generic `W` was refused. A `&mut`
writer's dictionary is `$mutWriter` of its writer's, of an `io::Write`
as of a `fmt::Write` (ADR 0454), one rule of both, and `$mutWriter`
writes bytes too. Held by `test/corpus/io_write_mut_generic.rs` and the
mutations `io-writer-mut-as-its-writer` and `mut-writer-writes-no-bytes`.

## Amendment: std's writer of a `&mut [u8]` (#1282)

`io::Write` of a `&mut [u8]`, std's cursor over a buffer, has a dictionary
of its own, `$sliceWriter`: its `write` writes as many bytes as the slice
has room for at its front and re-points the slice past them, as std's
takes the rest; its `write_all` and `write_fmt` std's, `$ioWriteAll` and
`$ioWriteFmt` of that `write`, a write of what fits and `WriteZero` past it,
thrown, a value where it's one (ADR 0462). A call of it on a variable,
`cursor.write_all(b"..")`, is given a handle on the variable, so the
caller's slice is re-pointed, and `write!(cursor, ..)` is `$sliceWriter`'s
own, never `$mutWriter`'s of a `[u8]`.

## Amendment: a `&mut [u8]`'s writes may fail, and its dictionary takes generic code's form (2026-11-29, #2656, #2662)

Two wrong answers. Generic code given a `&mut [u8]`, `all(&mut s)` of
`fn all<B: Write>(b: &mut B)`, wrote nothing: generic code holds a `B` that's
a `&mut` to an object as the object's in-place cell (ADR 0454), so its `&mut
B` is a box of that cell, and `$sliceWriter` read the box's `value`, the
cell, as the slice. And a write past the slice's room, generic or concrete,
`s.write_all(b"hello")` of a 3-byte slice, threw the `Err(WriteZero)` as a
panic where the caller's `map_err` reads it: nothing said the write may fail,
as no write of rust-js's did when this ADR began.

**Every dictionary takes its `Self` in generic code's form; `$sliceWriter` is
no exception.** Probing non-io traits with `impl<T: Trait> Trait for &mut T`
(a crate's `Push`, std's `Hasher`, `fmt::Write`, `Read`) found their
dictionaries all take generic code's box of the object's in-place cell, and
only two places give them another form: a `dyn` made of a place's `&mut` to
an object (#2662, ADR 0454's amendment of the same date) and a concrete call
of `$sliceWriter`, the one std writer whose dictionary is the runtime's own,
written for the concrete form. So there's no second slice dictionary:
`$sliceWrite` reads the slice at `w.value.value` and re-points by giving the
box the rest's cell, `w.value = $cellOf($view(room, n))`, and the two places
give generic code's form, one owner's answer, `held_self`
(`generic_facts.rs`): the place's held cell, `$heldCellOf(handle)`. A
concrete call reads one wrapper longer than it did:

```js
$sliceWriter.writeAll($heldCellOf({ get value() { return s; }, set value(value) { s = value; } }), bytes);
```

A call can name `[u8]` behind the references (`classify_io_write` reads it
so); `std_types/io.rs` asks `held_self` of std's impl's `Self`, `&mut [u8]`.

**A `&mut [u8]`'s `write_all` and `write_fmt` may fail**: `std_io_may_fail`
(`recognition/io.rs`, which was `of_files`) says so, beside files', not its
`write`, which writes what fits, nor its `flush`. Where its only writes are
generic code's or a `dyn`'s, a call's `W: io::Write` bound of a `&mut [u8]`
(`gives_a_slice_writer`) or a `&mut [u8]` made a `dyn io::Write`
(`dyns_made`, which was `dyn_formatted`) makes the crate's writes may-fail,
so a dictionary's write may give its `Err`.

ADR 0262's case: results change, so Rust's behavior. Held by the corpus
cases `a_mut_slice_written_by_generic_code_and_past_its_room.rs`,
`a_mut_slice_written_by_generic_code_alone.rs` and
`a_mut_slice_written_as_a_dyn_alone.rs`, `mut_ref_of_a_mut_slice.rs`, and the
mutations `slice-write-all-never-fails`, `slice-writer-given-never-fails`,
`slice-writer-dyn-never-fails` and `slice-writer-given-as-concrete-code-holds-it`.

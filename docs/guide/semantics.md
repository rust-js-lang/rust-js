# How Rust behaves in rust-js

rust-js keeps Rust's own front end: a program rustc rejects is rejected, and
borrow checking, type checking and exhaustive `match`es are rustc's
([ADR 0001](../decisions/0001-reuse-rustc-front-end.md)). What changes is what
runs: JavaScript. This page says, for each part of Rust, what that JavaScript
does, and where it differs from native Rust.

Three rules hold everywhere:

1. **Where Rust's behavior has a translation, the JS behaves as Rust does.**
   Each case below is checked by a program run both ways, natively and as JS,
   and compared ([ADR 0017](../decisions/0017-differential-testing.md),
   [the corpus](../../test/corpus)).
2. **Where it differs on purpose, this page says so.** Each difference is a
   choice for JavaScript, made in a design decision linked beside it.
3. **Anything else is refused at compile time**, with
   `rust-js does not support … yet`, a source location and no output
   ([ADR 0006](../decisions/0006-errors-and-unsupported-features.md)). A refusal
   is never a wrong answer.

The design decisions in [decisions/](../decisions) record why each choice was
made, as it was made. A "not yet" there may have been lifted by a later
decision; this page is what's true now. The [roadmap's gaps
table](../../ROADMAP.md) lists the larger missing pieces.

## Contents

- [Numbers](#numbers)
- [Text](#text)
- [Formatting and printing](#formatting-and-printing)
- [Values, copying and mutation](#values-copying-and-mutation)
- [Collections and iterators](#collections-and-iterators)
- [Destructors](#destructors)
- [Panics and errors](#panics-and-errors)
- [Async, threads and time](#async-threads-and-time)
- [Tests](#tests)
- [The JavaScript boundary](#the-javascript-boundary)
- [Differences from native Rust, in one list](#differences-from-native-rust-in-one-list)

## Numbers

| Rust | JS | Notes |
|---|---|---|
| `i8` `i16` `i32` `u8` `u16` `u32` | number | kept in range after each operation: `x \| 0`, `x >>> 0`, `x & 255` ([0011](../decisions/0011-numbers.md)) |
| `usize` `isize` | number, **32 bits** | rustc checks programs for `wasm32-unknown-unknown`, so `usize::MAX`, `size_of` and `cfg`s agree ([0090](../decisions/0090-wasm32-front-end.md)) |
| `i64` `u64` `i128` `u128` | BigInt, `5n` | exact, wrapped with `BigInt.asIntN` to 64 or 128 bits ([0086](../decisions/0086-64-bit-integers.md), [0171](../decisions/0171-128-bit-integers.md)) |
| `NonZero<T>` | its number; `new` of `0` is `None` | ([0177](../decisions/0177-nonzero.md)) |
| `Duration` | its nanoseconds, a BigInt; `{:?}` is std's, `1.5s` | ([0188](../decisions/0188-duration.md)) |
| `Wrapping<T>` | `[x]`, its number's arithmetic wrapped as std's impls write it, `w += 1` by its number too, `w += x` the variable or the field given a new `[x]`, and through a `&mut`, a closure's capture's and an item a call gives, `v[i] += ..`, too, the array changed in place, `$assign(r, [..])`, generic code's `*a += b` of a `T: AddAssign` its dictionary's, which assigns the box's `value`, a signed one's `/` and `%` `wrapping_div` and `wrapping_rem`, its `sum()` and `product()` its `+` and `*` folded, shown as its number | ([0175](../decisions/0175-wrapping.md), [0396](../decisions/0396-a-compound-assignment-in-generic-code.md)) |
| `Saturating<T>` | `[x]` as a `Wrapping` is, `+`, `-`, `*`, `pow` saturating, a signed one's `/` `saturating_div`, `-` and `abs` `saturating_neg` and `saturating_abs`, `%` and the bit operations its number's, its `sum()` and `product()` (of an unsigned one, as std's) saturating, shown, compared and hashed as its number | ([0175](../decisions/0175-wrapping.md), amended) |
| `f64` | number | |
| `f32` | number, each result rounded by `Math.fround` | printed with its own shortest digits ([0122](../decisions/0122-f32.md)) |
| `bool` | boolean | |

- **Overflow wraps, as in a release build.** `i32::MAX + 1` is
  `i32::MIN`, as with `-Coverflow-checks=off`; a native debug build would
  panic. This holds even though `cfg!(debug_assertions)` is true, and
  `-Coverflow-checks=on` doesn't change it. Overflow rustc can see at
  compile time is still rustc's error
  ([0011](../decisions/0011-numbers.md), [`wrapping`](../../test/corpus/wrapping.rs)).
  An `a..` stepped past its type's last integer wraps to its first too,
  `$rangeFromNext(bytes, 0, 255)`, and a `char`'s steps past the
  surrogates ([0129](../decisions/0129-range-values.md), [`range_from_wraps`](../../test/corpus/range_from_wraps.rs)).
  An `a..=b` stepped past its type's last, or before its first, is std's
  exhausted range, `-128..=127 (exhausted)`: its steps leave the bound
  unwrapped, and what reads its own state wraps it, `r.start & 255`; of a
  `let` not `mut` of `a..=b`, which nothing steps, as it is
  ([`range_inclusive_exhausted`](../../test/corpus/range_inclusive_exhausted.rs)).
- **Division and remainder panic as Rust's do,** in every build: by zero,
  and `MIN / -1`, with Rust's messages, `attempt to divide by zero`
  ([0012](../decisions/0012-panics-and-runtime-helpers.md)).
- **A shift by an amount known only at run time is masked** to the type's
  width, as in a release build.
- **Casts are Rust's:** an integer wraps or truncates; a float saturates,
  `300.7 as u8` is `255`, and NaN is `0`.
- **`parse` is Rust's grammar, with Rust's errors:** `+42`, `inf`, `1e400`,
  a leading space refused, `ParseIntError { kind: PosOverflow }`, found
  where Rust finds it, `"999x"` overflowing a `u8` before its `x`
  ([0063](../decisions/0063-text.md), [0154](../decisions/0154-number-methods.md)).
- **An integer is never JS's `-0`:** `-2 % 2` is `0`, and so is `-4 * 0`
  ([0064](../decisions/0064-numbers.md), [`remainder_sign`](../../test/corpus/remainder_sign.rs),
  [`product_sign`](../../test/corpus/product_sign.rs)).
- **Arithmetic is exact; library functions are JS's.** `+ - * /` and `sqrt`
  give Rust's answers, an `f32`'s included. `sin`, `exp`, `powf` and the
  others are JS's `Math`, which may differ from Rust's in the last bit;
  `powf`'s special cases are Rust's, `1.0.powf(f64::NAN)` being 1, where JS's
  `**` gives NaN; a constant power, or a constant base but ±1, `2f64.powf(n)`,
  is `**` itself ([0182](../decisions/0182-boundary-matrices.md)).
  `powi` multiplies as Rust's does, so a variable's square, `x.powi(2)`,
  or a field's, `p.x.powi(2)`, is `x * x`, never `x ** 2`, whose precision
  is the engine's
  ([0064](../decisions/0064-numbers.md)).
- **`size_of`, `align_of`** are wasm32's: a pointer is 4 bytes
  ([0145](../decisions/0145-type-facts.md)). Generic code asks them of a
  type built of its type parameters of its callers, as of a parameter:
  `size_of::<[T; 2]>()`, and `size_of::<Self>()` of an `impl<T> for
  Wrap<T>` over `[T; 2]`, whose dictionary is made with it (#2287), as
  is a trait default's `size_of::<Self>()`, each impl's (#2290), a
  library trait's too in a consumer's own impl (#2291). It
  asks them of an associated type through its trait's dictionary, a
  library's trait's too, `size_of::<Self::Item>()` of rand_core's
  `BlockRngCore`: a library's
  trait carries them where each of its own impls can say its type's, and
  otherwise a consumer's `size_of` of it is refused at compile time. A
  library trait's generic method, `fn sized<X>(&self, x: X)`, is given,
  through any dictionary of the trait, the facts of its own type parameters
  that the library's contract lists. A consumer's impl of the trait whose
  method needs another such fact is refused at the impl, since the
  library's generic code can't give it
  ([0145](../decisions/0145-type-facts.md), amended, #2285).

- **Methods are std's, by its steps and with its panics:** `clamp`,
  `from_str_radix`, `div_ceil`, `ilog10`, `isqrt`, `midpoint`, a float's
  `signum`, `fract` and `to_radians`
  ([0154](../decisions/0154-number-methods.md)), and an integer's `checked_*`,
  `wrapping_*`, `overflowing_*` and `saturating_*`, each of the exact result
  ([0155](../decisions/0155-integer-families.md)), its bits rotated, one
  isolated, `lanes.isolate_lowest_one()` being `lanes & -lanes`, and its
  bytes, little-endian natively, as wasm32's are
  ([0156](../decisions/0156-integer-bits-and-bytes.md)). A NaN's sign and
  payload aren't kept, so `is_sign_negative` of one is `false`.

What's refused of numbers is in [the limitations](limitations.md#numbers-and-text).

## Text

A `String`, a `&str` and a `Box<str>` are a JS string; a `char` is a
one-character string ([0023](../decisions/0023-strings-references-shared-state.md),
[0034](../decisions/0034-strings-and-chars.md)). JS strings can't be changed, so
sharing one is copying it: `clone()` is the string itself, and `push_str` is
`s += t`.

- **Lengths, slices and offsets count UTF-8 bytes, as Rust's do.**
  `"héllo".len()` is `6`; `&s[a..b]`, `find`, `rfind` and `char_indices`
  are in bytes; a slice inside a character panics with Rust's message,
  `byte index 2 is not a char boundary; it is inside 'é' (bytes 1..3 of
  string)` ([0138](../decisions/0138-string-byte-counts.md)). Each counts from
  the start of the string. Where an offset is only a place in the string it
  was found in, cut there, never seen as a number, it's JS's, `indexOf` and
  `slice`, which cut the same text
  ([0642](../decisions/0642-a-place-found-in-a-string-is-js-units.md)).
- **A `String` is edited by its bytes too:** `pop`, `insert`, `remove`,
  `truncate`, `retain` and `clear` give its place the new string, and panic
  where Rust's do ([0149](../decisions/0149-string-editing.md)).
- **`chars()` is by code point, and lazy:** JS's own string iterator,
  `s[Symbol.iterator]()`, a `for` over it `for (const c of s)`, where only
  its front is stepped; the runtime's `$chars(s)`, which knows its back,
  its rest and std's hint, where the crate steps one from its back, asks
  its `as_str()`, `size_hint()` or `{:?}`, or gives one to code it doesn't
  see; `char_indices()` is `$charIndices(s)`. Each reads only the `char`s
  it steps to, so `rest[i..].chars().next()` costs what Rust's does
  ([1117](../decisions/1117-a-strings-chars-are-lazy.md)).
- **`bytes()` and `as_bytes()` are the UTF-8 bytes,** lent, `$utf8Bytes(s)`, an array never written, copied where
  they're owned, `to_vec()`'s; `into_bytes()` is an array of its own. A
  long text's length in bytes, its bytes and where each byte is are kept by
  its text, so a parser asking `as_bytes()`, `len()` or `&s[i..]` each step
  costs what Rust's does. Their address isn't Rust's: `ptr::eq` of them is
  refused, and a pointer into them is only read through, stepped along and
  compared with another into them. A byte string `b"GET"` is `[71, 69, 84]`
  ([0126](../decisions/0126-byte-strings.md)), and one of more than 16 KiB,
  an `include_bytes!` say, `$bytes("R0VU…")` of its base64 text, which
  makes the same array ([1110](../decisions/1110-a-large-byte-constant-is-base64-text.md)).
- **`to_uppercase` and `to_lowercase` are Unicode's,** `ß` to `SS`;
  `to_ascii_uppercase` changes ASCII letters only. `char`'s questions,
  `is_alphabetic` and the rest, are Unicode properties
  ([0063](../decisions/0063-text.md)), asked of Rust's own tables, its
  Unicode version's, whatever the JS engine's is: `$isAlphabetic(c)`,
  `$toUppercase(s)`, and `{:?}`'s escapes; `is_control()` alone is JS's
  `\p{Cc}`, which no Unicode version changes
  ([1163](../decisions/1163-unicode-is-rusts-tables.md)). A locale's,
  `toLocaleLowerCase()`, Turkish's `I` to `ı`, is
  `js::string::to_locale_lower_case(text, None)`, its locales left out where
  they're `None`, the host's, and `to_locale_upper_case` its other way.
  The host's own `toLowerCase()`, its tables, no locale's, is
  `js::string::to_lower_case(text)`, and `to_upper_case` its other way:
  write those for a faithful port of JS, whose behavior is what the host
  gives, and `to_lowercase` for Rust's; of a character a newer Unicode gave
  a case, U+A7DD, they answer differently (#1914).
- **`split`, `lines`, `split_whitespace`, `strip_prefix`, `split_once`,
  `replace`, `starts_with`** and the other common methods behave as Rust's,
  with an empty pattern too. Use `js::string::replace_all(text, pattern, replacement)`
  for the host's `text.replaceAll(pattern, replacement)`, including templates
  such as `$&`, and UTF-16 positions for an empty pattern. A closure, a function such as
  `char::is_numeric`, or a set of `char`s, `[';', ',']`, is a pattern of
  every method that takes one: `find`, `split`, `rsplitn`, `match_indices`,
  `split_once`, `strip_suffix`, `replacen` and the rest
  ([0157](../decisions/0157-char-predicates.md)); `get(range)`
  is `None` where slicing panics. `splitn`, `rsplit`, `split_terminator`, `split_at`,
  `match_indices`, `matches` and the `trim_*_matches` search as Rust's do,
  `rsplit` from the end ([0150](../decisions/0150-string-patterns.md)).
- **Strings and `char`s order by code point,** `<`, `cmp`, `sort()`, a
  `BTreeMap`'s keys and a range of `char`s, an emoji after U+FFFD as in
  Rust; **`trim()` removes Unicode's White_Space,** U+0085 but not U+FEFF
  ([0183](../decisions/0183-code-point-order-and-trim.md)). Sorted by
  their `encode_utf16()`s, `sort_by(|a, b|
  a.encode_utf16().cmp(b.encode_utf16()))`, they order by UTF-16 units,
  an emoji before U+E000, which is JS's `sort()`
  ([0945](../decisions/0945-utf16-order-is-js-sort.md)).
- **A type compared with another by its own `PartialOrd<B>`,** `cm < mm`
  and `&cm < &mm` alike, is its `partial_cmp` against 0, or its own `lt`
  where it writes one; in generic code, `fn less<A: PartialOrd<B>, B>(a:
  &A, b: &B) -> bool { a < b }`, its dictionary's `lt`
  ([0057](../decisions/0057-ordering.md), amended).
- **Generic code compares a type parameter every caller gives a number by
  JS's own operators,** `fn clamp<T: PartialOrd>(value: T, min: T, max: T)
  -> T` called with `i32`s and `f64`s alone is `value < min ? min : …`,
  given no dictionary, as JS's `<`, `<=`, `>`, `>=`, `===` and `!==` are
  Rust's of numbers, `NaN` and `-0` included. A function a caller gives
  anything else (a struct, a `char`, an `i64`), a `pub` one, which JS or
  another crate may call, and one that asks `partial_cmp`, `cmp`, `max` or
  `min` keep their dictionary
  ([1115](../decisions/1115-what-generic-code-needs-of-its-type-parameters-has-one-catalogue.md),
  amended).
- **`==`, `<`, `partial_cmp` and `cmp` each run what Rust's impls say,**
  never one for another: a derived `PartialOrd` beside your own `Ord`
  compares the fields, and your own `PartialOrd` beside a derived `Ord` is
  asked by `<`; std's sorts, heaps, `max`, `min` and `clamp` ask `<` and
  `<=`, your `lt` where you write one. In generic code a `T: Ord`'s `==`,
  `<` and `partial_cmp` are its `PartialEq`'s and `PartialOrd`'s, reached
  as Rust's supertraits are: `TOrd.PartialOrd().lt(a, b)`
  ([0057](../decisions/0057-ordering.md), amended).
- **Your own `ne`, `max`, `min` and `clamp` are what `!=` and the others
  run,** wherever Rust calls them: generic `a != b` is `TPartialEq.ne(a,
  b)` and generic `a.max(b)` `TOrd.max(a, b)`, your impl's where you write
  one, else std's; `!=` of a reference, a `Box`, an `Rc` or a tuple asks
  its parts' `!=`, std's slice `==` (a `Vec`'s, an array's, a
  `VecDeque`'s, `starts_with`) asks each two `!=` after their lengths, and
  a B-tree's bulk build asks `!=` of each two in a row, as std's do; and
  an iterator's `max()` and `min()` reduce by your `max` and `min`,
  `$reduceBy(items, pickyOrd_max)`, as Rust 1.100's do, or by std's,
  `other < self`, where your order is seen
  ([0057](../decisions/0057-ordering.md), amended;
  [0109](../decisions/0109-stable-release.md), amended).

- **A type's own `FromStr` is what `parse` calls,** `s.parse::<Role>()`
  calling `impl FromStr for Role`'s `from_str`
  ([0159](../decisions/0159-user-from-str.md)); a generic `T: FromStr`'s is
  its dictionary's, std's or the crate's, and so is an associated type's,
  `s.parse::<S::Item>()` ([0161](../decisions/0161-generic-from-str.md), amended).

- **A `Path` or a `PathBuf` is its text,** made from text and shown by
  `display()`; its `==` compares components, as Rust's does
  ([0173](../decisions/0173-paths-as-text.md)). Its `components()` are
  std's `Component`, as any enum is: `"RootDir"`, or `{ TAG: "Normal", _0:
  "usr" }`, compared, ordered and given as a path as Rust's are
  ([0716](../decisions/0716-a-paths-components.md)). A parse error's `kind()` is
  its kind, and `{:?}` of std's `IntErrorKind` its name.
- **Bytes become text as Rust checks UTF-8:** `str::from_utf8`'s
  `Utf8Error` says where the first bad sequence starts and how long it is,
  and `from_utf8_lossy` gives a U+FFFD for each
  ([0172](../decisions/0172-utf8-decoding.md)).
- **A C string is its bytes with its nul,** a `CStr` as a `[u8]` is, a
  JS array of numbers, `c"hi"` `[104, 105, 0]`; a `CString` its `Vec<u8>`
  with the nul. `to_bytes()` is a part without the nul, `to_str()` checks
  UTF-8 as `str::from_utf8` does, and `from_bytes_with_nul`,
  `from_bytes_until_nul` and `CString::new` check for their nul as std's
  do, their errors std's, cloned and compared as std's derive them; `{:?}`
  escapes what isn't ASCII as std's does, `"\xffA"`; hashed, it writes its
  length and its bytes with the nul, as std's `[c_char]` does
  ([1119](../decisions/1119-a-c-string-is-its-bytes-with-its-nul.md), amended).

- **A string's `repeat(n)` is checked as std's,** whose `[u8]::repeat`
  checks its bytes: past `usize::MAX` of them a `capacity overflow` panic
  of a `String`, raised at std's `slice.rs`, past `isize::MAX` one at
  `Vec`'s room, `$repeatText(text, n)`. Where MIR's intervals show the
  bytes fit, a constant's count, one a test bounds, `"-".repeat(if n < 3
  { n } else { 2 })`, or of empty text, it's JS's own, `"-".repeat(n < 3 ?
  n : 2)`. A signed count of text written there, `"  ".repeat(indent as
  usize)`, is given as it is, `$repeatText("  ", indent)`, which reads its
  bits as a `usize`, so a negative one panics as std's does. Text std
  makes past the engine's longest string, which JS can't hold, is refused
  as the program runs (#2487;
  [0774](../decisions/0774-room-past-isize-max-bytes-panics.md), amended).

What's refused of text is in [the limitations](limitations.md#numbers-and-text).

## Formatting and printing

`format!` is a template literal; `println!` is `console.log`, `eprintln!`
`console.error`, and `print!` writes without a newline
([0087](../decisions/0087-printing.md), [0132](../decisions/0132-std-odds.md)).
Where the program may leave a stream's line unended, a `print!` or a write
to `io::stdout()`, each line it prints there is `$print(..)`, which keeps
what's held before it, as a browser's console takes whole lines
([1130](../decisions/1130-a-line-is-formatted-through-stdouts-line-writer.md)).
What it leaves unended is held, as Rust's stdout, a line writer, holds it,
till its newline, `io::stdout().flush()`, `$flushStdout()`, or the
program's end, while stderr is written at once: `print!("a");
eprintln!("err")` shows `err` first ([1130](../decisions/1130-a-line-is-formatted-through-stdouts-line-writer.md#amendment-what-print-leaves-unended-is-held-till-its-newline-a-flush-or-the-end-2026-11-22-2319), amended, #2319).
A whole line another crate prints by `console.log` meanwhile, a
library's `println!`, comes after what's held, as one line writer writes
every crate's natively: while text is held, `console.log` is wrapped and
the held text joined to the line (#2320).

- **Every placeholder option is Rust's:** width, fill, alignment, sign, `#`,
  `0`, precision, `{:x}`, `{:b}`, `{:o}`, `{:e}`, positional and named
  arguments ([0058](../decisions/0058-format-options.md)).
- **Floats print Rust's shortest digits:** `{}` never uses an exponent,
  `{:?}` of `1.0` is `1.0`, and `{:.0}` of `2.5` is `2`
  ([0064](../decisions/0064-numbers.md)).
- **`{:?}` is Rust's `Debug`:** a type's name and fields, a string's
  escapes, `{:#?}` pretty ([0060](../decisions/0060-debug.md),
  [0137](../decisions/0137-pretty-debug.md)), a library's `{:#?}` or
  `{:x?}` of a value you give it too: your writer of its type takes
  those options where it reaches such a function, and only there
  ([0137](../decisions/0137-pretty-debug.md), amended, #1331).
- **A type's own `Display` and `Debug` are given the placeholder's
  options,** and can ask its `Formatter` for them, `f.width()`, `f.pad(s)`
  ([0143](../decisions/0143-formatter-options.md)).
- **`write!` and `writeln!` into a `String` are `s += ..`,** and the
  `fmt::Result` they give is `Ok` but where what they write fails
  ([0148](../decisions/0148-write-to-string.md)).
- **A writer's `Err(fmt::Error)`,** as chrono's formatting returns, goes up
  through each `?` with what was written before it: a `write!` to a
  `String` gives it back, and `to_string()`, `format!` and `println!` panic
  as std's do ([0187](../decisions/0187-fmt-error.md)).
- **A write's result, a `fmt::Result` or an `io::Result<()>`, is `undefined`
  or its error,** and generic code given one, which has a `Result<T, E>`
  of its type parameters, `{ TAG }`, is given it in that form,
  `$writeTagged(r)`, and gives it back as a write's, `$writeOf(r)`. A
  closure that gives one gives it as an item, `map(|w| writeln!(out,
  "{w}"))`, and a collect of them into one is std's, the first `Err`. One
  held inside what generic code holds, a `Vec<Result<T, E>>`'s items, is
  refused, #2568 (#1408, #1410; [0461](../decisions/0461-a-formatter-held.md),
  amended; [1201](../decisions/1201-campaign-6-s-stopgap-refusals-say-so-by-the-refusal-api.md)).
- **What a writer prints as it formats lands inside the line,** as Rust's
  stdout, a line writer, puts it: where your `Display` or `Debug` prints,
  or runs a drop that prints, that `println!` writes each piece through
  stdout's line as it's made, `$printing(() => { $out("a "); .. })`, and
  the writer writes its text through it, `const f = $sink()`. Standard
  error is written at once. Elsewhere a line is `console.log`'s. In a
  browser each line is `console.log`'s at its newline, and a line left
  unended at the end of the program's task is written then. Shown inside
  a `Vec`'s, an `Option`'s, a tuple's or a map's `Debug`, or a derived
  `Debug`'s field or a `Debug` builder's step, `{:#?}`'s too, each print
  lands between the value's brackets, fields and commas where Rust's
  does, `[!D(1), !D(3)]`, `Holder { grid: !Grid(1), n: 5 }`, and a
  `format!` of one prints before the line printed next; a `write!` into a
  `String` of one that returns `Err` gives the `Err` back, the text before
  it written. In a program with a `catch_unwind`, a writer that may
  panic writes through the line too, so what it wrote before its panic
  stays, `x half`; elsewhere that line is lost, difference 57. A derived
  `Debug` and a `Debug` builder of such a writer write each piece as it's
  taken, as std's builders do, so what the writer prints between them, an
  `entries` iterator's steps or a field's argument, lands between them,
  `[<step 1>1<step 2>, 2]`, and what they wrote before a part that stops
  stays. So does a `Vec`'s, a slice's, a `VecDeque`'s, an `Option`'s, a
  `Result`'s, a tuple's, a set's or a map's `Debug` of a part that may stop
  part-way, by an `Err` or by a panic a `catch_unwind` may catch: it's
  written through std's builders, `$composed(..)`, so what came before the
  part is kept, in the line or the `String` it's written to (#1561). So
  does a `RefCell`'s, a `Cell`'s, a `Mutex`'s or an `RwLock`'s, a panic
  out of a `Mutex`'s part poisoning it, as std's does. So does a
  `Reverse`'s, a `OnceCell`'s, a `OnceLock`'s, a `LazyCell`'s, a
  `Bound`'s, a `Poll`'s, and a slice's, a `Vec`'s or an array's iterator's,
  `Iter([..])`, through std's `debug_tuple`; and a range's, whose bounds
  and dots std writes straight to the formatter, each written as it's
  made, `!Grid(1)..!Grid(` kept (#1530). `Wrapping`'s, `Saturating`'s and
  a `Cow`'s `Debug` is their part's own. An iterator adapter's of such a
  part, `Rev { iter: .. }`, the std package's compiled `Debug`, which makes
  its text whole, is refused, #1633. A library's writers are shown so
  too, as its contract says which print. A library's writer that may stop
  part-way by a panic, shown in stdout's line by a program with a
  `catch_unwind`, is refused, #1633, as the library's JS makes its text
  whole: show it in a
  `format!` first, or where no `catch_unwind` catches (#1608)
  ([1130](../decisions/1130-a-line-is-formatted-through-stdouts-line-writer.md),
  amended). Such a writer's `Formatter`, held in a struct, `Quoted(f)`, or
  given to generic `fmt::Write` code, is its sink, `const quoted = [f]`,
  which takes an append, `quoted[0].value += s`, as a write
  ([0461](../decisions/0461-a-formatter-held.md), amended, #1637).
- **Arguments are taken in Rust's order:** `println!("{} {:?}", v.len(),
  v.pop())` reads the length before the pop
  ([0034](../decisions/0034-strings-and-chars.md)).
- **A `format_args!` given on is formatted where it's written:** passed
  to a function, stored or returned, an `fmt::Arguments` is a function of
  its text, `said(() => noisyDebug_fmt(value))`, its operands evaluated
  where the macro is, and its `Display`s and `Debug`s run where the
  callee formats it, as often as it does
  ([0034](../decisions/0034-strings-and-chars.md), amended, #1565). One
  given to a parameter a function writes into a writer writes into the
  sink it claims, `() => { const f = $sink(); f.write("a"); ..; return
  f.done(); }`, so each piece is a call of the writer's, and called plainly
  it gives its text
  ([1135](../decisions/1135-a-write-into-a-writer-a-piece-at-a-time.md)).
  So does one given to generic code that writes its `T` into a writer,
  `own(w, &format_args!("a{}", n))`, by reference or by value, in an
  array or a struct, the crate's function or a library's (#1745).
- **`{:x}`, `{:e}` and `{:p}` of the crate's types call its own `LowerHex`,
  `LowerExp`, `Pointer` and the like,** given the placeholder's options
  ([0165](../decisions/0165-other-fmt-traits.md)).
- **`{:p}` and `{:?}` of a raw pointer or a `NonNull` show its address as
  std's `Pointer` does:** `0x` and hex, by the `Formatter`'s sign, width,
  fill and alignment. Where `#` is set, `{:#?}` or a field of a struct shown
  by `{:#?}`, it's zero-padded to the width, or with none to wasm32's
  `usize`'s ten `char`s, `0x00001234`. Shown with options it's
  `$ptrShown(p, size, options, padTo)`, and written into a writer each
  piece is a call of the writer's
  ([0562](../decisions/0562-a-pointer-is-a-place-and-an-address.md), amended).
- **A writer of the crate's, `impl fmt::Write`, is given each piece std
  gives it:** a `write!`'s literal pieces, each value's as its `fmt` writes
  it, an integer's sign apart, a float's parts, each fill char a
  `write_char`, the writer's own where it has one. A writer of the crate's
  shown into it writes into it too, `$writingInto(f, pointDisplay_fmt, p)`
  ([1135](../decisions/1135-a-write-into-a-writer-a-piece-at-a-time.md)):

  ```js
  const f = $writerSink(log, logWrite_writeStr, logWrite_writeStr);
  f.write("at ");
  $writingInto(f, pointDisplay_fmt, p);
  $writePadded(f, "zoë", { width: 6, align: "Right" });
  ```

  A library's type reachable from outside it, generic or not, or one it
  gives out as an `impl Trait`, is written so too, by its dictionary,
  `$writeBy(f, Dep.hexyDebug, h, options)`: its library compiles its
  writer to write through a sink. A generic writer writes a value only its
  dictionary knows the same way, `$writeBy(f, TDisplay, x)`: by the
  dictionary's `fmtInto`, each piece a call of the writer's, which it
  carries where a write into a writer reaches its type, or where its
  writer may print; else, formatted plainly, by its text (#1712). std's
  iterator adapters' `Debug`, `Fuse { iter: Some(..) }`, is written so by
  `@rust-js/std`'s compiled bodies, a `Flatten`'s and a `FlatMap`'s too,
  `Flatten { inner: FlattenCompat { iter: Fuse { iter: Some(IntoIter([[1],
  [2]])) }, frontiter: None, backiter: None } }`, its private
  `FlattenCompat` as stepping leaves it, and a `Zip`'s, whose `ZipFmt`
  its sides' facts pick as std's specialization picks it by their types:
  of two random-access sides, slices' iterators or ranges, `Zip` alone;
  of others, `Zip { a: Chars(['b']), b: Iter([7]) }`; and a
  `Successors`', `Successors { next: Some(100) }`, std's struct where its
  `{:?}` is asked. An `Option`'s iterators and `once(x)` show the item
  they have left, `Once { inner: IntoIter { inner: Item { opt: Some(7) }
  } }`. Of a `StepBy` of an integer range, `{:?}` is refused (#2289). A slice's `Chunks` and `Windows` show std's
  struct of them, `Chunks { v: [5], chunk_size: 2 }`: the slice they have
  left, as stepping from either end leaves it, and the size they cut by;
  a `ChunksMut`'s is refused, as std's shows the raw slice pointer it
  holds, `Pointer { addr, metadata }`, which rust-js doesn't show yet
  (#2293). A range's `Debug`, `1..4`, is its
  start, its dots and its end, each a call of the writer's, the bounds by
  the same options, as std writes it; of a `RangeInclusive` of numbers or
  `char`s, then ` (exhausted)` where it's been stepped through, a write
  made only where it is, `if (range.exhausted !== undefined) {
  f.write(" (exhausted)"); }`, tested after its end is written, as std
  tests it (#1963). A formatting impl of a reference to, a
  `Box` of or a `Pin<Box<..>>` of your own type, `impl Display for
  &ByRef`, is that type's: `{}` of a `&ByRef` calls it, as Rust does,
  and writes into a writer a piece at a time by it too (#1798). A `dyn` a
  library gives out, `Box<dyn Debug>` of a std value or of a published type
  whose impl is written by hand, is written so by its dictionary too; one of
  a value whose writes the library can't follow so, a private type's, a
  derived `Debug`'s or a type parameter's, is refused where a consumer
  writes a `dyn` a piece at a time (#1797). A `dyn Error`'s `Debug`, `{:?}`
  of a `Box<dyn Error + Send + Sync>`, is written by its dictionary as std
  writes it, a message's, a parse error's, serde_json's or an `io::Error`'s
  each a piece at a time (#2250), and an `io::Error` or its `ErrorKind`
  itself, by `{}` or `{:?}` or as a derived `Debug`'s field, is written so
  too (#1420).
- **Generic code that writes to any writer, a `W: fmt::Write`,** is given
  a `String`, a `Formatter` or the crate's own writer in a box, with a
  dictionary of its `write_str`, `write_char` and `write_fmt`
  ([0180](../decisions/0180-generic-writers.md)). Its `write!` calls the
  dictionary's `writeFmt`, as Rust calls `W::write_fmt`, given the function
  of its `Arguments` that writes each piece into the sink it claims, `() =>
  { const f = $sink(); ..; return f.done(); }`: a writer's own `write_fmt`
  runs, and std's writes each piece into its `write_str`
  ([1135](../decisions/1135-a-write-into-a-writer-a-piece-at-a-time.md)).
  A `String` keeps what it was written before a value that fails (#1696).
- **A `write!` into an `io::Write` writes each piece by the writer's
  `write_all`,** as std's `write_fmt` does: its own `write_all` where it
  writes one, else std's over its `write`, given each piece's UTF-8 bytes.
  Every io writer's dictionary's `writeFmt` is std's,
  `$ioWriteFmt(writeAll)`, or the writer's own `write_fmt`, and is given
  the function of the `Arguments`: a writer's of the crate's or a
  library's, its type known or not, a `dyn Write`'s, a `File`'s, a `&mut
  [u8]`'s, and a `Vec<u8>`'s or a standard stream's given to generic code.
  So a `write` that logs, writes part of what it's given, or fails at a
  piece sees what native Rust's sees. A write's error ends the `write!`
  with it; a value whose `fmt` fails is std's panic (#2652,
  [1135](../decisions/1135-a-write-into-a-writer-a-piece-at-a-time.md)).
- **A `&mut [u8]` writes what fits and re-points the slice past it,** as
  std's `Write for &mut [u8]` does, its type known, given to generic code
  or made a `dyn Write`: its `write_all` and `write!` past its room give
  `Err(WriteZero)`, a value the caller reads, and the caller's slice is
  what's left. A `&mut` to a place that holds a `&mut` to an object, made
  a `&mut dyn Trait`, runs its impl over `&mut T` as generic code would
  (#2656, #2662, [0392](../decisions/0392-a-writer-of-bytes.md)).
  A `write!` into a `Vec<u8>` or a standard stream, its type known, is its
  text, `$writeText(v, text)`, as `print!`'s is; where a value may fail it
  keeps what was written before it, then panics as std's does, and into
  stdout a value that prints as it's formatted prints after the pieces
  before it, as `print!`'s does (#2657).
- **`fmt::write(w, args)` is std's own `write_fmt`:** what it writes is
  given to the writer's `write_str`, never to a `write_fmt` of the
  writer's own, so a writer whose `write_fmt` is `fmt::write(self, args)`
  writes once, as Rust's does
  ([0446](../decisions/0446-a-dyn-fmt-write.md), amended, #1697).

What's refused of formatting is in [the limitations](limitations.md#formatting).

## Values, copying and mutation

| Rust | JS |
|---|---|
| struct | object, `{ x, y }` ([0020](../decisions/0020-structs-and-tuples.md)); a field marked `#[rust_js::flatten]` is its struct's fields in the parent's object, `{ ...createRenderState(prefix), generateStaticMarkup }`, read through as the parent's, `state.base.prefix` being `state.prefix`, and lent whole, `&state.base`, the parent's object itself, as a JS object that extends another is, or read whole by value, whose copies, clones, `==`, orders, hashes and keys are its own fields alone, `{ min: r.min, max: r.max }`, in a library each a consumer can reach; not lent mutably, nor of a name its parent has too ([0204](../decisions/0204-flattened-props.md), amended, #1820); a reference to a struct is its referent's keys copied, `{ ...item, severity }`, read through, never lent whole, and refused where the copy could be told from its referent: a `&mut`, a `Cell` or `RefCell` of the referent's own, or a referent changed in place or compared by address ([0204](../decisions/0204-flattened-props.md), amended, #1819); a JS object is never flattened, which anything holding it may write after the copy, but copied where it's made, `js::object::spread(..)` (#1822); of a `RefCell` of a discriminated union, its tag and variants' keys are a class's own, each set where it's written whole, an earlier variant's key kept ([1044](../decisions/1044-a-flattened-state-is-its-classs-own-keys.md)); of an enum each of whose variants has a key no other has, or a type parameter given one, its variant's keys, no tag, each present even where it's `undefined`, the variant tested by its key, `"getter" in node`, and a whole write deleting the other variants' keys first ([1071](../decisions/1071-a-flattened-enum-is-told-by-its-keys.md)); of a `#[rust_js::untagged]` enum each of whose variants holds a record, its record's keys, `{ key, ...composition }`, declared `{ key: string } & CompositionInput`, its test the parent's, a key its parent has too refused, never written whole ([1071](../decisions/1071-a-flattened-enum-is-told-by-its-keys.md), amended, #1818) |
| tuple, tuple struct | array, `[a, b]` |
| unit struct, `()` | `undefined`; a unit struct named `#[rust_js::name = "click"]`, that string ([0223](../decisions/0223-webapi-event-and-tag-maps.md)) |
| fieldless enum variant | its name, `"Green"` ([0013](../decisions/0013-fieldless-enums.md)); under a `#[repr(..)]` of an integer of 32 bits or fewer, its number, `0`, its module's `const`, read by its name, `const Empty = 0;` ([0722](../decisions/0722-a-repr-enums-variant-is-its-number.md)) |
| enum variant with fields | `{ TAG: "Circle", r }`, `{ TAG: "Some", _0: x }` ([0033](../decisions/0033-enums-with-fields.md)) |
| `Result` | `{ TAG: "Ok", _0: v }`, `{ TAG: "Err", _0: e }` ([0035](../decisions/0035-results-and-throwing-js.md)) |
| `Option` | the value, or `undefined` for `None` ([0030](../decisions/0030-option.md)); `null` for `None` of a `#[rust_js::nullable]` field or function ([0275](../decisions/0275-nullable-writes-null.md), [0574](../decisions/0574-what-reacts-scheduler-heap-asks.md)), and left out until set of one that's `#[rust_js::optional]` too ([0810](../decisions/0810-an-optional-nullable-field-is-absent-until-set.md)); a `Some` of what could look like `None`, `Option<()>` or `Option<Option<T>>`, is boxed, `{ $someNone: n }` ([0051](../decisions/0051-generic-options.md)), but of a local `Option<Option<T>>` made and read only where it's held, its inner `Option` only tested, `None` `undefined`, `Some(None)` `null` and `Some(Some(v))` `v`, and so of a local `Option` of an untagged enum that may be `null` but never `undefined`, `Some(v)` `v` ([1017](../decisions/1017-an-option-of-an-option-held-where-its-made-is-its-payload.md), amended); a `#[rust_js::nullable]` field of an `Option` of what may be `undefined` but never `null` holds `null` for `None` and the value for `Some`, `undefined` too ([1070](../decisions/1070-a-nullable-field-of-what-may-be-undefined-holds-the-value.md)); where a `None` leaves for JS as `undefined` alone, a binding's optional argument, what a function JS calls returns, a `pub` struct's plain field, a JS callback's argument, what may hold a `None` JS gave, `null`, is given `?? undefined` ([0030](../decisions/0030-option.md), amended); a combinator's subject, `r.snap.map_or(0.0, |s| s.threshold)`'s, of a struct JS gives an exported function, is read once, as Rust reads it: in place where that's one read, `r.snap?.threshold ?? 0`, or where it's a local, a constant or a module's variable, else a `const` first, `const option = r.step; option != null && option > 0.5`, as a getter may answer each read anew ([1022](../decisions/1022-a-field-of-a-struct-js-made-is-read-as-rust-reads-it.md), amended, the user's decision, #1908) |
| `#[repr(transparent)]` struct | its field: `Meters(x)` is `x`, `m.0` is `m` ([0584](../decisions/0584-a-transparent-struct-is-its-field.md)) |
| `Box<T>`, `Arc<T>` | the value itself; a `Box`'s `as_ref()` and `as_mut()` too, `b.as_mut().push(2)` is `b.push(2)` ([0550](../decisions/0550-a-known-as-mut-is-the-value.md)) |
| `Rc<T>` | the value itself; `{ value, strong, weak }` where the crate reads its counts, `strong_count` or a `Weak`'s `upgrade` ([0320](../decisions/0320-counted-rcs.md)); of a `#[rust_js::class]`, the instance itself, its counts hidden beside it (#1228) |
| `Weak<T>` | what its `Rc` is, the value itself, and `null` of `Weak::new()`, where nothing asks whether it's alive; its counted `Rc`'s box where the crate counts it ([0843](../decisions/0843-a-weak-nothing-upgrades-is-the-value-itself.md)) |
| `Cell`, `RefCell`, `Mutex`, `RwLock`, an atomic, an `UnsafeCell` | `{ value }`, an `UnsafeCell`'s `get()` the cell itself, the handle a raw pointer to its value is; a `Cell` or a `RefCell` in a struct's or a variant's field is its value, a `RefCell` lent there `$fieldCell(x, "f")`, a cell of the property; a `Cell` or a `RefCell` only borrowed for a moment in a variable is its value; a `RefCell` of an array, a `Map`, a `Set` or an object is that object ([0144](../decisions/0144-locks.md), [0287](../decisions/0287-cells-as-variables.md), [0288](../decisions/0288-cell-fields.md), [0362](../decisions/0362-refcell-fields-never-counted.md), [0863](../decisions/0863-a-refcell-of-an-object-is-the-object.md)) |
| `thread_local!` | a variable of its module, `let taskCount`, exported `export let`, which only its module sets, or a `{ value }` cell (below) ([0270](../decisions/0270-module-variables.md)) |
| `static mut` | a variable of its module by the same rule, `let COUNT`, exported `export let`, which only its module writes; its `{ value }` where it gives a pointer to it on ([0096](../decisions/0096-statics.md)) |
| `Vec`, slice, array | array |
| `TypeId` | its type's key, a string, `"u8"`, whatever std's fields: a copy of one is the string, and a `&mut` to one a `{ value }` cell, as a `String`'s is ([0331](../decisions/0331-dyn-any.md), amended) |

- **A move never copies:** Rust won't let the old name be used again.
- **A `Copy` value is copied only if its type is changed in place
  somewhere,** `{ ...p }`; otherwise sharing the object can't be told apart
  from copying it. A whole write through a `&mut` changes it in place, and
  so does a closure's write of what it took by reference, `|x| p = Point {
  x }`: `let q = p;` before it is `const q = { ...p };`. Given to a
  function of the crate's that only reads it, its fields, never changing,
  moving or borrowing it, it isn't copied, `incidenceAt(c, y)`, where
  nothing can change the caller's value while the call runs: one a
  closure, a `&mut` or a raw pointer can reach is still copied (#1801). A derived
  `clone()` copies what needs copying, and `vec![x; n]` makes `n` separate
  values. A hand-written `Clone` of a `Copy` type runs where std's code
  calls it, `cloned()`, `to_vec()` or a clone of an `Option` or a tuple of
  it, generic code bounded by `T: Copy` alone too, and never where std
  copies the bits, `copied()`, `copy_from_slice` or `partition`
  ([0623](../decisions/0623-a-copy-std-makes-is-a-copy.md), amended;
  [0052](../decisions/0052-std-trait-impls.md),
  [0147](../decisions/0147-replacing-through-mut.md),
  [`copy_mutation`](../../test/corpus/copy_mutation.rs)). A `Vec<T>`, a
  `Box<[T]>` and a `CString`'s bytes are one array, which `into_vec()`,
  `into_boxed_slice()` and `into_bytes_with_nul()` hand on without a copy:
  a clone of one is copied where it may be changed in place as any of them
  ([0530](../decisions/0530-std-iterators-of-arrays-clone-where-they-are.md),
  amended).
- **`&T` is the value. `&mut` to an object is the object**, changed in place
  ([0025](../decisions/0025-vec-loops-refcell-mut.md)). A `&mut` to a number, a
  string or an `Option` names its place when it's in a variable, `*r += 1`
  being `x++`; given to a function, it's a box `{ value }` the caller
  reads back; kept elsewhere, a handle with a getter and a setter
  ([0074](../decisions/0074-mut-boxes.md),
  [0099](../decisions/0099-mut-references.md)).
- **Generic code's `&mut T` is a box `{ value }`, whatever `T` is,** as `T`
  may be a number: a `&mut` of an object given to it is an in-place cell
  of the object, `reset($cellOf(p))`, whose write changes `p` in place, at
  a call, a `fn` pointer and a function value alike
  ([0454](../decisions/0454-a-mut-given-as-a-type-parameter.md), amended;
  [1115](../decisions/1115-what-generic-code-needs-of-its-type-parameters-has-one-catalogue.md)).
  A `&mut` to a function, which is the function, is given a box of its
  place, as a number's is, so a write of the whole there is the caller's:
  `set(&mut c, make(100))` is `const r = { value: c }; set(r, make(100));
  c = r.value;`, and a generic struct's field holds a handle on the place,
  `{ f: { get value() { return c; }, set value(value) { c = value; } } }`;
  one read as a value, generic code's own `f: &mut F`, given with another
  of its type that generic code may write it whole with, `set(f, g)`, is
  refused (#2743). Made a `&mut dyn` of a trait not a function's, whose
  impl may give generic code the `&mut T` it writes whole, `impl<T:
  ?Sized> GetMut<T> for T`, the pair is on a handle of its place, as a
  number's is, `{ impl, get value() { return c; }, set value(value) { c =
  value; } }`; one read as a value, made a `dyn` whose trait names its
  type, `dyn GetMut<G>`, is refused (#2748). One read as a value held in
  a struct's field held as generic code's box, `Holder { f: g }`, is
  refused where the struct is given to generic code with another of its
  type, in another argument or another of its fields, `set_held(h,
  other)` (#2745); given none, it's only called, and runs.
  A generic function given as a value takes its callers' forms, so it can
  be given to std's code, `rows.iter_mut().map(view)`: that's its `fn`
  pointer, `const viewVecU8Fn = (r) => view($cellOf(r))`. Generic
  code that calls it as an `F` in its own forms is given the function
  itself ([1114](../decisions/1114-a-reference-a-pointer-may-leave-with-is-its-places-pointer.md),
  amended). A function given for an `F: FnOnce()`, `FnMut()` or `Fn()`
  through references and boxes is the function too, as std's `impl
  FnOnce for &mut F` calls what it refers to: `invoke(&mut callback)` of a
  `Box<dyn Fn()>` is `invoke(callback)`, one a boxed `&mut` holds
  `invoke(lent.value)`; and so for generic code that declares `f: &mut
  F`, which it holds as the function, `call_twice(&mut boxed)` is
  `callTwice(boxed)` (#2698), or a `&mut` to that at any depth, `f: &mut
  &mut F`, the function too, whose write of the whole, `**f = g`, is
  refused as `*f = g` is ([0099](../decisions/0099-mut-references.md),
  amended, #2704). Where `F` is also given back or in another
  parameter, or bound by a trait besides its function trait, whose impl
  would be given the function (#2720), the `&mut` would have to be both
  the function and its place, and it's refused ([0454](../decisions/0454-a-mut-given-as-a-type-parameter.md), amended).
  Generic code given `F` through a trait whose entry gives back the `&mut
  F` it calls, a `&mut dyn Lend<F>` or a `G: Lend<F>`, is given the
  function so too: of a `&mut` to a `&mut Box<dyn FnMut>`, the
  dictionary's entry gives back the function read through, `$givingBack(tLendT, { lend: (given) => ({
  value: given.value.value }) })`, where no entry of the trait takes an `F`
  or gives one otherwise and nothing else of it names `F`; else, and for
  an `F` inside another argument of the trait, `Lend<Option<F>>`, or a
  `dyn` held otherwise, `Box<dyn Lend<F>>`, it's refused (#2706).
  Given inside another type of what generic code takes by value, an
  `Option<F>`, a tuple `(F, u32)`, a `Vec<F>`, an array, a `Box` or a
  struct, of an `F` only called there, each `&mut` is read through where
  it's given, made anew as nothing else holds it: `call_all(vec![&mut
  boxed])` is `callAll($readThrough([..], { each: 1 }))` (#2721). So too a
  `&mut` to a plain closure or an iterator in a generic struct's field,
  `Holder<F>`, `Stepped<I>`, which the struct holds in its field's box
  wherever its type is, `{ it: $cellOf(v) }` (#1405), a closure's a handle
  on its place (#2743), where generic code bound by a function trait or
  `Iterator` calls or steps the field as it is: `step(Stepped { it: &mut v
  })` is `step($readThrough({ it: $cellOf(v) }, { fields: { it: 1 } }),
  ..)`; a field declared `&mut F`
  generic code reads through its box itself (#2724). Where generic code
  may call or step it and it's held otherwise, behind a reference, `&mut
  Vec<F>`, `&mut Holder<F>`, an impl's `&mut self`, in an enum's
  variant or a struct that holds itself, as an iterator's items, `impl IntoIterator<Item = F>`, or `F` is
  also given back, in another parameter, bound by another trait or
  another bound's associated type, `S: Sink<Item = F>` (#2723), it's
  refused, as a `&mut Vec` in a struct's field for an `I: IntoIterator`
  is (#2724); where generic code never calls it, `fn first<F: FnMut()>(v:
  Vec<F>) -> Option<F>`, it's given as its caller holds it, the place,
  which its caller calls.
  Given for a `T` no function trait bounds, `fn rearmed<T: Rearm>(slot:
  &mut T)`, it stays the place, which a write through replaces the box in.
  std's code rust-js writes itself, an iterator's `find` or `any`, a
  `Vec`'s `retain`, an `Option`'s `map`, is given the function so too:
  `(0..4).find(&mut p)` of a `Box<dyn Fn(&u32) -> bool>` is
  `.find((item) => p(item))`, and of a `p: &mut Box<..>` given on,
  `.find((item) => p.value(item))`; a `&mut` std keeps rather than
  calls, `held.push(&mut p)`, stays the place, which a write through
  replaces the box in (#2670).
- **`*r = v` replaces the value whole, as Rust's does:** an object `r` is
  becomes `v` in place, `$assign(r, v)`, so every name for it sees `v`;
  `mem::replace`, `mem::swap` and `mem::take` the same. An enum with a
  fieldless variant, whose `Off` is a string, is reached through its place
  instead, as a number is; so is an `Rc`, whose owners share what it
  points at: `*update.next.borrow_mut() = next` is `update.next = next`
  ([0147](../decisions/0147-replacing-through-mut.md), amended). A `&mut`
  kept in a `Result`, an `Option`, a tuple or a struct's field is the
  object too: `*map.get_mut(k).ok_or_else(..)? = v` makes the map's entry
  `v`, `$assign(result._0, v)`, while a `Vec`'s item written whole is its
  place, `v[$at(v, i)] = p`
  ([0099](../decisions/0099-mut-references.md), amended).
- **A function whose signature has a raw pointer in its result or another
  parameter is given, for each `&mut` of a number, the pointer to its
  place,** never a box of a copy: `ptr_from_mut(&mut n)` is
  `ptrFromMut($ptr(n, "value", 0))`, so the pointer it lets out writes `n`
  after the call, and `ptr::eq` of it and `&raw mut n` is `true`. In
  generic code a raw pointer of a type parameter is a handle whose `value`
  is the referent; where the caller's is the value itself, a slice's, it's
  given as `$ptrTo(array)` and read back as `.value` at a call ([1114](../decisions/1114-a-reference-a-pointer-may-leave-with-is-its-places-pointer.md),
  [1115](../decisions/1115-what-generic-code-needs-of-its-type-parameters-has-one-catalogue.md)).
- **`Rc::clone` shares the one object,** as Rust's does. Where the crate
  reads an `Rc`'s counts, `Rc::strong_count` is `rc.strong`, counted where
  it's made, cloned and dropped, and the last drop runs what it points at's
  destructor ([0320](../decisions/0320-counted-rcs.md)). `Rc::ptr_eq` of
  an `Rc` of a struct with fields is `a === b` of the objects, and counts
  nothing; a `#[repr(transparent)]` one is its field, and counts ([0582](../decisions/0582-ptr-eq-of-an-object-is-its-identity.md)).
  Of an `Rc<dyn Fn>` it's `a === b` of the functions where each `Rc` that
  may be one is made of a closure written in its `Rc::new`, and counted
  where one may be made of a function item, a closure's variable or a type
  parameter's function, which another `Rc` may be made of too ([0959](../decisions/0959-ptr-eq-of-a-closure-made-with-its-rc.md)).
  `Rc::as_ptr` is a pointer to what it points at, so `Rc::as_ptr(a) ==
  Rc::as_ptr(b)` is `a === b` too, and of an `Rc` of a number it counts,
  as `ptr_eq` does ([0562](../decisions/0562-a-pointer-is-a-place-and-an-address.md), amended).
  Where the crate reads a `dyn Fn`'s address, `ptr::addr_eq(&*a, &*b)` or
  `Rc::as_ptr`, each `Box`, `Rc` and `Arc` made a `dyn Fn` of its
  arguments of a function
  another may hold too, a `fn` pointer or item, a closure copied or
  cloned, a type parameter's, is a function of its own,
  `(arg0) => double(arg0)`, as two allocations are apart to Rust: where
  it's unsized, or, of an `Rc`'s closure, where it's given `Rc::new`, so
  clones of one `Rc` made before are one. An `Rc` of a `fn` pointer or
  item that may be cloned, or upgraded from a `Weak`, before it's unsized
  is refused there; a crate that reads no address is unchanged
  ([0959](../decisions/0959-ptr-eq-of-a-closure-made-with-its-rc.md),
  amended, the user's decision). Two boxes of a value of no size are
  apart too, where Rust's, which allocate nothing, compare equal: Rust
  promises no address of one (difference 48). And a copy of a `Copy`
  closure that captures something, a reference to which the crate makes a
  `&dyn Fn` there, or generic code makes one of a type parameter's value,
  is a function of its own, `const c2 = c1.bind();`, as the copy is a
  place of its own to Rust, so `ptr::eq(&c1 as &dyn Fn(), &c2)` is `false`
  as Rust's is; elsewhere a copy is the function
  ([0959](../decisions/0959-ptr-eq-of-a-closure-made-with-its-rc.md),
  amended, #1090, the user's decision).
  `==` of two `Rc`s of an `Eq` value whose `==` is the crate's asks that
  `===` first, `a === b || eq(a, b)`, as std's specialization does, so
  `a == a.clone()` calls no `eq`; of an `Rc` of a fieldless enum with an
  `eq` of its own, whose `===` two allocations share, it's refused (#930)
  ([0582](../decisions/0582-ptr-eq-of-an-object-is-its-identity.md), amended).
  In generic code bounded by `T: PartialEq`, the caller says whether its
  `T` is `Eq`, a type fact, `(TEq && a === b) || TPartialEq.eq(a, b)`
  (#931).
  A `Weak` nothing upgrades or counts is what it points at, `Rc::downgrade`
  the object and `Weak::new()` `null`: what's alive is asked of no `Weak`,
  so none needs a count ([0843](../decisions/0843-a-weak-nothing-upgrades-is-the-value-itself.md)).
  A closure's upgrade of the `Weak` its own `Rc` was made of, held in a
  cell it captured and set right after it's made, always gives that `Rc`,
  as the closure runs only borrowed from it: it asks no count, and is the
  closure's own name ([0843](../decisions/0843-a-weak-nothing-upgrades-is-the-value-itself.md#amendment-a-closures-handle-on-itself-is-its-own-name)).
  Callbacks' upgrade of the `Weak` in an `Rc<OnceCell<..>>` they share,
  set once right after the call they're given to returns its `Rc`, gives
  that `Rc` once it's set and `None` before, where what the call returns
  alone owns them, so they run only while it's alive: it asks no count,
  and the cell is the `Rc`'s `let` ([0317](../decisions/0317-once-cells.md#amendment-callbacks-handle-on-what-owns-them-is-its-let)).
- **A `&mut` std gives to a number or a string in a collection is a
  handle on it,** where it's used as a value: `iter_mut()`, `values_mut()`,
  `get_mut`, `last_mut()` and a `for` over `&mut m`, each writing the slot
  it's of ([0152](../decisions/0152-std-item-handles.md)).
- **A `RefCell` counts its borrows where anything could ask,** as std's
  does: a `borrow_mut()` while another borrow is held throws `RefCell
  already borrowed` where Rust panics, and a held guard is released where
  Rust drops it, in a `finally`. A borrow nothing can meet while it's held
  is checked and not counted, and a `RefCell` field only borrowed for a
  moment, by a statement's `borrow_mut()`, `replace` or `take`, is its
  value, read and written
  ([0328](../decisions/0328-refcell-borrow-counts.md),
  [0580](../decisions/0580-a-call-asks-of-a-cell-only-what-it-may-borrow.md),
  [0585](../decisions/0585-a-refcells-replace-holds-it-for-a-moment.md)).
  Whether a borrow is counted is decided once, from MIR: counted unless
  its guard's range, from the borrow to its drop, is shown to run nothing
  that may ask, a getter of a struct JS may make or give among what may
  ([1199](../decisions/1199-one-shadow-flag.md#amendment-the-flip-cellform-decides-each-borrows-count-2026-11-25-2490)).
  A borrow made only to be checked, its guard dropped unread, is its
  check alone.
  What can meet one is what may borrow a cell its flow says it can be:
  a queue's items walked while another queue, made apart, is pushed to
  are never checked, and a callback that may reach the walked queue,
  given it or by a thread-local's key, finds it borrowed
  ([1058](../decisions/1058-a-held-borrow-meets-only-its-own-class.md)).
  A `RefCell` of an array, a `Map`, a `Set` or a struct's object is that
  object, changed in place, and one no borrow of which is ever held while
  code that may borrow it runs isn't checked at all, its own `Clone`,
  `PartialEq` or `Debug` counted only where it has one: a
  `RefCell<Vec<&dyn Fn()>>` of listeners, each borrowed for a moment, is
  their array
  ([0863](../decisions/0863-a-refcell-of-an-object-is-the-object.md)).
  A library's thread-local of one is read so by its consumer too, React
  DOM's `CURRENT.with_borrow(|c| c.clone())` of the reconciler's `export
  let current`, `current`, where what the closure runs can't borrow it;
  and a guard of an assignment's place, `*c.borrow_mut() = f(v);`, is held
  only once `f(v)`, which Rust evaluates first, has run (0863, amended);
  and one that's only a call's receiver, `c.borrow_mut().push(f(v));`,
  once the call's other arguments have, as JS evaluates them, where only
  code rust-js sees in them asks of it, a generic `f()`'s as any code may
  (0863, amended, the user's decision, rd360, #1669); and one read only for a binding's argument,
  `prepare(c.borrow().as_deref())`, what it guards lent, `as_deref()`'s,
  or a copy or clone of it, only while that and the arguments after it
  are read, not while the binding runs (0863, amended, the user's
  decision, rd427). What runs before a guard is made, in Rust's order,
  meets none of it: `println!("{} {:?}", held(&log, 2), log.borrow())`,
  whose `held` returns before the `Ref` is made, counts nothing
  ([0328](../decisions/0328-refcell-borrow-counts.md#amendment-what-ran-before-a-guard-was-made-cant-meet-it-2026-11-04-552)).
  A guard mapped to a part of what it guards, `Ref::map`, `RefMut::map`,
  `filter_map` or `map_split`, is a guard of that part, which releases the
  cell it was made of as it drops, a split's as the second half does:
  `$guardMap(guard, () => guard.name, "value")`. Two cells' guards mapped
  to one object, a `RefCell<Rc<X>>`'s two, or a guard mapped to a cell,
  whose own guards it would meet, throw where they're made, naming
  ADR 0328, which keeps them refused, never a release of another cell
  ([0328](../decisions/0328-refcell-borrow-counts.md#amendment-a-guard-mapped-to-a-part-1275)).
  A call of a fn pointer runs what the crate made one of that type of,
  `Math.clz32` or a fallback, unless a value of its type may come from
  JS or a library, an exported function's parameter say, which may be
  anything; one whose signature holds a `dyn`, `function::bind`'s of a
  `fn(&dyn Fn() -> u32) -> u32`, is told apart by its signature as any
  other, whatever lifetimes it binds, and makes no other type anything
  ([0907](../decisions/0907-a-fn-pointer-runs-what-the-crate-made-it-of.md),
  [1007](../decisions/1007-a-libraries-own-fn-pointers-are-rust-functions.md)):

```rust
# use std::cell::RefCell;
#
pub struct Task {
    pub id: u32,
    pub callback: RefCell<Option<Box<dyn FnMut(bool) -> u32>>>,
}

pub fn run(task: &Task) -> u32 {
    match task.callback.take() {
        Some(mut f) => {
            let n = f(false);
            task.callback.replace(Some(f));
            n
        }
        None => 0,
    }
}
```

```js
import { $checkShape, $checkU32, $checks } from "@rust-js/std";

const checkTask = /* @__PURE__ */ $checkShape(() => ({ id: $checkU32 }));

export function run(task) {
  $checks("run(task)", task, checkTask);
  if (task.callback != null) {
    const f = task.callback;
    task.callback = undefined;
    const n = f(false);
    task.callback = f;
    return n;
  } else {
    return 0;
  }
}
```

A `replace` or `take` whose old value nothing reads, and whose drop does
nothing, is the write alone, `task.callback = f;`, as
`*task.callback.borrow_mut() = Some(f)` is: of a struct JS made too,
whose old value a getter would give, upstream's `metadata.action =
permalink;`. One whose old value the
program reads, or whose drop runs code, reads it first, `const old =
slot.held; slot.held = next;`
([1022](../decisions/1022-a-field-of-a-struct-js-made-is-read-as-rust-reads-it.md),
amended, the user's decision, rd418).

- **A `Mutex` and an `RwLock` are counted as a `RefCell` is.** A lock
  locked again while its thread holds it, which deadlocks in Rust, throws
  `rust-js does not support locking a lock its thread holds, which
  deadlocks in Rust` ([0328](../decisions/0328-refcell-borrow-counts.md)).
- **A `thread_local!` is its module's variable,** named as JS names one,
  camelCase of its words, `TASK_QUEUE` as `taskQueue`, while a `const`
  keeps its name, `MAX_SIZE` ([0270](../decisions/0270-module-variables.md),
  [0579](../decisions/0579-a-thread-local-is-named-as-a-variable.md)). Its
  `with_borrow_mut(|queue| ..)` is its closure's body, reading the variable
  in place ([0581](../decisions/0581-a-closure-called-as-a-statement-is-its-body.md)),
  in another module too, `Fiber.log.push(1)` ([0270](../decisions/0270-module-variables.md), amended):

```rust
# use std::cell::RefCell;
#
thread_local! {
    static TASK_QUEUE: RefCell<Vec<u32>> = const { RefCell::new(Vec::new()) };
}

pub fn push_task(id: u32) {
    TASK_QUEUE.with_borrow_mut(|queue| queue.push(id));
}

pub fn queued() -> usize {
    TASK_QUEUE.with_borrow(Vec::len)
}
```

```js
import { $checkU32 } from "@rust-js/std";

const taskQueue = [];

export function pushTask(id) {
  $checkU32(id, "pushTask(id)");
  taskQueue.push(id);
}

export function queued() {
  return taskQueue.length;
}
```

Where what `with_borrow` runs, a closure or a function such as
`Vec::len`, may borrow the same thread-local again, through a function
of the crate's that does, the thread-local is its cell, `{ value: [] }`,
borrowed while it runs, `$withBorrowMut(log, (log) => ..)`, and a second
borrow throws as Rust's panics
([0580](../decisions/0580-a-call-asks-of-a-cell-only-what-it-may-borrow.md),
[0587](../decisions/0587-a-function-given-to-with-borrow-is-asked-as-a-closure.md)).
A function of std's given so, `get_or_insert_with(Vec::new)`, runs what
its bounds say, as a call of it does: nothing of a `Vec` of callbacks
([0868](../decisions/0868-what-stds-impls-and-derives-run-is-what-their-bounds-say.md),
amended). So does std's impl of a type of a type parameter: a generic
graph's `link.next.borrow().clone()` of a `RefCell<Option<Rc<Link<K>>>>`
clones no `K`, and reads `link.next` (#499).
So is one whose module hands on its cell, `with(bump)`, or the `&mut`
of what it holds, `with_borrow_mut(|depth| fill(depth))`; a `with` lends
its closure the cell, which, used in place, is the variable too,
`count = (count + 1) >>> 0`. One it exports so is refused, as a JS module
importing it would read the box
([0270](../decisions/0270-module-variables.md), amended).
Its `set(v)` is its `replace`, what it held dropped: of a `RefCell` that's
the array it holds, the array written in place, `$assign(taskQueue, [1,
0])`, checked first where a borrow of it may be held
([0863](../decisions/0863-a-refcell-of-an-object-is-the-object.md),
amended). Its `take()` and `replace(v)` are its cell's, each a write of
it as `set` is: of the array its module's variable is, where that's the
first its statement does, the variable given the new one, `const old =
pending; pending = [];`, as React's flushPendingUnsafeLifecycleWarnings
writes it, elsewhere `taskQueue.splice(0)`, its items, the array emptied
in place; `const old = count; count = 10;` of a number;
`$borrowMut(ports).splice(0)` where a borrow of it may be held, which
throws as Rust panics
([0595](../decisions/0595-a-thread-local-cells-take-is-its-cells.md),
[0270](../decisions/0270-module-variables.md), amended).

**A thread-local's `with(|x| ..)` is its closure's body where it's
called**, `x` the thread-local itself: as a statement, in a function, a closure or
in what `js::on_load!` runs, `if (enableGestureTransition) {
ReactSharedInternals.G = null; }`; and as what a statement evaluates
first, an `if`'s test, a `let`'s value or what's returned, its body
before the statement and its value in the call's place, `if
(didWarn[key])`; one whose body only throws at its end is that throw,
`throw exception;`, as nothing of the statement runs after it. A shadow of `x`, `let held = held.as_ref().unwrap();`,
is a name of its own from there on, `const held$1 = $unwrap(held);`, so
the thread-local is never set. One that returns before its end stays a closure called
where it's made, whose `return` is its own, and so does one in what a
module runs when it's loaded that ends with a `return;`, which a module
can't
([0840](../decisions/0840-a-thread-locals-with-is-its-closures-body.md)).
But one whose every `return` gives `true` or `false`, held by a `let`
that only the `if` after it tests, `let did_warn = DID_WARN.with_borrow_mut(|did_warn| { .. return true; .. false }); if did_warn { return; }`,
where each branch is nothing or a `return`, is its body in place, each
`return` the branch its value takes: `if (didWarn.has(componentName)) {
return; }`
([0840](../decisions/0840-a-thread-locals-with-is-its-closures-body.md),
amended, #571). In place, a `Some(did_warn)` arm's binding into what a
nullable thread-local's `with_borrow_mut` lends is the thread-local
itself, `if (didWarn != null) { didWarn.add(componentName); }`, where the
arm never sets it through the handle; one that does keeps its copy,
`const held = names;`
([0840](../decisions/0840-a-thread-locals-with-is-its-closures-body.md),
amended, rd723). And one held by a `let` that returns a value before its
end, `let first = NAMES.with_borrow_mut(|names| { if let Some(names) =
names { ..; return first; } .. })`, is `let first;` and its body in
place, each `return` setting it, `first = first$1;`, what follows the
`return`'s `if` its `else`; one that returns in a loop stays a call
([0840](../decisions/0840-a-thread-locals-with-is-its-closures-body.md),
amended, #591).
A `with` in another's closure, reading what the outer one lends, is each
one's body too, `const a = ReactSharedInternals.A;` of
`DEFAULT.with(|d| INTERNALS.with(|internals| ..))`
([0840](../decisions/0840-a-thread-locals-with-is-its-closures-body.md),
amended, rd661).

**A thread-local is made as its module loads where that can't show**,
after the modules it imports, as JS's `const` and `export const` are:
React DOM's `const isScrollEndEventSupported =
isEventSupported("scrollend");` and `export const ANIMATION_END =
getVendorPrefixedEventName("animationend");`, read by its name, so a JS
module importing a `pub` one reads its value. Its initializer only makes a
value, calls bindings, or reads and writes what only the code that runs as
the modules load touches: other such initializers, a `js::on_load!`, and
the functions only they call. What a binding's call does, and a std call's
own panic, are done then, where Rust does them at its first use: the
differences' list, 25 and 30. Its own module's items it reads are made
before it; another module's, which it imports, have loaded
([1006](../decisions/1006-a-pub-thread-local-is-made-as-its-module-loads.md),
amended).

**One whose making as its module loads would show, or that its module's
load can't make first, is made where it's first used**, as Rust makes
each: one whose initializer prints, may panic (`panic!`, `assert!`,
`unreachable!()`), reads state a function that may run later sets, `LEN`
of `static LAZY: RefCell<Option<u32>> = RefCell::new(made());` where
`main` sets it first, or changes state such a function reads; and one
that runs or reads code of a module in an import cycle with its own, which
may not have loaded yet, one that reads itself, or one that calls a `dyn
Fn`, a fn pointer that may be any function, or what a type parameter is
given. What a thread-local's `with` lends a closure that reads
only its struct's fields is told apart by field: React Flight's `const {
TaintRegistryObjects, .. } = ReactSharedInternals;` reads cells nothing
sets after the load, though functions set its dispatchers'. The struct
lent whole, to a function, a method or a binding, or a reference to it
copied out, may change every field. A write through a reference a read gives
out, `PTR.get()`'s `&'static S`, or another thread-local made of it, is a
write of what it points to. It's `const source = $local(() => [..])`, read by its call,
`source()`, so what its initializer prints and a panic in it are where
Rust has them: after what the call that first uses it is given,
`COUNT.replace(made(9))` making 9 first, and made again at its next use
after a panic. One `set` before it's used is made of what it's given, `if
(!count.initWith({ value }))`, its initializer never run, as std's
`LocalKey::set` is; a `#[rust_js::nullable]` one's cell stores `null` for
`None` however it's written, `$local(() => $nullableCell(..))`
([0037](../decisions/0037-thread-locals.md),
[1006](../decisions/1006-a-pub-thread-local-is-made-as-its-module-loads.md),
amended, #554). **A `pub` one of those is refused**, as what JS's
importers read is its value: make it `pub(crate)` and export a `pub fn`
that reads it, move what it runs out of the cycle, or call what it runs by
its name. A `#[rust_js::namespace]` one, which only JS reads, is first
used as its module loads, so it's made then whatever its initializer
prints or changes; only a load that can't make it first refuses it.

Differences:

- **A JS getter of a struct only the crate constructs isn't seen while a
  cell is borrowed:** a property read of a JS object, or of the program's
  own struct JS may make or give, counts as code that may call back unless
  a builtin made the object ([1173](../decisions/1173-a-property-read-runs-nothing-only-of-what-a-builtin-made.md),
  #2106, #2109), a type parameter's as each caller's instantiation says;
  one of a struct only the crate constructs is plain data, which JS gives
  back as the crate gave it (60). An object of its own JS hands over in its
  place, with a getter that borrows a held cell, passes, where Rust's
  borrow would panic.

What's refused is in [the limitations](limitations.md).

## Collections and iterators

| Rust | JS |
|---|---|
| `Vec`, `VecDeque` | array ([0068](../decisions/0068-queues.md)) |
| `BinaryHeap` | array, in Rust's heap order: ties pop as Rust's do |
| `HashMap`, `HashSet` | `Map`, `Set` ([0059](../decisions/0059-hashmap.md)); keyed by value for a struct, tuple or enum key with a derived `Eq` and `Hash`, or an `Option` key, `$KeyMap` ([0121](../decisions/0121-value-keys.md)); by its own `Hash` and `Eq` for a key whose `Eq` is its own or whose `hash` runs its own code, `$hashedMap(KHash, eq)` ([1120](../decisions/1120-a-hash-key-found-by-its-own-hash-and-eq.md)) |
| `BTreeMap`, `BTreeSet` | `Map`, `Set`, iterated in key order |

- **An iterator chain is an array's methods,** `v.map(f).filter(p)`, when
  its closures do nothing anyone can see. When one prints, changes
  something or may panic, and something after it could tell, the chain is a
  lazy JS iterator, run one item at a time in Rust's order
  ([0036](../decisions/0036-iterators-and-sorting.md),
  [0139](../decisions/0139-lazy-chains.md)).
- **`zip` takes its first side's next item, then its second's,** as std's
  `Zip::next` does, so where the second ends first, one more of the first
  is made, its closure run. Of two sides std reads by index,
  `TrustedRandomAccess`'s, a slice's, a range's or a `map` of one, it pairs
  up to the shorter's length, as std does, by `for`, `next()` and
  `collect()` alike: the first side is never stepped once the second has
  none ([0973](../decisions/0973-a-zip-std-reads-by-index-stops-at-the-shorter.md)).
  Of two `TrustedLen` sides, an inclusive range's or a chain's, its `fold`
  and what folds, `collect` say, stop at the shorter's length too, and
  `next()` makes one more, as std's `SpecFold` and `Zip::next` do (#654);
  of others, a filter's, each makes one more, as std's `next` does
  ([0139](../decisions/0139-lazy-chains.md), #115).
- **A shared slice is a copy,** `&v[a..b]`, `split_at` and `get(a..b)`:
  nothing changes `v` while it's borrowed
  ([0153](../decisions/0153-collection-and-cell-methods.md)). **A `&mut`
  slice is a view of its array,** `$view(v, 1)`, whose writes are the
  array's ([0335](../decisions/0335-slice-views.md)); a part reversed,
  `v[a..b].reverse()`, is reversed where it is, `$reverseRange(v, a, b)`,
  no view made ([1073](../decisions/1073-a-part-of-a-slice-reversed-is-reversed-in-place.md)).
  **Each part says where it is in its array,** so its `as_ptr()` and
  `ptr::eq`, by where it starts and its length, are Rust's; in a crate
  that takes a slice's address, an in-bounds part is `$part(v, a, b)`, not
  `v.slice(a, b)`. An owned copy of a range, `v[a..b].to_vec()`, is
  `$copyOf(v, a, b)`, an array of its own
  ([1116](../decisions/1116-a-part-of-a-slice-says-where-it-is.md)).
- **`starts_with` and `ends_with` of a slice compare items as `==` does,**
  by `===` of numbers, strings and `bool`s, and by the items' own
  `PartialEq` of the rest ([0336](../decisions/0336-slice-prefixes-by-eq.md)).
- **An `impl Iterator` is the iterator it stands for**
  ([0061](../decisions/0061-generic-iterators.md)). A generic iterator,
  `I: Iterator`, is given as a JS iterator; one whose value comes back
  inside what a caller steps as its own type, a function's result
  `Take<Skip<I>>`, an impl's type or an impl's associated type, itertools'
  `type Output = Take<Skip<I>>`, is given as it is, with its `Iterator`
  dictionary, `iterator_skip(iter, n, IIterator)`, and so is an
  `I::IntoIter` another bound names, `R: IteratorIndex<I::IntoIter>`, or
  the signature holds where its caller reads it, `fn it<T: IntoIterator>(t:
  T) -> T::IntoIter`, an `Option` or a tuple of one, or one taken: `it(t,
  TIntoIterator)`, `TIntoIterator.intoIter(t)`; and one a bound equates to
  a type, `J: IntoIterator<IntoIter = I>`, whose `into_iter()` makes that
  type's value as the body holds it, `JIntoIterator.intoIter(more)`
  (#2520). One only std's adapter
  holds, `Zip<T::IntoIter, J>` or a `Copied<I>` given, is a JS iterator. An
  `IntoIterator` dictionary, the crate's impl's too, makes its `IntoIter` as
  its own value, a range a range, stepped by its `IntoIterIterator` entry,
  as generic code over a reference's `for<'a> &'a C: IntoIterator` steps
  it: `for (const x of $iterator(C.intoIter(c),
  C.IntoIterIterator().next))`
  ([0411](../decisions/0411-an-iterator-given-as-it-is-has-its-dictionary.md),
  [0552](../decisions/0552-an-into-iterator-held-as-it-is-is-given-as-it-is.md),
  #1412, #2331). An iterator of the crate's that JS holds as no object, a
  fieldless enum's string, is given generic code in a place of its own,
  `iterator_take({ value: "Red" }, 2, ..)`, as its own `&mut self` steps
  take a place, and a `&mut` of it as its caller's place; its
  dictionaries read the place, `$throughPlace(lightClone, { clone: [1] },
  { clone: 1 })`, a clone a new place (0061, amended, #2255), a unit
  struct's too, `{ value: undefined }`. A tuple of such iterators taken or
  given back by value crosses part by part, `firsts([{ value: "Green" },
  { value: "Red" }])`, and given back, `$fromPlace(r, [0, [1, 1]])`. A
  dictionary's entry takes it as its own generic code holds it,
  `$intoPlace(dictionary, { step: [[1, 1]] })`, as a call of it does. A field of the crate's own
  iterator whose `Iterator` impl holds its type parameter so, `a: I` of
  `Both<I, J>`, is such a place wherever the type is, `{ a: { value:
  "Red" }, .. }`: read as what's in it, `both.a.value`, lent as the place
  itself, and copied, cloned or compared by what's in it, a copy a place
  of its own.
- **A `Peekable`, a `Fuse`, and a held `Rev`, `Enumerate`, `Map`,
  `Inspect`, `Flatten`, `FlatMap`, `Skip`, `Take`, `StepBy` or `Chain` are std's own structs,** compiled from std's bodies into `@rust-js/std`: a
  `Rev` its `next_back()` asks of, `let mut r = v.iter().rev();
  r.next_back()`, is `iterator_rev($iter(v), { next: $next }, { next_back:
  $nextBack })`, and its `len()`, clone and `Debug` std's; a `Map` a struct
  holds or a variable clones, `iterator_map(range, f, { next: $rangeNext
  })`. One stepped where it's made, or by a variable only `next()`, a
  `for` loop or `drop` steps, reads as a JS chain:
  `v.iter().rev().map(f).collect()` is `v.toReversed().map(f)`, and `let
  mut cs = s.chars().enumerate()` is `s[Symbol.iterator]().map((x, i) => [i,
  x])`. One given on by `IntoIterator::into_iter` outside a `for` loop,
  as `iproduct!` gives what it's given to `cartesian_product`, is std's
  struct, as what it's given to may hold and clone it (#1409). Of two a
  macro's repetition writes at one place, `vec![$($f($v.iter().rev())),*]`,
  each reads as a JS chain only where both would; where one is held, both
  are std's struct (#1791). One
  asked its `size_hint()` is std's struct, which knows it, but a `rev()`,
  `enumerate()`, `map()` or `inspect()` made in place, sized as its source
  is; a flatten's, and a flat map's, counts what's left of its items, an
  array's `N` each. Each folds, tries, counts and advances by std's own
  methods, a `take()` over a `skip()` asking the `skip`'s source
  `nth(n - 1)` once as Rust's `fold` does, and a flatten's `count()` each
  inner iterator's own `count`, the crate's where it writes one, as
  `FlattenCompat::count` does, one made in place then `$count($flatMap(src,
  f))` ([0510](../decisions/0510-flat-map-and-flatten-of-destructors.md),
  amended), as is one of inner iterators whose `size_hint` may be the
  crate's, boxed as `dyn` too, which asks theirs as std's does, each where
  a later use asks that of it, its `count`, its `last` or its hint, else
  JS's own `flatMap`, which runs alike (#2128, #1458, #2207,
  [1092](../decisions/1092-the-iterator-protocol-is-one-contract.md),
  amended); dropped, it's closed once,
  `it.return()`; one a `cycle()` or a clone holds to clone is std's struct
  too, and so is a `filter()`, a `filter_map()`, a `take_while()`, a
  `skip_while()`, a `map_while()`, a `scan()`, a `copied()` or a `cloned()`
  whose `{:?}` the crate asks, which only std's struct shows, `Filter {
  iter: 0..10 }`, every other one of it the recognizers', `range.filter(p)`
  (#1401), made, stepped, sized and cloned so wherever it's met, generic
  code's `Copied<I>` and a `repeat_n(x, n)` of another type than the one
  shown too ([1215](../decisions/1215-a-call-of-a-std-body-is-asked-of-its-type.md),
  #2673) ([0561](../decisions/0561-std-bodies.md),
  [0871](../decisions/0871-rev-is-stds.md),
  [0899](../decisions/0899-a-flatten-held-is-stds.md),
  [0903](../decisions/0903-a-flat-map-held-is-stds.md),
  [0913](../decisions/0913-std-s-generic-try-is-a-dictionary.md),
  [0915](../decisions/0915-what-s-held-to-be-cloned-is-std-s-struct.md),
  [0917](../decisions/0917-a-held-step-by-is-std-s.md),
  [0920](../decisions/0920-a-held-chain-is-std-s.md),
  [0924](../decisions/0924-flatten-s-try-fold-is-std-s.md)).
- **Generic code given items bound by `IntoIterator`,** `I::Item:
  IntoIterator`, is given their dictionary, which makes and steps each one's
  iterator, `$given(IItemIntoIterator.intoIter(item), ..)`: an `Option`'s
  item, `T | undefined`, is no JS iterator
  ([0899](../decisions/0899-a-flatten-held-is-stds.md)).
- **An `Option` or a `Result` given where an `IntoIterator` goes,** to
  `extend`, `chain`, `zip` or generic code, is its items, as its
  `into_iter()` gives them: `x == null ? [] : [x]`, `r.TAG === "Ok" ?
  [r._0] : []` ([0923](../decisions/0923-a-result-given-as-items-is-its-ok-value.md)).
- **A clone of std's iterator over an array is what's left of the array,**
  its owned items copied where they need it
  ([0181](../decisions/0181-iterator-clones.md)).
- **`C::from_iter(items)` is `items.collect::<C>()`,** which is what
  `collect` calls: the same JS, of a std collection and any `items`, the
  crate's own iterator in generic code too
  ([0160](../decisions/0160-user-collections.md), amended), and in
  generic code it asks the hint of what its callers give as a `collect()`
  does, a `Vec`'s capacity std's
  ([0419](../decisions/0419-a-vecs-capacity-kept-where-asked.md), amended, #2463).
- **A collection of the crate's is its own impls':** `for` over it calls
  its `IntoIterator`, `collect()` its `FromIterator`, `extend` its
  `Extend`, `sum()` its `Sum` ([0160](../decisions/0160-user-collections.md)).
  Through a dictionary, from generic code or a library, its `from_iter`,
  `extend` or `sum` is given, after its items, what std's trait declares
  of them, the same in every crate: the buffer std may collect them in,
  in place, by which a panic drops what's collected,
  `TFromIteratorD.fromIter(items, [4, 4])` of a `Vec`'s iterator
  ([1095](../decisions/1095-a-std-traits-generic-method-carries-what-its-declaration-says.md)).
  A `collect()` of `Option`s or `Result`s into one gives its `from_iter`
  std's `GenericShunt` of them, which a step ends at the first `None` or
  `Err`, then drops what it made, as std's `try_process` does:
  `$tryProcessOptions(items, bagFromIteratorI32_fromIter, bagDrop_drop)`
  ([0036](../decisions/0036-iterators-and-sorting.md), amended).
  Given where any `IntoIterator` goes, to `v.extend(&cart)`, a `zip`, a
  `splice` or generic code, it's `$ownIntoIter(() =>
  cartIntoIterator_into_iter(cart))`, whose own `into_iter` runs where Rust
  calls it: as a zip or a chain is made, as an extend starts, after a
  `splice` has taken out its range, where generic code calls `into_iter`
  ([1171](../decisions/1171-the-crates-own-into-iterator-taken-as-any.md),
  #1940). An iterator of the
  crate's runs from both ends by its own `next_back`, `rev()` included, and
  its `len()` is its `size_hint()`, checked ([0164](../decisions/0164-double-ended-iterators.md)).
  `size_hint()` is Rust's where it's known: std's `(0, None)` of one of the
  crate's, a std `ExactSizeIterator`'s length ([0170](../decisions/0170-size-hint.md)),
  and each std adapter's of the crate's iterator or a range, which asks
  its source's where std's does. A collect into a `String` of `char`s or a
  hash table asks the crate's hint once before it steps, as their `extend`
  reserves by it, `$reserveHint(it, 1)`; a collect into a `Vec` asks it
  after its first item and again each time it's full, as std's
  `extend_desugared` does, `$roomForHint(it, size, false)`, in generic
  code too, of what its caller gives. There it's full by the items' size
  its caller gives, `TSize` of a `Vec<T>`, `IItemSize` of a
  `Vec<I::Item>`, or the layout of a type built of its type parameters, a
  `Vec<(T, u8)>`'s, of the collection it collects into itself or whose
  `FromIterator` it gives a callee's `B`, `gather::<I, Vec<I::Item>>`:
  that dictionary's `fromIter` collects as its own collect would, so what
  it asks, the items' layout, a set's keys' class, a B-tree's order, is
  asked of its caller too ([0445](../decisions/0445-extend-and-collect-in-generic-code.md),
  amended, #2442); and a
  `filter()`'s `count()` its source's first ([1092](../decisions/1092-the-iterator-protocol-is-one-contract.md)).
- **`len()` of an iterator made where it's asked is counted, not
  stepped:** each adapter's is its source's, as std's: `v.iter().map(f).len()`
  is `v.length`, and `f` isn't called; `take(n)`'s is `Math.min(len, n)`,
  `skip(n)`'s `Math.max(len - n, 0)`, a `rev()`'s or an `enumerate()`'s its
  source's, a range's its count, a generic one's its own `it.len()`
  ([0986](../decisions/0986-len-of-an-iterator-made-in-place.md)). A
  `rev()` made where generic code steps it from its back or asks its
  length, `ends((1..4).rev())`, is stepped as Rust's `Rev` steps it; a map
  of a reversed range given so is refused
  ([0987](../decisions/0987-a-rev-made-in-place-read-by-its-form.md)).
  One whose own `rfold`, `nth_back` or `rfind` the crate calls is made
  knowing its back where it's made, as its source's `fold`, `nth` and
  `find`, wherever it's held before it's stepped:
  `v.iter().map(f).rev().nth_back(1)` is `$nthBack($mapEnds($iter(v.toReversed()), f), 1)`,
  `(0..5).rev().nth_back(n)` steps `$rev($iterator(range, $rangeNext, false,
  $rangeNextBack))`, and a flatten's `rev().rfold(String::new(), f)` is
  `$foldBack($rev($flattenEnds(..)), "", f)`
  ([0545](../decisions/0545-a-map-stepped-from-its-back-is-made-knowing-it.md), #702).
  So is a type parameter's, `it.rev().nth_back(1)` stepping `$rev(it)`; a
  range's map's, `(0..5).map(f).rev().rfold(mk(), g)` stepping
  `$rev($mapEnds(..))`; and a chain's of items with a destructor,
  `$rev($lazyChain(..))` (#718). So is a `skip(n)` or a `take(n)` held in a
  variable or a chain's side, `$skipping(..)` or `$taking(..)` where it's
  made (#718), and an adapter held in a variable beneath maps or filters
  made where a `rev()` steps them, `c.map(f).rev()` of a held chain (#790).
  A zip's isn't yet.
- **Room asked past `isize::MAX` bytes panics `capacity overflow`, as
  std's does:** `Vec::with_capacity(n)` is `$roomFor(n, 4); []`, of the
  items' size, and `reserve`, `vec![x; n]`, a slice's `repeat`,
  `resize(n, x)`, `$resize(v, n, x, 4)`, and a range's `collect()`,
  `$range(0, n, 4).map(f)`, are checked too, where they may fail: not of
  a count that fits, a literal's or a `const`'s, `vec![None; LANES]`
  being `new Array(LANES).fill(undefined)`; a JS array has no capacity,
  so what fits is nothing more. A `HashMap`'s or a `HashSet`'s
  `with_capacity` and `reserve` ask hashbrown's room for its table,
  `$tableRoomFor(n, 8, 4)`, which panics `Hash table capacity overflow`
  ([0774](../decisions/0774-room-past-isize-max-bytes-panics.md)). A
  `collect()` into a `Vec` of std's struct a variable holds asks the room
  its `size_hint()` says first, `$roomForHint(it, 4, trusted)`, as std's
  `SpecFromIter` does, but of one over a slice's or a `Vec`'s items; and of
  one that has no end its type knows, `(0..).map(f)`, a `TrustedLen` of no
  upper bound, panics `capacity overflow` before any item's made
  ([0940](../decisions/0940-collect-asks-room-of-its-hint.md)). So does a
  `collect()` into a `VecDeque`, a `Box<[T]>`, a `BinaryHeap`, a
  `BTreeSet` or a `BTreeMap`, which std collects as a `Vec` first; not
  into a `LinkedList`, which std extends as each item comes
  ([0940](../decisions/0940-collect-asks-room-of-its-hint.md), amended).
  Into an `Rc<[T]>` or an `Arc<[T]>` of a `TrustedLen`, its hint is asked
  as std's `ToRcSlice` asks it: of no upper bound, `capacity overflow`;
  past what a `Layout` of the slice can be, the panic of std's `unwrap()`
  of a `LayoutError` (#1694), raised where `allocate_for_slice` unwraps
  it, `rc.rs`'s line or `sync.rs`'s (#2489); and a panic as it steps drops what's left
  of the iterator before what it wrote (#1678). Of another iterator, as a
  `Vec` first ([0940](../decisions/0940-collect-asks-room-of-its-hint.md),
  amended). One that
  isn't `TrustedLen` but has no end once it gives an item is stepped once
  first, as std does, and then panics the same way, dropping that item:
  `items.iter().cycle().map(f)` of items that has some, or `(0..).skip(n)`.
  This doesn't happen with a `filter` before or after the `cycle()`, or
  with items of no size, which std collects as it goes
  ([0940](../decisions/0940-collect-asks-room-of-its-hint.md), amended). A
  `collect()` of a count the program gives asks room too:
  `repeat_n(x, n)`, `repeat(x).take(n)` or a range's `step_by(s)`, through
  adapters that keep its count, `$roomFor(n, 1)` before it's stepped where
  it's made; where its count is read through a call, or it's held in a
  variable first, the room its hint asks, `$roomForHint(it, 1, true)`
  ([0774](../decisions/0774-room-past-isize-max-bytes-panics.md), amended).
  Where the crate's own `size_hint()` may run, every collect and `extend`
  asks it when std does ([1097](../decisions/1097-when-a-collect-asks-its-hint-is-hint-asks.md)):
  a collect into a `Result` or an `Option` of a collection through std's
  `GenericShunt`, its lower bound none; an `extend` of a `String` by
  `char`s or of a hash table once, first, reserving by it,
  `$reserveHint(it, size, align, of)`; and an `extend` of a `Vec`, a
  `VecDeque` or a `BinaryHeap` as it fills, `$grownBy(v, it, size)`, as
  its capacity says, which the crate keeps as std grows it (below).
- **A `Vec`'s `capacity()` is std's, in a crate that reads one, or uses
  a library that does:** each `Vec`, `VecDeque` and `BinaryHeap` keeps
  the capacity std's growth gives it
  ([0419](../decisions/0419-a-vecs-capacity-kept-where-asked.md), amended,
  #1180). `push`, `insert` and the rest that add to it are
  `$grew(v, size, v.length, v.push(x))`, std's `grow_amortized`: at least
  twice what it had, as many as it needs, and `MIN_NON_ZERO_CAP`, 8 of
  1-byte items, 4 up to 1 KiB, 1 above; `extend` of a `TrustedLen`
  iterator, `append`, `resize` and `extend_from_slice` reserve as many as
  they add; a `collect()` or an `extend` of another grows by its hint's
  lower bound as it fills, `$grownVec` and `$grownBy`, a `GenericShunt`'s
  none, an `unzip()`'s sides each reserved that lower bound once, then
  grown by each `push`, as std's `default_extend` does,
  `$unzip(pairs, undefined, undefined, 4, 4)`, a `filter`'s 0 given,
  which an array JS filters at once would count otherwise (#2405), generic code's into the `Vec` its caller gives as `B:
  FromIterator` too, by the way std collects what its caller gives
  (`IVecCollect`, #1263), and an adapter a variable holds that it's made
  of, `let d = v.iter().map(f)` grown by `d.inspect(g)`, made knowing the
  length that growth asks where it's made, `$mapEnds($iter(v), f)`, or a
  held chain's parts their lengths
  ([1170](../decisions/1170-a-held-adapters-length-asked-where-its-made.md),
  #1795, #1744); a `collect()` std makes in place, its items as
  aligned as its source's and no larger, its source's buffer's,
  `src_cap * src_size / dst_size`, `$inPlaceCapacity(w, v, 8, 4)` of a
  `v.into_iter()` chain of the body's variable `v`, or of the `Vec` generic
  code's iterator steps, its caller's `IVecCollect`, `{ inPlace: 8 }`, the
  source's items' size (#1259), or, in the differential build rust-js
  tests itself with, which compiles std's own iterator structs (ADR 0908),
  of the `Vec` an `impl Iterator` function's chain steps, by their links,
  `$inPlaceCapacityFrom` (#1428); `reserve(n)` as std's does, `reserve_exact(n)` as many as it
  needs; items of no size `usize::MAX`. Of a type parameter's items, by
  its caller's `TSize`; of an associated type's, `I::Item`'s, or a type's
  built of them, `(T, u8)`'s, by the size its caller or its trait's
  dictionary gives, `IItemSize` or `SSource.ItemSize` (#1260); of an
  impl's associated type its dictionary can't give, `I::Item` in an
  `impl<I: Iterator>`'s method (#934), its growth isn't kept and
  `capacity()` refuses it. A crate that reads no capacity prints none of
  this; one that does compiles its own copy of each function it reaches
  of a library that keeps none, so what that library grows has std's
  capacity too, but of one that reads its library's private state, which
  a copy can't reach, whose `Vec`s' capacities are unknown. Of a `Vec` whose growth isn't kept, a `collect()` std makes in
  place of a source no variable holds, `f().into_iter().map(g)`'s, or, in the plain build, an `impl Iterator` function's
  chain's, whose JS helpers keep no link to it (#1428, won't-fix), a string's `into_bytes()` (#1261, won't-fix), or one
  generic code grew by an iterator whose JS hint isn't std's, `chars().skip(n)` given to it, `capacity()` throws an error
  naming its issue, never another number. A slice's, a `Cursor`'s or a
  `VecDeque`'s `read_to_end` reserves what it adds first, as std's does,
  so its capacity is native Rust's (#1338); a `Chain`'s or a `Take`'s
  provided `read_to_end` and `read_to_string` are alloc's
  `default_read_to_end`, its 32-byte probes, `try_reserve(32)` and reads
  of its spare room, by each source's `read_buf`, so its capacity is
  native Rust's too (#1340).
- **A function passed where a closure goes is the arrow that calls it,**
  `.map(str::len)` being `.map((s) => $byteLen(s))` and `fold(0, i32::max)`
  being `reduce((a, b) => Math.max(a, b), 0)`; a constructor's makes what
  its call makes ([0125](../decisions/0125-function-values.md),
  [0151](../decisions/0151-called-function-values.md)), one taking a
  `&mut` included, `iter_mut().for_each(bump)`.
- **A closure that captures nothing as a `fn`, or lent as a `&dyn Fn`,
  that only calls a function of the crate's with what it's given, or none
  of it, is that function**
  where Rust couldn't name the function there, of other parameters or
  another result:
  React's `ContextOnlyDispatcher`'s `use_callback: |_, _|
  throw_invalid_hook_error()` is `useCallback: throwInvalidHookError`, as
  Rust compares no two `fn`s reliably and the function reads no more than
  it's given ([0605](../decisions/0605-an-arrow-that-passes-on-has-one-owner.md),
  amended). One of rest arguments as a value that passes them all on to a
  function's rest is that function too, `|args| shim(args)` being `shim`.
  So is one whose call is a statement of a function that gives `()`, its
  conversions JS of none: React's Flight dispatcher's `L: &|href, r#as,
  options| { preload(Some(js::unknown(href)), Some(js::unknown_of(
  r#as.to_owned())), options); }` is `L: preload`, as both give
  `undefined`; of one that gives a value, which the closure discards,
  `|a| { first(a); }`, it stays the arrow (rd660). A statement is never a
  function bound, below.
- **A closure that only passes what it took by value, then each of its
  own parameters, to a function of the crate's is that function bound,**
  `startTransition.bind(null, fiber, queue, true, false)`: `bind` reads
  what it binds once, where it's made, as the closure took it, and the
  function, which reads no `this`, no more than it's given; only `.name`
  and `.length` tell them apart, as of a function passed on
  ([0605](../decisions/0605-an-arrow-that-passes-on-has-one-owner.md),
  amended). So is one of no parameters of its own, `move ||
  computed_oper(&this)`, `computedOper.bind(null, this$)`, and one of rest
  arguments spread on to a function's rest, `signalOper.bind(null,
  this$)`: alien-signals tells its functions apart by their `name`,
  `"bound computedOper"` (#502). One that borrows what it passes stays an
  arrow, as do a statement of the call and a thunk handed on as a
  callback, given to a call, boxed or lent, `scheduleWork(() =>
  performWork(request))`; and one that calls a type's method, a property
  of its object, `() => Loud.get(a)`, a split one's body, `Loud.get$`,
  too, which JS reads at each call and calls with its object as its
  `this` (#2674).
- **A closure that passes all it's given, in order, to a scope struct's
  method through its value is that method's function**, where the crate
  reads no closure's identity: alien-signals' `Rc::new(move |link|
  system.shallow_propagate(link))` is `shallowPropagate`, returned as
  upstream returns it, `{ link, .., shallowPropagate }`. Nothing tells
  them apart: the method's function takes what the arrow passes, no more,
  so their `.length`s are one, and reads no `this`. Where the crate
  compares an `Rc<dyn Fn>` it doesn't count with `Rc::ptr_eq`, or holds a
  raw pointer to a `dyn Fn`, `ptr::addr_eq(&*first, &*second)`'s, each
  stays an arrow of its own, so two of one method compare `false`, as in
  Rust ([1043](../decisions/1043-a-functions-scope-struct-is-its-scope.md),
  amended, the user's decision).
- **A closure that only converts what it passes on to a function value
  it captured is that function**, where it's made, where each conversion
  is the value itself in JS, `js::cast`, `js::any_of`, an `Rc` that isn't
  counted, and the crate reads no closure's identity: alien-signals'
  generic `computed<T>` boxes its getter for an erased node,
  `Box::new(move |previous: Value| js::any_of(Rc::new(getter(previous.map(..)))))`,
  which is `getter`, as upstream keeps it. The function, called as what
  holds it, `this$.getter(..)`, gets that `this`, which Rust can't read.
  A generic `impl Fn` or a `dyn Fn`, which may be a JS function reading
  more than it's given, is so only where the closure is boxed into a
  struct's field where it's made; one given on, `xs.iter().map(|x|
  f(x))`, keeps its arrow, as `map` gives the index too. A
  closure of the function's own types, `move |x| f(x)`, which Rust could
  have written `f`, stays an arrow, as does one whose conversion is JS of
  its own, `next(n + 1)`, and one of `()` that discards what its call
  gives ([0605](../decisions/0605-an-arrow-that-passes-on-has-one-owner.md),
  amended, decided on the user's behalf).
- **A library decides these by what it reads itself.** That covers each
  closure above that's the function it passes on to, and a `Box`, `Rc`
  or `Arc` made a `dyn Fn` of a function another may hold too. A
  consumer that compares a function's identity compiles its own copy of
  each library function that made one so, and of each that calls one,
  a `dyn Trait`'s method through a library-made box too, whose impls do.
  Two `Rc`s or two boxes stay two, as
  in Rust. The library's JS is unchanged, and so is every other
  consumer's call of it
  ([0914](../decisions/0914-a-librarys-generic-function-is-its-programs.md),
  amended).

Differences:

- **A `HashMap` or a `HashSet` iterates in insertion order,** where Rust's
  order is unspecified; serde_json writes one in that order too.
- **Room for a type parameter's items is checked by the size its caller
  gives,** `TSize`: generic code's `Vec::<T>::with_capacity(n)`,
  `reserve(n)`, `vec![x; n]`, `resize`, `resize_with` and a slice's
  `repeat`, `$roomFor(n, TSize)` (#1432), and a `collect()` of what the
  program counts, a range's, a `repeat_n`'s, a `take(n)`'s, a `step_by`'s,
  through adapters that keep it, a zip's or a chain's (#1436); of items of
  a type known here too, a collect of such a count checks its room first,
  `$roomFor(n, 4)`, or the room its hint asks where reading its count
  would run code, and nothing where it surely fits, `(0..2).chain(5..7)`
  as it reads (#1441); a collect of a collection's items takes none; and a generic hash table's
  room, of its `with_capacity`, `reserve`, or a collect or `extend` by
  what the program counts, through a `B: FromIterator` bound too, by its
  entries' layout, `$tableRoomFor(n, KVSize, KVAlign)` (#1437, #1450). By their count alone, as if they had no size,
  only where no caller can give it: an impl's associated type its
  dictionary doesn't carry, `I::Item` in an `impl<I: Iterator>`'s method
  (#934) ([0774](../decisions/0774-room-past-isize-max-bytes-panics.md), amended).
- **A `Vec`'s `extend` of a `TrustedLen` iterator longer than
  `usize::MAX`,** whose hint std gives no upper bound, `0..=usize::MAX` or
  a chain past it, panics `capacity overflow` before it pushes any, at
  std's `extend_trusted`, as std's does (#2511).
- **Room std's own growth asks isn't checked,** a `push` past the
  capacity its doubling picks, nor a `collect()` whose length is a
  collection's of smaller items, `ids.iter().map(|x| x.to_string())`:
  they run on in JS where Rust panics past `isize::MAX` bytes
  ([0774](../decisions/0774-room-past-isize-max-bytes-panics.md)).

### Reading bytes: `io::Read`, `BufRead` and `Seek`

- **A `&[u8]` and a `Cursor<T>` are readers, as std's are:** `read`,
  `read_exact`, `read_to_end`, `read_to_string`, `fill_buf`, `consume`,
  `seek` and `stream_position` are std's impl's, each a method of the
  runtime's dictionary of the source, `$sliceReader` or `$cursorReader`,
  given the source in a box, whether its type is known or generic code's;
  a `dyn Read` is the pair, and a `&mut` to a reader or a `Box` of one reads
  through to it ([0425](../decisions/0425-a-crates-own-future-and-reader-are-allowed-never-lowered.md#amendment-stds-byte-sources-are-read-1156)).
- **What the traits provide is std's own body,** compiled into
  `@rust-js/std`: `read_line`, `read_until`, `skip_until`, `lines`,
  `split` and `rewind`. `seek_relative` is a method of each source's
  dictionary, std's default over its `seek`, and `BufReader`'s own, which
  stays within what's buffered.
- **A `BufReader<R>` is std's fields flattened,** `{ inner, buf, pos,
  filled }`: `buf` is an array of its capacity, 8192 for `BufReader::new`,
  and `buffer()` is its `buf[pos..filled]`. Its `Read`, `BufRead` and
  `Seek` are one dictionary made of `R`'s, `$bufReader(RRead)`, declared
  once where a body reads it twice, each method std's body over its buffer:
  a read as large as the buffer goes past it where nothing's buffered,
  `fill_buf` is one read of the whole buffer, `read_exact`, `read_to_end`
  and `read_to_string` take what's buffered first, and `seek` and
  `seek_relative` stay within it where they can. What its inner is asked
  shows where it is. `BufReader::new`, `with_capacity`, `get_ref`,
  `get_mut`, `into_inner`, `buffer`, `capacity` and `seek_relative` are
  read in place. One of a `&mut` to an object, `BufReader::new(&mut
  cursor)`, holds generic code's box of it, which its `get_ref` and
  `into_inner` give back; its `get_mut` is refused. `{:?}` of one is
  refused (#1156)
  ([0425](../decisions/0425-a-crates-own-future-and-reader-are-allowed-never-lowered.md#amendment-bufreader-is-read-1156)).
- **A `VecDeque<u8>` is read from its front, in place:** its
  `read_exact`, `read_to_end`, `read_to_string` and `consume` are
  `$dequeReader`'s, where its type is known. Its `read` and `fill_buf`
  read its front slice alone, which a JS array has none of, so they're
  refused, and so is the deque given as generic code's reader, whose
  dictionary would hold them, and what the traits provide of it, which
  asks that dictionary (#1302).
- **`io::empty()` and `io::repeat(byte)` are readers too,** as std's
  are, `$emptyReader`'s and `$repeatReader`'s: an empty reader reads
  nothing, and its `read_exact` of anything is `UnexpectedEof`; a
  repeating one fills each buffer with its byte, and reading it to its end
  is `OutOfMemory`. `io::empty()` is `undefined`, a unit struct's JS, and
  `io::repeat(5)` is std's struct, `{ byte: 5 }`
  ([0425](../decisions/0425-a-crates-own-future-and-reader-are-allowed-never-lowered.md), amended).
- **`chain`, `take` and `bytes` are std's structs and bodies,** compiled
  into `@rust-js/std`: a `Chain` is `{ first, second, doneFirst }` and a
  `Take` `{ inner, limit }`. Each impl's `Read` and `BufRead` is a
  dictionary made of its sources', `chainRead(..)`. What a chain or a take
  doesn't write itself, `read_exact`, `read_to_end` and `read_to_string`,
  is std's default over its `read`, `$readerDefaults(chainRead(..))`,
  declared once where a body reads it twice. `bytes()` reads each byte as
  std's body does: one `read` of a one-byte buffer, `$readByte`. A chain's
  or a take's default `read_to_end` reads as alloc's `default_read_to_end`
  does, by its sources' `read_buf`, so the capacity of the `Vec` it grows
  is std's (#1340)
  ([0425](../decisions/0425-a-crates-own-future-and-reader-are-allowed-never-lowered.md#amendment-chain-take-and-bytes-are-read-1156)).
- **A reader of the crate's own is its `impl Read`,** its `read` and
  whatever else it writes, and std's provided methods over its `read`,
  `$readerDefaults({ read })`: `read_exact`, std's loop, an interrupted
  read tried again; `read_to_end` and `read_to_string`, alloc's
  `default_read_to_end`, whose every read the crate's `read` sees as it
  sees std's, a 32-byte probe, then the spare capacity, capped by a
  `max_read_size` that doubles; `bytes()`, `take` and `chain`. Generic
  code, a `dyn Read` and a library's generic code read it too. The reads
  are of the capacity read into, so a crate that has its own reader keeps
  every `Vec`'s capacity, and so do its consumers. A `String` read
  into is `String::new()` or `String::default()` with nothing done to it
  before, a local or a field of one, which the call is told, `readToString(r, s, true)`: another
  `String`'s capacity is none a JS string carries, so reading one into it
  is refused where the reader is known to be the crate's, and throws as
  it runs where generic code is given it, as reading into a `Vec` whose
  capacity rust-js didn't keep does (#1297, #1261). Its `BufRead` is its
  impl's `fill_buf` and `consume`, std's compiled `read_line`, `read_until`
  and `lines` over them; its `Seek` its `seek`, and std's provided
  `stream_position` and `seek_relative` over it, `$seekDefaults({ seek })`.
  A `dyn Read`'s calls are its pair's, `d.impl.read_to_string(d, s)`, and a
  `Box<dyn Read>`'s, std's `impl Read for Box<R>`, its pair's too (#1489)
  ([0425](../decisions/0425-a-crates-own-future-and-reader-are-allowed-never-lowered.md#amendment-a-crates-own-reader-is-read-1297)).
- **A `Cursor<T>` is std's struct, `{ inner, pos }`,** its `pos` a `u64`;
  `Cursor::new`, `position`, `set_position`, `get_ref` and `into_inner` are
  read in place, and its `Clone`, `Debug`, `PartialEq` and `Default` are
  std's.
- **Errors are std's, word for word:** a `read_exact` past the end is
  `UnexpectedEof`, "failed to fill whole buffer", thrown as an
  `io::Result<()>`'s error is ([0462](../decisions/0462-io-error-values.md));
  text that isn't UTF-8 is `InvalidData`, "stream did not contain valid
  UTF-8", and a `read_to_string` or `read_line` of it adds nothing.

```rust
use std::io::{self, BufRead, Cursor, Read};

pub fn magic(bytes: &[u8]) -> io::Result<[u8; 4]> {
    let mut src = bytes;
    let mut magic = [0u8; 4];
    src.read_exact(&mut magic)?;
    Ok(magic)
}

pub fn line_count(text: &str) -> usize {
    Cursor::new(text).lines().count()
}
```

```js
import {
  $checkArray,
  $checkStr,
  $checkU8,
  $checks,
  $cursorReader,
  $iterator,
  $sliceReader,
  $utf8Bytes,
  $writeCaught,
  bufRead_lines,
  linesIterator_next,
} from "@rust-js/std";

export function magic(bytes) {
  $checks("magic(bytes)", bytes, (value, where, none) => $checkArray(value, where, none, $checkU8));
  try {
    let src = bytes;
    const magic = [0, 0, 0, 0];
    $sliceReader.readExact(
      {
        get value() {
          return src;
        },
        set value(value) {
          src = value;
        },
      },
      magic,
    );
    return { TAG: "Ok", _0: magic.slice() };
  } catch (error) {
    return { TAG: "Err", _0: $writeCaught(error) };
  }
}

export function lineCount(text) {
  $checkStr(text, "lineCount(text)");
  const cursorReader = $cursorReader({ asRef: (value) => $utf8Bytes(value) });
  return $iterator(
    bufRead_lines({ inner: text, pos: 0n }, cursorReader, cursorReader),
    (iterator) => linesIterator_next(iterator, cursorReader),
  ).reduce((n) => n + 1, 0);
}
```

### Files: `std::fs`

- **A `File` works through Node's fs where the program runs in Node,** read
  as `process.getBuiltinModule("node:fs")` where it's asked, never
  imported; in a browser, opening one panics, naming what needed Node's
  process ([0391](../decisions/0391-what-works-in-node-only.md), amended).
- **A `File` is `{ fd, pos, path, read, write, append }`,** its descriptor, the path and modes it was opened with, and the position std's
  would keep, a `u64` passed to each read and write, so `Seek` moves it as
  `lseek` would. Its `Read` and `Seek` are `$fileReader`'s and its `Write`
  `$fileWriter`'s, whether its type is known or generic code's, so a
  `BufReader<File>` reads its lines as std's does. A file opened to
  append writes at its end. A file isn't buffered, so `flush` does
  nothing. It's closed once it's collected (difference 51).
- **`File::open`, `File::create`, `fs::read`, `fs::read_to_string`,
  `fs::write` and `fs::remove_file` are helpers,** `$fileOpen(path)` and
  the rest; a path of the crate's own `AsRef<Path>` is its `as_ref()`.
- **`OpenOptions` is the runtime's `$OpenOptions`,** whose setters give it
  back, as std's `&mut Self` does: `OpenOptions::new().append(true).open(p)`
  is `$openOptions().append(true).open(p)`. Options that open nothing,
  `create(true)` without `write`, are refused as std refuses them,
  `InvalidInput` and std's message.
- **An error of the OS's is std's `Os` error:** `No such file or directory
  (os error 2)`, `{:?}` `Os { code: 2, kind: NotFound, message: "No such
  file or directory" }`, `raw_os_error()` its number; its kind and message
  are std's of its code (difference 52). `io::Error::from_raw_os_error(2)`
  is the same error, `$osErrorOf(2)`, its code named as the platform names
  it; a number it doesn't name is `Uncategorized`, with `strerror`'s words
  for it, `Unknown error: 9999` on macOS and `Unknown error 9999` on Linux.
- **A `&File` reads, writes and seeks as its `File` does,** at the one
  position, `$fileReader` and `$fileWriter` given the same file.
- **`{:?}` of a `File` is std's of unix,** `File { fd: 3, path: "/dir/notes",
  read: true, write: false }`, its descriptor Node's and its path where the
  one it was opened by resolves now (difference 54); `{:?}` of a `FileType`
  is std's too. `unwrap_err()` of an `io::Result<File>` panics with it.
- **A file's `metadata()`, `fs::metadata` and `fs::symlink_metadata` are
  Node's `Stats` of `bigint`s,** `len()` its `size`, `is_dir()` its
  `isDirectory()`, `modified()` its `mtimeNs`; a `FileType` is its kind's
  name, `"dir"`, so `t.is_dir()` is `t === "dir"`. `set_len`, `sync_all` and
  `sync_data` are `ftruncate`, `fsync` and `fdatasync`.
- **`fs::create_dir`, `create_dir_all`, `remove_dir` and `read_dir` are
  helpers,** `create_dir_all` std's steps word for word; a `ReadDir` reads
  each entry as it's asked, in the OS's order as std's does, and a
  `DirEntry` is `{ path, name, type }`.
- `{:?}` of an `OpenOptions`, a `Metadata` or a `DirEntry` is refused
  (#1418).

```rust
use std::fs::{self, OpenOptions};
use std::io::{self, Write};

pub fn log(path: &str, line: &str) -> io::Result<()> {
    let mut file = OpenOptions::new().append(true).create(true).open(path)?;
    writeln!(file, "{line}")
}

pub fn size(path: &str) -> io::Result<usize> {
    Ok(fs::read(path)?.len())
}
```

```js
import {
  $checkStr,
  $checks,
  $fileWriter,
  $fmtWritten,
  $fsRead,
  $ioThrow,
  $openOptions,
  $sink,
} from "@rust-js/std";

export function log(path, line) {
  $checks("log(path, line)", path, $checkStr, line, $checkStr);
  const result = $openOptions().append(true).create(true).open(path);
  if (result.TAG === "Err") {
    return $ioThrow(result._0);
  }
  const file = result._0;
  $fileWriter.writeFmt({ value: file }, () => {
    const f = $sink();
    try {
      f.write(line);
      f.write("\n");
    } catch (error) {
      throw $fmtWritten(error, f.done());
    }
    return f.done();
  });
}

export function size(path) {
  $checkStr(path, "size(path)");
  const result = $fsRead(path);
  if (result.TAG === "Err") {
    return result;
  }
  return { TAG: "Ok", _0: result._0.length };
}
```

What's refused of collections and iterators is in
[the limitations](limitations.md#iterators-and-collections).

## Destructors

`Drop` runs where Rust runs it: in reverse order of declaration, not for a
value moved away, on reassignment, at the end of a temporary, on an early
`return`, and while a panic unwinds, each through a `try`/`finally`. Code
with no `Drop` impl has no extra JS ([0098](../decisions/0098-destructors.md)).
A thread-local's `with` or `try_with` is nonthrowing where its key is already
initialized at module load and its callback cannot panic. A constant initializer
counts too. A lazy initializer or a throwing callback still needs guarded
cleanup. Generic scope guards use the instantiated callback
([ADR 0902](../decisions/0902-what-never-unwinds-is-read-from-mir.md), #1833).
The existing stack-overflow abort guards around observable restoration remain
part of preserving Rust's behavior.

What can't panic needs no `finally`: a `println!` of numbers and text,
whose stream never fails, is followed by what's dropped after it,
`console.log(..); $unborrow(b);`
([0901](../decisions/0901-a-print-throws-only-where-its-text-does.md)), as
is a call of the crate's function that can't panic either, one whose
body only prints and reads, `loudDrop_drop(b); loudDrop_drop(a);`; one
that may, by an index or a `Display` that panics, keeps its `finally`
([0902](../decisions/0902-what-never-unwinds-is-read-from-mir.md)).
A closure that can't panic is one too, so a collect of items with a
destructor through it is the array's own: `v.iter().map(|&n| Loud(n +
offset)).collect()` is `v.map((n) => [(n + offset) & 255])`, and one whose
closure indexes, divides or asserts drops what it collected as the panic
unwinds, `$collectDropping(..)`; a closure of a generic function counts
as one that may, as the function does (#701).
A closure an adapter holds that holds a value with a destructor drops
where Rust drops it: with the adapter, after what it steps,
`$holding(take.map(f), () => { guardDrop(g); }, "after")`; folded by value, a
`sum()`'s, a `count()`'s, an `extend`'s or a collect's, before what a
`take` left, as std's fold moves it into its source's
([0991](../decisions/0991-every-adapter-holding-a-function-drops-it.md), #710).
A closure std is given by value and calls by `&` or `&mut`, a
`for_each`'s, a `fold`'s or a `retain`'s, drops as the call returns and as
a panic in it unwinds, `try { tmp.forEach(f); } finally { guardDrop(g); }`
([0470](../decisions/0470-a-function-given-by-value-is-dropped-where-its-taker-drops-it.md), #719).
Given by value to a `fold`, `rfold`, `for_each` or `reduce` of what drops
something after it, it drops before what's left, as std's fold drops its
`f` first: `$consume(it, "fold", 0, f, undefined, () => { guardDrop(g); })`
([0470](../decisions/0470-a-function-given-by-value-is-dropped-where-its-taker-drops-it.md), #734).
A part whose destructor panics leaves the parts after it still dropped,
as Rust's drop glue goes on: a struct's fields after its own `drop` and
each other, a tuple's and a variant's, `try { boomDrop_drop(pair.first);
} finally { loudDrop_drop(pair.second); }`, and an array's or a map's
items, `$dropItems(items, drop)`, where what's dropped may throw
([0098](../decisions/0098-destructors.md), [`drop_parts_past_a_panic`](../../test/corpus/drop_parts_past_a_panic.rs)).
A `Drop` is its body where it's dropped, at each drop, its guard its
fields, `const previous = depth; try { .. } finally { depth = previous; }`
([0589](../decisions/0589-a-drop-dropped-once-is-its-body-there.md)); a
`take()` of a field its drop reads no more, `HANDLER.set(self.prev.take())`,
is that read alone, though it reads another field after, and what runs
after the call is in the one `try`, an `if` of only comments too
([1053](../decisions/1053-a-guards-take-of-a-field-read-no-more-is-gone.md)).
A value made of parts in turn drops the parts it made as a later one's
making panics, as Rust does: a derived `Clone`'s or `Default`'s fields,
a tuple's, the latest first, as Rust drops an aggregate's operands, in
`$madeInTurn((made) => ..)`, each part a later one may unwind past given to
`made(part, drop)`; a clone of a `Vec`'s, a `VecDeque`'s, an array's or a
map's items, in order, as std's clone drops what its guard holds,
`$madeEach(items, clone, drop)`. Only where a later part's clone or
`default()` may panic and an earlier part has a destructor: a clone of
`Copy`, `String` or `Vec<String>` fields reads as it always has.
`resize`, `fill` and `vec![x; n]` drop the value they clone from as a
clone of it panics, and `inspect` and `inspect_err` the value they give
back as their closure does
([1102](../decisions/1102-what-is-made-in-turn-drops-as-a-later-part-unwinds.md)):

```rust
pub struct Loud(pub u32);

impl Clone for Loud {
    fn clone(&self) -> Loud {
        assert!(self.0 > 0, "no clone of zero");
        Loud(self.0)
    }
}

impl Drop for Loud {
    fn drop(&mut self) {
        println!("drop {}", self.0);
    }
}

#[derive(Clone)]
pub struct Pair {
    pub first: Loud,
    pub second: Loud,
}

pub fn copy(pair: &Pair) -> Pair {
    pair.clone()
}

pub fn copies(items: &[Loud]) -> Vec<Loud> {
    items.to_vec()
}
```

```js
import {
  $checkArray,
  $checkShape,
  $checkTuple,
  $checkU32,
  $checks,
  $madeEach,
  $madeInTurn,
  $panic,
} from "@rust-js/std";

const checkPair = /* @__PURE__ */ $checkShape(() => ({ first: checkLoud, second: checkLoud }));

export const loudClone = { clone: loudClone_clone, $drop: loudDrop_drop };

function checkLoud(value) {
  $checkTuple(value, undefined, undefined, [$checkU32]);
}

function loudClone_clone(loud) {
  if (loud[0] <= 0) {
    throw $panic("no clone of zero", "lib.rs:5:9");
  }
  return [loud[0]];
}

function loudDrop_drop(loud) {
  console.log(`drop ${loud[0]}`);
}

export function copy(pair) {
  $checks("copy(pair)", pair, checkPair);
  return $madeInTurn((made) => ({
    ...pair,
    first: made(loudClone_clone(pair.first), loudDrop_drop),
    second: loudClone_clone(pair.second),
  }));
}

export function copies(items) {
  $checks("copies(items)", items, (value, where, none) =>
    $checkArray(value, where, none, checkLoud),
  );
  return $madeEach(items, (item) => loudClone_clone(item), loudDrop_drop);
}
```

So too, std's methods keep what they've written as a drop in them
panics: a map's `clear()` is empty, its entries dropped once, `try {
<drop> } finally { m.clear(); }`; an `Option`'s `insert` holds its new
value, `try { <drop old> } finally { o = value; }`; `dedup_by` drops each
duplicate as it's found, of a `Box`'s or an `Rc`'s too; and a `Vec`'s
`clone_from` is std's, `$cloneIntoVec`, which cuts what it has past the
source's length, writes over each it keeps, then clones the rest on, a
slice's `clone_into` of a `Vec` too, and any `clone_into` its target's
`clone_from` (#2627); a
`VecDeque`'s clears, then clones, `$cloneIntoDeque`; a `HashMap`'s drops
its entries, then clones, `$cloneIntoMap`; an array's writes each item
over; and an `Option`'s, a `Box`'s or a `Reverse`'s is its value's, of an
`Option` of an `Option`, of a `Box` or of a `Result` too. Generic code's
`clone_from` of a `T`, a `Box<T>` or an `Option<T>`'s value asks the
caller's `Clone` dictionary for its `cloneFrom` first, which a std type's
has where std's is in place, as an impl's own is, and is `*dest =
source.clone()` where it has none. A `Result`'s own written directly,
whose `&mut` is the `Result` object itself, writes it in place: its
value's where both are `Ok` or both `Err`, else `$take` of a clone
(#2028). A `Reverse` of a `Result`'s written directly, and a slice of
`Reverse`s', are refused (#927). A `HashMap`'s drop,
and its `clear()`, stop at an entry whose drop panics, a plain `for` loop,
as hashbrown's do, where a `BTreeMap`'s go on; a `BTreeMap`'s `insert` of a
key it holds drops the key given before it writes the value, `$insert(..,
true)` ([0467](../decisions/0467-a-maps-keys-drop-as-rusts-do.md),
amended); and a `VecDeque`'s `retain` swaps what it keeps forward and drops
the rest after the last call, `$retainDeque`
([0499](../decisions/0499-retain-mut-drops-what-it-removes.md), amended).
Each only where a drop or a clone may panic, or the order of clones and
drops can be seen
([1102](../decisions/1102-what-is-made-in-turn-drops-as-a-later-part-unwinds.md),
amended):

```rust
use std::collections::{BTreeMap, VecDeque};

pub struct Loud(pub u32);

impl Clone for Loud {
    fn clone(&self) -> Loud {
        Loud(self.0)
    }
}

impl Drop for Loud {
    fn drop(&mut self) {
        assert!(self.0 > 0, "no drop of zero");
    }
}

pub fn empty(map: &mut BTreeMap<u32, Loud>) {
    map.clear();
}

pub fn replace(slot: &mut Option<Loud>, value: Loud) -> u32 {
    slot.insert(value).0
}

pub fn copy_into(into: &mut Vec<Loud>, from: &Vec<Loud>) {
    into.clone_from(from);
}

pub fn queue_into(into: &mut VecDeque<Loud>, from: &VecDeque<Loud>) {
    into.clone_from(from);
}

fn assign<T: Clone>(dest: &mut T, source: &T) {
    dest.clone_from(source);
}

pub fn assign_items(into: &mut Vec<Loud>, from: &Vec<Loud>) {
    assign(into, from);
}
```

```js
import {
  $apart,
  $cellOf,
  $checkArray,
  $checkCell,
  $checkMap,
  $checkOption,
  $checkTuple,
  $checkU32,
  $checks,
  $cloneIntoDeque,
  $cloneIntoVec,
  $cmp,
  $dropEach,
  $dropItems,
  $live,
  $panic,
  $sortedEntries,
  $unwindsOn,
} from "@rust-js/std";

export const loudClone = { clone: loudClone_clone, $drop: loudDrop_drop };

function checkLoud(value) {
  $checkTuple(value, undefined, undefined, [$checkU32]);
}

function loudClone_clone(loud) {
  return [loud[0]];
}

function loudDrop_drop(loud) {
  if (loud[0] <= 0) {
    throw $panic("no drop of zero", "lib.rs:13:9");
  }
}

export function empty(map) {
  $checks("empty(map)", map, (value, where, none) =>
    $checkMap(value, where, none, $checkU32, checkLoud),
  );
  try {
    $dropItems($sortedEntries(map, $cmp), ([, value]) => {
      loudDrop_drop(value);
    });
  } catch (error) {
    throw $unwindsOn(error);
  } finally {
    if ($live()) {
      map.clear();
    }
  }
}

export function replace(slot, value) {
  $checks(
    "replace(slot, value)",
    slot,
    (value, where, none) =>
      $checkCell(value, where, none, (value, where) => $checkOption(value, where, checkLoud)),
    value,
    checkLoud,
  );
  try {
    if (slot.value != null) {
      loudDrop_drop(slot.value);
    }
  } catch (error) {
    throw $unwindsOn(error);
  } finally {
    if ($live()) {
      slot.value = value;
    }
  }
  return slot.value[0];
}

export function copyInto(into, from) {
  $checks(
    "copyInto(into, from)",
    into,
    (value, where, none) => $checkArray(value, where, none, checkLoud),
    from,
    (value, where, none) => $checkArray(value, where, none, checkLoud),
  );
  $cloneIntoVec(into, from, (item) => loudClone_clone(item), undefined, loudDrop_drop);
}

export function queueInto(into, from) {
  $cloneIntoDeque(into, from, (item) => loudClone_clone(item), loudDrop_drop);
}

function assign(dest, source, TClone, dropT) {
  if (TClone.cloneFrom) {
    TClone.cloneFrom(dest, source);
  } else {
    const old = $apart(dest.value);
    dest.value = TClone.clone(source);
    dropT?.(old);
  }
}

export function assignItems(into, from) {
  $checks(
    "assignItems(into, from)",
    into,
    (value, where, none) => $checkArray(value, where, none, checkLoud),
    from,
    (value, where, none) => $checkArray(value, where, none, checkLoud),
  );
  assign(
    $cellOf(into),
    from,
    {
      clone(value) {
        return value.map((item) => loudClone_clone(item));
      },
      cloneFrom(to, from) {
        $cloneIntoVec(to.value, from, (item) => loudClone_clone(item), undefined, loudDrop_drop);
      },
    },
    $dropEach(loudDrop_drop),
  );
}
```

An `unwrap()` or `expect("..")` whose panic drops what no `finally` does
is its test, as an `assert!` is: `if (f == null) { $dispose(task); throw
new Error(".."); } f(task);`
([0873](../decisions/0873-a-function-handed-to-js-carries-no-drop.md)).

Differences: a value with a destructor that JS holds, given out by an
exported generic function, is never dropped, nor is what a function
handed to a binding holds, even where JS gives it back
([0873](../decisions/0873-a-function-handed-to-js-carries-no-drop.md)).

A `drop` that panics while another panic unwinds aborts the process, as
Rust does: std's `thread caused non-unwinding panic. aborting.` to stderr,
then exit 134. So does a panic out of a function whose ABI can't unwind,
`extern "C"`'s, `catch_unwind` around it or not; one of `extern
"C-unwind"` unwinds as any panic does (#1582). What runs as a panic unwinds and may throw is
`$cleanup(() => { .. })`'s, and a drop that may panic is no `finally`'s but
a `catch`'s and run again after the `try`, and an early `return` out of
its scope drops it where it leaves, `drop(guard); return result;`, never a
`break` to the drop after the scope; in a browser, which has no
process to end, the abort is thrown past `catch_unwind`'s `$catchUnwind`,
though a `catch_unwind` written as JS's `try` catches it
([0660](../decisions/0660-catch-unwind-catches-what-js-throws.md), amended).
So the abort comes where Rust's does in an iterator too: a `Vec`'s
`IntoIter`'s `count` is std's, its `len()`, then what it holds dropped as
one slice, `$count(it, drop)`, and a collect a panic stops drops what's
left of its source and what it collected each as its own frame's, not as
one value's parts (#862).
A drop that can't panic keeps its `finally`; a generic `Drop` impl is
judged for each use, so `Defer(|| DEPTH.set(previous))` of `impl<F:
FnMut()> Drop for Defer<F>` is `finally { depth = previous; }`, and a
`Cell`'s set never panics where JS drops nothing of what it replaces, an
`Option` of a reference or of an `Rc` no count is kept of, nor does its
`replace` or an `Option`'s `take`, nor an iterator's close, `it.return()`,
where nothing it holds, what a `Peekable` peeked at too, may panic as it
drops
([0902](../decisions/0902-what-never-unwinds-is-read-from-mir.md), amended).

Generic code drops a value of an associated type through its impl's
dictionary ([0178](../decisions/0178-associated-type-drops.md)).
`Option::filter` drops what it doesn't keep, and `map_or` its unused
fallback ([0179](../decisions/0179-option-filter-map-or-drops.md)).
Generic code that loops over or folds an iterator of a type parameter
takes no destructor of it: a call that gives one is refused, at the call
([0190](../decisions/0190-generic-no-destructor.md)). A trait's method
is checked so as well: a call that resolves to one impl, or to the trait's
default, against that method's own requirement, and generic code's or a
`dyn`'s call through the trait against every impl's (#2276).
An or-pattern moves what each alternative moves, where a variant tells
them apart, and a temporary in an arm's body ends with the arm
([0191](../decisions/0191-or-patterns-arm-temporaries-boxed-str.md)).

What's refused of destructors is in [the limitations](limitations.md#types).

## Panics and errors

A panic is `throw new Error(message)`, with Rust's message: `panic!`,
`unwrap()` of `None` or of an `Err` (with the error's own `{:?}`),
`expect`, an index out of bounds, an `assert_eq!` with both sides, a map's
missing key, `unreachable!`, `todo!` ([0012](../decisions/0012-panics-and-runtime-helpers.md),
[0026](../decisions/0026-testing.md)).

- **`Result` and `?` are Rust's:** `?` returns early, through the crate's
  own `From` impls; `Box<dyn Error>` takes the crate's errors, strings,
  `"msg".into()`, std's parse errors and serde_json's
  ([0035](../decisions/0035-results-and-throwing-js.md),
  [0141](../decisions/0141-std-trait-objects.md)). Its `downcast_ref`,
  `is`, `downcast_mut` and `downcast` compare its dictionary's `typeId`,
  `Error`'s own, `e.impl.typeId?.() === "lib::Mine#1a2b3c4d5e6f7a8b"`, as a `dyn
  Any`'s do, the key its type's name and an id of each item it names, of
  the item's crate and path, the same in every crate; a generic impl's
  dictionary has none
  ([0331](../decisions/0331-dyn-any.md), amended).
- **Control flow is Rust's:** `loop` with a value, labeled `break` and
  `continue`, labeled blocks ([0158](../decisions/0158-labeled-blocks.md)),
  a label inside a loop or a block of its word its own, given apart, `a$1`
  ([0742](../decisions/0742-a-label-the-program-wrote-is-its-name.md),
  amended), each `break` where it's written, a case's `break;` where the block ends
  a `match`'s arm that's a case
  ([0790](../decisions/0790-a-break-the-program-wrote-is-where-it-is-written.md)),
  `let`-`else`, `if let` chains, match guards, `let` guards; an `if` the
  program wrote stays, its comment with it, where an earlier test decides
  it ([0564](../decisions/0564-a-std-body-is-tidied-as-the-apps-are.md)).
- **An `unwrap()` that can't fail is the value:** a cell's
  `get().unwrap()` that the statement after its `set(Some(..))` runs
  before any other code, `self.surface.set(Some(make()));
  create(self.surface.get().unwrap())`, is `this.surface = make();
  create(this.surface);`, as nothing could take the `Some` out between; a
  call that runs first, or a statement between, keeps the check, `$unwrap`
  ([0294](../decisions/0294-unwrap-unchecked.md), amended). So is a
  `RefCell` field's `borrow().clone().unwrap()` after a test of the same
  field holds, `while node.sibling.borrow().is_none() { .. }` then
  `node.sibling.borrow().clone().unwrap()`, `const sibling =
  node.sibling;`, where nothing runs between but that field's own reads;
  a call between, a clone that may run the crate's code, the variable set
  to another, or a struct JS gives, whose getter may answer each read
  anew, keeps it, and so does a nullable field's store after such a test,
  `?? null` ([0620](../decisions/0620-an-option-a-test-says-is-there.md),
  [0957](../decisions/0957-a-place-a-test-shows-present-is-stored-as-it-is.md),
  amended, #1950).
- **A getter's function unwrapped where it's called is the read:**
  `console::create_task().unwrap()(name)` is `console.createTask(name)`,
  and of a host without it the call's `TypeError` is what's thrown, where
  Rust panics (46 below, [1066](../decisions/1066-a-getters-function-unwrapped-where-its-called-is-the-read.md)).
- **A panic's message is std's specialization's:** `clone_from_slice` of
  another length, of items std clones as their bits (integers, a
  `#[derive(Clone, Copy)]` type, tuples of them), panics with
  `copy_from_slice`'s message, as std's is `copy_from_slice` there; of
  others, a hand-written `Clone` of a `Copy` type too, with its own. In
  generic code the caller says which, a type fact, `$cloneFromSlice(into,
  from, .., TTriviallyCloned)`
  ([0324](../decisions/0324-slice-methods.md), amended, #2318).

Differences:

- **A binary runs its `main` as std's runtime does; a library, its host
  calls.** A crate given `--crate-type bin`, or a package's `bin` target,
  ends with `$main(main)`: its status, `0`, an `ExitCode`'s, `1` of an
  `Err` after `Error: ..` on stderr, `101` of a panic, the process ended
  at once as std's exit ends it, a pending timer of the host's never
  running. Each panic writes std's hook's text where it's raised, before
  what it drops, `thread 'main' (pid) panicked at src/main.rs:4:5:` and
  its message, the backtrace note once; a `resume_unwind` none. Where is
  Rust's own: the program's line, or a `#[track_caller]` std function's
  caller's, made as it compiles, `$index(v, i, "src/main.rs:4:5")`, a
  function item's called through a local that holds it, `let f = here;
  f()`, as of one called by name, `here("src/main.rs:5:3")`, which its
  MIR is ([1209](../decisions/1209-a-function-item-held-in-a-place-is-called-by-name.md)), and
  of one made a value, `.map(Option::unwrap)`, the line of the shim it's
  called through, `FnMut::call_mut`'s, or a `fn` pointer's own, as the body
  says how it's called, and a callee's own MIR where it's given on,
  `FnOnce::call_once`'s of an `F: FnMut` a callee moves into `Option::map`;
  generic code's `map(T::clone)` too, of a `RefCell`, whose impl tracks it
  (#2522); of one a function returns, as the crate's callers of that
  function call what it returns, `Fn::call`'s of `copier()(x)`, one JS or
  another crate may call aside (#2530); a binary refuses one whose calls it
  doesn't say
  (#2335, [limitations](limitations.md)); of a std method whose impl
  tracks its caller where its trait's declaration doesn't, called through
  generic code's dictionary, the generic line, as rustc's instance names
  it: integers' `/` and `%` (and `/=`, `%=`), integers' and a `char`'s
  `clamp`, a `RefCell`'s `clone`, and so its `clone_from`, generic code's
  `*dest = source.clone()` of it. Generic code's call gives
  its entry where it's made, `TClone.clone(x, "src/lib.rs:9:7")`, only where
  a type whose impl tracks may be its `T`: of callers it sees, as theirs
  give; of a `pub` function's or a dictionary's own, any type its bounds
  allow, so a `T: Iterator + Clone`, never a `RefCell`, gives none; and an
  entry takes it only where its impl tracks, `{ clone: (value, location) =>
  $borrow(value, location).slice() }`
  ([0427](../decisions/0427-track-caller.md), amended, #2324, #2457); of a
  container's clone of a `RefCell`, where its clone clones it: std's line of
  std's, `option.rs:2280:31` of `Option`'s, `once.rs:406:49` of a
  `OnceCell`'s, a crate's derive's of its own (#2471, #2509); of a
  `RefCell` a std function clones of what it's given, std's line of it,
  read of std's MIR of every std function a program may call, the one
  rustc resolves the call to: an `Option<&T>`'s or a `Result<&T, E>`'s
  `cloned`, `extend_from_slice`'s, `resize`'s, `vec![x; n]`'s, a slice's
  `fill`'s, `to_vec`'s, `to_owned`'s and `concat`'s, `Vec::from(&[T])`'s,
  `extend_from_within`'s, `write_clone_of_slice`'s, `Rc::unwrap_or_clone`'s
  and `make_mut`'s, an `Arc`'s, a `Cow<T>`'s `to_mut` and `into_owned`'s,
  a `T`'s `to_owned`, and each step's of a `repeat` or a `repeat_n`, a
  clone of either its derive's (#2577, #2509); of a `RefCell` a std
  `clone_from` or `clone_into` writes over, std's line of each part:
  what it keeps at the cell's `clone_from`'s line, `option.rs:2288:42` of
  an `Option`'s two `Some`s, `slice.rs:838:16` of a `Vec`'s or a slice's
  items it keeps, `linked_list.rs:2227:18`, an array's, a `Box`'s, a
  `Result`'s and a `Reverse`'s, and what it adds at its clone's,
  `function.rs:166:5` (#2627); and a
  `cloned()`'s where every step its value is asked clones at one line,
  `function.rs:166:5` of a `count()` or a `fold`, `250:5` of a `next()`;
  of a `cloned()` collected, returned, stored, handed to generic code,
  asked steps of two lines or a step std's catalog doesn't run, a
  `for_each`, a `partition`, a `min_by_key` or `max_by_key`, a `reduce`, a
  `try_for_each`, a `map()`'s `sum()`, a `peekable()`'s `peek`, or given
  to a `Vec`'s `extend`, the call's line, and of one zipped, which std
  steps by its `TrustedRandomAccess` step, `cloned.rs:70:55`, `next`'s
  `250:5` of a `count()` and the call's line of a `collect()`, for now,
  until std's `Cloned` is compiled (#1458, #2627); of a `repeat()`'s own `count` or `last`,
  the nearest of std's frames above it that doesn't track its caller, an
  adapter's, a `copied()`'s or a `Box`'s, which each adapter of the
  runtime, `$copied` and a box's lend give as they pass the step on; of
  generic code's `copied()` of what it's given below an adapter, or of a
  box stepped by a dictionary's steps, the adapter's line for now, until
  std's `Copied` is compiled (#2488, #2507, #1458); or a
  line of std's own, `VecDeque::swap`'s assertion's, a constant of the
  toolchain the runtime keeps, `$stdSites`. A library's panic writes
  nothing, its host's to catch: a JS stack trace and exit code 1 where it
  doesn't ([1184](../decisions/1184-a-binary-crate-runs-its-main-as-stds-runtime-does.md)).
  A `Location` is its text, `"src/main.rs:4:5"`, `{:?}` std's
  `Location { file: .., line: .., column: .. }`
  ([0427](../decisions/0427-track-caller.md), amended).
- **`catch_unwind` catches what JS throws,** a panic or a getter's throw,
  as JS's `try`: a panic's payload is its message, which downcasts as a
  `&str` and as a `String` both, where Rust's is one; what JS threw is a
  `&'static JsError`; and a thrown `Error` of JS's own constructor is a
  panic, whoever threw it, and a `&JsError` too, where Rust's panic is
  none ([0692](../decisions/0692-a-thrown-error-is-a-panic-and-what-js-threw.md)); every payload downcasts as the `&JsError` thrown,
  a payload of another type's too, `resume_unwind(Box::new(5))`'s, where
  Rust's is `None` ([0710](../decisions/0710-every-unwinds-payload-is-the-js-error-thrown.md)). A library's caught panic writes nothing,
  where Rust's hook writes its message, as a binary's does; `set_hook` is refused, and so is unwinding where
  the crate's panics abort ([0660](../decisions/0660-catch-unwind-catches-what-js-throws.md)).
- **`unwrap()` of a throwing JS call's `Result` is the call:** what JS
  threw goes on as itself, `JSON.parse(text)` throwing its `SyntaxError`,
  where Rust's panic says ``called `Result::unwrap()` on an `Err` value``.
  Only what catches it sees the difference, JS or a `catch_unwind`, whose
  payload is the `&JsError`. `expect(msg)` keeps its message ([0643](../decisions/0643-unwrap-of-a-throwing-call-is-the-call.md)). So is each call of the branches of an `if` unwrapped where it's made ([0747](../decisions/0747-unwrap-of-a-throwing-call-each-branch-makes.md)).
- **Recursion is as deep as the JS engine's stack allows,** about 10,000
  calls in Node and in browsers, where Rust's main thread has 8 MB:
  deeper, the stack overflows where Rust's wouldn't. A recursion as deep
  as its input, a DFS or a flood fill of a large grid, is written with an
  explicit stack, a `Vec` of what's left to visit ([0262](../decisions/0262-when-rust-and-js-disagree.md)).
- **A stack overflow is Rust's abort,** where both overflow: std's
  `thread 'main' has overflowed its stack` and `fatal runtime error: stack
  overflow, aborting` on stderr, exit 134, no destructor run, and no
  `catch_unwind` catches it. The engine's own error is told apart from
  any other (`$isStackOverflow`); a scope whose drops a program sees is
  `try { .. } catch (error) { throw $unwindsOn(error); } finally { if
  ($live()) { .. } }`, and a cleanup `$cleanup(() => { .. }, error)`, each
  aborting before its drops. A library's export a JS host calls gives the
  host the engine's error, thrown ([0692](../decisions/0692-a-thrown-error-is-a-panic-and-what-js-threw.md), amended, #1193).
  Where a program asks, `js::catch_stack_overflow(f)` catches it, and
  inside it an overflow is a panic whose payload is the engine's error ([exceptions](interop/exceptions.md#catch-a-stack-overflow-jscatch_stack_overflow), [1140](../decisions/1140-catch-stack-overflow.md)).
- **What rust-js doesn't support as a program runs is refused then,**
  `rust-js does not support ..`, which no `catch_unwind` takes for a panic
  and past which no drop runs, a scope's as it unwinds neither
  (`$unsupported`, #1132, #1180, #2496). A binary
  says it as a refusal at compile time is said, on stderr, and ends with
  status 1: `error: rust-js does not support ..` and, on the next line,
  ` --> ` and where the JS asked it, `file:line:col`, the Rust source's
  where the host maps the JS's source map (`node --enable-source-maps`),
  never the host's report of an uncaught error (#2493). A library's
  export gives its JS caller the error, thrown, and the library must not
  be used again: a refusal ends it as it ends a binary, so from then on no
  drop of its runs.

What's refused of panics and processes is in
[the limitations](limitations.md#panics-processes-and-io).

## Async, threads and time

`async fn` is an `async function`, `.await` is `await`, and an `async move`
block or an `async` closure is an async arrow
([0029](../decisions/0029-async-await.md)). A JS caller of one gets a
`Promise`.

- **A future starts when it's made,** runs to its first `await` at once,
  and runs to its end though nothing awaits it, as a JS promise does.
  Rust's waits until it's polled. This is what lets JS call an `async fn`
  and get an ordinary promise, with no Rust executor. It's kept where
  nothing can tell: a future awaited where it's made, `f().await`, or
  past only code that can't be seen (no print, no write but to the
  function's own variables, no panic), or one whose body can't be seen.
  Where it would show, it's refused at compile time: a future of the
  crate's held while code that may be seen runs and awaited after, one
  dropped unawaited, and one given where its `.await` can't be followed
  ([0029](../decisions/0029-async-await.md), amended). To start futures
  together, hold each as `js::promise(f)`, a running promise, and await
  them in turn. What an `async move` block took is dropped as its body
  ends, where Rust's awaited future is dropped.
- **`js::spawn` starts a future no one awaits;** `js::settle(p).await`
  makes a rejected promise an `Err` ([0102](../decisions/0102-js-and-webapi.md)).
- **There's one thread** ([1126](../decisions/1126-a-program-has-one-thread.md)).
  `Arc`, `Mutex`, `RwLock`, atomics and `OnceLock` work as they do on one
  thread. A lock a panic poisons is poisoned, as std's: a `Mutex`'s guard
  or an `RwLock`'s writing one dropped as a panic unwinds poisons it, and
  its `lock()` then gives a `PoisonError`; a `LazyLock` whose init panics
  is poisoned for good ([0144](../decisions/0144-locks.md)). A
  thread-local's `try_with` is `Ok`, `thread::panicking()` is whether this
  thread unwinds, and `hint::spin_loop()` does nothing. The main thread's
  thread-locals are never dropped, as on wasm32: std's `LocalKey` makes
  only a best effort to run them, and whether they run for the main thread
  depends on the platform (Linux's glibc runs them, pthread-based TLS
  doesn't), so following the target changes nothing Rust promises
  ([0262](../decisions/0262-when-rust-and-js-disagree.md)'s first row;
  difference 58).
  Starting a thread, `std::thread::spawn` or a scope's, is refused. A
  channel is a queue its ends share ([0142](../decisions/0142-channels.md)):
  its `iter()` ends once every sender is gone, and its `recv()` or
  `iter()` of an empty one whose sender is still there is refused as the
  program runs, where Rust's would wait forever.
- **The time is JS's clocks'.** A `SystemTime` and an `Instant` are their
  nanoseconds, a BigInt; `SystemTime::now()` is `Date.now()`'s, to the
  millisecond, and `Instant::now()` is `performance`'s, which only goes
  forward ([0447](../decisions/0447-the-clock.md)). Its `{:?}` is unix's
  and wasip1's, `SystemTime { tv_sec: 1700000000, tv_nsec: 123000000 }`:
  rust-js's platform for time is theirs, a platform with a clock.

What's refused of async, threads and time is in
[the limitations](limitations.md#async-threads-and-time).

## Tests

`rust-js --test` writes a crate's `#[test]` functions and, beside each
module's JS that has tests, a `.test.js` that registers each, for the
runner the crate names, Node's by default, or a browser runner
([0026](../decisions/0026-testing.md), [0027](../decisions/0027-real-browser-tests.md),
[1076](../decisions/1076-each-modules-tests-are-its-test-file-for-the-crates-runner.md)).
`#[should_panic]` and `#[ignore]` are libtest's, assertion messages are
Rust's, and a test returning a `Result` fails on `Err`. A struct error in
that failure shows without its type's name.

## The JavaScript boundary

**A crate is a library of ES modules,** one per Rust module, `mod shapes`
being `shapes.js`, or `.jsx` with JSX in it
([0019](../decisions/0019-one-js-file-per-module.md),
[0073](../decisions/0073-named-module-imports.md)). Each imports the runtime
helpers it uses, and std's bodies, from `@rust-js/std`, which must be the
compiler's version ([0103](../decisions/0103-runtime-package.md)).

What JS sees of a crate:

- **A `pub fn` is an `export function` of its name in camelCase**, as
  every Rust name is in JS: `first_word` is `firstWord`, a hook
  `use_clicks` `useClicks`, a field `sort_index` `sortIndex`, and a name
  JS reserves gets a `$`, `delete$`
  ([0038](../decisions/0038-js-names-and-destructuring.md),
  [0573](../decisions/0573-every-rust-name-is-camel-case-in-js.md)). A
  `thread_local!` is camelCase of its words, `TASK_QUEUE` as `taskQueue`,
  and a `const` is as written, `MAX_SIZE`
  ([0579](../decisions/0579-a-thread-local-is-named-as-a-variable.md)). A
  name that isn't the camelCase one is `#[rust_js::name = ".."]`'s, the one
  way to name an item in JS.
- **A type's methods are its exported object's,** the receiver first:
  `Point.shift(p, by)` ([0047](../decisions/0047-methods.md)); a
  function's private scope struct's are functions declared in it, closing
  over its value
  ([1043](../decisions/1043-a-functions-scope-struct-is-its-scope.md)).
- **`LowerHex`, `Pointer` and the other formatting traits are
  dictionaries too:** `{:x}` of a generic `T` is its `fmt`, given the
  placeholder's options ([0174](../decisions/0174-generic-fmt-traits.md)),
  and so is one a bound covers, `where Hexf<T>: fmt::LowerHex`. A
  formatting trait's `fmt` called by its path, `fmt::LowerHex::fmt(self,
  f)`, goes where `{:x}` of the value goes, given the `Formatter`'s
  options, `{:#06x}`'s, and `f.alternate()` read through it
  ([0174, amended](../decisions/0174-generic-fmt-traits.md#amendment-a-bound-a-caller-gives-and-a-path-call-of-fmt-1115)).
- **`FromStr`, `AsRef` and `Borrow` are dictionaries too:** a generic
  `S: AsRef<str>` is given `{ asRef }`, a `K: Borrow<Q>` `{ borrow }`,
  the value itself for a `String` or a `&str`, of a counted `Rc`
  what it points at, its `value`, and of a `Cow<B>` as a `B` what it
  borrowed or owns, its `_0`, `{ asRef: (value) => value._0 }`
  ([0319, amended](../decisions/0319-cows.md), #1481;
  [0161](../decisions/0161-generic-from-str.md),
  [0162](../decisions/0162-generic-as-ref.md), [0167](../decisions/0167-borrow.md),
  [0503](../decisions/0503-a-counted-rcs-borrow-is-its-value.md#amendment-generic-codes-borrow-and-asref-of-a-counted-rc-2026-11-12-1503)).
- **A generic function takes its trait dictionaries after its arguments,**
  `show(t, pointDisplay)`; a `dyn Trait` is `{ value, impl }`
  ([0049](../decisions/0049-traits-and-generics.md)).
- **A provided method an impl writes itself is that impl's, through
  generic code and a `dyn` too,** as Rust's dispatch picks: where any impl
  rustc loads writes its own, a std trait's provided method compiled into
  `@rust-js/std` is `$provided(RBufRead, "readLine", [r, line], () =>
  bufRead_readLine(r, line, RBufRead, RBufRead.Read()))`, the dictionary's own
  where its impl writes one, else std's default over `Self`; where none
  does, the default itself. A crate's own `read_line` or `rewind` runs as
  it's written, and a `Vec` side generic code's `unzip()` fills reserves
  by its own `reserve`, `extendReserve`
  ([1191](../decisions/1191-a-provided-method-an-impl-writes-is-its-own.md), #2414).
  A crate's iterator's own provided method of `Iterator`, `partition`,
  `position`, `max`, rides on its value, `provided: { ownPosition }`, which
  its dictionary carries too: generic code's call of it is
  `$provided(it, "ownPosition", [f], () => $position($lent(it), f))`, std's
  only where its impl writes none (#2421). So is its own `rfind` of
  `DoubleEndedIterator`, `ownRfind`, generic code's `it.rfind(p)` of an
  `I: DoubleEndedIterator` (#2653). Of a value its dictionary steps, what's
  asked is `$owned(it, IIterator)`, what the dictionary carries of it. std's
  own compiled bodies dispatch so too, each that calls one on what it
  holds, as `Filter::next` calls its source's `find` and `Rev::find` its
  `rfind`: `@rust-js/std` is compiled once, for every consumer (#2653).
  std's adapter that forwards one to what it holds carries it on its value
  too, a `rev()`'s `ownFind`, its source's `rfind`, a `fuse()`'s `ownFind`,
  so a call of it, `C(0).rev().find(p)`, is `$provided(rev, "ownFind", [p],
  () => $lent(rev).find(p))` where an impl not std's writes it (#2653).
  A `chain()` in place, `$lazyChain`, carries std's `Chain::find` and
  `Chain::rfind` where a side carries its own, each side's in std's order,
  one that finds nothing let go; a compiled struct's `DoubleEndedIterator`
  ones, a `fuse()`'s `rfind`, are given where its back is (`$knowing`),
  and its `Iterator` dictionary carries them, so generic code given it in
  a field runs them too (#2653). `is_sorted()` is the call std's default
  makes, `is_sorted_by` of its items' `<=`, so an iterator's own runs,
  `countedIterator_isSortedBy(c, (a, b) => a <= b)`, or in generic code
  `$provided(it, "ownIsSortedBy", [le], () => $isSortedBy(it, le))`
  (#2653). And std's `is_sorted_by`, past its first item, is
  `self.all(check(&mut last, compare))`, so where that `all` is an
  iterator's own, `$isSortedBy` is given its call, which it gives `check`,
  std's closure, holding the comparison, whose drop is that closure's:
  `$isSortedBy($iterator(iter, countedIterator_next, ..), f, undefined,
  undefined, (check) => countedIterator_all(iter, check))`, or in generic code `(check) => $provided($referent(it),
  "ownAll", [check], () => $lent(it).every(check))`; of a `&mut` or a
  `Box<dyn Iterator>`, whose impls write no `all`, std's default, the loop
  `$isSortedBy` steps itself (#2738). And `max()`, `min()`, `max_by()`
  and `min_by()` are std's `self.reduce(..)`, so where `reduce` is an
  iterator's own, it's called, given what std's default gives it:
  `max()`'s `Ord::max`, `(n, other) => Math.max(n, other)` of numbers,
  `max_by(compare)`'s `$maxByFold(compare)`, which keeps the later of two
  equal items, drops the one it passes over and carries what drops with
  `compare`; in generic code `$provided(it, "ownReduce", [arg], () =>
  $reduce(Iterator.from(it), arg))`; where no impl writes `reduce`,
  `$max` and `$maxBy` as before (#2742).
  Its own `collect` too, given
  the `FromIterator` its caller's `B` is, `$provided(it, "ownCollect",
  [{ fromIter: .. }], () => $collectVec(Iterator.from(it), 4,
  IVecCollect))`; a `&mut` of it or a `map` of it runs std's, as std's
  impls for those pass none on (#2430). A library's generic function that
  calls one on its `I`, given a consumer's iterator whose impl writes it,
  is compiled by that consumer, whose copy dispatches, as the library's own
  JS, compiled before that impl was in its reach, runs std's (#2414).
- **A `dyn Debug` stored or passed is `{ value, impl }` too,** shown as
  `d.impl.fmt(d.value)`, or `d.impl.fmt(d.value, { alternate: true })` for
  `{:#?}`, so its `fmt` runs each time it's shown, as Rust's does. One
  shown right where it's made, a placeholder's `&x as &dyn Debug`, a
  builder's `.field(..)` or a derived `Debug`'s fields, is the string it
  shows ([0060, amended](../decisions/0060-debug.md#amendment-a-dyn-debug-stored-or-passed-is-a-pair-1335)).
- **Values are the shapes above:** a struct an object literal, a `u64` a
  BigInt, `None` `undefined` or `null`, a `&mut` to a number `{ value }`, a
  closure a function, an `async fn`'s result a `Promise`.
- **A `#[rust_js::nullable]` field's or function's `None` is `null`,**
  where it's written, as a JS caller testing `!== null` expects
  ([0275](../decisions/0275-nullable-writes-null.md),
  [0574](../decisions/0574-what-reacts-scheduler-heap-asks.md),
  [0578](../decisions/0578-a-nullable-result-where-its-written.md)),
  and an `Option` a test it's under says is there is written as it is,
  as is one a test says isn't `undefined`, `!matches!(js::classify(value),
  Kind::Undefined)` or `!js::strict_equals(value, None)`, its `null` a
  `None`; a `matches!`'s test too, or a variable of one; an arm of
  `js::classify(value)` that `undefined` and `null` never take,
  `Kind::Function(_)`; and a thread-local of no interior mutability tested
  `KEY.with(Option::is_some)` where a closure is made, read in it through
  `with`'s parameter, `KEY.with(|k| k.unwrap())`
  ([0620](../decisions/0620-an-option-a-test-says-is-there.md), amended):

```rust
#[cfg_attr(rust_js, rust_js::nullable)]
pub fn first(v: &[u32]) -> Option<u32> {
    v.first().copied()
}

#[cfg_attr(rust_js, rust_js::nullable)]
pub fn callable(value: Option<&'static js::Unknown>) -> Option<&'static js::Unknown> {
    if js::type_of(value) == "function" {
        return value;
    }
    None
}

#[cfg_attr(rust_js, rust_js::nullable)]
pub fn truthy(value: Option<&'static js::Unknown>) -> Option<&'static js::Unknown> {
    if js::truthy(value) {
        return value;
    }
    None
}

#[cfg_attr(rust_js, rust_js::nullable)]
pub fn defined(value: Option<&'static js::Unknown>) -> Option<&'static js::Unknown> {
    if !matches!(js::classify(value), js::Kind::Undefined) {
        return value;
    }
    None
}
```

```js
import { $checkArray, $checkU32, $checks } from "@rust-js/std";

export function first(v) {
  $checks("first(v)", v, (value, where, none) => $checkArray(value, where, none, $checkU32));
  return v[0] ?? null;
}

export function callable(value) {
  if (typeof value === "function") {
    return value;
  }
  return null;
}

export function truthy(value) {
  if (value) {
    return value;
  }
  return null;
}

export function defined(value) {
  if (value !== undefined) {
    return value;
  }
  return null;
}
```

On a field or a function whose type isn't an `Option`, it's a compile
error that says so, `` `#[rust_js::nullable]` of a function is of its
result, which isn't an `Option` ``
([0586](../decisions/0586-a-nullable-field-is-an-option.md)).

- **A function's last slice marked `#[rust_js::rest]` is JS's rest
  parameter,** `function f(code, ...args)`, which a call from Rust gives
  its slice spread, `f(code, ...args)`, or the items of an array written
  out, `f(code, a, b)`; it's the last parameter's and a shared slice's,
  and a compile error that says so anywhere else
  ([0664](../decisions/0664-a-functions-rest-slice-is-jss-rest-parameter.md)).
  As a value Rust calls, it's the arrow that spreads the slice, `(x) =>
  f(...x)`; where JS alone reads it, `js::function::name(&f)`, it's the
  function itself, `f.name` (#540). A closure's last parameter of rest arguments as a value, `&dyn
  js::Rest<T>`, is one too, `(...args) =>`, which each call through a
  type that says so spreads; given as a type parameter's value it's a
  compile error, as that type's call would give one array
  ([0851](../decisions/0851-a-closure-of-rest-arguments-is-jss-rest-parameter.md)).
- **A `pub use` of another module's item re-exports it,** `pub use
  shapes::area` being `export { area } from "./shapes.js";`
  ([0240](../decisions/0240-reexports.md)).
- **A crate's JS is shaped by the compiler that wrote it:** a JS app
  imports a library's JS as its author's `rust-js build` wrote it, with
  its TypeScript declarations
  ([0196](../decisions/0196-typescript-declarations.md),
  [0414](../decisions/0414-a-library-on-npm-as-rescripts-are.md)).

Calling JavaScript:

- **A binding is a Rust function with a `link_name`,**
  `#[cfg_attr(rust_js, rust_js::link_name = "..")]`: a global, a method
  (`this` first), a property, `new X`, an import from a module
  ([0021](../decisions/0021-js-interop.md), [0028](../decisions/0028-js-module-imports.md),
  [0039](../decisions/0039-generic-bindings.md),
  [0373](../decisions/0373-one-binding-form.md)). A JS global or an
  import with no body to write is a `static` in an `unsafe extern "Rust"`
  block, `#[link_name = ".."]`. `js::import!("./app.css")` imports a file
  for its effects ([0110](../decisions/0110-stable-syntax.md)).
- **A global is its own type, as TypeScript declares it**, read as its
  name. Whether the host has it is `js::is_defined(binding)`, `typeof X
  !== "undefined"`; a binding called where the host lacks it throws a
  `ReferenceError`, as JS does
  ([0597](../decisions/0597-whether-the-host-has-a-global-is-is-defined.md)):

```rust
pub fn has_set_immediate() -> bool {
    js::is_defined(js::set_immediate)
}
```

```js
export function hasSetImmediate() {
  return typeof setImmediate !== "undefined";
}
```

- **The `js` crate binds JS's own globals, the `webapi` crate the
  browser's,** generated from its WebIDL; options objects are structs of
  `Option`s ([0102](../decisions/0102-js-and-webapi.md)). What each crate
  rust-js ships binds is [Libraries](libraries/README.md). A library's
  binding is an npm package ([0118](../decisions/0118-bindings-on-npm-only.md)).
- **A closure given to a binding's `FnOnce` callback that only passes its
  call on to a function of the crate's, or of a library rust-js compiled,
  is that function,** `p.then(ping)`,
  `setTimeout(ping)`, not a fresh closure: JS calls the callback once and
  never compares it, so its identity can't be told, the user's decided
  exception to Rust's ([ADR 0262](../decisions/0262-when-rust-and-js-disagree.md),
  amended). An `Fn` or `FnMut` callback, a listener's, which JS may keep
  and compare, keeps its arrow, but for a closure that ignores what it's
  given and calls, with nothing, a function that reads no `this` and
  nothing more, the crate's or one bound: `addEventListener("load",
  ping)` of `move |_| ping()` ([Promises and async](interop/async.md#a-callback-that-passes-its-call-on)).
- **A binding is trusted as declared.** One returning
  `Result<T, &JsError>` makes what JS throws an `Err`; any other lets it
  propagate, as a panic. Declare `Option` where JS may give `null`. A
  value JS gives is trusted to be of its type too: a binding's
  `#[rust_js::nullable]` result, TypeScript's `T | null`, is tested `===
  null`, and its `#[rust_js::none_undefined]` one, `T | undefined`, `===
  undefined`; a collection's index signature, `options[i]`, is an item
  past the end too, JS's `undefined`, whose method throws a `TypeError`
  where Rust's `Index` panics
  ([1011](../decisions/1011-a-bindings-index-signature-is-index.md)). An `Option` is tested
  against `null`, whatever it holds, so a JS caller's `false` where an
  exported function's `Option<&dyn Fn()>` is asked is `Some`, as Rust's
  `None` is JS's `null` and `undefined` alone
  ([0298](../decisions/0298-truthy-options.md), amended).
- **A value of unknown shape is a `js::Unknown`**, which `js::classify`
  tells by `typeof` and `js::get` reads a property of by name, `value[key]`
  ([0225](../decisions/0225-unknown-values.md)). Its test of an array,
  `Array.isArray(x)`, is taken to do nothing, which it does but for a
  revoked `Proxy`, where it throws
  ([0743](../decisions/0743-a-part-of-a-chain-a-test-decides-is-left-out.md)).

- **A library's item its package's entry re-exports is imported by the
  package's name**, of its default entry, the `import` or `default`
  condition of `exports["."]`; a host that resolves another condition,
  `react-server`'s, gets what that one gives
  ([1008](../decisions/1008-what-a-packages-entry-re-exports-is-imported-by-its-name.md),
  amended, the user's decision).

JSON through serde_json writes and reads as serde_json does, a 64-bit
integer to the digit; `rename`, `tag`, `untagged`, `flatten`, `default`,
`skip` and the other common attributes are supported
([0077](../decisions/0077-serde-json.md)–[0083](../decisions/0083-serde-json-value.md)).
What's refused of serde is in [the limitations](limitations.md#serde).
React and JSX are [their own pages](README.md#react).

## Differences from native Rust, in one list

1. Integer overflow wraps, as a release build's does, in every build.
2. `usize` and `isize` are 32 bits, and layouts are wasm32's, as rustc checks
   programs for it ([0090](../decisions/0090-wasm32-front-end.md)). So
   what std decides by a layout is decided as on wasm32: a `collect()` into
   a `Vec` std makes in place where its items are as aligned as the
   `Vec`'s and no smaller, `Vec<D>`s into `D`s, drops what it collected
   before what's left of its source as a closure panics, where on a 64-bit
   machine, whose `Vec` is aligned to 8, it collects otherwise and drops
   them the other way (the user's decision, #1651).
3. `i64` and `u64` are BigInts at the JS boundary.
4. Float library functions, `sin`, `exp`, `powf`, are JS's: the last bit may
   differ. A NaN's sign and payload aren't kept.
5. A `HashMap` iterates in insertion order.
6. A lock locked again by its thread throws, where Rust deadlocks.
8. A future starts when it's made, and runs though no one awaits it.
9. There's one thread: a channel's `recv()` that would wait forever is refused
   as the program runs.
11. A panic is an `Error`, which JS catches, and `catch_unwind` catches what
    JS throws, its payload a `&str` of its message; every payload, a typed
    one's too, downcasts as the `&JsError` thrown.
12. A value with a destructor that JS holds is never dropped, a function
    handed to a binding too, even where JS gives it back to Rust (ADR
    0873) (ADR 0262's exception, the user's decision, #1212).
14. A generic iterator's `size_hint()` is its array's or its range's length
    ([0918](../decisions/0918-a-range-given-knows-how-many-it-has-left.md)), a range's
    `step_by`'s of it, a `rev()`'s of either
    ([0989](../decisions/0989-a-rev-hints-what-its-source-hints.md)), a
    zip's of its sides', as std's `Zip` combines them
    ([0899](../decisions/0899-a-flatten-held-is-stds.md), amended), a
    `take(n)`'s or a `filter(f)`'s generic code makes of either, and a std
    adapter its caller makes, which is made knowing its hint where generic
    code asks it, std's ([0170](../decisions/0170-size-hint.md), amended),
    or `(0, None)`: of what JS gives it, a JS iterator or an array alike.
    An endless `n..`'s is
    Rust's, `(usize::MAX, None)`
    (ADR 0262's exception, the user's decision, #1212).
15. Recursion deeper than about 10,000 calls overflows the JS engine's
    stack, where Rust's 8 MB wouldn't: Rust's abort, exit 134 (#1193),
    or, inside `js::catch_stack_overflow`, a panic, the catcher's `Err`
    where no `catch_unwind` takes it. Where the overflow leaves a frame no room to run its
    drops, those drops may be skipped, or, for a drop that may panic, the
    program aborts; a frame whose calls rust-js knows can't panic skips
    its drops as an overflow passes (ADR 1140).
17. A `VecDeque`'s `as_slices()` gives all its items first and none second,
    where std's split is its ring buffer's.
19. `unwrap()` of a throwing JS call's `Result` throws what JS threw, not
    Rust's ``called `Result::unwrap()` on an `Err` value`` panic
    (ADR 0262's exception, the user's decision, #1212).
21. `Array.isArray(x)` of a revoked `Proxy`, which throws a `TypeError`,
    is taken to do nothing: a test of it that an earlier one decides is
    left out (ADR 0743) (ADR 0262's exception, the user's decision, #1212).
22. A binding's method of a declared JS type, webapi's `Element` say, is
    taken to be its class's: `app.append(stepper(..), ..)` looks
    `append` up before its arguments run, where Rust runs them first, so a
    method that's a getter, or one an argument replaces, is told apart
    from Rust's only there. Of a `js::Unknown`, any value, the arguments
    run first, as Rust runs them (ADR 0750)
    (ADR 0262's exception, the user's decision, #1212).
23. Room asked for items whose size no caller can give, an impl's
    associated type its dictionary doesn't carry (#934), is checked by
    their count alone, as if they had none, where std checks their bytes
    against `isize::MAX` (ADR 0774, amended)
    (ADR 0262's exception, the user's decision, #1212).
26. Room std's own growth asks isn't checked: a `push`, `extend` or
    `insert` past the capacity std's doubling picks, a `collect()` whose
    length is a collection's of smaller items, `ids.iter().map(|x|
    x.to_string())`. Past `isize::MAX` bytes, where std panics `capacity
    overflow`, JS runs on as memory lets it (ADR 0774, amended).
27. A closure given to a binding's `FnOnce` callback that only passes its
    call on to a function of the crate's or of a library rust-js
    compiled, or a closure, is that function,
    `p.then(ping)`, not a fresh closure: only comparing the callback's
    identity tells them apart, which JS doesn't do to a callback it calls
    once (ADR 0262, amended). So is a closure that ignores what it's given
    and calls, with nothing, a function that reads no `this` and nothing
    more, the crate's, one bound, or a local one `function::with_this`
    makes of a closure whose `this` is `_`, wherever it's given, a
    listener's too,
    `addEventListener("load", ping)` of `move |_| ping()`: its `.length`
    and its identity tell them apart, as a JS caller of an exported value
    sees one function where Rust made a closure each time. A forwarding
    closure is the function itself, so adding it twice to one target and
    event makes one listener, where two closures were two (ADR 0262,
    amended, the user's decision, rd196, rd212, accepted 2026-10-31).
    And a dictionary's entry that passes on its first parameters, in
    order, to its impl's method, which declares just those, is the
    method, `fromIter: bagFromIteratorU32_fromIter`, its `.length` the
    method's: what a caller gives past them the method never names
    (ADR 0262, amended, #801).
    Held by a `let`, it's that function where the variable is read,
    `addEventListener("navigatesuccess", handleNavigateComplete)` (rd284).
    And a closure that passes all it's given, in order, to a namespace's
    function through the value it's called on, `move |f, a|
    renderer.batched_updates(f, a)`, is that function, read where the
    closure is made, `renderer.batchedUpdates` (ADR 0605, amended, the
    user's decision, 2026-10-31); so does one to a namespace's method by
    its name, `|r#fn| ReactFiberReconciler.flush_sync_from_reconciler(r#fn)
    .flatten()`, `flushSyncFromReconciler` (ADR 1037, amended, the user's
    decision, 2026-11-01). Not a closure an `Rc` is made of,
    `Rc::new(|| ping())`, in a crate that compares an `Rc<dyn Fn>` it
    doesn't count with `Rc::ptr_eq`, whose pointer is that function's; in
    one that compares none, it's the function too (ADR 0959, amended,
    rd313). Nor one of
    a function Rust could have named there, which the program wrote to be
    a function of its own.
28. A `RegExp`'s `test` and `reg_exp::replace` take text, as TypeScript
    types them, so a port of code that gives them any value converts it
    first, `pattern.test(&js::string(value))`, `pattern.test(String(value))`:
    of a symbol it's the symbol's name, where the regular expression's own
    conversion throws a `TypeError`, and of an object whose `replace` isn't
    String's, String's is called. React's warnValidStyle, given a style
    value, is the one port it's accepted in (ADR 0262, amended, the user's
    decision).
29. Whether a value has a method is asked by its type,
    `js::is_function((selection, Selection::extend))`, `typeof
    selection.extend === "function"`, where React's ReactDOMSelection
    tests its truth, `!selection.extend`: they differ only of a member
    that's truthy and no function (ADR 0942, amended, the user's decision).
30. A thread-local is made as its module loads where its module's load
    can make it first and its initializer neither prints, may panic, reads
    state a function that may run later sets, nor changes state one reads,
    so what a binding's call in it does, a std call's own panic, and what
    it shares with other such initializers alone are done then, where Rust
    does them at its first use, or never, of one never used or `set` first
    (ADR 1006, amended, the user's decisions, #554). A binding's JS is taken
    to call none of the crate's exported functions back, so its call in
    one is done then too, unless the binding says it may,
    `#[rust_js::calls_back]`, whose thread-local is made at its first use
    (ADR 0262's Consequences, the user's decision, #2119). One whose
    initializer calls only std's and bindings' functions is so made too
    (ADR 0037, amended).
31. A library's item its package's default entry re-exports is imported
    by the package's name, so a host that resolves another of its
    conditions, `react-server`, gets that condition's module, where the
    Rust names the default entry's (ADR 1008, amended, the user's
    decision).
32. A closure that captures nothing as a `fn`, which only calls one host
    function with what it's given, its optional parameters `None`, is
    that function, `|callback| { js::set_timeout(callback, None); }` is
    `setTimeout`. A JS caller of an exported value tells them apart in
    two ways, both accepted: it sees what the function gives, setTimeout's
    id, where the closure gave `undefined`; and it may give it more, a
    delay, which the closure would drop and setTimeout reads (ADR 0605,
    amended, the user's decision).
33. Where a `RefCell`'s borrow can't be held across a JS call (ADR 0863),
    the program gives the call a copy, `types.borrow().clone()`,
    `transitionTypes?.slice()`, where upstream gives the shared array:
    React's startViewTransition, which may run `update` at once, and the
    commit it runs may borrow the types. Only the array's identity
    differs, the same strings in a new array, which only a replacement of
    the function that keeps the array and compares it, or watches it
    change, sees (ADR 0262, amended, the user's decision, rd246).
34. A trailing `None` given a function value, a `dyn Fn`'s, a pointer's
    or a closure's `Option` parameter, is no argument, `cb()` of
    `cb(None)`, as a binding's is. Only a JS function that counts its
    arguments, `arguments.length` or a rest parameter, sees one fewer:
    `Math.max` given from JS and called `f(1.0, None)` gives `1`, not
    `NaN` (ADR 0443, amended, the user's decision, rd271).
35. A function a field holds, called with arguments that need
    statements, is called through its object, `const d = internals.d;
    ..; d.L(href, ..)`, so its `this` is `d` as the plain call's is; its
    field is read after those statements, where Rust reads it first. Only
    a getter that answers the field, of a struct JS made, sees the
    difference; a field Rust could change between, of a `&mut`'s struct
    or a cell, is read first (ADR 1034, the user's decision, rd285).
36. `js::is_function` of a path asks each part before the last whether
    it's there, `typeof performance !== "undefined" && typeof
    performance.getEntriesByType === "function"`, so a host without
    `performance` gives `false`, as Rust is told; upstream's bare `typeof
    performance.getEntriesByType === "function"`, React DOM's
    estimateBandwidth's, throws a `ReferenceError` there (ADR 0942,
    amended; ADR 0262, the user's decision, 2026-10-31).
38. A binding marked `#[rust_js::runs_nothing]` is taken at its word,
    though it runs what it's given: React DOM's Fizz config's
    `writeChunk(destination, chunk)`, which calls the destination's
    `write`, is so marked, and a borrow of the array it flushes isn't
    counted. A destination whose `write` pushes to that array at once
    passes, as upstream's does, where Rust panics `already borrowed`
    (ADR 0262, the user's decision, 2026-11-01). A method so marked,
    `tag.maximize()`, is taken at its word only of a receiver a builtin
    made: of one a JS caller handed over, whose subclass may override it,
    the call counts as code that may call back (#2111). Of an object a
    builtin made that the program hands to JS, an own property JS adds,
    `tag.maximize = ..`, is patching the builtin, which rust-js takes no
    builtin to be: its call is taken at the builtin's word (the lead's
    decision, 2026-11-18, for the user's review).
39. A guard that's only a call's receiver, `target.borrow_mut().push(
    show(value));`, is taken after the call's arguments run, as JS's
    `target.push(show(value))` runs them, where Rust takes it first. Only
    an argument that runs a binding's or a library's code, which calls
    back and borrows the receiver's cell, sees the difference (a type
    parameter's, a `dyn`'s or a fn pointer's call may be the crate's own
    closure, and is checked as Rust's, #1669): it passes, as
    upstream's does, where Rust panics `already borrowed` (ADR 0863,
    amended, the user's decision, rd360).
40. A closure given as a property descriptor's `get`, `PropertyDescriptor
    { get: Some(&|| text._text.get()..), .. }`, is an arrow, `get: () =>
    this._text?.[key]`, whose `this` is the instance it was made in, where
    react-art's Text writes `get: function () { return this._text ?
    this._text[key] : undefined; }`, whose `this` is what the property is
    read through. Only a read through an object that inherits from the
    instance, `Object.create(text).width`, tells them apart, which no
    React caller makes (ADR 0262, the user's decision, 2026-11-01, rd331f).
41. A ref callback whose body sets a field, `ref={move |r|
    self._tag_ref.set(r)}`, is a block, `ref={(r) => { this._tagRef = r;
    }}`, which returns `undefined`, as `Cell::set` gives `()`, where
    react-art's `ref={ref => (this._tagRef = ref)}` returns the element. React
    reads what a ref callback returns only when it's a function, the
    cleanup React 19 calls; an element or `null` isn't one, so React does
    the same either way (ADR 0262, the user's decision, 2026-11-01).
42. An object's field that's `None` is no key, `{ type, props }`, where
    React's Flight client writes `{ type, props, _owner: undefined }`: a
    read of it gives `undefined` either way; only `"_owner" in o`,
    `Object.keys(o)` or `hasOwnProperty` tells them apart, which React's
    readers don't use (ADR 0262, the user's decision, 2026-11-01, rd391;
    [ADR 0280](../decisions/0280-undefined-fields-left-out.md)).
43. A closure a function returns is an anonymous function, `return
    function (event) { .. }`, where React's react-art writes `return
    function handleEvent(event) { .. }`: calling it does the same; only its
    `name`, `''` for `'handleEvent'`, tells them apart, in a stack trace
    or DevTools' listener list (ADR 0262, the user's decision, 2026-11-02,
    rd335).
44. A guard read only for a binding's argument, `prepare(response.nonce
    .borrow().as_deref())` or `js::set(target, "nonce", response.nonce
    .borrow().clone())`, is held while what it guards is read, as JS's
    `prepare(response.nonce)` reads it, where Rust holds it until the
    statement ends, while the binding runs. Only a binding that calls
    back at once and borrows that cell mutably sees the difference: it
    passes, where Rust panics `already borrowed` (ADR 0863, amended, the
    user's decision, 2026-11-02, rd427).
45. A function that only passes its parameters on to a function at one
    instantiation is that function, re-exported, `export { decode as
    decodeAction } from ..`: calling it does the same; only its identity,
    the function's, `===` it, and its `name` and `length`, the
    function's, tell them apart (ADR 0262, the user's decision,
    2026-11-02, rd575; [ADR 1064](../decisions/1064-a-function-that-only-passes-its-parameters-on-is-its-re-export.md)).
46. An `unwrap()` of a binding getter's function, read only as the callee
    of its call or the `this` of a binding's method, is the getter's read,
    `console.createTask(name)` and `console.createTask.bind(console, ..)`:
    of a host without it, JS's call throws a `TypeError`, `console.createTask
    is not a function`, where Rust's `unwrap()` panics ``called
    `Option::unwrap()` on a `None` value``. Both throw there; only what
    catches it, JS or a `catch_unwind`, sees which (ADR 0262, the user's
    decision, 2026-11-02, rd519; [ADR 1066](../decisions/1066-a-getters-function-unwrapped-where-its-called-is-the-read.md)).
47. A generic function's instance may be two functions. `shown::<T>`,
    taken as a value in generic code, is made each time the function
    that takes it runs, so `pick::<u8>() == pick::<u8>()` is `false`. And
    `shown::<u8>` taken in two modules is two functions. Calling them
    does the same; only a comparison of the pointers, `==` or
    `ptr::fn_addr_eq`, tells them apart. Rust doesn't promise one answer
    either, as rustc's `unpredictable_function_pointer_comparisons` lint
    and `fn_addr_eq`'s docs say. Within one module, an instance of known
    types, `shown::<u8>`, is one function (ADR 0262, the user's decision,
    2026-11-08, #987; [ADR 0395](../decisions/0395-function-pointers-compare-by-identity.md),
    amended).
48. Two boxes of a value of no size made a `dyn Fn`, a function item's
    or a closure's that captures nothing, are apart: `ptr::addr_eq(&*a,
    &*b)` of `Box::new(double)` twice, of `make()` twice where `make`
    returns `Box::new(|x| x + 1)`, or of a generic `Box::new(f)` given
    one, is `false`, where native Rust's, which allocates nothing for
    them, is `true`. Rust promises no address of a value of no size;
    calling them does the same (ADR 0262, the user's decision,
    2026-11-09, #1053; [ADR 0959](../decisions/0959-ptr-eq-of-a-closure-made-with-its-rc.md),
    amended).

49. A JS `Proxy` of an object Rust made, Vue's `reactive(state)` or an
    Immer draft given back to Rust, isn't that object: `===`,
    `Rc::ptr_eq` and `ptr::eq` of the two are `false`, and an address
    asked of one, `&raw const o.f as usize`, is of an allocation apart
    from the other's, as where an object is stored is recorded by its
    identity. Give Rust the object it made, `toRaw(state)`, where it
    compares or asks addresses ([ADR 1022](../decisions/1022-a-field-of-a-struct-js-made-is-read-as-rust-reads-it.md),
    amended, the user's decision, #1198).

50. A library's `pub use` of std's items, a glob's, `pub use
    core::mem::*;`, or one by name, `pub use core::mem::forget;`,
    exports nothing from its module's JS, as a type's or a trait's
    doesn't: no JS module of rust-js's has `forget`. A Rust consumer
    naming it through the re-export calls std's own; a JS caller of the
    module doesn't find it there (ADR 0262, the user's decision,
    2026-11-11, #1315; [ADR 0240](../decisions/0240-reexports.md),
    amended).

51. A `File` is closed once it's collected, not where Rust drops it, and
    so is a `ReadDir`'s directory: rustc checks a program for a target
    whose `File` drops nothing, so its MIR has no drop of one. Only a
    program that holds more files at once than the OS allows, counting
    those Rust has dropped and JS hasn't collected, sees it, or one that
    prints a `File`'s descriptor, `{:?}`'s `fd`, which isn't the one Rust's
    next file would reuse; exact close is #1391 (ADR 0262, the user's
    decision, 2026-11-11, #1156; [ADR 0425](../decisions/0425-a-crates-own-future-and-reader-are-allowed-never-lowered.md),
    amended).

52. An error of the OS's whose code std's table maps is std's kind and
    the platform's message for it, word for word; one whose code the
    runtime's table hasn't is `Uncategorized`, with Node's words for it,
    `bad file descriptor`, where std's are the C library's (ADR 0262, the
    user's decision, 2026-11-11, #1156).

53. A library's `dyn Error`, and the `io::Error` that holds one, drops
    what the library and its dependencies make one of, as its `dyn Any`
    does ([ADR 0691](../decisions/0691-a-dyn-any-drops-where-the-crate-makes-one-that-does.md)):
    one a consumer makes of its own value with a destructor, and gives the
    library to drop, isn't dropped there, a leak, as safe Rust's
    `mem::forget` may be (ADR 0262, the user's decision, 2026-11-11,
    #1403; [ADR 0462](../decisions/0462-io-error-values.md), amended).

54. `{:?}` of a `File` shows its path as the path it was opened by
    resolves where it's printed, and none where nothing's there now: a file
    renamed or removed since it was opened shows no `path`, where macOS's
    shows a renamed one's new path and a removed one's last, and Linux's
    the new path or the old one with ` (deleted)`. Its `fd` is Node's
    descriptor, as Rust's own differs by environment (ADR 0262, the user's
    decision, 2026-11-11, #1397; [ADR 0425](../decisions/0425-a-crates-own-future-and-reader-are-allowed-never-lowered.md),
    amended).

55. How often a hash map or set calls its key's own `hash` and `eq` is
    rust-js's, not hashbrown's: each search hashes its key once and
    compares only keys whose bytes are alike, and a clone hashes its keys
    again, where hashbrown hashes every key again as its table grows,
    compares keys whose hashes partly meet, and copies a table unhashed.
    Which keys a map holds and gives back is std's; only a `hash` or `eq`
    that prints, counts or panics sees it, and then only in a table that
    grows or is cloned: one made `with_capacity` for what it holds calls
    each as std's does (ADR 0262, the user's decision, 2026-11-07, #913;
    [ADR 1120](../decisions/1120-a-hash-key-found-by-its-own-hash-and-eq.md)).
56. A `TypeId`'s hash values aren't native's: it hashes its type's name,
    where std hashes an id the compiler picks. std leaves those values
    unspecified, changing between compilers, so no program can rely on
    them; equal `TypeId`s still hash equal (ADR 0262's "none" row, #1447;
    [ADR 0463](../decisions/0463-hashing-is-stds.md)).
57. A `Display` or `Debug` that panics part-way through a `println!`'s
    line loses what that line had written, `x half` of `println!("x {}
    y", halfway)`, in a program that catches no panic: Rust's stdout keeps
    it in its line buffer and writes it as the program ends. A line the
    writer printed and ended before its panic is written, as Rust's is at
    its newline (#1761). In a program
    with a `catch_unwind`, which may print after it, it's kept and written
    as Rust writes it (ADR 0262, the user's decision, 2026-11-12, #1496;
    [ADR 1130](../decisions/1130-a-line-is-formatted-through-stdouts-line-writer.md)).
58. A value a thread-local of the main thread holds is never dropped as
    the program ends, as on wasm32, where natively on Linux's glibc and on
    macOS its `drop` runs then. std's `LocalKey` makes only a best effort
    to run thread-locals' destructors and leaves whether the main thread's
    run to the platform, so no program can rely on them (ADR 0262's first
    row, #1453).
59. A component's own props are read as plain data, as React builds
    them, a fresh object of the props' values: `p.title.map(|t| ..)` in
    JSX is `{p.title != null && <title>{p.title}</title>}`, as upstream
    writes it, reading `p.title` twice where Rust reads it once. What the
    props hold, `p.style`'s fields, is read once. Only JS that calls the
    component itself, not through React, giving a getter for a prop sees
    it (ADR 0262, the user's decision, 2026-11-15, #1908; [ADR 1022](../decisions/1022-a-field-of-a-struct-js-made-is-read-as-rust-reads-it.md),
    amended).
60. A struct only the crate constructs, which JS never builds, is read as
    plain data even where an exported function takes it, `&Fiber` or
    `Rc<Fiber>`: `node.sibling.borrow().clone().unwrap()` after its test is
    `const sibling = node.sibling;`, reading `node.sibling` twice where Rust
    reads it once. JS must hand such a value back as the crate gave it, never
    an object of its own nor one with a getter added; one JS can build, a
    `js::cast`'s, a binding's result or a WebIDL dictionary, is read anew
    (ADR 0262, the user's decision, 2026-11-15, #1950; [ADR 1022](../decisions/1022-a-field-of-a-struct-js-made-is-read-as-rust-reads-it.md),
    amended). So a property read of one runs none of the program's code,
    though a cell is borrowed across it ([ADR 1173](../decisions/1173-a-property-read-runs-nothing-only-of-what-a-builtin-made.md), #2109).
61. A parameter marked `none_undefined` whose body first gives it a
    literal default, `let width = width.unwrap_or(4.0);`, is the JS
    parameter `width = 4`, which JS applies to `undefined` alone: `null`,
    which its declared `number | undefined` doesn't take, is the value,
    `padded(3, null)` `0`, where another reading of such a parameter, its
    `is_none()`, takes `null` for `None`. A value outside a parameter's
    declared type has no guaranteed meaning (ADR 0262, the user's
    decision, 2026-11-18, #2081; [ADR 1161](../decisions/1161-a-present-slot-and-a-results-undefined.md),
    amended).
62. A panic raised in std's own code names std's file under
    `/rustc/<commit>/library/..`, as the shipped std names it, on every
    machine; native Rust names one in a body the caller's crate compiles,
    a generic or an inlined one's, by the toolchain's local copy of std's
    source where `rust-src` is installed,
    `~/.rustup/toolchains/../lib/rustlib/src/rust/library/..`. The line and
    column are the same (ADR 0262, the user's decision, 2026-11-22, #2292;
    [ADR 1184](../decisions/1184-a-binary-crate-runs-its-main-as-stds-runtime-does.md)).
    A site in a crate std vendors, hashbrown's, is named as the shipped
    std names it, `/cargo/registry/<hash>/hashbrown-0.17.1/..`, exactly as
    native Rust does (#2325).
63. A panic raised in a crates.io crate whose JS rust-js writes in its
    place, serde_json's `value[key] = ..` of what can't hold it and
    hashbrown's own map's `get_disjoint_mut` of two keys of one entry,
    names the crate's file of the version Cargo built under
    `/cargo/registry/src/<index>/<crate>-<version>/..`, on every machine;
    native Rust names it under the machine's own `$CARGO_HOME`,
    `~/.cargo/registry/src/..`. The line and column are the same, found in
    that version's source as Cargo's check of it through rust-js is made
    (ADR 0262, the user's decision, 2026-11-22, #2325;
    [ADR 0083](../decisions/0083-serde-json-value.md)). A panic a fetched
    crate's own body raises, compiled by rust-js, is named so too, and a
    git dependency's under `/cargo/git/checkouts/..`, so no app's JS
    carries the builder's home (#2435). One raised in rust-js's own
    `wasm-bindgen` or `js-sys`, which an app's dependencies use in place of
    crates.io's, names its file under `/rust-js/<version>/tooling/compat/..`,
    rust-js's version, where native Rust names where the machine keeps
    rust-js (#2438).
64. A binary's abort, where a panic can't unwind (a drop's panic while
    another unwinds, or a panic out of an `extern "C"` function), writes
    std's text of it, the panic's hook at `core::panicking`'s line and
    `thread caused non-unwinding panic. aborting.`, and exits 134, but no
    `stack backtrace:`: native std forces one of the binary's own frame
    addresses there, which JS has none of (ADR 0262, Tu's decision,
    2026-11-24, #2447;
    [ADR 1198](../decisions/1198-the-corpuss-main-build-is-the-binary.md)).
65. A `BTreeMap`'s or a `BTreeSet`'s clone of a `RefCell` mutably borrowed
    names std's line of a leaf's entries, `map.rs:258`, wherever the entry
    is: native std's names its internal nodes' line, `map.rs:278`, of an
    entry in one, of a map past eleven entries, which depends on how it was
    built and changed and rust-js's map, a sorted array, doesn't keep. The
    panic, its message and payload are Rust's; only the hook's line of such
    an entry differs (ADR 0262, Tu's decision, 2026-11-24, #2509).
66. A check of what JS gives Rust reads each field of an object by its
    descriptor, never running a getter: a field an accessor gives, a
    class's `get` or one `Object.defineProperty` makes, isn't checked, and
    the body reads it once, as Rust reads it. Only its data properties are
    checked, its own or its prototypes', so a `Proxy` is checked by what
    its target holds, which a `get` trap that answers otherwise passes
    (ADR 0262, the user's decision of #1908, the lead's of 2026-11-24,
    #2403; [ADR 1194](../decisions/1194-a-value-that-holds-others-is-checked-whole.md),
    amended; [ADR 1022](../decisions/1022-a-field-of-a-struct-js-made-is-read-as-rust-reads-it.md),
    amended).

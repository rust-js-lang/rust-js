# 1135. A `write!` into a writer is written a piece at a time

Status: Accepted (2026-11-13, #1652, campaign #1681), landed
(2026-11-14): the one way. Tu's decision (option A, std's exact split);
the lead approved the design. It supersedes [0166](0166-user-fmt-write.md)
and the "one `write_fmt` of its text" rule of
[0180](0180-generic-writers.md).

Case ([0262](0262-when-rust-and-js-disagree.md)): results change. std's
`write_fmt` calls a writer's `write_str` once per piece, and a writer that
counts its calls, or fails at one, behaves differently if it gets the text
whole. So Rust's split is kept, however the JS reads, and a value whose
split isn't followed yet is refused.

## Context

ADR 0166 gave a writer of the crate's own a `write!`'s text whole, one
`write_str`, and ADR 0180 did the same for a `W: fmt::Write`'s dictionary,
`writeFmt(w, text)`. std writes it a piece at a time (`fmt::write`): each
literal piece of the template is one `write_str`; each value's `fmt` writes
its own pieces through the `Formatter`. An integer's sign is a `write_char`,
then its digits are one `write_str`. Each fill char is a `write_char`. A
float is written by its parts, `"1"`, `"."`, `"5"`. A `str`'s `Debug` is
written by its escapes. The builders write each separator. #1652's writer
counted three calls natively and one in JS, and its second `write!` kept
`"ab-cd[a"` natively and `"ab-cd"` in JS.

## Decision

**A `write!`, `writeln!` or `fmt::write` into a writer of the crate's own,
a `W: fmt::Write`'s or a `dyn fmt::Write`'s writes through one sink,
`$writerSink(w, writeStr, writeChar)`, each piece as std makes it:**

```js
const f = $writerSink(c, countedWrite_writeStr, countedWrite_writeStr);
f.write(value);
f.write("-");
$writeInteger(f, n);
```

- **`display::sink_writes` is the one owner of std's split** of each value:
  `SinkWrite::Str` (one `write_str`), `SinkWrite::Char` (one `write_char`),
  or a runtime function that writes into the sink. These are std's
  `pad_integral` (`$writeIntegral`, `$writeInteger`) and `pad`
  (`$writePadded`), with each option: sign, `#` prefix (even `""`), zeros,
  fill by alignment, precision in `char`s.
- **`write_char` is the writer's own where it has one, else std's**, a
  `write_str` of the `char`. A generic writer's dictionary has the one it
  should use.
- **Each call throws the writer's `Err`**, as `?` passes it on, so nothing
  after it is written. A `write_fmt` whose `Result` is a value gets it from
  `$writeTry`.
- **A literal-only `Arguments` is one `write_str`**, as std's
  `as_statically_known_str` writes it, and so is an argument rustc folds
  into the template, `b{}` of `1`.
- **A writer of the crate's own shown into a writer writes into it too**,
  one model with `analysis::prints`' `through_sink` (step 2): it writes
  through a sink, and the `write!` calls it with that writer's sink armed,
  `prints`' `framed` set. A writer is framed when a `write!` into a writer
  shows its type: the types are taken from the `format_args!` that write
  is given, not from the rest of its body. So are the writers a framed
  writer shows, makes a `&dyn Debug` of, or gives its `Formatter` to. Only
  a framed writer writes std's pieces; one that writes through a sink only
  for printing makes its text as before. For example:
  `$writingInto(f, pointDisplay_fmt, p, options)`. Its own `write!` is
  written by `sink_writes`; `write_str` is one call and `write_char` the
  writer's `write_char`; `pad`, `pad_integral` and a `fmt` it gives its
  `Formatter`, a std value's, write by its `Formatter`'s options as they
  are when it runs (`sink_writes_given`); a writer of the crate's own it
  shows, or gives its `Formatter` to, `helper(f, n)`, is armed the same
  way. A write whose `Result` it keeps is in `$writeTry`, as the sink's
  calls may throw the writer's `Err`, and one that returns its own `Err`
  ends the `write!` with it.
- **The armed sink belongs to the writer `$writingInto` calls, and to no
  other.** Its arguments are evaluated before it's armed, as JS evaluates
  a call's arguments before the call, and the writer's first statement is
  its `$sink()` (`writer_text_made`, pushed before anything else of its
  body), which claims and disarms it. So a `format!`, `to_string()` or
  `write!` into a `String` the writer makes, whatever claims a sink after,
  is a string of its own, written where the writer writes it, as Rust's
  is. A writer that never claimed it is rust-js's error, thrown, never its
  text written whole. `writes_into_a_writer` arms only a writer of the
  crate's own that writes through a sink; another crate's, made whole in
  its library, is refused.
- **What isn't followed is refused, naming #1652**: an `Arguments` made
  elsewhere, one a function returned or a field held, written into a
  writer. A library's type or `dyn` whose contract doesn't say its
  dictionary carries `fmtInto` is refused naming #1688 (step 5).

## Landing

Each step lands on main with its runtime helpers and their tests: the
runtime's unit tests, `test/writer-sink.test.ts` against native Rust in
both builds, and the formatting grid's `Log` column (test/format-grid.ts),
which writes into a writer that records each call. Each runs where
`RUST_JS_WRITES_PIECEWISE=1` is set. That switch is transitional, not an
option. Only tests set it, and nothing reads it by default, so each step
leaves the corpus byte-identical. The final commit, which routes `write!`
through the sink, deletes it and every read of it, so rust-js never has
two modes. The last step removes the switch and makes this the one
way, once `crate-corpus --check` shows no crate doing worse. Then ADR
0166's and 0180's whole-text rules, and the semantics page's difference,
go.

1. Integers, strings, `char`s and `bool`s with every option (landed with
   this ADR).
2. A crate's own `Display` and `Debug` framed on the caller's sink, one
   model with `analysis::prints`' `through_sink` (landed: the framed cases
   of `test/writer-sink.rs`, the grid's own `Display` in its `Log` column).
3. Floats by `flt2dec`'s parts (landed): `$writeFloat` makes core's
   parts, `digits_to_dec_str`'s and `digits_to_exp_str`'s, of the shortest
   digits (`$f64Digits`, `$f32Digits`) or the exact ones, at most
   `estimate_max_buf_len` of them of the value's decoded exponent, the rest
   zeros, rounded half to even; and writes them as
   `pad_formatted_parts` does: the sign a `write_str`, an empty one where
   `{:0}` writes it before the zeros, each part one, a run of zeros 64 at a
   time, each fill char a `write_char`. Its proof: the floats of
   `test/writer-sink.rs`, `f32`s too, and the grid's floats in its `Log`
   column, against native Rust in both builds, and the runtime's unit test
   of each form.
4. `Debug` escapes of `str` and `char`, and std's builders, pretty ones by
   std's `PadAdapter` (landed). A string's `Debug` writes its quote by
   `write_char`, each run of `char`s shown as they are by one `write_str`,
   each escape by one, and the rest by one, even `""`; a `char`'s writes
   its quotes and itself by `write_char`, or its escape. Neither pads.
   The builders keep one model, the runtime's `debug_builders.js` of #1533:
   each step is std's `field` of a text, which the printing writers of
   #1533 and #1561 give it, or its `field_with`, `fieldWith(name, value,
   write)`, of a writing function that writes the value into the step's
   sink. For `{:#?}` that sink is `$padAdapter`, which does exactly what
   std's `PadAdapter` does: each line is one write, the four spaces before
   a line's start are another, and an empty write writes nothing. A
   `finish_non_exhaustive`'s `..` goes through it too. A std composite's
   `Debug` is written by those builders (`display::debug_sink_writes`):
   a sequence's list, an `Option`'s or a `Result`'s derived tuple, a
   tuple's `debug_tuple("")`, with a `Box` or a reference showing what it
   holds. The `Formatter`'s options are given to each part. A derived
   `Debug` (`debug_struct_field2_finish` and the rest) and a builder in a
   framed writer are written so too. A type a framed writer makes a
   `&dyn Debug` of is framed, and a generic type's writer frames what the
   types it's shown as give, not every writer. Proof: the `Debug` cases of
   `test/writer-sink.rs` against native Rust in both builds, the runtime's
   unit tests of the adapter and the steps, and the grid's `Log` column,
   now 1,368 cases, every value but a map's, a set's and a generic field's.
5. A generic or `dyn` value's `fmt` through its dictionary into the sink
   (landed). Each formatting dictionary, `Display`'s, `Debug`'s, a
   radix's, `LowerExp`'s and `UpperExp`'s, may carry one more entry,
   `fmtInto(f, x, options)`, which writes `x` into the sink `f` a piece at
   a time, as std's `fmt` of it does: of an impl of the crate's own,
   `$writingInto(f, pointDisplay_fmt, x, options)`, a generic impl's
   writer given its dictionaries after, `$writingInto(f, duoDisplay_fmt,
   x, options, TDisplay)`; of a std value's, its writes as `sink_writes`
   says, `fmtInto: $writePadded` where that's one helper of the value and
   its options; of std's errors made `dyn Error`s, the runtime's
   (`$stringError`, `$parseErrorDyn`, `$ioErrorDyn`'s `$writeIoError`,
   `$jsonErrorDyn`'s `$writeJsonError`). A `T` is written by its caller's
   dictionary, `TDisplay.fmtInto(f, t, options)`, and a pair `dyn`'s
   `Display` by its pair's, `d.impl.fmtInto(f, d.value, options)`.
   `analysis::written_params`, in `shown_params`' shape (#1331), says
   which dictionaries carry it: each function's type parameters it writes
   so, by its own `write!` into a writer, as a framed writer, or by what it
   gives them to, to a fixed point; the types that reach one; and, where a
   `dyn` is written so, crate-wide to start, every impl of the crate's own
   and every value it makes a `dyn` of. A dictionary nothing writes so
   carries none, so no other JS changes. A library's contract says it, as
   two `summary` facts and one `closed-world` one (ABI 35, ADR 1129): a
   parameter's `written_into`, of which a consumer's call gives the
   dictionaries with `fmtInto`, and which frames the writers of the
   consumer's types it gives; `Library.written_into`, its types whose
   dictionaries carry it; `dyn_written_into`, whether it writes a `dyn`
   it's given so, which makes the consumer's `dyn`s carry it; and
   `makes_fmt_dyns`. A library's type its contract doesn't list, written
   through generic code, and a `dyn` written so where a library makes
   ones that may not carry it, are refused, naming #1688; a library
   compiled before ABI 35 is refused by its version. A `dyn`'s `Debug`
   isn't followed yet, as std's errors' `Debug`s aren't, and stays
   refused (#1652). Proof: test/writer-sink-generic.rs against native Rust
   in both builds and its metamorphic rewrites (50, each the same), the
   formatting grid's `Pair<u8>` now in its `Log` column, three crate pairs
   (a library's generic writer given a consumer's type, a library's type
   written through a consumer's generic code, and one refused), the
   runtime's unit tests of the errors' writes, and 26 mutations.
6. An `Arguments` passed on (landed). An `Arguments` stays the function
   of its text. Only where it flows to a parameter that is written into a
   writer is it the function that writes into the sink it claims:

   ```js
   () => {
     const f = $sink();
     f.write("a");
     $writeInteger(f, n);
     return f.done();
   }
   ```

   A write of it arms that sink with its writer's, `$writingInto(f,
   args)`, so each piece is a call of the writer's. Called plainly, by
   `to_string()`, `format!` or `{}`, it gives its text, as `$sink()`
   with nothing armed is a string of its own.

   `analysis::written_params::written_arguments` says which parameters
   are written so, by their MIR, as the lowering reads them, to a fixed
   point through calls. A parameter is written so where it's given:
   - to `write_fmt` into a writer std writes a piece at a time;
   - to `fmt::write`;
   - to a `Formatter`'s `write_fmt`;
   - or to another function's parameter written so.

   A trait's method of the crate's is marked where any of its impls is,
   for calls through a `dyn`. A library's contract says it,
   `Calling.written_arguments` (summary, library ABI 36). A consumer
   compiles a library's impl methods itself, so it finds those by the
   same analysis.

   A `format_args!` given such a parameter shows its types into a writer,
   so their writers are framed. A function given an `Arguments` made
   elsewhere, one a function returned or a field held, is refused, naming
   #1652.

   Rust's `write!` calls `W::write_fmt`, so a write through a dictionary,
   a `W: fmt::Write`'s or a `dyn`'s, is `W.writeFmt(w, args)`, given that
   function. Each dictionary's `writeFmt` takes it:
   - std's, of a writer without its own `write_fmt`, is
     `$writerWriteFmt(writeStr, writeChar)`, which writes it into
     `$writerSink`;
   - a writer's own `write_fmt` is called with it as it is;
   - `$mutWriter` and a `dyn` pass it on;
   - `$stringWriter` appends its text, keeping what was written before a
     value that fails (#1696);
   - a `Formatter` given as a `W`, a framed writer's sink, has it written
     into that sink, and its `write_char` is the sink's.

   Before this, under the switch, generic code wrote each piece into
   `W.writeStr`, past a writer's own `write_fmt`, which Rust calls.

   A concrete writer of the crate's own without its own `write_fmt` keeps
   the inline form. `fmt::write` is std's own `write_fmt`, through the
   writer's `write_str`, never its own `write_fmt` (#1697, ADR 0446,
   amended).

   Proof, each against native Rust in both builds:
   - test/writer-sink-arguments.rs: parameters, a relay, `dyn` and own
     trait methods, `fmt::write`, a `Formatter`'s `write_fmt`, failures,
     and the same `Arguments` written and printed;
   - test/writer-sink-own-write-fmt.rs: generic code given a writer with
     its own `write_fmt`, `&mut W`, an `Either`, a `Formatter` as `W`;
   - a crate pair: a library's functions and writers;
   - the formatting grid: each pieced case's `args` is also given to
     `logged`, which prints it, the sink form called plainly, and writes
     it into a `Log`, 1,370 cases, both the same as native Rust's.

   Also the metamorphic rewrites of each case, and 26 mutations.
7. The rest (landed):
   - A map's and a set's `Debug`, by `debug_map`'s and `debug_set`'s
     `entries`, each in the order its `Debug` shows them: `$writeDebugMap`
     and `$writeDebugSet` of the runtime's one builder model.
   - A derived `Debug` of more than five fields,
     `debug_struct_fields_finish` and `debug_tuple_fields_finish`, written
     as one of fewer is.
   - An integer's `{:e}` and `{:E}`, as core's `exp_u64` writes it,
     `$writeIntExp`: its coefficient's trailing zeros dropped, or rounded
     half to even to the precision asked. With no zeros to add, it is
     `pad_integral` of its text; else `pad_formatted_parts` of the
     coefficient, the zeros and the exponent (`$writeFormattedParts`,
     a float's too).
   - A writer reached through a value given its `Formatter`, a closure, a
     `fn` pointer or a `dyn Fn`, is framed as the writer that calls it is.
     It is called with that writer's sink armed, `$writingInto(f, w, n)`:
     - a closure the writer calls, by its type;
     - and, where it calls one only a value says, every closure of the
       crate's given a `Formatter` and every writer function named as a
       `fn` pointer.

     A closure lowered where its maker is, a boxed one's, is the writer
     its own body is, `writer_owner`.
   - A `Formatter` a struct holds, `held.0`, which a writer that writes
     through a sink holds its sink as. A `write!` into it is written into
     that sink a piece at a time, as one into the writer's own is
     (`written_into_a_formatter`, one rule for both). A `write_char` is
     the sink's, and an `Arguments` parameter is `$writingInto(held,
     args)`.
   - A `dyn Debug`'s `Debug`, by its pair's dictionary, its type's `Debug`,
     `d.impl.fmtInto(f, d.value, options)`, a builder's step's too. A
     library that makes one says so, `makes_fmt_dyns`, and a consumer
     writing it is refused naming #1688.

   Proof, against native Rust in both builds:
   - test/writer-sink-rest.rs;
   - test/writer-sink-callables.rs, a case of its own, as a `dyn` written
     frames every writer;
   - the `dyn Debug` rows of test/writer-sink-generic.rs and the closure of
     test/writer-sink-own-write-fmt.rs;
   - the formatting grid, whose `Log` column now pieces every value but
     `Asked`'s, a map's, a set's and an integer's `{:e}` among them;
   - a library pair refused;
   - 15 mutations.
8. What the switch-over's first full runs found (landed, under the
   switch). The corpus and the crate corpus with the switch on refused or
   crashed where they compile today:
   - **A library publishes its formatted types** (the lead's decision,
     option A). A consumer may write any type reachable from outside a
     library into a writer of its own, `write!(log, "{:?}",
     dep::Hexy(255))`, so:
     - the library frames each formatting impl of such a type of no type
       or constant parameters (`Prints::published`), one sink body that
       serves both a plain call, which gives its text, and its
       dictionary's `fmtInto`;
     - its contract lists the type (`written_into`);
     - a consumer writes it by that dictionary, `Dep.hexyDebug.fmtInto(f,
       h, options)` (`Foreign::lists_fmt_into`);
     - private types keep their form. A generic one isn't published yet
       (#1712).

     Measured with the switch on: the React port's regeneration
     unchanged; the readability gate unmoved; the 7 crates' verdicts as
     before.
   - A framed writer writes every formatting trait of the crate's own
     type, `{:x}` of its own `LowerHex` too. A `{:x}`, `{:e}` or the like
     of a std number given the `Formatter`, `LowerHex::fmt(&self.0, f)`, is
     written by the `Formatter`'s options as it runs, an integer's `{:e}`
     too.
   - A `Cell`'s and a `RefCell`'s `Debug` is `debug_struct`'s one field,
     and `<borrowed>` of a `RefCell` mutably borrowed (`$writeBorrowed`).
   - Two ICEs are gone. Framing asked `fn_sig` of a constant's body, and
     now asks only function bodies. The analyses classified a body's calls
     in the crate's empty typing environment, and arrayvec's
     `ArrayString<CAP>` crashed; each body's calls are now asked within
     its own (`written_params::within`).
   - #1710 is fixed, in every program: a generic writer function's
     instance as a `fn` pointer takes no `Formatter`, as its JS doesn't.
     `written_params` sees an instance named so as a call.

   Proof:
   - test/writer-sink-rest.rs (cells, own and std radixes and exponents);
   - test/writer-sink-const-generic.rs and test/writer-sink-fn-pointer.rs;
   - a published library pair;
   - the corpus case writer_fn_pointer_at_an_instance;
   - 13 mutations.

   Then, each its own commit:
   - **An `Arguments` kept is the function that writes into the sink it
     claims** (the lead approved, under the switch). Step 6 made one sink
     form only where a write was followed to; one in a field, an
     `Option`, a closure's capture, a value returned, a constant, or given
     to a generic function, `Box::new(args)`, was plain, and a write of it
     was refused, "made elsewhere". `given_to_a_write` now counts each of
     those as kept, and a read of a place or of a call's result is sink
     form (`sink_form_given`). So `Display::fmt(&args, f)`, strum's
     derived `Display`, `Display::fmt(&self.0, f)` and
     `f.write_fmt(given(..))` write it a piece at a time, as std's
     `fmt::write` does. A sink-form function called plainly gives its
     text, so one kept only for plain text is still right; at the flip
     the count of those made sink form is measured, and one whose only use
     is plain text kept a template. A `&Arguments` parameter is followed
     too. `Display::fmt(&format_args!(..), f)` arms an `Arguments`
     function where it could write inline (#1725, P3). Proof:
     test/writer-sink-arguments-kept.rs; 8 mutations.
   - A std parse error's `Display` given the `Formatter`, thiserror's
     `Display::fmt(&self.0, f)` of a `ParseIntError`, is `pad` of its
     message, as a `dyn Error` of it writes it. Proof:
     test/writer-sink-rest.rs; 1 mutation.
   - A `Layout`'s `Debug`, smallvec's derived `Debug` of a `&Layout`, is
     written a piece at a time as its derived `Debug` writes it: its
     `size` a `usize`'s by the options (#1728), its `align` an
     `Alignment`'s `write!` of its own (`$writeDebugLayout`). Proof:
     test/writer-sink-rest.rs; 2 mutations.
   - A parse error's `Debug` in a framed writer, thiserror's derived
     `Debug` of a `&ParseIntError`, is its derived `Debug`'s pieces, its
     kind one `write_str` (`$writeDebugParseError`). Proof:
     test/writer-sink-rest.rs; 2 mutations.
   - A library's derived `Debug` of more than five fields makes `&dyn
     Debug`s of its fields that only std's `debug_struct_fields_finish` is
     given, which never leave it: it no longer counts as making a `dyn` a
     consumer may write (`makes_fmt_dyns`), so a consumer's `dyn` written
     into a writer beside it isn't refused (#1688's second case, chrono's).
     Proof: a piecewise pair; 1 mutation.
   - A published type whose formatting impl the library exports none
     of, a derived `Debug`, which a consumer compiles its own of (ADR
     0914, amended): the consumer frames its copy, and its dictionary
     carries `fmtInto`, as the library's would (`listed_writers_compiled_here`).
     A published type of a lifetime alone, `Prefixed<'a>`, is published as
     one of none. Proof: the published piecewise pair; 2 mutations.
   - An `impl Display` a writer gives its `Formatter`, anstyle's
     `self.effects.render().fmt(f)`, is the type it hides where framing
     reads what a writer shows, as its MIR is lowered, so that type's
     writer is framed. Proof: test/writer-sink-impl-display.rs; 1 mutation.
   - A type reached only as a field of the crate's type, whose writer
     never shows it, rustls-pki-types' private `BytesInner` in `Der`, which
     framing leaves, carries no `fmtInto` and isn't refused: nothing writes
     it so (`WrittenParams::given_adt`, the types given a parameter written
     so or held by one). Proof: the published piecewise pair; 1 mutation.

9. The switch-over (landed). `writes_piecewise()` and
   `RUST_JS_WRITES_PIECEWISE` are gone, with the default mode's whole-text
   paths: a writer's own `write_fmt` entry that wrapped generic code's
   text as a function, the `$fmtTextOr` call of a failing generic write
   (#1696's interim patch), `$stringWriter`'s branch of a text, and the
   formatting table's environment. test/writer-sink*.rs are corpus cases,
   `writer_sink_*`, against native in both builds and as a library.
   Library ABI 37.

   **An `Arguments` is the function that writes into a sink only where
   something may arm one** (`WrittenArguments::arms`, `arms_sinks`): a
   library; a writer shown into a writer, `framed`; or a call that writes
   one it's given into a writer a piece at a time, a writer of the crate's
   own or a generic one, `fmt::write`, a function that does. A
   `Formatter`'s `write_fmt`, or a writer function's given its
   `Formatter`, of a writer not framed, writes its text. And it's kept by a
   generic function only where its type parameter is in what that gives
   back or in another parameter, `Box::new(args)`, `v.push(args)`; one that
   only reads it, `args.to_string()`, makes its text at once. So one whose
   only use is its text stays its template (the lead's ask). Measured on
   the corpus: 14 `Arguments` became the function that writes into a sink
   where they were a template, each written into a writer of the crate's
   own or a generic one, `make(8, () => { const f = $sink(); f.write("1-2");
   .. })` given to a writer's `write_fmt`, and 6 templates went; before the
   gate and the narrowing, 40 and 33. The React port: none
   (`react-in-rust.ts regen`'s diff is other commits').

   The switch-over's last run found, each fixed here:
   - A std formatting trait's `fmt` taken as a `fn` pointer,
     `self.format(f, fmt::Display::fmt)`, was its text where a framed
     writer armed it: "didn't write through its sink" at run time, in a
     program that runs today. It's now the function that writes into the
     sink it claims, by the `Formatter`'s options as it runs, where a
     writer is framed (`std_fmt_fn_value`), its text called plainly.
     Corpus case writer_sink_fn_value_of_a_std_fmt.
   - A library's writer function given a consumer's framed `Formatter`,
     the library's or the consumer's own copy of it, is framed
     (`Foreign::frames_writer_fn`, `library_writer_framed`), and the
     consumer arms it. A writer armed whose callee doesn't claim the sink
     lets a callee of that callee claim it instead, a wrong answer, so
     framing is held the same on both sides. Pair
     librarys_writer_function_given_a_consumers_formatter, and
     test/crates/pairs/library_writers_given_options.
   - A library publishes its formatted types, which a program alone
     doesn't: test/crates-compiled-here's library and program forms differ
     by them now, and two tests' library JS reads so.
   - The metamorphic `library` rewrite of the moved cases found two more,
     which only the switch-over shows: a library's trait's method that
     writes the `Arguments` it's given, called through a `dyn`, wasn't
     known to by its consumer, as its contract lists items alone, so the
     consumer gave a template and a writer it showed claimed the sink, its
     own pieces lost (#1735, a wrong answer); its contract now lists its
     traits' methods' too (`written_trait_arguments`). And a consumer's
     callable given the `Formatter`, called by a library's writer, wasn't
     framed (#1736); it is wherever a library it uses writes a piece at a
     time. `$writingInto` now refuses a writer that gives back its text, a
     writer it called having claimed the sink in its place: an error, never
     that text. Pairs arguments_through_a_librarys_dyn_trait and
     consumers_closure_called_by_a_librarys_writer.

10. After the switch-over (amended 2026-11-14, #1738, #1739), two throws
    in programs that ran before it, each a generic type of the crate's
    own written into a writer, so its writer is framed:
    - **Each instance of a generic formatting impl the crate asks for gives
      its type parameters dictionaries that carry `fmtInto`** (#1738;
      replaced by step 11's `$writeBy`, which needs none of it). A
      framed writer writes its parameters by its dictionaries,
      `TDisplay.fmtInto(f, x)`, however it's called, so
      `println!("{}", Wrap(String::from("s")))` beside a `write!` of
      `Wrap(3)` into a writer threw, `String`'s dictionary carrying none.
      `written_params::fmt_impls_asked` lists each instance the crate's
      bodies ask for: each part of each type a body gives a function,
      `Argument::new_display::<Wrap<String>>`, `to_string`'s, a generic
      caller's bound's, or makes a `dyn` of, of the crate's own generic
      types and of a library's its contract lists, is asked of each
      formatting trait it has an impl of, by trait selection within the
      body. `written_params` gives what each instance's arguments are at
      the parameters its impl's writer writes, to its fixed point, so a
      generic caller's own parameter, `format!("{}", Wrap(t))`'s `T`, is
      written so too. And framing frames what each instance of a framed
      writer gives it, as a type shown: `Wrap(Point(1, 2))` formatted
      plainly frames `Point`'s writer, whose dictionary's `fmtInto` arms
      it. A dictionary of a type put in a framed generic type may carry
      `fmtInto` where nothing formats it: the answer is by type, as
      `reach`'s already was (the lead accepted the cost). Measured: no
      other corpus case's dictionary gains one, nor the React port's.
    - **A generic impl's dictionary's `fmtInto` gives its writer its
      options only where it takes them** (#1739), as `writer_given` calls
      it, asking `takes_options`: `$writingInto(f, wrapDisplay_fmt, value,
      TDisplay)`. It gave them always, so where the crate's writers take
      none they landed where its dictionaries belong, and a
      `Wrap<Wrap<f64>>` written into a writer threw. A non-generic impl's
      `fmtInto` there reads `(f, value) => $writingInto(f,
      pointDisplay_fmt, value)`, 7 corpus snapshots.

    Proof, each against native Rust in both builds and by its metamorphic
    rewrites: the corpus cases writer_sink_generic_instances and
    writer_sink_generic_instances_with_options, the second's writers
    taking options; 6 mutations.

    And a third (#1743): **a library's type it gives out as an `impl
    Trait` is published**, as one reachable from outside it is, through a
    private function's `impl Trait` too: `pub fn hidden() -> impl Display {
    Hidden(3) }`, its `Hidden` written through a consumer's generic writer,
    threw, as `effective_visibilities` doesn't call `Hidden` reachable, so
    its writer wasn't framed and its dictionary carried no `fmtInto`; and
    `refuse_lacked` didn't see through the `impl Display` to refuse it.
    Each reachable function's `impl Trait`, revealed, publishes each type
    of the crate's it hides, and a consumer refusing a library's type its
    contract doesn't list asks of the type an `impl Trait` hides. Proof:
    the pair librarys_hidden_type_through_generic_code against native, and
    of a contract that doesn't list them, refused; 3 mutations.

11. **A library's generic types are published, and std's adapters' `Debug`
    is written by its compiled bodies** (#1712, amended 2026-11-14; the
    lead approved each choice). Library ABI 38.
    - **One rule for a value only a dictionary knows**, `$writeBy(f,
      TDisplay, x, options)`: the dictionary's `fmtInto` where it carries
      one; else, of a sink no writer armed, which is making text, `fmt`'s
      text whole; else, of an armed sink, a thrown rust-js error, a bug to
      file, never a split std doesn't make. A sink knows whether it's armed
      (`armed`, a writer's, and one armed with it). So a framed writer
      called plainly needs nothing of its parameters' dictionaries, and
      they carry `fmtInto` only where a write into a writer reaches their
      type, as `written_params` found it before step 10. Step 10's first
      fix of #1738, which gave each formatting impl instance the crate asks
      for `fmtInto`, is gone with its analysis: plain formatting was
      refused wherever an instance held a std type whose split isn't
      followed (15 corpus cases, `{:?}` of a `Fuse<vec::IntoIter<i32>>`),
      and 45 snapshots changed for nothing. Its cases still run as native
      does. The first cut keyed `$writeBy` on armedness alone; a writer
      that prints as it formats (#1608) under `{:#?}` then printed inside
      `PadAdapter`'s indent, its text written whole (the trap is
      docs/finding-wrong-answers.md's 13th lesson). So a type whose writer
      may print carries `fmtInto` where a generic writer is framed.
    - **A library publishes its generic types**, as its others: each
      writer is framed, its contract lists the type, and a consumer writes
      one into a writer by its dictionary, made of the consumer's
      dictionaries of its parameters, `Dep.eitherDisplay(TDisplay)`. A
      derived writer isn't framed by publication: its library has no JS of
      it, and a consumer compiles and frames its own (ADR 0052); what it
      shows is, its fields' types', but a `dyn`, which it doesn't write a
      piece at a time: a published struct deriving `Debug` of an
      `Option<Box<dyn Error>>` field had its library refused (#1750).
    - **`@rust-js/std` frames std's compiled formatting bodies** in its
      build, `fuseDebug_fmt` of a `Fuse<I>`'s derived `Debug`, and lists
      their types, so a framed writer of either build arms the compiled
      body where the build compiles it, `$writingInto(f, fuseDebug_fmt, x,
      options, IDebug)`. The plain build's own forms of what it doesn't
      compile are written so too: a `Cycle` it holds, `Cycle { orig: ..,
      iter: .. }` (ADR 0544), and an array's or a slice's iterator,
      `IntoIter([1, 2])`, of what it has left (ADR 0473).
    - What the crate corpus's first runs found, each fixed: a `{:p}` of a
      `T` by its dictionary (thiserror's `Var`); a `PhantomData<T>`'s three writes; a
      case mapping's `Display`, each `char` a `write_char`, `$writeChars`
      (heck); a `dyn` shown frames only its trait's writers and their
      supertraits', `dyn Display` no `Debug` writer (itertools'
      `format_with`); a library makes a `dyn` only by a coercion or std's
      conversion, `From`, `Into` or `?`'s `from_residual`, never by
      passing one on, either's `inner.source()` (`makes_fmt_dyns`); an
      `fmt::Arguments` made a `dyn` is the function that writes into the
      sink it claims (`given_to_a_write`), itertools' `f(&format_args!(..))`;
      and a std formatting trait's `fmt` taken as a `fn` pointer of a type
      only a dictionary knows, itertools' `Format`'s `I::Item`, writes by
      `$writeBy`. One given to generic code that writes it is refused
      where it's given, naming #1745.
      - Amended later, #1688 (library ABI 39): `makes_fmt_dyns` says only
        a `dyn` whose dictionary may carry no `fmtInto`: not one of a
        published type of the library's own whose impls of the `dyn`'s
        formatting traits (its principal's supertraits, `dyn Error`'s
        `Display` and `Debug`) are written by hand, whose dictionaries
        already carry `fmtInto` and whose writers are framed. So
        `pub fn boxed() -> Box<dyn Display>` of a `Meters`, or `?`'s
        conversion of a published `Bad` into a `Box<dyn Error>`, no longer
        refuses a consumer that writes a `dyn` a piece at a time. Nothing
        new is compiled, so no library that compiles now is refused: the
        refusal only narrows. A `dyn` of a std type, of a private type, or
        of a derived impl, whose copy a consumer compiles, is still
        refused, naming #1797. A broad first try gave each value a library
        makes a `dyn` of `fmtInto` from the analysis, and four corpus
        cases stopped compiling as libraries (a `rust_js::class`'s
        `Display`, a `dyn` of a trait with a `Display` supertrait, a
        derived `Debug`'s field of `&Range`). Whether a value can be
        written a piece at a time is known only at lowering, so #1797 is a
        best-effort `fmtInto` there. Proof: the pairs
        dyn_of_a_librarys_published_type (as native),
        dyn_debug_of_a_librarys_derived and
        dyn_of_a_librarys_private_type (refused); mutations
        published-dyn-flagged, derived-dyn-unflagged and
        private-dyn-unflagged, caught.
      - Amended later, #1688's close: a library's type written through
        generic code that its contract doesn't list (`refuse_lacked`) is no
        refusal of the program's but a check of the contract, which lists
        each of its types a consumer can hold that a formatting impl is of:
        a consumer can hold only a type its library makes reachable or an
        `impl Trait` hides, and rustc's type privacy refuses any other. So
        it says it's a bug of rust-js's, and the suites count it a crash.
        A type no formatting impl is of has no dictionary to lack `fmtInto`
        (`Foreign::lacks_fmt_into` asks `formats`): `Labeled<dep::Token>`,
        whose `Display` never shows its `Token`, was refused, naming #1688,
        and writes as native now. Probes of a private type in a public
        signature, a `pub` type in a private module, an associated type and
        a closure an `impl Fn` hides found the contract complete; a
        formatting impl of a reference or a `Box` of the type, `impl
        Display for &ByRef`, wasn't, as four places took the type an impl
        is of by `ty_adt_def()` (#1798). Proof: the pair
        librarys_unformatted_type_held_by_a_consumers_type against native;
        the hidden-type pair's contract emptied by hand stops as a bug of
        rust-js's; mutations unformatted-library-type-lacks-fmt-into and
        formatted-library-type-by-another-trait, caught.
      - Amended later, #1798: the type a formatting impl is of has one
        owner, `recognition::formatted_adt`: its self type through the
        references, `Box`es and `Pin`s around it, which the orphan rules let
        a crate write an impl for where what they hold is its own, `impl
        Display for &ByRef` and `impl Display for Pin<Box<Pinned>>` of
        `ByRef` and `Pinned`; of a wrapper of a type parameter, std's `impl<T:
        Display> Display for Box<T>`, the wrapper, as before. Four places had
        read the self type's `ty_adt_def()` (`impl_fmt_into`, both of
        `prints`' `type_of`s, `listed_writers_compiled_here`) and a fifth the
        shown value's (`writes_into_a_writer`), so such an impl's dictionary
        carried no `fmtInto` and generic code's write of it threw, its writer
        wasn't framed, and a library's contract didn't list the type, which
        reached #1688's net. And a value is shown through its references and
        `Box`es as std's impls pass a trait on (`shown_through`), not past a
        layer with an impl of its own (`Recognition::formats_itself`, a
        `user_impl` of a fundamental wrapper; `refs_shown_by`), so `{}` of a
        `&ByRef` was refused naming no issue and `write!` of one naming #1652,
        closed. Case (ADR 0262): results change, a throw or a refusal where
        Rust writes, so Rust's. Proof: corpus cases
        display_impl_of_a_reference_box_or_pin,
        debug_impl_of_a_reference_box_or_pin and
        fmt_of_a_reference_impl_given_a_formatter against native Rust in both
        builds; the pair librarys_formatting_impl_of_a_reference_box_or_pin,
        its contract listing the three types; test/architecture-formatting.test.ts
        holds the owner; 15 mutations, caught, and 11 retargeted, caught.
      - Amended later, #1824 (P0): a consumer writing a library's type a
        piece at a time by the dictionary its contract lists, of an impl of
        a `&mut` of it, `impl Display for &mut dep::ByRef`, gave that
        dictionary the object, where it reads its `Self` as a type
        parameter given a `&mut` holds it, generic code's box
        (`arg0.value`, ADR 0454): `write!(log, "{}", mr)` threw "Cannot read
        properties of undefined" where Rust writes `m7`. Since #1798, latent
        till adb5d06d7 let the metamorphic library rewrite of
        debug_impl_of_a_reference_box_or_pin compile (its `dyn` had refused
        it). The value is given in the form the dictionary takes,
        `form_given` of `Form::Box` where `in_generic_box` says, as a `dyn`
        of one is (`written_by_dictionary`). Case (ADR 0262): results
        change, a throw where Rust writes, so Rust's. Proof: the pair
        librarys_formatting_impl_of_a_mut_reference against native (directly,
        with options, through generic code and a `dyn`, then changed
        through the `&mut`), failing at adb5d06d7's parent too; the
        metamorphic rewrites of debug_impl_of_a_reference_box_or_pin pass;
        mutation listed-writer-given-mut-ref-unboxed, caught.
      - Amended later, #1802: where a library it uses may make a `dyn` whose
        dictionary carries no `fmtInto` (`makes_fmt_dyns`), a consumer is
        refused, naming #1797, however it writes a `dyn` a piece at a time:
        by its own `write!`, as before; given to a type parameter its
        generic code writes, `own(&mut log, &dep::shown())`, which threw as
        the dictionary had no `fmtInto`; or given to a library's function
        whose library writes the `dyn`s it's given (`dyn_written_into`,
        `Foreign::writes_dyns_given_by`), a sibling that doesn't use the
        first, which threw the same. Case (ADR 0262): results change, a
        throw where Rust writes, so a compile error until #1797. Proof: the
        pair dyn_debug_of_a_librarys_through_generic_code and the three
        crates dyn_of_a_library_given_to_a_library_that_writes_it, whose
        `mid` uses nothing (`chain`'s `//@ uses:`), each refused; mutations
        library-dyn-through-generic-code-unrefused,
        library-dyn-given-to-a-writing-library-unrefused and
        writes-dyns-given-by-none, caught.
      - Amended later, #1797 (library ABI 41): `makes_fmt_dyns` is what the
        lowering found, not the analysis's guess. Of a library that writes
        no `dyn` so itself, each value it makes a pair `dyn` of a formatting
        trait of, by a coercion or std's conversion, but a derived impl's
        (#1778), is given best-effort (`WrittenParams::give_made`): the
        types it reaches carry `fmtInto` where the lowering can write them
        so. Where it can't, an impl's writer that isn't framed (a private
        type's, a derived `Debug`'s, a class's) or a std value's writes not
        followed (a `Duration`'s), `impl_fmt_into` and `std_fmt_into` leave
        the dictionary without `fmtInto` rather than refuse
        (`best_effort`, `best_effort_adt`), and say so
        (`Dependencies::fmt_into_left`), which the pipeline gathers into the
        contract. A value that holds a type parameter, which a consumer's may
        stand for, or a library's type its contract doesn't list, is said
        to by the analysis. `written_as_it_is` goes: a published type's
        hand-written impl carries `fmtInto` as before, so it's never left
        without. So `Box::new(Some(7)) as Box<dyn Debug>` is written into a
        consumer's writer a piece at a time; a private type's, a derived
        impl's, a `Duration`'s or a `T`'s is refused where a consumer writes
        a `dyn` so, by every path #1802 covers, never thrown. A program's
        bodies are unchanged: only a library gives best-effort. Framing a
        private type's or a derived impl's writer best-effort, so those
        write so too, is left: a framed writer refuses what it can't
        follow, at lowering, where it's too late to unframe it. Case (ADR
        0262): results change, so Rust's; before, a compile error. Proof:
        every corpus case compiled as a library refuses as before (84 of
        2,536, the same lines) and the four that broke the analysis-wide try
        compile; of the 586 that make a `dyn`, 18 libraries' JS changes, 17
        already `library-differs`, run against native, and
        catch_unwind_payloads now says so; the pairs dyn_debug_of_a_librarys
        (as native, its contract flagging none),
        dyn_debug_of_a_librarys_std_value_unfollowed and
        dyn_debug_of_a_librarys_generic_value (refused); mutations
        made-dyns-not-given, made-dyn-of-a-param-unflagged,
        made-dyns-given-in-a-program, best-effort-adt-of-reached-types,
        best-effort-impl-refused, best-effort-std-refused and
        fmt-into-left-ungathered, caught. published-dyn-flagged,
        derived-dyn-unflagged and private-dyn-unflagged go with
        `written_as_it_is`, and derived-debug-makes-fmt-dyns with what it
        held: a derived `Debug`'s `dyn`s of its fields make no dictionary of
        their own at lowering, so leaving them out changes no output.
      - Amended later, #1745: a `format_args!` the body makes, given to a
        type parameter a call writes into a writer through its dictionary,
        `own(w, &format_args!(..))`'s `T`, is followed at lowering, where
        `WrittenParams` is complete: `given_to_a_write` counts a call whose
        input there, as it's declared, holds such a parameter
        (`WrittenParams::writes_at`, the crate's or a library's as its
        manifest says), so it's the function that writes into the sink it
        claims, and `arms_sinks` arms for it. By reference and by value,
        in a variable, in an array a `&[T]` is given (`sink_form_given`
        follows what an aggregate or an unsizing is made of), in a struct
        whose `Display` writes it, and given a library's generic writer.
        What isn't followed is refused, naming #1793: at lowering, an
        `Arguments` a parameter gives, or one a value holds that isn't
        made so (`arguments_given_to_writers`); at the analysis, a writing
        generic named as a value, `let f = own::<Log, _>`, or a type
        parameter no argument holds, which only the call graph's `Naming`
        tells (`Naming::Called`, a call's callee, or `Naming::Value`; one
        flag `only_called` will read too). Following an `Arguments`
        parameter needs `written_arguments`, `prints` and `written_params`
        in one fixed point (#1793). Case (ADR 0262): results change, so
        Rust's, or a compile error. Corpus case
        arguments_given_to_a_generic_writer, the pair
        arguments_into_a_librarys_generic_writer, the guide's two
        limitations; mutations arguments-given-to-a-written-param-unfollowed,
        -unarmed, arguments-held-in-an-array-unfollowed,
        arguments-given-as-a-parameter-unrefused,
        arguments-given-generic-by-a-value-followed and
        named-value-taken-as-called, caught; arguments-given-generic-unrefused
        retargeted to the value's refusal.

    - What the nightly's metamorphic net found in the write model (#1747),
      each fixed, each its own case against native in both builds:
      - a `&mut` a struct holds, its derived `Debug` written so, is read
        through its cell as `{:?}` reads it (`shown_through`, #1755, a
        wrong answer, writer_sink_mut_ref_field);
      - a `()` a call makes, written so, runs the call first
        (`evaluated_first`, as `debug_string_with` does; #1756, a wrong
        answer, writer_sink_unit_made_by_a_call);
      - a write's result copied where one is held in a `RefCell` is
        itself, never a tagged object's copy (#1757, a wrong answer,
        write_result_copied_where_one_is_held_in_a_cell);
      - a generic writer function's instance as a `fn` pointer takes its
        options where it does, as a call through it gives them (#1758,
        writer_fn_pointer_of_an_instance_given_options);
      - a framed call of a generic writer function gives generic code's
        forms, a `&mut Point`'s box (#1759, #1714,
        closure_gives_a_mut_to_a_generic_writer);
      - a library frames each writer function another crate can reach, as
        a consumer may name one a `fn` pointer (#1760, the pair
        librarys_writer_function_named_a_fn_pointer);
      - a writer that prints a line and then panics part-way through a
        `println!` has the line it printed written, as Rust's stdout writes
        a line at its newline; the rest of the line stays lost, the guide's
        difference 57 (#1761, a wrong answer,
        writer_prints_a_line_then_panics).
      - Amended later, #1772, a regression of this step: a library that
        writes a `dyn` it's given, serde_json's error and so any library
        using it, no longer makes every formatting impl of its consumer's
        one a `dyn` may be. What the consumer gives such a library is each
        `dyn` the consumer makes, whose value's dictionary is given so, so
        a derived `Debug` nothing makes a `dyn` of compiles again: the
        Canvas app's `Viewport` and `Region`, and the pair
        derived_debug_beside_a_library_that_writes_a_dyn.
      - Amended later, #1778: not the `dyn`s a derived `Debug` makes of
        its fields, which only std's `debug_struct_fields_finish` is
        given and which never leave it, as `makes_dyns` already left them
        out. The scan of each coercion read them, so a struct held by
        another's field, `Nested { region: Region }`, needed `fmtInto` it
        can't give, and was refused. A struct made a `dyn` by code of the
        crate's own still gives what its fields hold (`reach`). The pair
        gains `Nested`, written directly and by generic code; mutation
        derived-debug-dyn-given-to-a-library, caught.
      - Amended later, #1774: what the consumer makes a `dyn` of and gives
        such a library, `describe(&mut log, &view)` of a derived `Debug`'s
        `Viewport` and an `Option` of one, was given `fmtInto` by
        `WrittenParams` while `Prints` framed no writer of it, as it framed
        only for a `dyn` the crate writes itself; so both were refused.
        One rule now, `written_params::dyns_made`: each value the crate
        makes a `dyn` of, but a derived impl's, is shown into a writer, its
        writers framed, where a library writes a `dyn` it's given, as its
        dictionary is given `fmtInto`. The pair
        derived_debug_made_a_dyn_a_library_writes prints each piece as
        native does; mutation dyn-given-a-library-unshown, caught.

    Measured: the corpus, 2,499 cases, all as native; 6 snapshots of the
    `writer_sink_` cases take `$writeBy`, 15 cases' library form is their
    program's now; the full crate corpus as docs/crate-corpus.md says,
    itertools and heck running; the React port, no `fmtInto`. Proof,
    against native Rust in both builds and by their metamorphic rewrites:
    corpus cases writer_sink_std_adapters, writer_sink_phantom_data,
    writer_sink_case_mapping, writer_sink_arguments_made_dyn,
    writer_sink_printing_in_a_generic and writer_sink_generic_padded; the
    pairs librarys_generic_types_written_and_formatted and
    librarys_hidden_type_through_generic_code (a generic hidden type now
    too), dyn_passed_on_by_a_library and
    dyn_made_by_a_librarys_conversion; the runtime's unit test of
    `$writeBy`; mutations.

## Alternatives

- **Keep ADR 0166's whole text**, listed as a difference: rejected, since
  the results change (Tu, 2026-11-13).
- **Switch over at the first step, refusing what isn't followed yet**:
  rejected, because either, arrayvec, itertools, rust_decimal, anyhow, toml
  and toml_edit would go from compiling to refused.
- **One long branch**: rejected, since rebasing it onto a main that moves
  by a hundred commits a day costs more than landing each proven step.

## Amendment: a trait's default a writer calls is its impl's copy (2026-11-15, #1889)

A library frames each writer another crate can reach so that it writes
through a sink. A `Display` that called its trait's default, one taking
the `Formatter` that its impl doesn't write, `self.shown(f)`, was armed
with the default's own function, `$writingInto(f, measured_shown, buf,
bufMeasured)`. The library writes no such function: it copies the
default into each impl's dictionary (ADR 0049). So its JS read a name
nothing declared and was refused (the metamorphic net's library build of
const_generic_impl_reached_by_a_trait_default_where_caught). A default
its impl doesn't write is armed as a call of it is now, through the
trait's call, `$writingInto(f, bufMeasured(SIZE).shown, buf)`, the
impl's copy, which takes no evidence of its own. That holds for a
struct's impl, a const generic one's and a type parameter's. It's the
library's own code, so its contract needs nothing more.

Case ([0262](0262-when-rust-and-js-disagree.md)): none observable; the
JS was refused. The pair case trait_default_written_by_a_librarys_display
holds it against native Rust. The metamorphic case's program, which
shows the library's writer in stdout's line beside a `catch_unwind`, is
refused as #1633 refuses one now, not left as rust-js's bug. Mutation
`trait-default-armed-by-its-own-function`
(`lower/mir/std_calls/written_into.ts`).

## Amendment: a dictionary's `write_fmt` is the trait's method, recognised or not (2026-11-16)

Whether a `write!` gives the function of its `Arguments`, which every
writer dictionary's `writeFmt` takes, was asked of what `write_fmt`'s
recogniser made of the call (`Std::UserWrite`). Without that recogniser
(ADR 1128's `--without-recognizer std::fmt::Write::write_fmt`, the
tidy-stages net's variant), the call still went through the dictionary,
`W.writeFmt(w, args)`, but was given the `Arguments`' text, and threw
`make is not a function` in eight corpus cases (#1891). Now
`writes_through_a_dictionary` is the trait's method by its identity,
`fmt::Write::write_fmt` of a writer only a dictionary says, and
`writes_arguments_piecewise` holds each such call: the form is the
dictionary's, as its entry takes it. Built as it is, nothing changes: the
recogniser made the same answer of each such call.

## Amendment: a range's `Debug`, a piece at a time (2026-11-16)

A range written into a writer through generic code, or a derived `Debug`'s
field of one in a writer shown into a writer, was refused (#1897): its
`fmtInto` had no writes. std's `Debug` of a range writes straight to the
formatter, `self.start.fmt(f)?; write!(f, "..")?; self.end.fmt(f)`, no
builder, so `debug_sink_writes` gives it so: its start's writes, its dots,
its end's, each bound by the same options. A `RangeInclusive` that may be
exhausted, of numbers or `char`s, is left refused: std writes
` (exhausted)` only where it is, and a sink's write of `""` in its place
would be a call of the writer's too (#1963). Corpus case
`range_written_into_a_generic_writer`, against native, records each call.

## Amendment: a conditional write, `SinkWrite::If` (2026-11-16, #1963)

Case ([0262](0262-when-rust-and-js-disagree.md)): results change, so Rust's
behavior kept: a writer counts its calls, or fails at one, so a write std
makes only where a test holds can be neither always made nor left out. A
`RangeInclusive` of numbers or `char`s written into a writer a piece at a
time was refused, as std writes ` (exhausted)` only where it's been stepped
through, `if self.exhausted { write!(f, " (exhausted)")?; }`, and a sink
had no conditional write. Now, the lead for the user:

- **`SinkWrite::If(test, writes)` is the one form of a conditional write**
  into a writer's sink, any value's whose `fmt` tests before it writes, not
  a range's alone: `if (test) { f.write(..); }` in place, plain JS, no
  helper. Its test is read where it's met among the writes, after those
  before it, as std's `fmt` reads it; its writes are statements as any
  write is, so a writer's error, thrown by its sink, stops the rest the same
  way.
- **A `RangeInclusive`'s** writes are its start's, its dots, its end's, then
  `If(exhausted, [" (exhausted)"])`, the test `range_state`'s, the one the
  range's text is made by.

Corpus case `range_inclusive_written_into_a_generic_writer`, against native
in both builds and its metamorphic rewrites: `u8` and `char` ranges used up
and not, with options, `3..=3` and `255..=255` after a `next()`; a writer
recording each call; and one failing at the third call and at the eighth,
` (exhausted)` itself, each `Err` stopping the rest. Mutations
`sink-write-if-always`, `range-exhausted-write-dropped`,
`range-exhausted-written-first` and `range-inclusive-written-refused`,
caught. Its line in the guide's limitations is gone.

## Amendment: a `dyn Error`'s `Debug`, a piece at a time (2026-11-22, #2250)

Case ([0262](0262-when-rust-and-js-disagree.md)): none decided; a refusal
of valid Rust lifted, and a wrong answer fixed on the way.

A `dyn` written into a writer by its dictionary was followed for a `dyn
Debug`'s `Debug` and a pair's `Display`, but not a `dyn Error`'s `Debug`,
as std's errors' dictionaries wrote no pieces. rand_core 0.5.1's `Error`
writes `write!(f, "Error {{ inner: {:?} }}", self.inner)` of its `Box<dyn
Error + Send + Sync>`. In a library, any `Formatter` may be armed with a
consumer's writer, so the impl was refused, and with it rand, rand_chacha
and quickcheck, which cut itertools' quickcheck tests (#1420).

- **A pair `dyn`'s `Debug` is its supertrait's dictionary's**, as its
  `Display` is (`written_by_dictionary`): `$writeBy(f,
  e.impl.Debug(), e.value)`.
- **Each of std's error dictionaries writes its `Debug` as std's `fmt`
  does**, in its `fmtInto`:
  - a message's `StringError`, a `str`'s `Debug`;
  - a parse error, its derived `Debug` by std's builders;
  - serde_json's, its `write!` of `Error({:?}, line: {}, column: {})`;
  - an `io::Error`'s, `Os { code, kind, message }` (its message between
    two quotes, std's `write!(fmt, "\"{}\"", ..)`), `Error { kind, message
    }`, `Custom { kind, error }` (the error by its own dictionary), or
    `Kind(..)`.
  A parse error's `fmt` now takes the `Formatter`'s options too, so
  `{:#?}` of one in a `Box<dyn Error>` is pretty, as std's is; it was on
  one line.
- **A value is made a `dyn` by a conversion a function it names takes as
  evidence** (`made_dyns`, the one answer of what makes a `dyn`, which
  `dyns_made` and a library's best-effort list both ask): `From::from` and
  `Into::into` called, and a bound such as std's `io::Error::other<E:
  Into<Box<dyn Error + Send + Sync>>>(e)`, whose body no contract
  describes. Where a library writes the `dyn`s it's given, such a value's
  dictionary carries `fmtInto`; before, it carried none and the write threw
  "a bug of rust-js's", of a `Display` as of a `Debug`. So a library that
  passes a value to such a function gives it `fmtInto` best-effort, as one
  that boxes it does: `io_error_drops_what_it_holds.rs`'s library build
  differs from its program's now (`//@ library-differs`).

Corpus case `dyn_error_debug_written_piecewise`, against native in both
builds and its metamorphic rewrites: rand_core's shape written plainly and
`{:#?}` into a writer recording each call, of a message, a `String`, the
parse errors, `TryFromIntError`, a crate error, `io::Error`s of a kind, a
message, a crate error by `io::Error::other` alone, and an OS error. Crate
pair `library_writes_a_dyn_errors_debug`, against native: rand_core's
`Error` in a library, written by a consumer, holding the library's errors,
the consumer's, and one std's `io::Error::other` alone converts. serde test
"a serde_json error in a Box<dyn Error> written into a writer a piece at a
time". Mutations `fmt-into-dyn-error-debug-unfollowed`,
`conversion-evidence-dyns-unmade`, `string-error-debug-written-whole`,
`parse-error-dyn-debug-written-whole`, `parse-error-dyn-debug-unpretty`,
`io-error-debug-custom-error-whole`, `io-error-debug-os-message-unquoted`
and `json-error-debug-written-whole`, each caught; `fmt-into-dyn-unwritten`
and the three `makes-fmt-dyns-*` retargeted to the code they now name,
caught.

## Amendment: an `io::Error` and its `ErrorKind` written a piece at a time (2026-11-22, #1420)

Case: C ([0262](0262-when-rust-and-js-disagree.md)): the results change,
so Rust's are kept, each piece a call of the writer's.

rand 0.7.3 was refused, and quickcheck and itertools' 285 quickcheck tests
with it. rand's `ReadError(io::Error)` has a derived `Debug` and a
`Display` of `write!(f, "ReadError: {}", self.0)`, and it's made a `dyn
Error` (`made_dyns`, #2250), so its writers are framed. The `io::Error`'s
`Display` and `Debug` had no split there, although its `dyn Error`
dictionary writes both a piece at a time (`$writeIoError`,
`$writeIoErrorDebug`).

**One owner, `std_value_writes` in `display/sink_writes.rs`, says what
std's `fmt` of one of its own values writes into a sink. Both a
placeholder's `sink_writes` and a `Formatter`'s `sink_writes_given` ask
it, so a derived `Debug`'s field does too:**
- a parse error's `Display`, `pad` of its message, moved here from
  `sink_writes_given` alone;
- an `io::Error`'s `Display` and `Debug`, the runtime's writers, given
  the options;
- an `ErrorKind`'s `Display`, its words' one `write_str`, and its derived
  `Debug`, its variant's name's.

A written `io::Error` counts as a written `dyn Error`
(`written_params.rs`), since its writer writes the error it holds through
that dictionary. A value the crate makes a `dyn` of is then given
`fmtInto`, and a library's type without it is refused where it's made one,
never a runtime "bug of rust-js's", as the metamorphic `library` rewrite
of the corpus case found.

Corpus `io_error_written_piecewise` writes each kind of `io::Error` into a
counting writer that fails on a piece, padded, by `{:?}` and `{:#?}` as a
field, and through a `Display`'s `write!`. Each call count and each stop
is native Rust's. Crate pair `library_writes_an_io_error_piecewise` is
rand's shape across a library.

## Amendment: a pointer written a piece at a time (2026-11-22, #1420, #2282)

Case ([0262](0262-when-rust-and-js-disagree.md)): results change, so Rust's
behavior is kept. A pointer, raw or `NonNull`, had no split. So a derived
`Debug` with a pointer field was refused wherever its writer was framed.
rand 0.7.3's `ThreadRng`, `#[derive(Debug)] struct ThreadRng { rng:
NonNull<..> }`, is framed in rand's own build: a writer there shows a
value known only by a dictionary, so every writer is framed. A consumer's
copy of it is framed too, because rand's contract lists `ThreadRng`. So
even a plain `println!("{:?}", rng)` would have been refused.

Leaving its `fmtInto` out best-effort would only have moved the refusal
to that print. Instead, **a pointer is written as std writes it**:
`pad_integral` of its address, `$writePointer`, by the options a
placeholder or a `Formatter` gives. `sink_writes` and `sink_writes_given`
both ask `shows_an_address` (`pointers.rs`), the one answer of which
values show an address. The text it writes is
[0562](0562-a-pointer-is-a-place-and-an-address.md)'s, amended: by the
options, `#`'s zeros to wasm32's `usize` width.

Crate pair `library_derived_debug_of_a_pointer_field`; corpus
`pointer_shown_by_options`, whose rows count each piece against native
Rust.

## Amendment: a `write!` into an `io::Write`, a piece at a time (2026-11-29, #2652)

Case ([0262](0262-when-rust-and-js-disagree.md)): results change, so Rust's
behavior is kept. std's `io::Write::write_fmt` is `fmt::write` into an
`Adapter` whose `write_str` is `self.inner.write_all(s.as_bytes())`: one
`write_all` per piece, the writer's own where it writes one. rust-js gave
every io dictionary's `writeFmt` the text whole, `$ioWriteFmt(write)`, so a
writer's own `write_all` never ran, and a `write` that logs, takes part of
what it's given, or fails at a call saw `"a5b"` where native Rust's saw
`"a"`, `"5"`, `"b"`.

**io's `write_fmt` joins this ADR's one rule, through the dictionary.**
`writes_through_a_dictionary` (recognition/fmt.rs), which step 6 made the
one answer of "this `write_fmt` is its dictionary's, given the function of
its `Arguments`", now also answers it for `io::Write`'s `write_fmt` into
any writer whose call is its dictionary's: one generic or `dyn` code
names, a writer of bytes of the crate's or a library's
(`Std::UserIoWrite`), and a `File` or a `&mut [u8]` (`IoOp::Dictionary`).
`writes_arguments_piecewise`, `arguments_use`, `written_params` and
framing read that answer as they read it for `fmt::Write`, so a value's
own `Display` is framed and writes its pieces too, with no second rule.

- A writer's dictionary's `writeFmt` is `$ioWriteFmt(writeAll)`, over its
  `writeAll` entry: its own `write_all`, or std's, `$ioWriteAll(write)`.
  `$ioWriteFmt` writes the function into `$writerSink(w, piece, piece)`,
  each piece, a `write_str`'s or a `write_char`'s, one `writeAll` of
  `$utf8Bytes(piece)`, as the `Adapter` writes a `char` by `write_str`.
- A write's `io::Error` is thrown, as `$ioWriteAll` throws it, so nothing
  after it is written and the `write!`'s `Err` is that error. A value whose
  `fmt` fails where no write did is std's panic, "a formatting trait
  implementation returned an error when the underlying stream did not",
  raised at std's own line (`$stdSites.printFailed`).
- The runtime's io dictionaries take the function too: `$stdoutWriter`,
  `$stderrWriter`, `$vecWriter`, `$sliceWriter` and `$fileWriter` are
  `$ioWriteFmt` over their `write_all`, and `$dynWriter` and `$mutWriter`
  pass it on. A concrete `write!` into a `Vec<u8>` or a standard stream
  keeps its text form (`$writeText`, `$print`), which a failing or
  printing `Display` can tell apart: the next amendment (#2657).
- A writer's own `write_fmt` is called with the function, as before.
- Library ABI 51: an older library's io dictionaries took the text.

Concrete io writes are its dictionary's call, `logWrite.writeFmt({ value:
log }, () => { const f = $sink(); .. })`, not `$writerSink` inline as a
`fmt::Write` of the crate's is: the dictionary already holds the writer's
`write_all`, and one form serves the concrete, generic and `dyn` calls.

Not covered: a `Box<dyn Write>`'s own method calls stay refused, as its
`write_all` already was. Found beside it, #2656: a `&mut [u8]` given to
generic code as `B = &mut [u8]` and a `&mut [u8]` written past its room;
#2657, the concrete `Vec<u8>` and standard stream above.

Corpus `write_into_an_io_writer_a_piece_at_a_time` (a logging writer, an
own `write_all`, a failing `write`, an own `write_fmt`, a framed
`Display`, a relayed `Arguments`, a failing `Display`, and std's writers
given to generic code); crate pair
`library_io_writer_written_a_piece_at_a_time`; seven mutations.

## Amendment: a `write!` into a `Vec<u8>` or a standard stream where a value fails or prints (2026-11-29, #2657)

Case ([0262](0262-when-rust-and-js-disagree.md)): where no value of the
`write!` may fail or print, none. A `Vec<u8>`'s or a standard stream's
chunking can't be seen, so the text form stays, `$writeText(v, text)`.
Where one may, results change, so Rust's behavior is kept. std writes
each piece before the value that fails, then `write_fmt` panics; and a
value that prints as it's written into stdout prints after the pieces
before it. rust-js made the text first: `""` kept, no panic, and the print
ahead.

**One owner says which: `format_args!`'s lowering**, whose `fails`
(`fmt_may_fail`) and `prints` (`shown_may_print`) marks, `Value::Fmt(FmtNew,
..)` and `Value::Printing`, `format!` and `print!` already read. A
`write!` into a standard stream reads them as `print!` does
(`printing_call`, `failing_values`): through the line, or in a `try` whose
`fmt::Error` is `$fmtPrintFailed`'s panic, std's `write_fmt`'s at its own
line. One into a `Vec<u8>` of what may fail is its text made a piece at a
time in a `try`; at a failure `$writeTextFailed` adds what was made, the
failing value's own pieces too, then raises the same panic. What prints
while it's formatted into a `Vec<u8>` lands nowhere a piece can be told
apart, so its text form stays.

Corpus `write_into_a_vec_or_stdout_where_a_value_fails_or_prints` and
`write_into_a_stream_where_a_value_fails` (a crate where nothing prints, so
the failing path alone), each against native Rust; four mutations.

The same "none" case for a `File`'s and a `&mut [u8]`'s dictionary call,
which #2652 gave the sink form, is #2661 (P3).

# 0000. A call of std's compiled body is asked of the value's type, not of its definition

Date: 2026-12-03.

Status: accepted (#2673). It amends
[0932](0932-an-adapter-compiled-as-its-meaning-alone.md)'s #1401
amendments: there, a type whose `{:?}` is asked is std's struct, every
other value of it the recognizers', and `compiled_instance` answers a
call by its type. Two routes didn't ask it, so one crate held one type in
two forms.

Case ([0262](0262-when-rust-and-js-disagree.md)): results change, so
Rust's behaviour is kept. Native comparison sees every case below; the
JS threw where native printed.

## Context

A `MEANING_ONLY` type (`Copied`, `Cloned`, `Repeat`, `RepeatN`,
`Successors`, a range) is std's struct only where the crate shows a value
of that type with `{:?}`. Every other value of it is the recognizers' JS
iterator (`compiled_for(ty)`). Once any one type of such an adapter is
shown, `@rust-js/std`'s bodies of that adapter become the crate's to call
(`called_for_build`). That is a question about a *definition*, and it
says nothing about which value a call is made on.

Two routes asked the definition where they meant the call:

- **A resolved impl method.** A trait call that resolves to std's impl
  asked `is_rust_fn(instance.def_id())`, which is true once the body is
  callable. This route covers `traits/calls.rs`' "a library's function the
  call resolves to", `impl_call` and `writer_given`. So generic code's
  `i.copied().clone()` made its `Copied<I>` with the runtime's
  `$copiedGiven`, as `compiled_for(Copied<I>)` says, and then cloned it
  with std's compiled `copiedClone_clone`, which reads the struct's `it`.
  That threw `reading 'items'`. `main`'s clone of a `Copied<Iter<u8>>`,
  beside a shown `Copied<Iter<i32>>`, threw the same way, and so did
  `Cloned`'s.
- **A free maker.** `compiled_instance` asked a `HELD_COMPILED` maker
  (`filter`) about the type it makes. It asked a free function in
  `COMPILED_STD_FNS` (`repeat_n`, `repeat`, `successors`) only whether
  the body was in the catalog. So `repeat_n(x, 3)` of a `T` made std's
  `RepeatN` while its steps, sized by `compiled_for(RepeatN<T>)`, were the
  recognizers'. `r.len()` threw `r.len is not a function`, and a `Clone`
  dictionary's `$clone` met std's struct and threw `f[$cloneKey] is not a
  function`.

`resolves_to_crate` already asked the type (0932's "a resolved std
method is the crate's only for its type"), so these were second deciders
of one question that disagreed with it (`kind: duplicated authority`).

## Decision

**Whether a resolved call runs what rust-js compiled is one answer:
`runs_rust_instance(instance)` (`items.rs`), or for a call as it's
written, `runs_rust_call(def_id, args)`.** It is `is_rust_fn(def_id)`
and, for std's body compiled into `@rust-js/std`,
`compiled_instance(def_id, args)`. Every route that asked
`is_rust_fn(instance.def_id())` now asks it: `resolves_to_crate`, the
trait-call route, `impl_call`, `impl_method`, `is_rust_trait_fn`,
`writer_given`, `compiled_conversion`, a collect's `from_iter`, a
crate's `into_iter` and its own `next_back`. MIR's dispatch asks
`runs_rust_call` of a free function's call and of `is_std_call`.

**`compiled_instance` asks a free maker about the type it makes**, as it
asks a `HELD_COMPILED` maker: a `COMPILED_STD_FNS` row that makes a
`MEANING_ONLY` struct is compiled for a call only where
`compiled_for(made)` holds. `is_rust_fn` stays the definition's answer,
for whatever reads a function by name.

`test/architecture-calls.test.ts` refuses `is_rust_fn(<x>.def_id())`
anywhere in the compiler, naming `runs_rust_instance`. MIR's crate-call
branch drops its `!is_binding` test, which the binding branch just above
it already guarantees, so the dispatcher's length cap holds.

## Consequences

- In one crate, each value of a `MEANING_ONLY` type has one form,
  whichever route meets it: made, stepped, sized and cloned as std's
  struct where its type is shown, and as the recognizers' everywhere else.
- A type parameter is interned by its index and name, so generic code's
  `Copied<I>` shown in one function is the same type as `Copied<I>` in
  another function with the same parameter. Both are std's struct, which
  is consistent. The corpus case names its shown one `J` so that it tests
  the other form.
- Cloning a `Successors` of a type not shown is refused, as it is in a
  crate that shows none. It used to compile beside a shown `Successors` of
  another type, by the coincidence that both its maker and its clone were
  std's. That case is now filed as a P2 refusal of its own, #2687.
- Held by corpus cases `copied_and_cloned_of_types_debug_doesnt_show.rs`
  (generic code's clone of a `copied()` and a `cloned()`, `main`'s clone of
  a type not shown, one given to generic code, and generic code's own shown
  `Copied<J>`) and `repeats_made_beside_debug_of_another_type.rs`
  (`repeat_n` and `repeat` of a `T` and of a `u32`, stepped, sized, cloned
  and given to generic code, beside a shown `RepeatN<char>` and
  `Repeat<char>`). Both are red before the fix, against native Rust.
  Mutations `free-maker-asked-by-its-catalog` (`compiled_std.ts`),
  `resolved-call-asks-its-definition` (`items.ts`),
  `trait-call-resolved-asks-its-definition` (`traits/calls.ts`) and
  `crate-call-asks-its-definition` (`mir/dispatch.ts`).

## Alternatives

- **Make generic code's `copied()` std's struct wherever any `Copied` is
  shown**, so the compiled clone fits. That would decide by the
  definition everywhere, against 0932's decision (a) that only the shown
  type is std's struct, and it would change every other `copied()`'s JS.
- **Patch `Clone` alone** (send `Copied`'s clone to `clone_value`). That
  leaves `Cloned`, `RepeatN`'s `len` and the free makers wrong, which is
  the cluster the issue's three neighbour-net hits came from.

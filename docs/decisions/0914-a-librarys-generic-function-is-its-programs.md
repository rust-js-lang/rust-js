# 0914. A library's generic function is its program's; a consumer that gives it more compiles its own

Status: Accepted. Amends [0098](0098-destructors.md),
[0289](0289-copy-bounds.md), [0300](0300-drops-by-need.md) and
[0360](0360-the-app-is-a-program.md): a library's public generic function
takes the copies and drops its own crate's calls give it, no more.
Amended (below): a library's trait impls and copies are its program's too,
an impl's supertraits' dictionaries and used defaults among them (#1927),
and amends [0100](0100-separate-crates.md) and
[0185](0185-library-trait-defaults.md); and a consumer gives an export the
copy functions its contract says it takes; and a `Clone` bound, and a
program's `Rc` of a type parameter's value, are what its callers give;
and a binding's result copies nothing; and a namespace's method called
through a value is its library's, never compiled here
([1037](1037-a-module-namespace-is-a-unit-struct-of-its-functions.md),
amended, rd311); and a slice's `concat()` copies
its items alone.

Case ([0262](0262-when-rust-and-js-disagree.md)): C, results change for
JS callers, so Rust's behavior holds for Rust callers, and JS's call is
upstream's. A JS caller calls a library's function as its declarations
say; a Rust caller that gives it a value to copy or drop gets that copy
and drop, by a function of its own.

## Context

A crate another crate uses is a library, whichever package is built (ADR
0360, amended), and a library's public generic function took a copy
function for each `T: Copy` (ADR 0289) and a drop for each type parameter
(ADRs 0098, 0300) a consumer could give a value that needs one, as its
consumers are callers it never sees. So a crate's JS changed when another
crate started using it. React's port added `react-isomorphic` to the
reconciler's dependencies, and `react`'s committed JS became:

```js
export function createContext(defaultValue, TCopy) {
  ..
    _currentValue: TCopy ? TCopy.copy(defaultValue) : defaultValue,

export function useState(initialState, dropS) {
  let dispatcher;
  try {
    dispatcher = resolveDispatcher();
  } catch (error) {
    if (typeof initialState !== "function") {
      dropS?.(initialState);
    }
    throw error;
  }
```

ADR 0289's amendment made the copy function optional, so React's own JS,
`createContext(defaultValue)`, still worked; but the parameters, the
`TCopy ? .. : ..` reads and the `try`s were in the JS that's meant to be
React's, and `startTransition(scope, options, dropFnOnce)` and every hook
with them, none of which a JS caller gives or React writes.

## Decision

**A library's generic function takes the copies and drops its own crate's
calls give it, as a program's does: its JS is the same whether another
crate uses it or not, the one its JS callers call. A consumer whose call
gives it a value to copy or drop that its export takes nothing for
compiles its own of it, from the MIR its library's metadata keeps, beside
its first caller, and calls that.**

```rust
// react
pub fn use_state<S>(initial_state: S, dispatcher: Option<&'static str>) -> (S, &'static str) {
    let dispatcher = resolve_dispatcher(dispatcher);
    (initial_state, dispatcher)
}
// its consumer
dep::use_state(Loud(1), Some("client"))
```

```js
// react's
export function useState(initialState, dispatcher) {
  dispatcher = resolveDispatcher(dispatcher);
  return [initialState, dispatcher];
}

// its consumer's
function useState(initialState, dispatcher, dropS) {
  let dispatcher$1;
  try {
    dispatcher$1 = resolveDispatcher(dispatcher);
  } catch (error) {
    dropS?.(initialState);
    throw error;
  }
  return [initialState, dispatcher$1];
}

function resolveDispatcher(dispatcher) { .. }
```

- **What a call gives more of** (`instances::needed`): for a type
  parameter its body may drop, a value whose drop runs a destructor, as
  the consumer drops it (`drop_runs`), its own type parameter given a drop;
  for a `Copy` bound, a value whose copy isn't itself, its own type
  parameter given a copy; where the export's contract, its `params`, says
  it takes none, `drop` or `copy` (library ABI 8, which adds `copy`).
- **Whether its body may drop one** is read of its MIR: a drop of a place
  that holds one, where it runs or unwinds to from what may throw, not a
  binding that can't (ADR 0301); or a call it's given to that may, a
  function of its library's that may drop it there (asked in turn), or
  any other but a closure's, a `dyn Fn`'s or a fn pointer's, whose own
  code drops what it's given. A value optimized MIR copies where it's last
  used, `copy _1`, is given as one moved is.
- **An instance is the crate's own**: `Foreign::item` has none of it, so
  its calls are of it, its drops and copies are what the crate's calls
  give it, narrowed to those its body uses (ADR 0300), and it isn't
  exported unless another module of the crate calls it. It's named as the
  library names it, `useState`, and placed in the module of the crate's
  that first calls it, its closures with it.
- **What it calls of its library** is the library's export where there's
  one, public, and its own instance where there's none, a private
  function, compiled too; a library function it calls given more, its own
  too, until none more is needed: the pipeline returns the instances it
  needs, `Lowered::Instances`, and the driver lowers the crate again with
  their bodies.
- **Refused**: one that reads its library's private `static` or
  thread-local, of which its library's code has the one there is, which no
  other crate can reach; and one that calls a binding its library names by
  a path relative to that library's own file. Each names the function and
  what it reads, and says what to write.
- **A library keeps its functions' MIR in its metadata**,
  `-Zalways-encode-mir`, which a consumer reads. Optimized MIR keeps a
  drop flag where a value may be moved before a panic, `switchInt(copy _4)`
  in a cleanup: lowered as the `if` of what each way drops, and the flag
  counted read, so its writes are kept.
- **Trait methods and impls are as they were**: a dictionary's callers
  call them, which no consumer can see to compile them for, so a generic
  method takes a drop of each of its own type parameters (ADR 0163), and
  an impl's of each of its own.
- **`@rust-js/std`'s bodies are as they were**: compiled once into a
  package, each takes a drop of each type parameter a consumer could give
  one of (ADR 0561).

## Why

- **It's the JS React writes**, and any library's author: `createContext(
  defaultValue)` and `useState(initialState)`, the same whether another
  crate of the workspace uses them or not.
- **It's the program Rust runs**: what a consumer's value needs, a copy,
  a drop on unwind, is done where Rust does it, by the function compiled
  for it, as Rust's codegen compiles a generic function in the crate that
  instantiates it.
- **A copy can't be made from outside**: two cells a library's body makes
  of one `T` hold one object in JS, which its consumer's change in place
  then changes in both; only the body can copy it. Nor can a drop on
  unwind: the caller can't tell a panic before its value was moved from
  one after.

## Alternatives

- **The dictionaries as trailing optional arguments**, whose absence means
  a JS value, no copy and no drop (ADR 0289's amendment): JS calls them as
  declared, but the parameters, the `TCopy ? TCopy.copy(x) : x` reads and
  the `try`s stay in the library's JS, which differs from its program's.
- **A second entry for Rust callers in the library's module**,
  `useState(initialState)` beside one taking the dictionaries: JS calls
  upstream's signature, but the module gains a function upstream hasn't,
  and the crate's JS still changes when a consumer appears, or carries
  dead code where none does.
- **Per-type instances exported by the library**: it's compiled before
  any consumer, so it can't know their types.
- **Refusing a consumer that gives more** than the library's function
  takes, as ADR 0844 refuses counting an `Rc` a library doesn't: correct,
  but no generic library could be given a value with a destructor or a
  `Copy` struct changed in place, which `drops_by_need`, `copy_given` and
  generic containers do.
- **The workspace's consumers asked first**, the library compiled for
  what they give: a build in two passes Cargo has no order for, and a
  library on npm has consumers no build sees.

## Consequences

- `react`'s JS is the same with the reconciler using it as without:
  `createContext(defaultValue)`, `useState(initialState)`,
  `startTransition(scope, options)`.
- A consumer that gives more has its own copy of what it gives more to,
  beside its code, and its JS reads as the library's does, of MIR alone:
  no comments, and names of what MIR names.
- A crate is analyzed again for each round of instances it needs, which
  only a crate that gives a library's function more pays.
- **What still differs between a library's JS and its program's**: the
  dictionaries of its trait impls a consumer may use, a derive's
  `PartialEq` and `Hash` of a public type and a marker trait's impls, which
  a library emits and exports for its consumers (ADR 0100), as React's
  `fiberHash`, `requestCleanupQueueHash` and `refReactContextUsableT` are;
  and the copies a library makes of its public `Copy` types a consumer may
  change in place (`copies.rs`'s `crosses_crates`, ADR 0052). An impl's
  instance, compiled by the consumer that needs it as a function's is,
  would make the first the program's too. (Amended below: both are the
  program's now.)
- An `Option`'s clone whose payload's clone is the payload is the
  `Option` itself, `element.key`, not `element.key == null ? element.key :
  element.key`, which React's `cloneElement` was in its library's form.

## What holds it

- `test/crates.test.ts`, "a library's generic function is its program's,
  alone or a dependency, and its consumer compiles what it gives more
  of": `test/crates/pairs/program_form`, against native Rust, the
  library's JS built alone and as a dependency the same bytes, called from
  JS as declared, its consumer's own `createContext`, `useState`,
  `resolveDispatcher` and `pairOf`, and the library's `twice`, whose
  contract takes the copy its consumer gives.
- `test/crates.test.ts`, "a library's function its consumer compiles is
  refused where it reads its library's private state"; "a library's
  generic function takes the drops its body uses", `drops_by_need`; "a
  library's Copy bound takes a copy only where one is given",
  `copy_given`; and the pairs and triples, against native Rust.
- `test/bindings.test.ts`, "a binding that can't throw, read before a
  move, leaves nothing to drop": the consumer calls the library's `count`,
  and compiles its own `countUnmarked`.
- Mutations in `scripts/mutations/lower/instances.ts`, and
  `cleanup-flag-unread` (`mir/locals.ts`), `cleanup-flag-refused`
  (`mir/drops.ts`), `instance-imported`, `library-copy-unlisted`
  (`library.ts`), `instance-exported` (`mir.ts`),
  `instance-takes-unused-drops` (`drops/uses.ts`),
  `instance-copies-unasked` (`analysis/mutation.ts`) and
  `library-takes-every-drop` (`analysis/drops.ts`).

## Amendment: a library's trait impls and copies are its program's too

Case ([0262](0262-when-rust-and-js-disagree.md)): C. What a library's own
JS does is its program's; what its consumer's Rust needs more of, a
dictionary, a copy, the consumer's code does, as Rust's.

What this decision left a library writing for its consumers, which its
program didn't, still changed a crate's JS when another started using
it. React's port added `react-isomorphic` to the reconciler's
dependencies, and `react`'s committed JS gained, of dictionaries no code
of React's asks for:

```js
// ReactHooks.js
export function refReactContextUsableT(dropT) {
  return $traitImpl($refReactContextUsableT, [dropT], () => ({}));
}
// ReactStartTransition.js
export const fiberHash = { hash: fiberHash_hash, hashSlice: $hashSlice(fiberHash_hash) };
export function fiberHash_hash(fiber, state, HHasher, dropH) { .. }
```

and `ReactTaintRegistry.js` its `requestCleanupQueuePartialEq` and
`requestCleanupQueueHash`. A library also exported each trait impl's
method, `export function digitPartialEq_eq`, which its program doesn't,
and copied a public `Copy` type, a tuple and a `Vec` wherever it read one
(`copies.rs`'s `crosses_crates`), as a consumer might change it.

**A library's JS is its program's: it writes and exports what its program
does, and its manifest lists what its JS exports. What a consumer asks
of it that its JS hasn't, the consumer compiles from the library's MIR,
as it compiles the generic functions above:**

```rust
// dep
pub struct Digit(pub u32);
impl Hash for Digit { fn hash<H: Hasher>(&self, state: &mut H) { (self.0 % 10).hash(state); } }
pub fn hash_of<T: Hash>(value: &T) -> u64 { .. }
#[derive(Clone, Copy, Debug)]
pub struct Spot { pub x: i32 }
pub fn first_spot(spots: &[Spot]) -> Spot { spots[0] }
// app
dep::hash_of(&dep::Digit(1));
let mut spot = dep::first_spot(&spots);
spot.x += 10;
```

```js
// dep's: its program's, and the same as a dependency
export function firstSpot(spots) {
  return $index(spots, 0);
}

// app's
const digitHash = { hash: digitHash_hash, hashSlice: $hashSlice(digitHash_hash) };
function digitHash_hash(digit, state, HHasher, dropH) {
  HHasher.writeU32(state, digit[0] % 10);
}
function firstSpot(spots) {
  return { ...$index(spots, 0) };
}
hashOf([1], digitHash);
```

- **An impl its JS doesn't make** (a derived `Debug` or `Hash`, a
  `Hash`, a marker's, a `PartialEq` of a type equal only to itself, an
  operator's: what a program writes only where its code asks for it), or
  doesn't export (a private trait's), **is the consumer's**, where its
  lowering asks for it: its dictionary, `dictionary`, a call of one of its
  methods, a drop of its type. Lowering asks (`Foreign::compiles`, the
  crate's `asked`), the pipeline returns what was asked,
  `instances::asked`, the impl with each of its methods, and the driver
  lowers the crate again with them, beside where each was first asked.
  Of an impl, only what the consumer uses is written: `labelDebug_fmt`,
  not `labelDebug`.
- **The method of an impl whose dictionary it exports is called through
  the dictionary**, `strToKebabCase.toKebabCase(title)`, `hourDisplay.fmt(
  hour)` (`Foreign::through_dictionary`, `dictionary_entry`), where it's
  called as the method is: one with no type parameters of its own, given
  what it takes as the method takes it; else the consumer compiles the
  impl. The dictionary's manifest item says it may fail where a method of
  it may (ADR 0187).
- **A trait's default a consumer's impl doesn't write** is compiled by
  the consumer, a function over `Self` as ADR 0185 has it, the consumer's
  own: a library writes none.
- **A library function or impl that may copy, or clone, a value of what
  the consumer changes in place is the consumer's** (`instances::Copying`,
  asked where it's referred to, `fn_ref`): of its MIR, a `copy` of a
  `Copy` value of one, a constant of one, a call of std's that makes one of
  what it's given a reference to (`Cell::get`, `clone`, `to_vec`), a call
  of its library's that may, its trait's method resolved, and a closure it
  makes: the least answer that holds, of functions that call each other
  too, `outer` and `inner`. What the consumer changes is its `mutated` types and changed
  `Vec`s, matched as `copies.rs` matches them (`instance_of`), and what
  holds one by value (`copies::may_hold_changed`), not behind a reference,
  a pointer, an `Rc` or a std type of a lifetime. The library's own copies
  are its program's: what its own crate changes. `@rust-js/std`, compiled
  once for every consumer, still copies what any may change, and exports
  all they may reach (ADR 0561).
- **What an instance asks is the consumer's own**: its type facts (ADR
  0145), its writers' options (ADR 0137); and a write that may fail, of
  its MIR's calls as of THIR's (ADR 0187).
- **A derived serde impl's codec stays exported**, as rust-js writes it of
  its type's attributes, which no consumer sees (ADRs 0077, 0100).
- **A std type's `hash` in optimized MIR** is the writes std's impl makes,
  `HHasher.writeU32(state, digit[0] % 10)`, whatever references its MIR
  has, as its library's own is; and a derive's own type parameter is named
  without its `__`, `dropH`, as its dictionary, `HHasher`, is.
- **Refused**, as above, an instance that reads its library's private
  state: of an impl too, a destructor that counts in a private
  thread-local. The message names what it compiles and why it can't.

### Why

- **It's the JS of the program**, React's own: `react`'s JS built alone or
  as the reconciler's dependency is the same bytes, `git diff --stat
  packages/react` empty after `rust-js build --package react-reconciler`.
- **It's what Rust runs**: a consumer's `Hash` of a library's type is
  that impl's code, compiled for the consumer, as codegen compiles it;
  a copy the consumer needs is made where Rust makes it, in the function
  that reads the value, compiled with the consumer's knowledge of what it
  changes.
- **An exported dictionary's entry is what JS calls**: a JS module using
  the library would call `strToKebabCase.toKebabCase(title)` too, and the
  consumer copies none of the library's code to call it.

### Alternatives

- **Every impl's method exported by the program too**, `export function
  digitPartialEq_eq`: one export more for each impl of every crate, React's
  among them, that its upstream hasn't.
- **Every impl's method compiled by its consumer**: the docs' heck example
  became the whole of heck's `transform`, beside the app's `slug`.
- **Asking which impls a consumer needs before lowering it**: a
  dictionary is asked of evidence, a `dyn`, a drop, a default's body,
  which only lowering finds; asked there, nothing is missed, and a crate
  that asks nothing pays nothing.

### What still differs

- A library whose crate has no destructor and uses no library takes a drop
  of each of its generic impls' and trait methods' type parameters, which
  its program doesn't (`traits::may_have_destructors`), the dictionaries
  callers it can't see call; and its dictionaries have every associated
  constant, which its program's have only where generic code reads one
  (ADR 0176). React's crates, which have destructors and use `shared`,
  differ in neither.
- A library writes its derived serde impls' codecs a consumer can reach.

### What holds it

- `test/crates.test.ts`, "a library's generic function is its program's,
  alone or a dependency, and its consumer compiles what it gives more of":
  `program_form` against native Rust, its library's JS alone and as a
  dependency the same bytes, the consumer's own `keyHash`, `keyPartialEq`,
  `digitHash`, `tagHash`, `tagDebug`, `spotDebug`, `firstSpot`,
  `firstPair`, `spotsFirst_first`, `firstOf`, `outer` and `inner`; `labelDebug_fmt` without
  its dictionary, given its width; `footprint` given its size; the
  library's `digitPartialEq`, `hourDisplay` and `digitDoubled` called
  through; the instance `written` caught where it fails. And "refused where
  it reads its library's private state", of a destructor too; the pairs
  `copy_enum`, `tuple` (a `&mut` of the consumer's copy), `tree` and
  `ref_cells`; `test/cargo-workspace.test.ts`'s library that copies its
  `Point` as its program does.
- The guide's `dependencies.md` example, `strToKebabCase.toKebabCase`.
- Mutations: `instances.ts`' `instance-constant-not-copied`,
  `instance-box-read-copied`, `instance-trait-call-unresolved`;
  `copies.ts`' `library-copies-for-consumers`, `borrowing-std-type-holds`;
  `library.ts`' `library-lists-unexported`, `library-impl-not-compiled`,
  `library-exported-impl-method-compiled`,
  `library-dictionary-entry-unseen`, `library-dictionary-fails-unlisted`;
  `items.ts`' `unexported-library-item-imported`,
  `exported-copying-impl-imported`; `pipeline.ts`'
  `instance-impl-kept-unused`, `asked-instances-ignored`,
  `library-derive-kept-for-consumers`; `display.ts`'
  `instance-writer-options-library`; `traits/calls.ts`'
  `instance-facts-library`; `traits/impls.ts`' `instance-dictionary-exported`;
  `traits/dictionaries.ts`' `unexported-impl-evidence-refused`;
  `mir/dispatch.ts`' `mir-std-hash-dispatched`; `analysis/fmt_failures.ts`'
  `fmt-failing-call-of-mir-unseen`; and those whose code moved.

## Amendment: a derived serde codec is always its library's (#341)

The amendment above leaves derived serde codecs exported, as rust-js
writes them of attributes only the library sees. But a consumer that
changes a value of the type in place, the pilot's frontend its `Problem`,
asked the codec as one that may copy what it changes
(`instances::Copying`), and compiled the derive's body itself, whose
visitor isn't its own: the pilot didn't build. **A derived serde impl's
method is never the consumer's to compile** (`fn_ref`): it makes its
values anew from the text, sharing nothing the consumer changes, and is
its library's exported codec. Not another derive's, `Debug`'s, which the
consumer still compiles where its library doesn't export it. Held by
`test/crates/frontend`'s user read and changed in place, the pilot, and
the mutations `derived-codec-compiled-by-consumer` and
`any-derived-impl-not-compiled`.

## Amendment: a consumer gives an export the copy functions its contract says it takes

Case ([0262](0262-when-rust-and-js-disagree.md)): C, a wrong answer
fixed. A library's `pair<T: Copy, U: Display>` takes no `TCopy` where its
own crate's calls give none, `export function pair(t, u, UDisplay)`, as
above; but its consumer worked out the export's dictionaries as of any
function that isn't the crate's own, every `Copy` bound given one, and
called `pair(1, [2], undefined, wrapDisplay)`: `UDisplay` was `undefined`,
and `UDisplay.fmt(u)` threw where Rust gives `"w2!"`.

**A library's export's `Copy` bound is given a copy function only where
its contract says it takes one** (its parameter's `copy`, ADR 0914's
library ABI 8; `traits::bound_of`), so each dictionary after it is in its
place: `pair(1, [2], wrapDisplay)`. A consumer whose call gives a value
whose copy isn't itself compiles its own `pair`, as before, whose `Copy`
bound its own callers decide.

- `test/cross-crate-items.test.ts`, "a library's export is given the
  dictionaries its contract says it takes", run.
- Mutation `library-copy-bound-recomputed` (`traits.rs`).

## Amendment: a `Clone` bound, and a program's `Rc` of a type parameter's value, are what its callers give

Case ([0262](0262-when-rust-and-js-disagree.md)): N for the program,
which clones and drops as before; C at the boundary, where a JS caller
calls `readContext(context)` as upstream declares it.

React's reconciler reads a context's value under `react`'s unchecked
borrow of its `_currentValue`, a `RefCell<T>` (ADR 0863), and records the
context it read, as upstream's `readContextForConsumer` does:

```rust
fn read_context_for_consumer<T: Clone + 'static>(consumer: Option<&Rc<Fiber>>, context: &Rc<ReactContext<T>>) -> T {
    let value = if IS_PRIMARY_RENDERER {
        context.current_value.borrow().clone()
    } else {
        context.current_value2.borrow().clone()
    };
    let context_item = Rc::new(ContextDependency {
        context: unsafe { js::cast(js::any_of(Rc::clone(context))) },
        ..
```

`ReactFiberAsyncDispatcher`'s `readContext(CacheContext)`, of an
`Option<Rc<Cache>>`, which isn't `Copy`, needs it. It was refused twice:

- **The clone of `T` ran any code**: a `T: Clone` took its dictionary,
  `readContext(context, TClone)`, whose `clone` may be any impl, so the
  borrow held across it might meet another, which `react`'s contract says
  none can: "`react_isomorphic` borrows `ReactContext::current_value`
  unchecked .. holds a borrow of it while code that may borrow it runs".
- **The `Rc` it kept was counted**: an `Rc<ReactContext<T>>` a body owns,
  of a type parameter's value that may have a destructor, is counted
  (ADRs 0494, 0844), where `react` counts none: "this crate counts an
  `Rc<ReactContext<..>>` but `react_isomorphic` counts none" (ADR 0852).

Each answered for any `T`; every `T` the reconciler gives is an
`Option<Rc<Cache>>` or an `Option<&Unknown>`, whose clone is the value
and whose drop runs nothing. As this decision has it, a function is
compiled for what its crate's calls give it, a consumer that gives more
compiling its own.

**A `Clone` bound takes its dictionary as a `Copy` bound takes a copy
function** (`cloned_params`, beside `copied_params`, one rule,
`given_params`): only where a caller of the crate's gives a value that
isn't its own clone, or a function a dictionary may call is cloned of. A
value is its own clone (`clones_itself`) where it's its own copy, but a
closure, which may be cloned apart (ADR 0522); text, `String` too; an
`Rc` or an `Arc` the crate doesn't count, the value it shares (ADR 0023);
and an `Option` of one. Where it takes none, its clone is the value, and
it runs nothing (`CellBorrows`' `called`, asked of the body's owner), so
a borrow held across it meets none:

```js
function readContextForConsumer(consumer, context) {
  const value = isPrimaryRenderer ? context._currentValue : context._currentValue2;
```

A library's export says which of its type parameters take a `TClone`,
`clone`, as it says `copy` (library ABI 9): its consumer gives it only
those, and one whose call gives a value that isn't its own clone where
the export takes none compiles its own (`instances::gives_more`).

**A program's `Rc` of a type parameter's value is counted where a caller
gives that parameter a value whose drop runs a destructor** (its drop
parameters, `drop_params`), not wherever its bounds let it have one: the
two only grow together, as counting an `Rc` may make a value's drop run,
so they're found together until they settle (`analysis.rs`'s
`counted_with`). A library's still counts one of any type parameter its
consumers may give, as their `Rc`s share its counts (ADR 0852).

Both read the program as a whole, as rustc's codegen instantiates it:
what JS gives a `T` is a JS value, its own clone, with no destructor.

- `test/cross-crate-items.test.ts`, "a generic function's clone and its
  Rc are judged by what its callers give": a library's `Context<T>`,
  read and recorded as the reconciler does, `const value =
  context.currentValue;`, no `TClone`, no `strong`, no `$borrow`, run;
  "a library's export is given the dictionaries its contract says it
  takes", `pairClone(1, [3], wrapDisplay)` and `dup([1], { clone: .. })`,
  the library's own; and "a consumer cloning what isn't its own clone
  compiles its own of the function", its copy apart from what it was
  given.
- `test/lowering-field-cells.test.ts`, "a struct's RefCell field holds its
  value whatever else has its type": a `Cursor<Vec<String>>` read, whose
  clone takes the dictionary and is counted.
- Corpus `rc_generic_given_drops`, against native Rust: an `Rc` only
  generic code has, given a `Loud`, dropped by its last clone, and a
  counted `Rc` cloned by a `T: Clone`; `refcell_field_places` and the
  generic cases whose `TClone` is gone, as before.
- Mutations `clone-given-of-its-own-clone`, `string-clone-not-itself`,
  `counted-rc-clones-itself` (`analysis/mutation.rs`),
  `clone-bound-always-given`, `library-clone-bound-recomputed`
  (`traits.rs`), `library-clone-unwritten` (`lower/library.rs`),
  `instance-clones-unasked` (`instances.rs`), `own-clone-runs-anything`
  (`analysis/cell_borrows.rs`), `generic-rc-of-any-param-counted`
  (`analysis/rc_counts.rs`) and `rc-drop-params-unsettled`
  (`analysis.rs`).

## Amendment: std's bodies take the drops their bodies make, as a library's do

`@rust-js/std`'s generic bodies were given a drop for each type parameter
that isn't `Copy`, whether or not they drop one. Every one they drop they
take already, as a library's own function does, from its body's drops and
its crate's calls: without that seeding the committed package, the
corpus, the crates' and the workspace's JS were the same, and its
mutation, `library-generic-drops-nothing`, survived every run. The
seeding and its mutation went.

## Amendment: a binding's result copies nothing

React's reconciler is the first crate to call `shared`'s
`addObjectToProperties` and its kin, and compiled about 600 lines of its
own copy of them instead of importing them: they call
`js::object::keys(props)`, whose `Vec<String>` is a type the reconciler
pushes to, and `Copying` took a call of what the library doesn't compile
that's given a reference and gives a value of such a type for one that
may copy it, as `Cell::get` and `clone` do.

**A binding's call copies nothing** (`Copying::body_copies`): its result
is JS's own value, whatever JS made it of, and no copy of it is the
crate's to make, so the library's JS of it is what its consumer's would
be. Std's calls are asked as before.

Held by `test/cross-crate-items.test.ts`'s "a library's function of a
binding's Vec is imported, not compiled again"; mutation
`binding-result-copies`.


## Amendment: a box its optimized MIR reads through a pointer is the value it holds (#378)

Case: C ([0262](0262-when-rust-and-js-disagree.md)): a consumer given a
library's `vec![t]` with a destructor prints and drops what native Rust
does; before, the compiler panicked.

A consumer that gives a library's generic function more than its crate
does compiles its own copy from the MIR in the library's metadata, the
optimized MIR, not the MIR the crate's own bodies are read from. Two of
rustc's passes there read a box as no body of the crate does:
`ElaborateBoxDerefs` makes each `(*b).x` `_t = copy (b.0: Unique<T>) as
*const T (BoxDerefTransmute); (*_t).x`, and a debug build's UB checks
(`CheckAlignment`, `CheckNull`, `CheckEnums`) test the pointer's address
before it's read. Lowering `b.0`, a field of a box, which is the value it
holds, panicked: `fields of a type without fields`.

- **A box read through that pointer is read as the box**,
  `boxes_read_as_values` in `Mir::new`, of each body not the crate's: the
  pointer is made just before the one statement that reads through it,
  past the others made for that statement, so `(*_t)` is `(*b)` and
  nothing changed `b` between. A pointer used otherwise is left, and a
  box's field read in MIR is refused, never a panic.
- **UB checks are off in rust-js's builds**, as `UbChecks` is read off
  (ADR 0917): they test addresses JS hasn't, and fire only where a
  program's behavior is undefined. A crate's own bodies, read before those
  passes, never had them; a library's MIR now has none either.
- **Not yet**: a value moved out of its box, `*boxed`, whose optimized
  MIR then calls `<Box<T> as Drop>::drop`, and a generic method given a
  destructor where its library's takes none (ADR 0190): each a refusal.

Held by `test/crates/pairs/generic_boxed_drop/`, run as native Rust, and
`test/crates.test.ts`'s "a consumer refuses a library's generic code it
can't compile yet, and never crashes", with the mutations
`optimized-boxes-read-through-pointer` and `ub-checks-in-library-mir`.

## Amendment: a slice's `concat()` copies its items alone

The binding's amendment above lifted half of what made React's reconciler
compile its own copy of shared's `addObjectDiffToProperties`,
`addValueToProperties`, `addObjectToProperties`, `readReactElementTypeof`
and `getArrayKind`, about 620 lines with `bbN` labels, where it imports
them. The other half (pt1's trigger): `addValueToProperties` truncates an
array with std's `[&array[..1], &[Some(js::unknown("…"))]].concat()`, a
`Vec<Option<&Unknown>>`, and the reconciler pushes to such a `Vec`, its
memo cache's `memoCacheData.push(newData)`. `Copying` took a call of
std's that makes what the crate changes in place, given a reference, for
one that may copy what it was given, as `clone()` and `to_vec()` do,
whose JS a library may leave the value it was given where its crate never
changes one.

**A slice's `concat()` (`Comb::Concat`, `into_flattened()`'s too) makes
an array of its own, `[...a, ...b]` or `parts.flat()`: what it may share
of what it's given is its items**, each copied as `copies_of` copies its
item type. So a library's function of one copies what the crate changes
only where its items may hold that, `holds(item)`: `Option<&Unknown>`
doesn't, and `addValueToProperties` is imported; `Vec<u32>`s the crate
pushes to do, and a library's `[a, b].concat()` of them is compiled
again, its copies of them the crate's. Case N
([0262](0262-when-rust-and-js-disagree.md)): the crate's JS is what it
was, only where it's compiled changes.

Held by `test/cross-crate-items.test.ts`'s "a library's function of a
concat is imported, unless its items are what the crate changes", run:
the `Vec<u32>`'s push leaves what the library was given as it was;
mutations `concat-copies-its-array` and `concat-items-unasked`
(`instances.ts`).

## Amendment: a binding's static is JS's

Case ([0262](0262-when-rust-and-js-disagree.md)): none; the instance reads
the global its library's code reads.

React DOM's call of the reconciler's generic `runWithFiberInDEV`, which
it compiles itself, was refused as reading `shared::environment::__DEV__`,
"private to its library", though it's `pub` (gap rd75): the check took
every `static` no library item is of as its library's own, and an
`extern` block's static, a binding, is none, as it has no JS of its own.

**A binding's static, an `extern` block's, is read by the instance as its
library's code reads it**, `__DEV__`, a global's name; **one its library
binds to a module by a path relative to that library's file,
`#[link_name = "./stack.js#limit"]`, is refused**, as a binding called so
is: "but it reads `dep::LIMIT`, which its library binds to `./stack.js`".
Held by `test/crates.test.ts`' "a library's function its consumer compiles
is refused where it reads its library's private state" (`dep::unbounded`,
of `Infinity`, and `dep::limited`), and mutations
`instance-binding-static-private` and `instance-relative-static-read`.

## Amendment: a `()` given is the export's where nothing boxes it

Case ([0262](0262-when-rust-and-js-disagree.md)): none; the export does
what the copy would.

React DOM's `runWithFiberInDEV(ancestor, () => { .. })` compiled the
reconciler's function itself (gap rd75b), where upstream imports it from
`'react-reconciler/src/ReactCurrentFiber'`: its `()` arguments may look
like `None`, and the reconciler's own calls give none, so its export takes
each `Some` of them unboxed (ADR 0051, amended). But it makes no `Some` of
them. **A call giving what may look like `None` to a type parameter its
export takes unboxed compiles its own only where the function may make a
`Some` of it** (`instances::body_may_box`): an `Option` of what holds one
is the type of a place in its MIR or a closure's it makes, or it gives one
to its library's function that may, or to std's, which may. Not to a
binding, nor to a closure, a `dyn Fn` or a fn pointer, which take it as
their maker's code gives it. `wrapped(())`, `Some(value)`, is still the
consumer's own, boxing it.

And a copy compiled for another reason is refused where **it sets its
library's module variable**, a thread-local its library makes `export let`
(ADR 0270, amended), by `set`, `take`, `replace`, `with_borrow_mut` or
`with`: JS can't assign an import, and the copy threw `TypeError:
Assignment to constant variable.` where Rust runs, a wrong answer found
here. "but it sets `dep::LAST`, its library's module variable, which JS
lets only that module set".

Held by `test/crates.test.ts`' two-crate case `generic_given_unit`, against
native Rust, and its "a library's generic function given what may look like
None is its export where it makes no Some of it", which reads the import;
"… private state", `dep::remember(4, Loud(7))`; and mutations
`instance-unit-given-copied`, `instance-box-unseen` and
`instance-sets-library-variable`.

## Amendment: a closure holds the values it captures, takes or gives

Case ([0262](0262-when-rust-and-js-disagree.md)): none; the export does
what the copy would.

React DOM's `runWithFiberInDEV(instance, executeDispatch, event,
listener, currentTarget)` and validateDOMNesting's `runWithFiberInDEV(
ancestor, () => { .. })` still compiled the reconciler's function
themselves (gap rd85), a copy of its MIR with a `bb12:` label and six
drop flags, where upstream imports it. The port's calls give its
five-argument form `()`s, and `body_may_box` found it may make a `Some`
of them: its `CURRENT.with_borrow(|current| current.clone())` gives std,
which may, a closure, and a closure's type is of each of its maker's type
parameters, `A0` to `A4` and `T`, so it took the closure for a holder of
their values. It holds none: what it reads of them is what it captures,
and what it's given or gives back.

**A value of a closure's type holds one of its maker's type parameter
only where its captures, its parameters or its result do**
(`instances::holds_param`), so giving std that closure gives it no `()`,
and the five-argument form is the reconciler's export. A closure that
captures one, `move || callback(arg0, ..)`, still holds it; one it makes
is asked of its own body as before, and `wrapped(())` is still the
consumer's own.

Held by `test/crates.test.ts`' two-crate case `generic_given_unit`, which
now has React's five-argument form, its guard and its `with_borrow`,
called both ways, against native Rust, and its "… makes no Some of it",
which reads the import and `runWithFiberInDev(fiber, executeDispatch,
"click", "onClick", "button")`; and mutation
`instance-closure-holds-its-makers-params`.

Not yet: a copy that is needed, of one given a value with a destructor,
is printed from optimized MIR, its drop flags of each `()` it's given
kept, and its cleanup tests them nested, a branch for each, growing as
two to the power of their number (#394).

## Amendment: its optimized MIR's drop flags settled as rust-js's own (#381)

A consumer's copy of `dep::hold<T>(t: T) { let v = vec![t]; .. }`, from
the library's optimized MIR, kept the drop flag rustc's own elaboration
gave `t`, `_9 = const false; _9 = const true; Box::new_uninit(); _9 =
const false;`, as `const value = false;` and a `catch` testing it, `if
(value) { dropT?.(t); } throw error;`, where the crate's own copy, of the
drops rust-js elaborates, has neither. **Each `bool` of a body only ever
set to a constant and only tested, a `switchInt` of it alone, is one of
its drop flags** (`drops::constant_flags`), which `tidy`'s flags settle as
they settle rust-js's own (ADR 0372): its test where it's known goes, a
`try` whose `catch` then only throws on is no `try`, and a flag nothing
reads goes with its writes. Case N: what a value set only to `true` or
`false` reads is known where nothing between sets it; one lent, `&mut`,
or read otherwise is none. Held by `test/crates.test.ts`'s
`generic_boxed_drop` pair against native Rust, `dep::given`'s flag, of a
value moved on one path, still tested where it isn't known and dropped
by a panic, and the mutations `constant-flags-*` (`mir/drops.ts`).

The same settles React's `runWithFiberInDEV`'s copy (#394): its optimized
MIR's cleanup tested a flag of each argument, a `()`'s drop of nothing
joining both ways of each test, which each `catch` nested 2^k ways,
about 450 lines; none is tested now. Held by the `generic_flags_given`
pair against native Rust.

## Amendment: a copy of what the library changes too is its library's (rd606)

React's Flight client entries call react-client's exports, `close(response)`,
`getRoot(response)`, `processStringChunk(..)`, each a plain `pub fn` its
JS exports. react-server-dom-webpack compiled each itself and was refused,
as `close` reads react-client's private `DEBUG_CHANNEL_REGISTRY`: the
consumer changes a `Vec<Option<&Unknown>>` in place, a debug info list it
pushes to, and `close` reaches `ReactPromise::new` and `create_element`,
which clone one, so `instances::Copying` said `close` "copies what this
crate changes in place". But react-client changes those lists in place
too, so its JS copies each clone, as Rust does: nothing its JS shares
could be what the consumer then changes.

**A library function copies what its consumer changes, and so is the
consumer's, only of what the library doesn't change itself**: a library's
contract says what its code changes in place, `changed`, the shapes of
its `mutated` types and changed `Vec`s (`copies::Changed`), as it says what
its `Rc`s count (ADR 0852); `Copying` asks, of each body, what the crate
changes that the body's library doesn't (`Foreign::changes`). A contract
of a compiler that wrote no such fact says none, so its consumer compiles
its own as before.

- Case N ([0262](0262-when-rust-and-js-disagree.md)): the library's JS
  copies each value of a type it changes where Rust does, so importing it
  gives the consumer what its own copy would.
- Held by the `program_form` pair (`test/crates.test.ts`): `firstNotch`,
  which copies a `Notch` its library changes in place too, is imported,
  `Dep.firstNotch(notches)`, and the consumer's change of the copy is its
  own, against native Rust; `firstSpot`, of a `Spot` the library never
  changes, is still the consumer's; and by the `tree` pair, whose `Tree`
  the library changes too, and whose `potSize` reads a `Pot` it never
  changes through a `Box`, both imported. Mutations `library-changed-unshared`
  (`lower/instances.ts`) and `library-changed-unwritten` (`lower/library.ts`).

## Amendment: an operator of a library's type is called through the dictionary it exports (#468)

Since ADR 0477's amendment (ab401359e), a library writes an operator's
impl, and the other impls only generic code reads a dictionary of, only
where it's reached. rust_decimal's `impl Mul for Decimal` is reached by
its dictionary alone, `CheckedMul`'s supertrait, so its JS exports
`decimalMul = { mul: decimalMul_mul }` and no `decimalMul_mul`. A
consumer's `a * b` of two `Decimal`s, of known types, went to std's
operator, written in place, which has none for a struct: "calling
`std::ops::Mul::mul`". Its impl isn't one the consumer compiles, as its
dictionary is exported (`Foreign::compiles`), and `impl_call`'s route
through that dictionary (`dictionary_entry`) wasn't asked of an operator's
call.

**An operator's or a conversion's call of known types that resolves to a
library's impl's method its JS reaches only through the impl's exported
dictionary is called through it, `decimalMul.mul(a, b)`**, as `impl_call`'s
calls are; one its JS exports by name is called by it, as before.

- Case N ([0262](0262-when-rust-and-js-disagree.md)): the library's own
  method, called through the dictionary it exports.
- Held by `test/crates/pairs/operator_through_dictionary`, against native
  Rust, and the crate corpus's rust_decimal probe, which runs the same as
  native. Mutation `operator-through-dictionary-refused`
  (`lower/traits/calls.ts`).

## Amendment: a struct of no fields its optimized MIR names as a constant is made (#474)

Since this ADR's first amendment (9e9295569), a consumer of base64 compiles
`Engine::encode`, a trait's generic default, and the function inside it,
from base64's optimized MIR. There `&mut buf[..]` indexes by `const
RangeFull`, a value of a struct of no fields, `ConstValue::ZeroSized`,
where the crate's own MIR says the same `..` as a struct made. A value tree
of a std struct says nothing of its JS (`const_js_by` gives none of one that
isn't its fields), so base64's probe was refused, "this constant, from its
MIR".

**A struct of no fields that a body's MIR names as a constant no value
tree says is what making one is, `adt_value`'s, as of an aggregate of it**:
the JS is the same of a library's optimized MIR as of the crate's own.

- Case N ([0262](0262-when-rust-and-js-disagree.md)): a value with no
  fields, made as Rust makes it.
- Held by `test/crates/pairs/unit_struct_of_instance`, against native Rust:
  a consumer calls a library trait's generic default whose inner function
  indexes by `..` and gives a unit struct; and the crate corpus's base64
  probe, which runs the same as native. Mutation
  `mir-const-unit-struct-refused` (`lower/mir/operands.ts`).

## Amendment: a library's constructor given as a function is made in place (#476)

A function as a value asked first whether it's a library's that its
manifest doesn't list (`Foreign::unlisted`), then whether it's a
constructor. A manifest lists no constructor, so a library's was refused,
"`dep::Wrap` isn't one of the items `dep`'s manifest exports": a
consumer's `.map(dep::Wrap)` of a public tuple struct, and since this
ADR, the `.map(Self)` of smallvec's private `ConstNonNull::new` in code
its consumer compiles from smallvec's MIR, which kept smallvec's probe
from running.

**A constructor given as a function is the arrow that makes its value,
`(value) => [value]`, whichever crate's it is** (`constructor_value`), as
the crate's own is: it reads nothing of the library's JS.

- Case N ([0262](0262-when-rust-and-js-disagree.md)): the value is made
  as Rust makes it.
- Held by `test/crates/pairs/library_constructor_value`, against native
  Rust: a consumer compiling a library function whose private struct's
  `new` gives `.map(Self)`, and its own `.map(dep::Wrap)`. Mutation
  `library-constructor-value-unlisted` (`lower.ts`).

## Amendment: what a consumer compiles of a library is written where its code reaches it (#483)

Case ([0262](0262-when-rust-and-js-disagree.md)): none; what's written
and never called changes no result. A consumer's call of a library trait's
generic default of the library's own impl, base64's `Engine::encode` of
its `GeneralPurpose`, asked for the default where the call was first
lowered (`fn_ref`, `Foreign::compiles`); lowered again with it, the call
was made through the dictionary the library exports, the pair
`unit_struct_of_instance`'s `lettersEngine.encode(..)`, as this ADR's first
amendment has it. The default it had compiled was still written, and what
it calls: base64's probe held `engine_encode`, `engine_decode` and
`engine_encodeString`, their `inner`s and `encodeWithPadding`, and the
pair `engine_encode`, `inner`, `fill` and a `Debug` impl's `fmt`, which
nothing called. Only the impls compiled here were written where reached.

**What a consumer compiles of a library, an impl, its methods or a
function, is written where the consumer's own code reaches it**
(`pipeline/reached.rs`'s `written_where_reached`, of `Foreign::is_instance`):
what's reached through each item's uses from what the crate writes of its
own, as an impl compiled here was. One the crate's call reaches, by its
name or through a dictionary of the crate's own impl, is written as
before. The rule for impls is that rule now, not one of its own.

- Asking less instead, each call lowered as it will be in the round with
  its instances, would need lowering to know which of its forms it takes
  before the instances it may call exist: the form is chosen once they do.
  What's never reached is the one answer, whatever asked for it.
- `test/crates.test.ts`'s "a library's function a consumer compiles is
  written where the consumer's code reaches it": the pair
  `instance_through_dictionary`, a library's `Dog`'s generic default
  `shout` called through `dogShout.shout(..)`, neither it nor its private
  `loud` written; and `unit_struct_of_instance`, whose consumer's own impl
  `Upper` calls the default it compiles, `engine_encode`, `inner`, `fill`
  and `markerDebug_fmt` written and run against native Rust. The crate
  corpus's base64 probe runs the same as native, with none of the
  `Engine` defaults it called through the library.
- The mutation `instance-impl-kept-unused` (`lower/pipeline/reached.ts`)
  takes the rule away of impls and functions alike.

## Amendment: a closure capturing nothing made into a struct is found as its operand (#795)

Since f73daa2c5 (#736), `foreign_bodies` finds the closures a body makes in
two ways: a closure aggregate, and a closure a constant's type holds. It no
longer walks each local's type. But its `visit_rvalue` didn't walk on into
the operands of what it visited. A closure capturing nothing is a value of
no size, and where it's made into a struct's field, optimized MIR gives it
as a constant operand of the struct's aggregate:
`ScopeExitGuard { value: .., data: .., f: const ZeroSized: {closure} }`,
arrayvec's in `extend_from_iter`. That operand was never visited. Before
f73daa2c5, the local walk found the closure by the guard's type. After it,
a consumer compiling `extend_from_iter` itself (`ArrayVec<String, 4>`'s
`collect`) refused arrayvec's probe with "this closure, from its MIR".

**Each rvalue's operands are visited, so a closure is found wherever its
body names it as a constant**: in a call, and in an aggregate, a struct's
or a closure's own captures alike.

- Case N ([0262](0262-when-rust-and-js-disagree.md)): this is which bodies
  are compiled, and no observable difference follows from it.
- `test/cross-crate-items.test.ts`'s "a library's closure capturing
  nothing, made into a struct's field, is compiled by its consumer" holds
  it. There, a library's generic `cloned_all` makes a drop guard of a
  `move` closure that captures nothing. Its consumer compiles its own
  `clonedAll`, because what it clones isn't its own clone, and runs it.
  Without the fix, that crate is refused with arrayvec's message.
  `bun scripts/crate-corpus.ts --check arrayvec` holds the probe, which runs
  the same as native again.
- Mutation `closure-in-aggregate-operand-unfound`
  (`lower/analysis/foreign_bodies.ts`).

## Amendment: what copies is walked once a function (#884)

`Copying` kept the answer of a function that read none still being
asked, so of functions that call each other only the first asked was
kept, and each of the others was walked again from each way to it:
React's Flight servers spent minutes there. It's Tarjan's walk now: one
asked while it's still being asked answers what the first of them will,
and all are kept with the first's answer, each walked once (ADR 1100).
The answer is the least that holds, as before. Mutation
`copies-settled-alone` (`lower/instances.ts`).

## Amendment: another crate's closure, read from where it's made (#840)

A library's generic code its consumer compiles makes closures of the
library's own, itertools' `Product::next`'s `.map(|a| (a.clone(), elt_b))`
and `kmerge`'s `head.map(|h| Self { head: h, tail: it })`. Holding a value
with a destructor, an item of the consumer's, each was refused as "a
closure that holds part of a value with a destructor": whether a closure
takes what it holds whole was asked of rustc's `closure_captures`, which
gives the crate's own closures alone.

What a closure's drop drops was already read from where it's made, the
MIR its maker is lowered from (`drops::closure_made`), another crate's
too. So whether it takes them whole is too: `drops::types::foreign_takes_whole`
finds, in its maker's `optimized_mir`, the `Aggregate(Closure(..))` that
makes it, and it takes them whole where each operand it moves of a type
that drops is a whole local, `move _n`; a part, `move (_3.0)`, or no
aggregate found, stays refused. A library rust-js compiles refuses a
closure of its own that takes a part already, so a part here is std's,
of its MIR.

itertools' probe is refused at 9 places now, each a type fact of a type
parameter's (#934's and its kind); the two closures compile. Held by
`test/crates/pairs/closure_of_another_crate`, a library's iterator whose
`next` gives its item to `Option::map`'s closure, which `None` drops, of
the consumer's items with a destructor, against native Rust; and the
mutations `foreign-closure-captures-unread` and `foreign-closure-drop-refused`
(`lower/drops/types.ts`).

## Amendment: whether a library's item has JS the program calls is one answer (#1023)

Whether a library's item can be reached was asked five ways: of the
manifest's items, of `compiles`, of an instance, or of some of them. One
asked of `compiles` alone, as a library iterator's own `size_hint` was, and
`compiles` is false once the program has compiled the item itself, an
instance. So the first call of the library's `size_hint` made each later
generic ask of it std's `(0, None)`. Now `Foreign::compiled` is the one
answer: an item the manifest exports, one the crate compiles itself, or
one it already has. A drop's, an impl's dictionary's, `is_rust_fn`'s and
`writes_size_hint`'s questions each ask it. A trait default's call doesn't:
one whose impl's dictionary the library exports is called through it
(`through_dictionary`), the instance aside. Thirty-seven of
#1023's forty library rewrites run as native. Pair test
`library_iterator_own_size_hint`, mutation `compiled-not-an-instance`.

The last three, amended with the next two answers:

- **An impl's own method its exported dictionary holds is called through
  it wherever it's called.** The crate's own impl's method a call resolves
  to is called before std's recognitions of the call; a library's that its
  JS reaches only through its dictionary was called through it only of an
  operator, so `Picky(1, 'a').max(..)` of an own `max` and `A(1) != B(2)`
  of an own `ne` ran std's `max` and `!eq`. `dictionary_entry` is asked
  where the crate's own is, `pickyOrd.max(a, b)`, `aPartialEqB.ne(a, b)`,
  and the operator's own ask of it is gone.
- **Whether a library's impl copies what the crate changes asks its
  trait's defaults too.** `Copying::copies` of an impl walked the methods
  it writes, not the defaults its dictionary holds, so a generic default's
  `h.clone()` of a `Holder<T>` whose `T::Item` is a `Vec` the crate
  changes was the library's `(h) => h`. A derive the default calls is
  asked as std's, of the caller's types, rust-js writing it in place, and
  a field's type as the caller's bounds say, `T::Item` a `Vec`. The crate
  compiles `sTr` itself and calls it through its own dictionary, as #483
  calls a default. The contract holds: a consumer's changes are its own,
  and it compiles what of a library copies them.

- **Whether an impl's method may fail is its library's answer, wherever
  it's compiled.** A method whose dictionary entry takes `&mut self` boxed
  is one the crate compiles itself, a writer's `write_str`, and `fails`
  asked `item`, which lists no instance, so its `fmt::Error` was thrown
  where Rust gives an `Err`. It reads the manifest's listing of the impl.

Pair test `library_own_methods_through_its_dictionary`; mutations
`own-method-through-dictionary-skipped` (`lower/traits/calls.ts`),
`fails-of-an-instance-unlisted` (`lower/library.ts`),
`impl-defaults-unasked`, `derive-asked-as-its-library`
(`lower/instances.ts`) and `held-field-unnormalized` (`lower/copies.ts`).
#1023's forty library rewrites all run as native.

## Amendment: a writer given more options than its library's JS takes (#1026)

Case ([0262](0262-when-rust-and-js-disagree.md)): R. Results changed:
whether a crate's writers take their `Formatter`'s options, and whether an
integer's `{:?}` may be hex, is answered crate-wide, of what its own code
formats (ADRs 0137, 0559). A library whose code passes no `{:>4}`,
`{:#?}` or `{:x?}` wrote writers that take none, and its consumer's
`{j:>4}`, `{j:#x}`, `{:#?}` of a debug builder and `{:x?}` were dropped.

The contract holds: a library's JS is its program's alone, and a consumer
compiles what it gives more of. A library's manifest says what its writers
take, `writers_take_options` and now `debug_hex`, and lists
`reads_formatter_options`, its functions that read a `Formatter`'s options:
anything done with one but its text written, `write!(f, ..)`,
`write_str` or `write_char`; `f.width()`, `f.pad(s)`, a debug builder and
`f` given on read them (`analysis/debug.rs`). A consumer whose writers
take what a library's don't compiles its own of each such writer it
reaches, an impl with one among its methods (`Foreign::writes_more`, asked
by `compiles`); a writer that only writes its text, `write!(f, "{:02}h",
..)`, which no width pads in Rust either, stays the library's.
`@rust-js/std` is not asked, compiled once for every program (ADR 0561).

A library's writer given as a value to a compiled one, `quoted` as a
`fn(&u32, &mut Formatter)`, is its import, which a pointer's call gives the
options a writer's caller gives, one that takes none leaving them, as the
crate's own is given by name; it was the arrow of its call as MIR's, which
took the `Formatter` for a `&mut` cell. A refusal of what a compiled writer
can't reach names what it was given: "a writer given a placeholder's
options, `{:>4}` or `{:#?}`, which its library's JS doesn't take", one
answer (`compiled_because`) of why a function is compiled here, which
each refusal's message asks.

Pair tests `library_writers_given_options` (a callback writer, a builder
stepped in a loop, a writer that only writes) and
`library_writer_given_debug_hex`; the private-state refusal test's
`dep::Shown`; mutations `writer-given-options-the-librarys`,
`writer-given-debug-hex-the-librarys`, `writer-reading-nothing-compiled`
(`lower/library.ts`), `formatter-options-never-read`,
`formatter-written-reads-options` (`lower/analysis/debug.ts`),
`library-writer-value-a-call-arrow` (`lower.ts`) and
`writer-refusal-unnamed` (`lower/instances.ts`). #1026's nine library
rewrites run as native.

## Amendment: what a call gives more of, by its items, its owned parameters and a pointer's drop (#1031)

Case ([0262](0262-when-rust-and-js-disagree.md)): R. Results changed:
whether a call gives a library's function a value to drop its export
takes nothing for asked only its type parameters, of what they are
themselves, and whether the function's body may drop one asked only what
its calls are given that owns one. Three ways a value with a destructor
went undropped:

- **A std associated type's slot.** `second(Gen(0))`, an iterator of no
  destructor whose `Item` is a `Loud`, gave the export no drop for
  `I::Item` (ADR 0489's slot), which it takes none for. `gives_more` asks
  each of the callee's `drop_items` too, instantiated and normalized, of
  the caller's own slot or a type that drops (`items_given_drops`); and
  `body_may_drop` takes a call of a library's function whose item slots,
  instantiated where it's made, hold the parameter as one that may drop
  it, `second(made)` of an `M: Iterator<Item = T>`.
- **A type owning the caller's parameter.** A closure holding a `Vec<K>`,
  given `boxed`, gave it nothing where the caller is given a drop for `K`:
  a given type naming a parameter now drops as one of those it owns does.
- **`ptr::drop_in_place::<T>(p)`**, which drops what `p` points to, a
  `*mut T` owning none: it drops `T`, as `classify` names it.

Pair test `library_drops_its_consumer_gives`; mutations
`items-given-drops-unasked`, `owned-param-given-no-drop`,
`drop-in-place-drops-nothing`, `item-slot-callee-drops-nothing`
(`lower/instances.ts`).

## Amendment: single forms read across crates as their library reads them (#1032)

Case ([0262](0262-when-rust-and-js-disagree.md)): R. Results changed.
Seven answers a consumer gave of a library's items otherwise than the
library's own compile did:

- **A class's constant is its prototype's** (ADR 0761), a library's as
  the crate's own: `Counter.prototype.limit`, where `Counter.limit` was
  undefined.
- **A dictionary's entry isn't the method it calls where its trait's
  signature names an associated type of `Self` bound by `Iterator`**, `fn
  numbers(&self) -> Self::Iter`: the entry gives generic code its form, a
  JS iterator of a `Range`, so a concrete call compiles the impl here
  (`dictionary_entry`); heck's `Self::Owned`, of no other form, is called
  through its entry as before.
- **A library's `#[track_caller]` function as a `fn` pointer** is given
  where it's defined, as the crate's own is (ADR 0427), not where it's
  made a value.
- **What a library's public function gives behind `impl .. + Clone`** is
  cloned by its consumers, so the library's compile makes it so
  (`cloned_types`' `given_out_clone`): a closure with its clone.
- **`body_may_drop` takes a `&mut` to what holds `T`**, `slot.renew()`, and
  a call given what holds `T` by value, `discard(slot)`, as one that may
  drop it: `renewed<T: Default>` and `wipe<T>` are compiled here, given a
  `Loud`, and drop the old value. The generic method given a destructor
  through `&mut self` that was refused, `Bag::<T>::clear`, now compiles
  and runs as native.
- **A closure that captures nothing, held in a local optimized MIR never
  writes**, its value of no size, is made where it's read (`&_2`), as its
  constant is, where it was `_2(x)` of nothing.
- **A library's blanket impl's entry** gives its `&mut self` box as it
  is, read of its signatures as the crate's own (`entry_unboxes`), so
  `&mut c as &mut dyn Reset` writes `c` in place.

Pair test `library_singles_across_crates`; mutations
`library-class-const-static` (`lower/items.ts`),
`entry-of-own-type-as-method`, `library-entry-unboxes-unknown`
(`lower/traits/impls.ts`), `library-located-fn-value-a-call-arrow`
(`lower.ts`), `library-given-out-clone-unseen`
(`lower/analysis/clones.ts`), `lent-mut-drops-nothing`,
`callee-given-holder-drops-nothing` (`lower/instances.ts`) and
`unwritten-closure-local-unmade` (`lower/mir.ts`). The two of #1032 left,
`class_trait_field_lent` and `refcell_borrow_while_mut`, are a library's
`RefCell` borrows a consumer may hold, which its own compile counts none of.
They're settled in ADR 0863's amendment of #1032: `refcell_borrow_while_mut` is
rd360's decided difference, and `class_trait_field_lent` is refused. Its
method `Holder::slot`, a class's trait method that gives its field, has no
JS of its own (rd304), so the library's manifest no longer lists it
(`classes::gives_its_field`); its consumer compiles it itself.

## Amendment: a closure an instance makes of an inlined function is placed where the instance is (#1029)

A library's MIR is optimized: `fold_with` calls `joined`, which rustc
inlined, so `fold_with`'s body makes `joined`'s closure itself. Its
consumer, compiling `fold_with` given closures that drop, found that
closure's body, as it finds each closure a body makes, but placed it by
its typeck root, `joined`, which no module of the consumer's holds: a
panic, "a crate given std's bodies has no module for
metamorph_lib::joined::{closure#0}". Each closure a body found makes is
placed where what made it is (`foreign_bodies`' makers,
`instance_bodies`), and `Instances::module` finds it as itself where its
root isn't an instance. What it then asks is asked as of any closure;
here what it holds is refused for now, a closure holding a value with a
destructor given away before it's called, as a refusal and no panic.
Held by the pair `closure_made_by_an_inlined_function` of
`test/crates/refused/` and the mutations
`closure-of-an-inlined-function-made-by-none`,
`closure-of-an-inlined-function-unplaced` and
`closure-placed-by-its-root-alone`.

And a library's declarations ask a `&mut`'s and a `dyn`'s form of its
item's context (ADR 1086, #619): a function's erased type parameters,
`impl FnMut(&mut U)` of `front`, were asked before its context was the
function's, of the module's, the crate root's, whose environment is no
item's, a rustc ICE, "generics_of: unexpected node kind". An item's
declaration is entered once (`Declarations::enter`): its context first,
then what it erases. Held by the pair `library_signatures_asked_of_their_items`
and the mutation `item-erased-asked-of-the-module`.

## Amendment: a function whose JS merges what its consumer compares (#1052)

Case ([0262](0262-when-rust-and-js-disagree.md)): R. Results changed. A
crate decides how it represents an identity from what it reads itself. One
that compares no function's identity makes an `Rc<dyn Fn>` of a cloned
closure uncounted, the closure itself (ADR 0959). It also makes a closure
the function it passes on to: one that converts what it passes on (ADR
0605, amended), one that passes on to a scope struct's method (ADR 1043),
and one an `Rc` is made of (ADR 0959, amended). Two `Rc::new`s and two
boxes are then one JS function. A library's consumer that compares them,
with `Rc::ptr_eq` or `ptr::addr_eq`, got `true` where Rust promises
`false`. The metamorphic net's `library` rewrite found it, in
`rc_fn_ptr_eq_of_cloned`, `rc_of_an_impls_parameter_counted_as_any` and
`closure_converting_identity_read`.

The contract holds (the user's decision, 2026-11-09): a library's JS is
its program's alone, and a consumer compiles what it takes more of. The
library's manifest lists `merges_identities`: each of its functions whose
JS may give one function where Rust makes two, and each of its functions
that names one, followed through the crate's own namings (`library::merging`).
Two owners say which functions merge. `counted_rcs` gives `Counted::merges`,
the functions that make an `Rc<dyn Fn>` it doesn't count of what another
may be made of too. The lowering records `merges_identities` in a
function's `Dependencies` wherever passed-on (`passed_on.rs`, `mir/rvalues.rs`)
makes a closure that function only because the crate reads no identity.

A consumer that reads a function's identity compiles its own of each
listed function it reaches, and of an impl one of whose methods is listed
(`Foreign::merges_identities`, asked by `compiles`). It reads an identity
where it compares an `Rc<dyn Fn>` or holds a raw pointer to a `dyn Fn`:
`rc_counts::reads_fn_identity`, the same test `counted_rcs` makes
(`identity_read`). In its own compile, MIR's, each closure keeps its arrow,
as no THIR says it passes on. Its `Rc`s are counted where it compares
them, as `counted_rcs` now reads what a body of MIR alone makes another
`Rc`'s (`owners_made_others`, which reads its boxes too since #1053). Such a function doesn't hand the crate its
library's uncounted `Rc`s, so `Reached` skips its signature
(`merged_here`). For a trait's method, it checks the impl's method the
call resolves to. In generic code, where the call resolves to none yet,
it checks each other crate's impl of that method.

A consumer that compares no identity calls the library's JS as before.
The library's JS is unchanged: React's port regenerates with no new
difference. A refusal of what such a function can't reach says why it's
compiled here: "one whose JS may give one function where Rust makes two,
which this crate compares". Library ABI 21.

What it doesn't cover, refused or a difference as before:

- A value of a library's type that holds a merged function, made by
  library code the consumer doesn't reach by name. One example is a
  `dyn Trait`'s method its JS gives the crate.
- A consumer that counts an `Rc<dyn Fn(A)>` because its own compile of a
  listed function makes one counted, while another library function hands
  it one uncounted. That stays the refusal of ADR 0852.

Pair `library_identities_kept_apart`, and the test "a library's functions
that may merge what its consumer compares are compiled by that
consumer", with its refusal `identity_merged_reads_private_state`.
Mutations: `crate-reads-no-fn-identity`,
`uncounted-rc-of-a-clone-merges-nothing`, `rcs-an-instance-makes-unseen`
(`lower/analysis/rc_counts.ts`); `merging-function-hands-its-rcs`
(`lower/library.ts`); `merging-function-the-librarys`,
`merging-unlisted-of-its-callers`, `merging-closures-unlisted`,
`merging-impl-method-unresolved`, `merging-impls-of-generic-code-unasked`
(`lower/library/compiled_here.ts`); `compiled-for-identities-unsaid`
(`lower/instances.ts`); `converting-merge-unlisted`,
`scope-method-merge-unlisted` (`lower/passed_on.ts`);
`rc-closure-merge-unlisted` (`lower/mir/rvalues.ts`). What a crate
compiles of its libraries itself, and why, is one module now,
`library/compiled_here.rs`. #1052's three `library` rows of the
metamorphic net run as native, taken off.

## Amendment: the closures an instance is given are its to drop (#1051)

#1029 left `fold_with` refused, given closures that hold a value with a
destructor: "a closure that holds a value with a destructor, given away
without being called once". Its consumer compiles `fold_with` because
those closures drop, so it takes their drops as the crate's own function
does. ADR 0470, amended, answers for it as for the crate's own. A
library function that makes a closure of what holds its type parameter,
`joined`, is compiled too where it's given a value that drops, so its
closure carries the drop. The pair `closure_made_by_an_inlined_function`
now runs as native.

## Amendment: a `dyn Trait`'s method is generic code's (#1055)

A consumer that compares the `Rc<dyn Fn>`s a `dyn Trait`'s method gives
it, called through a library-made `Box<dyn Trait>`, `made(5).pair()`, was
refused by ADR 0852: the call resolves to the trait's own method, a
virtual call, which merges nothing, so `Reached` took its `Rc`s for the
library's uncounted ones. Which impl's method runs is the dictionary's to
say, as in generic code. **`merged_here` asks a call that resolves to the
trait's own method as it asks generic code's**: it merges where each other
crate's impl of the method does. Then the consumer compiles the function
that made the `Box`, which names that impl, so the dictionary is its own,
and counts what the method gives: `Rc::ptr_eq` of the two is `false`, as
native's. Case ([0262](0262-when-rust-and-js-disagree.md)): C.

Held by the pair `library_dyn_method_identities`, against native Rust, and
the mutation `dyn-method-resolved-to-the-trait`
(`lower/library/compiled_here.ts`).

## Amendment: whether an item is rust-js's is one answer, whichever crate is compiled (the `is_local()` audit)

Case ([0262](0262-when-rust-and-js-disagree.md)): results changed, so
Rust's behavior is kept: a consumer that compiles or calls a library's
function asks of it what the library's own compile asked. `id.is_local()`
answers whether `id` is the compiling crate's, which the two compiles
answer apart; where the question is whether rust-js compiled `id`, the
crate's own or a library's, `Foreign::compiled_by_rust_js` is its one
answer. Three of the audit's sites asked `is_local()` of what a library's
consumer must ask too:

- `mut_refs::dispatched_takes`: a library's generic `go<S: Pick>` giving
  its trait's method a `Vec<&mut S>` was refused in the library's own
  compile and not in a consumer that gave it its own objects, whose impl's
  entry then wrote the boxes generic code gave it (#682 across crates).
  Refused there now; pair `library_trait_dispatch_takes_mut_vec`, mutation
  `library-trait-dispatch-unasked`.
- Its impl-side twin in `traits::dictionaries`: a library's generic impl
  whose dictionary its consumer makes of its own type (#685, #686). Pair
  `library_impl_dispatch_takes_mut_vec`, mutation
  `library-impl-dispatch-unasked`.
- `fmt_failures`' `own_writer`: std's `write_fmt` of a library's writer,
  whose `write_str` may fail, was taken as never failing in its consumer,
  `put(..).is_err()` folded to `false`. Pair
  `library_writer_formatted_fails`, mutation `library-writer-never-fails`.
  The same of an `io::Write` whose `write` fails is wrong in one crate
  too, #1072.

Thirteen inline copies of `is_local() || in_library(..)`, and the helpers
`is_rust_adt` and `is_rust_trait`, which were that, ask the owner now; an
architecture test refuses another copy. Left open:
`classes::is_class_trait`, whose answer, every impl a class's, needs the
library's contract to say which of its traits are of classes, as a
consumer sees only some of their impls (#1073).

## Amended (2026-11-10, #1210): a function named through a reference is named

Case ([0262](0262-when-rust-and-js-disagree.md)): results changed, now
Rust's. A consumer compiles its own copy of a library's generic function
that a call or a `fn` pointer gives what its export takes nothing for, a
`()` whose `Some` the export gives as it is (ADR 0051, amended). One made a
`&dyn Fn`, `let d: &dyn Fn(()) -> Option<()> = &dep::by_dyn`, wasn't: MIR
promotes `&by_dyn` to a constant of its own, of type `&FnDef`, which
`needed`'s `called` didn't see, as it asked `fn_def` of a `FnDef` alone. So
the `dyn` was the library's export, `return t`, and `d(())` was `None`. A
function named through a reference is named: `called`, and `calls_of`'s
MIR path of a library body compiled here, ask `fn_def` of the constant's
type past its references. Found by the metamorphic net's library rewrite.
Held by the crate pair `library_some_through_a_dyn` and the mutation
`promoted-fn-ref-unseen`.

## Amended (2026-11-10, #1217): what a body of MIR alone names is reached

Case ([0262](0262-when-rust-and-js-disagree.md)): results changed, now
Rust's. A library's `Rc`s a consumer must count are those its reached items
hold, each library item a body's types name, by its signature and fields,
counted where the library counts it (`reached`, `holds_rcs`). It read each
body's THIR, and a library's function the crate compiles itself has MIR
alone: `by_default<K: Keep>`, which makes an `Rc<Vec<u8>>` and gives it its
library's trait's generic method `keep<T>(&self, r: &Rc<T>)`, which counts
it, named `<K as Keep>::keep::<Vec<u8>>` only in its MIR, so the consumer's
copy left the `Rc` uncounted, and `Rc::strong_count` read `NaN`. Such a
body's locals and the functions it names are reached as its THIR's would
be. Found by the metamorphic net's library rewrite of
`rc_counted_through_a_traits_generic_method.rs`. Its siblings, a copy, a
clone, a `Some(())` and a drop given such a method by the same caller, were
already right (`library_traits_generic_method_facts_through_its_caller`).
Held by the crate pair `library_rc_counted_through_a_traits_generic_method`
and the mutation `mir-bodys-calls-unreached`.

**Superseded (2026-11-13): one route.** Since #1234 (e11e8b73d) a library's
generic method says which of its type parameters an `Rc` it holds counts
(`ParamFact::Counted`, `rc_counts::params_counted`), and its caller's call
asks it of what it gives: `keep`'s `T` is counted, so `by_default`'s
`Rc<Vec<u8>>` is, by that route alone. `reached` walking a MIR-only body's
locals and callees became a second route to the same answer, and its
mutation survived. It's removed. With it and without it the JS is
byte-identical: the corpus's every case, the 168 crate pairs' and triples'
357 files and the crate corpus's 482, its build hashes aside. The pair
above still gives native Rust's answer, and three more hold what a
MIR-only body holds: `library_generic_rc_counted_by_its_library`, an
`Rc` of the library's type it counts in its own code;
`library_generic_private_guard_dropped`, a private type with a destructor;
`library_generic_boxed_closure_dropped`, its closure boxed as a `dyn
FnMut`.

## Amendment: a library's writer as a value is its import by the one rule (#1218)

A library's writer given as a value, `quoted` as a `fn(&u32, &mut
Formatter)`, had a rule of its own, its import where its inputs are a
`Formatter` and no other `&mut`. Since d836650e4 (#1187) a library's
function's value takes generic code's forms, so the arrow of its call
passes on what it's given as it's given it, and `passed_on` makes it the
import itself (ADR 0538): `Joined.format(joined, quoted, options)` either
way, and `library-writer-value-a-call-arrow` survived main's check. The
writer's own rule is gone, one way to make the value; the test `a
library's writer given as a value is its import` (`test/crates.test.ts`)
holds the form, `library_writers_given_options` its output against
native Rust.

## Amendment: a library that keeps no capacity (#1180's (5))

A library whose own code reads no `Vec`'s capacity keeps none (ADR 0419).
Its JS grows a `Vec` as a JS array grows, so a consumer that reads a
capacity got the length of each `Vec` that library grew, silently: 5 where
std's is 8. That held for a `Vec` it returned, one it was lent, one behind
an `Rc<RefCell<..>>`, and one its callback was given. Results changed, so
Rust's behavior is kept (ADR [0262](0262-when-rust-and-js-disagree.md)'s
third case).

The user's decision: such a consumer compiles its own copy of each of
those libraries' functions and impls it reaches. This is one more reason
in `Foreign::compiles` (`library/compiled_here.rs`), beside a writer given
more (#1026) and a function whose JS may merge identities (#1052):
`keeps_more`, where the crate keeps capacities and the item's library, not
`@rust-js/std`, keeps none. Its copy grows each `Vec` as std does, and each
of the library's functions the copy reaches is compiled here in turn. The
pipeline's `Foreign` is told the crate's own `asks_capacity`.

The cost is the copies. In
`test/crates/pairs/library_vecs_grown_where_no_capacity_is_kept`, the app's
JS is 2,204 bytes where it was 1,220, its six functions' copies beside the
library's 1,534. A crate that reads no capacity, and every crate of the
React port, which reads none, compiles nothing more.

A function whose copy can't reach all it reads and calls isn't copied for
this: one that reads its library's private state, sets its module
variable, or calls a binding by a path relative to its library's file,
itself or through any of its library's functions it calls
(`instances::out_of_reach`, `copy_reaches`). Refusing it would stop a
program compiling that compiled before. It's called as before, and what it
may grow is marked instead (`Foreign::leaves_capacity_unknown`). Each
argument it may change, a `&mut` or one with a cell, is `$untrackedIn` before
the call, and what it gives back after. `$untrackedIn` marks each array the
value reaches, through plain objects, `Map`s and `Set`s, so `capacity()` of
such a `Vec` throws #1180's error, never another number. That's the user's
decision on #1180: loud where it had been wrong, and it still compiles.
`test/crates/thrown/capacity_unknown_of_what_a_library_gives_back` (a
struct's `Vec`, the state read through a private function) and
`capacity_unknown_of_what_a_library_is_lent` hold it.

## Amendment: what an instance's MIR asks is asked of its MIR (#1325)

Case ([0262](0262-when-rust-and-js-disagree.md)): C, results change, so
Rust's behavior holds. A library's function the consumer compiles itself
is lowered from its library's MIR, with no THIR beside it
(`foreign_bodies`). The crate-wide facts the consumer finds by walking its
bodies' THIR saw nothing of it. A `RefCell` guard it holds while a value
the consumer gives it drops, `counts.borrow_mut().push({ let _it = it; 1
})`, was never counted, so the consumer's destructor's `try_borrow()` read
`Ok`, `free: true`, where native Rust prints `free: false`. Its
`chars.as_str()` didn't make the crate's `Chars` the runtime's `$chars`, so
`$restStr` of JS's string iterator threw. And its `format!("{:#?}",
held)` didn't make the consumer's writers take whether to be pretty, so it
printed `Loud { n: 2 }` on one line.

**What an instance's MIR asks is asked of its MIR, and what only its
library's build knows, of its library's manifest**:

- Each `RefCell` borrow its MIR makes, a borrow's, a `try_borrow`'s, a
  `replace_with`'s or a `swap`'s, is counted (`ref_cells/instances.rs`).
  No THIR says its guard is held only while nothing can ask, so it's
  checked; a `T` it drops is the consumer's to say.
- A call its MIR makes that asks a `Chars` whole, or a `dyn` made of what
  holds one, makes every `Chars` the runtime's, as the crate's own does
  (`chars_asked::mir_asks`).
- Its library's manifest says whether its writers take a `Formatter`'s
  options, `writers_take_options`: where they do, so do the consumer's,
  pretty or not (`library::instances_take_options`). Its format strings are
  constants in its MIR, which this doesn't decode.

The audit of every analysis that reads a body's THIR also found the
following:

- A `Vec`'s capacity, `foreign.keeps_capacity()`, already follows its
  library. Copies, `Rc`s, a `dyn Fn` holding a drop, back steps, hints and
  `retain` in place each agree with native Rust from an instance.
- An `Rc<T>` of a value with a destructor that an instance makes is
  refused, "a std type holding a value with a destructor", where the
  crate's own compiles. That's a refusal, not a wrong answer, filed apart.
- A library's own `format!("{:x?}", held)` or `{:#?}` of a consumer's
  value, with no instance, shows it plainly: the consumer's writers don't
  take the options its library gives them. That's a wrong answer of its
  own, filed apart, which no instance causes.

Held by `test/crates/pairs/guard_held_while_a_library_type_parameters_value_drops`
(a generic function, a closure in one, and a trait's default the consumer
compiles) and `library_instances_ask_what_the_crate_doesnt` (a `Chars`'
rest and `{:#?}`), against native Rust. Mutations
`instance-borrows-uncounted` (`lower/drops/ref_cells.ts`),
`instance-chars-unasked` (`lower/analysis/chars_asked.ts`) and
`instance-writers-take-nothing` (`lower/library.ts`).

## Amendment: the `Rc`s an instance's MIR has are counted as the crate's own (#1332)

Case ([0262](0262-when-rust-and-js-disagree.md)): a refusal of valid Rust,
which compiled in one crate. #1325's audit found that an `Rc<T>` of a value
the consumer gives with a destructor, made by a library's generic function
it compiles itself, was refused: "a std type holding a value with a
destructor, `std::rc::Rc<T>`". The `Rc`s counted (`rc_counts`, ADRs 0320,
0852) are found from each body's THIR: each expression's type that owns
one, and each call that reads a count. An instance has none.

**An instance's MIR answers what THIR does of the crate's own bodies**:
each `Rc` and `Weak` its locals hold, those that own a value a caller
gives a drop for, and each count its calls read, `Rc::strong_count` or a
`Weak`'s `upgrade`. Its `Rc` is counted, and the last of them drops the
value, as native Rust does.

The refusal's span was never missing. It points at the library's own
source, `let a = Rc::new(held);`, which rustc reads; the audit's filter had
dropped the ` --> ` line. That half of #1332 needed no change.

Held by `test/crates/pairs/library_rc_shared_by_its_consumers_instance`
(owned and shared, no count read) and
`library_rc_counted_by_its_consumers_instance` (the counts of a `Copy`
value the consumer changes in place, no drop), each alone. A parameter's
`Rc` counted counts every other parameter's, which would mask the other.
`library_rc_of_what_its_consumer_drops` has every shape together, a `Weak`
too. All three run against native Rust. Mutations
`instance-rcs-owned-unseen` and `instance-rc-counts-unread`
(`lower/analysis/rc_counts.ts`).

## Amendment: an instance of a library's default asks of `Self` as a function does (2026-11-11, #1370)

itertools' probe was refused at "`the buffer std collects an iterator in
place in` of a type parameter", at `collect_vec`, `sorted`,
`sorted_by_key` and `multi_cartesian_product`: defaults of its blanket
`impl<T: Iterator> Itertools for T` that collect `Self` into a `Vec`. A
consumer compiles such a default itself, an instance, where its call gives
it what the library's JS takes nothing for, items that drop or what the
default's own where clause asks. The instance is a function over `Self`,
but the analysis took it for a trait's default, whose `Self` its impls'
dictionaries give: it asked its collect only through the crate's impls
that copy it, none, and kept no fact of `Self`. An instance none of the
crate's impls copies, called through its library's impl alone
(`instance_over_self`), now asks as any function does (`collect_asks`),
`Self`'s facts too, as a std default compiled over `Self` does
(`is_compiled_std`), so its caller gives `SelfVecCollect`, `"inPlace"` of a
`vec::IntoIter`. One the crate's impls copy is asked through them as
before, their dictionaries giving its facts (#990): asked of itself too,
each impl's entry would be given them twice. And a body read from
its MIR alone asks what a sort, a B-tree built, a `sort_by_cached_key` or
`==` of `Rc`s asks of its items as one read from its THIR does, one list
(`Asking::std_call_asks`): `sorted`'s `v.sort()` asks `TStableSort`.

Held by test/crates/pairs/library_default_collects_self_in_place (a
library's `collect_vec` and `sorted` of numbers, of a map of them, of items
with a destructor, and of a map whose closure panics part-way, what it took
and what's left dropped as std's in-place collect drops them) against
native Rust, and the mutations `instance-default-asked-through-copies`,
`instance-self-facts-unasked`, `instance-over-self-though-copied` and
`mir-body-std-call-asks-unread`.
itertools' probe now stops at whether `vec::IntoIter<MultiProductIter<I>>`
is a `TrustedRandomAccessNoCoerce`, which no caller gives.

## Amendment: what a consumer gives that may fail, where its library's writes never do (#1392)

Case ([0262](0262-when-rust-and-js-disagree.md)): C, results change, so
Rust's behavior holds.

A library none of whose own writes fail is lowered as a crate whose writes
never fail (ADRs 0054, 0132, 0187): its generic `emit<W: Write>`'s
`out.write_all(b"x")` passes a writer's throw on, but `is_ok()` of it is
`true`, `let _ =` throws past it, and its manifest says `emit` never fails,
so its consumer's call never caught the error. A consumer that gave it a
`File` opened to read, or a writer of its own whose `write` refuses, got an
uncaught `Bad file descriptor` where Rust's `emit` gives back its `Err`
(the metamorphic net's `library` rewrite of `fs_write_only_fails`).

**A consumer whose call gives a library's function, which its export says
never fails, what that function's body writes or formats through and may
fail here compiles its own of it: `instances/failing.rs`' `fails_given`
reads the library's MIR given the call's types, its closures and its
library's functions it calls in turn, and asks of each write or format
there `fmt_failures::call_may_fail`, the one answer the lowering asks of
each call. A write or a format through what no consumer compiles, a `dyn`'s
or a trait method's own type parameter's (`render<W: Write>`'s `W`), may
fail in the library itself, whatever it writes: its result tested is what
`$writeTry` caught, and its function's manifest says it fails. A write
through another type parameter, a function's or an impl's, still never
fails in a library none of whose own writes do (`Failing::dictionaries`),
and its manifest's `writes_may_fail` is that answer, so neither the
library's generic code nor its consumers change where nothing fails.**

```js
// a library's, which writes through a `dyn`
export function emitted(out) {
  const result = $writeTry(() => out.impl.writeAll(out, [120]));
  return result === undefined;
}
export function joined(items, TDisplay) {
  return items.map((item) => TDisplay.fmt(item)).join(",");
}
```

- **Why the consumer for generics**: it's this decision's rule, and Rust's
  codegen's: the function compiled for what its caller gives it. The
  library's JS is the one its JS callers call, and changes only where a
  `dyn` or a trait method makes it.
- **Why the library for a `dyn` and a trait method**: no consumer can
  compile those for its own; a dictionary's caller calls the impl's code,
  as a drop of a trait method's own type parameter is the library's
  (ADR 0163). A consumer that calls an impl's generic method compiles that
  impl itself, so the trait method's rule shapes the library's own JS, the
  one JS calls.
- **Alternatives**: every write through a dictionary may fail in a library
  (the library's side alone) covers each shape, but gives every library
  with generic `Display` or `Write` code, and every consumer of it, the
  failing form where nothing fails, `$fmtOrPanic` around each
  `to_string()` of a `T`; the consumer's side alone leaves a `dyn` written
  by library code wrong. The user chose the split (2026-11-11).
- **Held by** the crate pairs `library_generic_writer_given_a_failing_one`
  (a file opened to read and a writer of the consumer's, given to `emit`,
  `?`, `is_ok()`, `let _ =`, `match` and a helper of the library's),
  `library_generic_formatter_given_a_failing_one` (a `fmt::Write` and a
  failing `Display`), `library_method_of_a_generic_writer_given_a_failing_one`
  (an inherent method of a generic struct, and one that writes in a
  closure), `library_dyn_writer_given_a_failing_one`,
  `library_dyn_formatter_given_a_failing_one` and
  `library_trait_method_writer_given_a_failing_one`, each against native
  Rust; test/crates-compiled-here.test.ts holds the library's JS; the
  metamorphic `library` rewrite of `fs_write_only_fails` runs as native
  Rust. Sixteen corpus cases that format or write through a `dyn` now say
  `library-differs`, their library builds run against native Rust on each
  push. Ten mutations in `fmt_failures.ts`, `instances/failing.ts` and
  `recognition/io.ts`, all caught; the last, a closure's name asked by
  `buf_reader_seek_relative`, which crashed rustc once a library's closure
  that formats a `dyn` could fail.

## Amendment: what an instance impl and a library impl's dictionary step (2026-11-11, #1409)

Case ([0262](0262-when-rust-and-js-disagree.md)): none, no output
changes; two refusals lifted.

A library's trait impl the crate compiles itself, itertools'
`impl<T: Iterator + ?Sized> Itertools for T` once test_core's
`partition(&mut array, ..)` and `collect_array()` meet, is no library's
item (`Foreign::item` is `None` of an instance), so what it steps of
`T` is the crate's analysis's to say, as a local impl's is. That
analysis (`stepped_params`) walked the crate's own impls alone, so the
kept defaults' steps of `T`, `collect_array`'s `self.next()`, reached
no impl, and its dictionary was refused, "stepping `T`, which rust-js
found nothing here steps". It now walks the instance impls too
(`Instances::impls`, as `ground.rs` lists them).

And a caller's parameter given as it is, `I: Iterator + Clone`, given
to a library impl's method whose dictionary its bounds make of it, a
blanket impl's default that only hands it on: the impl's dictionary
steps `I` by its other defaults, as its manifest says, so the caller,
which makes that dictionary, steps it too, down through the impl's own
bounds, as #1062 does of the crate's own impls.

Tests: pairs `library_blanket_impl_steps_a_callers_parameter` and
`library_blanket_default_compiled_by_its_consumer`, each against native
Rust; mutations `library-impl-dictionary-unstepped` and
`instance-impl-defaults-unstepped`, caught.

### Which impls a compile has: one owner, two questions (#1409)

The same gap was in the type-fact analysis, and in each analysis that
asked rustc's list of the crate's own impls, fifteen places: a library's
impl the crate compiles itself was no impl to any of them. So which trait
impls a compile has is now asked of `traits.rs` alone, by its question:
`declared_impls` (`declared_impls_of`), the impls the crate's source
declares, which its exports, classes, derives, symbol names and a trait
default's copies read; or `lowered_impls` (`is_lowered_impl`), the impls
whose dictionaries this compile makes, those and the instance impls. The
analyses of dictionaries ask the second: what an impl steps
(`stepped_params`), what its dictionary carries of `<T as
Iterator>::Item` and what its callers give (`type_fact_params`). An
instance impl calls each default it keeps, compiled over `Self` (#1370),
so what the default asks of `Self`, a zip's `TrustedLen`, the impl asks
of its own `T`, as a function passes its own on; and a caller's
parameter given as it is that it's given is passed on to it as to the
crate's own. A fact the dictionary already has that the default asks
again, `<Self as Iterator>::Item`'s size, its entry takes in its place,
as its caller through the dictionary gives it, and reads the
dictionary's: the same type's same fact. `test/architecture-traits.test.ts`
holds that nothing else asks `all_local_trait_impls`.

`may_run` and `cell_borrows` keep the declared impls, as before: no case
yet shows an instance impl's method run through a trait call there.

Tests: pair `library_instance_impl_asks_its_defaults_facts` (a kept
default's `size_of` of its items, a zip of `Self`, and a caller's own
`I` given the impl), against native Rust; crates.test.ts's "a library's
default the crate's impls copy takes no fact of its own"; mutations
`lowered-impls-declared-only`, `lowered-impl-local-only`,
`instance-impl-defaults-unasked`, `instance-impl-super-items-unasked`,
`dictionary-fact-given-twice-refused` and
`instance-impl-of-a-callers-param-unpassed`, caught;
`instance-over-self-though-copied` now pointed at the JS test, since its
duplicate is taken, not refused. itertools' test_core.rs: 35 of its 36
tests as native, where all 29 the Crater asked were refused; the one
left, `get_1_max`, is a wrong answer of its own, #1412.

## Amendment: an instance's `?` and `transmute`, as its library's own compile has them (2026-11-12, #1420)

rand 0.7.3 compiles rand_core's `OsRng` and ppv-lite86's lanes itself:
its own library keeps capacities, theirs don't (#1180's (5)). Two forms
their own compiles take were refused in the copy:

- **`?` that converts its error with the library's `From`**, rand_core's
  `getrandom(dest)?` into its `Error`. `error_from` took only the crate's
  own impls, `krate.fns`. A conversion's function is now one answer,
  `compiled_conversion`: the impl's method where rust-js compiled it, the
  crate's own or a library's, exported or compiled here (`is_rust_fn`),
  given its evidence after the value. A conversion's dictionary and `?`
  both take it, so they can't disagree.
- **`transmute`, which rustc's MIR makes a cast** (`CastKind::Transmute`).
  An instance is lowered from its MIR, where ppv-lite86's
  `transmute(ptr::read(input as *const _ as *const [u8; 16]))` into a
  `u32x4_generic`, and back, was cast as a number and refused ("values of
  type"). It's now the `transmute` a call is (`plain.rs`), plain data's
  parts read from its bytes. A `NonZero<T>` and its pattern type, `(u32)
  is 1..`, are their number to it, as they are to `Num::of` (ADR 0177):
  std's MIR transmutes between them, `NonZero::get`'s, and a struct of one
  matched against a constant, getrandom's `internal_desc`.

Case C of ADR 0262: what was refused compiles, as Rust runs it. rand
0.7.3 compiles now; quickcheck 0.9.2 is next. Tests: pair
`instance_converts_and_transmutes` (a library function the crate
compiles, given what it drops, that converts `?`'s error with its
library's exported `From`, transmutes bytes to a struct and back through
pointers, and matches a `NonZero` constant), against native Rust; corpus
case `non_zero_constants_matched` against native Rust in both builds;
mutations `library-conversion-uncompiled`, `question-from-unanswered`,
`mir-transmute-cast-as-number`, `transmute-of-a-pattern-type-refused` and
`transmute-of-a-non-zero-refused`, caught.

## Amendment (2026-11-12, #1455): a box copied out of a place is that place

Case ([0262](0262-when-rust-and-js-disagree.md)): results changed, so Rust's
behavior is kept. A library's impl its consumer compiles from optimized MIR
reads a box in a place through a copy of it: `fn deref_mut(&mut self) ->
&mut u32 { &mut self.0 }` of `Counter(Box<u32>)` is `_2 = &mut (*_1).0; _3 =
copy (*_2); _4 = copy (_3.0: Unique<u32>) as *const u32
(BoxDerefTransmute); _0 = &mut (*_4)`. `boxes_read_as_values` read `(*_4)`
as `(*_3)`, a copy of the box, which of a number is the number in JS: the
`&mut` was a handle on a local, `let tmp = counter[0]`, and every write
through it lost (P0). A box's copy is its pointer's bits, the same
allocation, so a box copied out of a place just before, read nowhere else,
is read through that place, `&mut (*(*_2))`, as the crate's own MIR has it:
a handle on `counter[0]`. Nested boxes, an enum variant's box, a boxed
struct's fields and a `Vec` of boxes, each in an impl the consumer compiles,
were lost the same way and are written now; a box local was right and is.

Held by the crate pair `boxed_places_a_consumer_writes_through` (`AsMut`,
`Deref`/`DerefMut` of an enum, `IndexMut` and `BorrowMut` of a boxed
struct, an `Iterator` of a box local, a `Counter`) against native Rust; the
metamorphic net's `library` rewrite of each of the corpus's 47 cases that
return a `&mut` agrees; mutation `box-copied-from-a-place-read-as-the-copy`.

Follow-up (same day): a box's copy is found wherever it is in the block,
not only just before its pointer. `let b = &mut self.0; **b += 1; &mut **b`
is `_3 = copy (*_2); _4 = copy (*_2); _6 = .. _3 ..; _7 = .. _4 ..; (*_6) =
Add(copy (*_7), 1)`, `_6`'s copy two statements before it, and the `+= 1`
was written to the copy and lost even after the fix above. rustc's box
elaboration makes each copy in the block of its use, and safe Rust can't
replace the box while its copy is borrowed, so the place reads what the
copy would. A box that's a copy of a place whose copy isn't found so is
never read as the copy: its pointer is left, which rust-js refuses. The
crate pair holds `**b += 1` and a box written across a call, a branch and a
loop; mutations `box-copy-only-just-before` and
`box-copied-from-a-place-read-as-the-copy`, refitted.

## Amendment: a call of a copy reaches the function it's of (2026-11-13, #1596)

Case ([0262](0262-when-rust-and-js-disagree.md)): R, the JS threw where
Rust runs.

A library's function the crate compiles itself is written only where the
crate's code reaches it (`written_where_reached`, #483), by the uses its
callers' lowering records. A call of a copy a caller needs (ADR 0051,
amended), `own_fn_ref_through`'s, recorded none. So where a middle
library's generic code alone called the first library's generic function,
giving it a value that drops, its own copy of that function was named,
`given(..)`, and never written: `ReferenceError: given is not defined`
(P1). A call of a copy now records the use of the function it's of, as a
call of its own JS does (`fn_ref`'s).

Crate triple `library_generic_called_only_from_a_middle_generic` holds a
middle library's generic functions calling the first's with its `Up`,
against native Rust; no corpus snapshot changes. Mutation
`copy-call-unused`, caught.


## Amendment: a zero-sized constant of a struct with fields (2026-11-14, #1707)

The optimized MIR a consumer compiles a library's body from may hold a
zero-sized constant of a struct, `const RangeFull`'s. It was made as a
struct of no fields, given none of their values, so one whose fields are
of no size themselves crashed rust-js ("each field once"): std's `Args`, of
`std::env::args()` in a library's `Drop`, on a platform where it's zero-
sized. Now a struct of no fields is made as before. One of fields is its one
value, each field its own (`zero_sized_js`, as a constant of it is written),
and is refused where that's no plain value, `Args`', std's own iterator, with
"this constant, from its MIR". A refusal, not a crash. Held by
`test/crates.test.ts`' "a zero-sized constant of a struct with fields, std's
`Args` in a library's drop, never crashes its consumer", which accepts
either the refusal or a compile that runs as native does, as `Args` is
zero-sized on some platforms only; mutation
`zero-sized-struct-of-fields-as-fieldless`, caught. Found by the metamorphic
net's `library` rewrite of
`raw_pointer_to_a_local_with_a_destructor_sees_its_writes` (#1704).

## Amendment: a value of no size nothing writes is its type's one value (2026-11-15, #1889)

A consumer compiles a library's generic impl's instance from the library's
optimized MIR, where rustc drops each write of a value of no size. So
`Refused::from_iter`'s `_0 = Refused` wasn't there, and its `return`
read `_0` by its name, `return result;`, which nothing declared. The JS
was refused (the metamorphic net's library build of
own_iterator_collected_by_generic_code_into_own_from_iterator). A local of
no size that nothing writes, and that isn't a parameter, reads as its
type's one value now. There's one owner of that value, `zero_sized_value`
(mir/operands.rs): `undefined` of a unit struct, `{}` of `Empty {}`, `[]`
of `[T; 0]`, each field its own of a struct of such fields. The constant
lowering of a value of no size asks it too, where it had two rules of its
own.

Case ([0262](0262-when-rust-and-js-disagree.md)): none observable; the
JS was refused. The pair case
zero_sized_value_a_librarys_generic_impl_gives holds it against native
Rust: a unit struct a generic collect gives, and one it panics before
giving, an empty struct, and a tuple of `[u8; 0]`, `()` and an empty
struct. No corpus snapshot moves. Mutation
`unwritten-zero-sized-read-by-name` (`lower/mir/temporaries.ts`);
`mir-const-unit-struct-refused` retargeted.

## Amendment: what a library stores is handed out as a copy of its own (2026-11-15, #1907)

Case ([0262](0262-when-rust-and-js-disagree.md)): results change, so
Rust's behavior is preserved; and of a WebIDL dictionary argument, none,
so JS's.

A library's JS copied what its own crate, and the libraries it uses,
change in place (ADR 0100, amended), and a consumer compiled its own of
a function that may copy what the consumer changes. A third crate's
change, or JS's, was asked by neither: `dep::origin()` returned its
constant `ORIGIN` itself, as `dep` changes no `Spot`; `app` changes none
either; `mid` does, and `app` gives it one:

```rust
let mut origin = dep::origin();
mid::shift(&mut origin); // spot.y += 10
println!("{origin:?} {:?}", dep::origin());
```

printed `Spot { x: 0, y: 10 } Spot { x: 0, y: 10 }`, `ORIGIN` itself
changed, where native prints `Spot { x: 0, y: 0 }` last; and so did a JS
module importing both, `mid.shift(dep.origin())`.

**A library's JS hands out none of what it stores: a `Copy` value of a
plain object or array, a binding's dictionary too, it reads from a constant, a static or a
thread-local's `with`, a `Cell`'s `get`, a `RefCell`'s guard or an
`Rc`'s, or a function's result, which may be any of them, is a copy of
its own, its objects' too, where it leaves the read** (`copies::stored`:
`stored_copied`, `reads_stored`, `stored_read_escapes`, `copy_stored`):
returned, given to a call, stored or captured. Of the library alone, so
its JS is the same as a dependency of any crate, as this decision has
it; a program's copies stay its whole program's (`copy_if_needed`). Not
what a parameter's reference or a closure's capture reads, whose owner
decides; nor a value whose parts that aren't objects alone are read,
`const check = checks[i]; check.value`; nor std's value of a form of its
own, `fmt::Arguments`' function. `dep` writes `origin() { return {
...ORIGIN }; }`.

**What a WebIDL operation's dictionary parameter is given is as it is**:
WebIDL converts a dictionary argument to an IDL value by reading each of
its members (WebIDL, §3.2.17 "dictionary types", the ECMAScript-to-IDL
conversion), and the platform never keeps nor changes the object it was
given, so no copy could be told from it (case none).
`decoder.decode(buffer, DECODER_OPTIONS)`, as React's
ReactFlightClientStreamConfigNode.js writes it. The fact is the type's:
webapi's generator marks each dictionary struct
`#[rust_js::dictionary]` (`bindings::is_dictionary`), and a binding's
parameter of one, or of `Some` of one, is the converted case. One typed
`any`, `object`, an interface, a callback or a promise may be kept,
`postMessage`'s message, `structuredClone`'s value, and is copied.

Weighed first, and backed out: asking, at the consumer, whether a
library other than a function's own changes what it may copy, and
compiling the consumer's own where one does; then counting each type
held by what a consumer gives a library's function that changes it as
the consumer's change. Each answers by type, and std's types are
structural: `react-server-dom-*` gives `react_server` a request holding
`Vec<String>`s it changes, and was made to compile `react_client`'s
`process_reply`, which copies a `Vec<String>` and calls a relatively
bound function, so the port was refused, as it was where a sibling
library's contract listed `Vec<&Unknown>` or a debug-info tuple. Neither
saw a JS caller.

The React port is unchanged: its stored values it hands out are numbers,
and `DECODER_OPTIONS` a dictionary given to WebIDL. Held by
`test/crates/triples/library_value_changed_by_another_library`, by
value, through a `&mut`, a `RefCell` given by `&`, a `dyn` method and a
generic one, a callback's result, a `&mut` in a struct, a cell an
`Rc` the consumer holds is of, what an `Rc` it holds points at, of a type
no cell of the library holds, so only its being stored copies it, a
thread-local's and a constant's nested objects, each against native;
`test/library-kept-copies.test.ts`, two libraries joined only by JS, and
a stored dictionary given to `TextDecoder.decode`, as it is, and a
stored value given to `postMessage`, a copy. Mutations in
`scripts/mutations/lower/copies/stored.ts` and `copies.ts`' `stored-objects-shallow`.

## Amendment: an impl copies through its supertraits' dictionaries and the defaults it uses (2026-11-15, #1927)

A library's trait impl that may copy what its consumer changes is
compiled by the consumer (`instances::Copying`, above), of its methods
and the defaults it uses. Two of what its dictionary holds weren't asked:

- **Its supertraits' impls of its type**, whose dictionaries its own
  holds: `pointDup = { Clone: () => ({ clone: (value) => value }) }` of
  `trait Dup: Clone`, its library's clone of a `Point`, which its own
  crate never changes. A consumer that changes one, `duped(&Point { x: 1
  }, |p| p.x += 1)` of `fn duped<T: Dup + Debug>`, changed the value with
  its clone, `Point { x: 2 } Point { x: 2 }`, where Rust prints `Point {
  x: 1 } Point { x: 2 }` (a wrong answer, P0). Each is asked now,
  `supertrait_impls`, as rustc selects it.
- **A default it uses that clones `Self`**, `fn again(&self) -> Self where
  Self: Clone { self.clone() }`: its MIR is generic over `Self`, whose
  clone it can't resolve to the impl's type's, so it read as copying
  nothing. One of an impl whose type may hold what the consumer changes is
  taken to copy it now (`default_copies`): the consumer compiles its own,
  which copies as its own changes need. A default that copies nothing is
  compiled again too, the cost of not reading its body as of the impl's
  type: more JS, never a wrong answer.

Case of [0262](0262-when-rust-and-js-disagree.md): results change, so
Rust's behavior. What holds it: crate pair
`library_clone_through_a_supertrait` against native, metamorphic's library
rewrite of corpus case `copy_through_a_supertrait.rs`; mutations
`supertrait-impls-uncopied` and `used-defaults-uncopied`.

## Amendment: what nothing else holds isn't copied, and a copy is named as what it copies (2026-11-15, #1923)

With every corpus case built as a library on each push (#1920), four
cases' library JS differed from their program's by a copy no one needed,
or by a name a copy cost (`//@ library-differs`):

- **A literal**, `let bytes = *b"abc%20";`: MIR reads it through a
  constant pointer, which `points_at_stored` took for what the library
  stores, so its JS was `[97, 98, 99, 37, 50, 48].slice()`. A literal's
  constant is written where it's read (`mir_const`), a value nothing else
  holds: a constant points at what's stored only where it's a static's,
  a named constant's, or a promoted reference's to one or to what holds
  one (`constant_stored`).
- **A new box**, `let before = *p;` of `p = Box::new(Point { .. })`:
  any function's result was taken to point at what's stored; a box
  `Box::new` made holds only what it's given, now its owner's alone.
- **A constant a `for` loop only steps**, `for shape in SHAPES`, of
  `&str`s: given to `into_iter` was escaping, so its JS was `for (const
  shape of SHAPES.slice())`. An array's `into_iter` whose iterator only
  `Iterator::next` is given, through `&mut` and its reborrows, moved on
  to locals that are, of items no part of which is an object, gives out
  only its items, none an object a copy keeps apart (`array_only_stepped`).
  Of items that are objects, `POINTS`, each is still copied; and one lent
  to any other call, which may keep it, is.
- **A copy a temporary holds** was named by its role, `const value$1 =
  marks.at == null ? marks.at : { ...marks.at };`, where the read alone
  is `const at = marks.at;`. Tidy names a temporary of a copy as of what
  it copies, which copies.rs says of its own forms (`copied_source`):
  `at`.

What a read leaves to the program's rule, `copy_if_needed`, still copies
as its program does: a `static mut`'s array a loop's body changes,
`COUNTS.slice()`, and a cell's. Case of
[0262](0262-when-rust-and-js-disagree.md): none, the same values as
before, nothing else holding what's no longer copied. What holds it:
corpus cases `slice_to_owned`, `str_mut`, `sort_stable_seen` and
`boxed_copy_written_whole`, no longer `library-differs`, and the new
`stored_arrays_stepped.rs` against native; `test/library-kept-copies.test.ts`'s
"a library's literal, new box and constant a loop only steps", its
items given out and changed by JS, and its copy's name; mutations
`stored-literal-stored`, `stored-new-box-stored`,
`stored-stepped-array-escapes`, `stored-stepped-objects-shared`,
`stored-stepped-by-anything`, `copy-named-value` and
`copied-source-of-an-option-unread`.

## Amendment: an iterator that gives copies of what it borrows copies (2026-11-17, #2014)

`Copying` asked whether a library's function makes, of a borrow, a value
that holds what the crate changes. A std call counted where its result
held one by value and an argument was a reference. `ps.iter().copied()`
is neither: its result, a `Copied<slice::Iter<'_, P>>`, holds no `P` by
value, as an `Iter` borrows what it reads, and its argument, the `Iter`,
is a borrow by its lifetime, not a reference. Yet it gives a copy of each
`P` as it's stepped. So a crate that changed a `P` imported the library's
JS, `return $iter(ps);`, which copies none of them, and its change of a
copy changed its source (#2014), or its clone threw (#2013).

A std call now copies where its result, or what it gives as an
`Iterator` or an `IntoIterator`, its `Item`, holds what the crate changes
by value, and an argument borrows: a reference or a raw pointer, and,
of what an iterator gives alone, std's of a lifetime, the `Iter` it
copies of. A value made of a lent iterator that shares none of what it
reads, a fresh `Vec<&str>` of a `split`'s `collect()`, isn't a copy: the
React port's `describe_native_component_frame` was taken for one, and
compiled where it reads its library's private `REENTRY`. It's by the trait, not by `Copied` or `Cloned` names: a `map`
whose closure copies is the closure's, which `Copying` walks already, and
an `Option<&P>`'s `copied()` holds one by value. The crate that uses it
compiles its own `copies`, as it does each library function that copies
what it changes, so a copy it changes is its own, and one it clones is
made clonable as in one crate.

Where `Copying` is right and the function the crate compiles reads a
private `static` of its library, which only the library's JS module
holds, it's refused, naming the `static`: a private fn it calls is
compiled too, and a private field is read as its key. Asking the program
to make the `static` `pub` reshapes it for the compiler; #2017 is the
library exporting it under an internal binding for that crate.

## Amendment: a library exports its private state for its consumers' compiles (2026-11-17, #2017)

A consumer compiles a library function itself for several reasons:
- one its library's JS doesn't export;
- a writer given more than the library's JS takes;
- one whose JS may merge what it compares;
- one whose library keeps no capacity it reads;
- one that copies what it changes (`Copying`).

That function may read a private `static` or `thread_local!` key of its
library. State can't be copied, since a copy would be a second static. So
it was refused, asking the program to make the item `pub`.

**The library exports it.** One owner, `library::internal_state`, decides
what. The roots are each function another crate can call (`escapes`); the
walk follows the library's own calls and closures to the private statics
and thread-local keys they read (`instances::reads`, `is_state`, which
`out_of_reach` asks too). It's wide by design: any function a consumer may
compile is one it can call, whatever the reason, so one rule covers every
reason. An export no consumer reads is spent, where a narrower answer's
miss would be a refusal (the user's decision, 2026-11-17).

**How it's exported.** Each module exports them by an internal name,
`export { LIMIT as $$LIMIT }`, given apart from its exports by the speller
(`names::fresh_in`):
- **What begins it:** `library::INTERNAL`. No Rust name, and no `pub use`
  alias, begins `$$`.
- **Not exported:** one its module keeps as its cell's `{ value }`, which an
  importer would read as the box. It's refused as before.
- **Not aliased:** one exported by its own name already, because another of
  the crate's modules imports it.

The manifest lists each as an `Item` with `internal: true`, its
`exported_as` the internal name, and `Lazy` or `Variable` as the library
made it. Library ABI 44.

**What a consumer does with it.**
- It imports it by its internal name (`$$LIMIT`), which no name of its own
  is. Imported by the library's own word, `root`, it reserved that word in
  every module and gave a program's shadowing local `root$1`.
- It reads it as its library's public ones, by those facts.
- A set of a module variable stays refused (ADR 0270).
- A module's file exports, to a glob's `export *` and its manifest's
  module, leave internal names out (`is_internal_export`), so `pub use m::*`
  stays `export *`.

**The React port.** 731 internal export lines across its seven crates,
about 51 KB, about 0.6% of its JS, and nothing else: the user accepted them
as a known difference from upstream (2026-11-17), listed in the port's
PORTING.md.

Held by `test/cross-crate-private-state.test.ts`, as native:
- a private `static` through a private function (#2017's own);
- an eager thread-local;
- a lazy one whose initializer reads what the crate set first;
- a variable the library sets;
- a private module's `static` two calls down.

The internal names are left out of the `.d.ts`.

**The boundary.** Exported state is only state a consumer can read:
- a `Freeze` `static`;
- a thread-local;
- a `static mut` or thread-local its module made its variable, whose set by
  a consumer is refused (ADR 0270).

Two kinds stay refused, as before:
- a `static` that may change inside it, an atomic or a `Mutex`, which its
  module may unbox into a `let` it sets in place;
- a `let` set in place that isn't its module's variable.

Exported, a consumer's copy of a `fetch_add` assigned the import, a
`TypeError` (test/crates-compiled-here's `identity_merged_reads_private_state`,
still refused). Lifting it, a setter exported beside the binding, is #2030.

## Amendment: a trait method's own `where` of a caller's parameter compiles its impl (2026-11-19, #2112's change D)

A library's contract says what each function and impl steps of its type
parameters (ADR 0548), which says whether a caller's own parameter given
as it is is given an iterator dictionary to hand on. It has no item of a
trait's method, so what a method's own `where` asks of `Self` or of its
own parameters, `fn last_of(self, n) where Self: DoubleEndedIterator` of
itertools-style `impl<T: Iterator + ?Sized> Tools for T`, no contract
says. A consumer's `ends<I: DoubleEndedIterator>(it: I)` calling
`it.last_of(1)` was given no `IDoubleEndedIterator`, and its call was
refused, "the `DoubleEndedIterator` of a `I`", where the library's
`lastOf` takes it.

So a call of a library trait's method whose own `where` bounds what the
caller gives of its type parameters by an iterator's trait now compiles
the impl it's of in the crate (`needed::where_unsaid`), whose own
analysis then says what it steps, as of the crate's own impls (#1409,
above). One of a type the caller knows needs none: its dictionary is
made where it's called.

Until now the copy scan's guess about a blanket impl's `Self` (`default_copies`,
#1927) compiled these impls whenever the consumer changed anything in
place, which hid the gap: the pair below, which changes nothing, was
refused.

Case of [0262](0262-when-rust-and-js-disagree.md): none, no output of a
compile that wasn't refused changes; a refusal lifted. Held by crate pair
`library_trait_method_where_steps_param` against native Rust, and #1409's
`library_instance_impl_asks_its_defaults_facts`; mutation
`trait-method-where-unsaid`.

## Amendment: a library says which copies it left out (2026-11-19, #2112's change D)

A consumer compiles a library's function or impl itself where that one's
JS leaves out a copy the consumer needs: a copy of a type the library never
changes in place, which the consumer does (above, `instances::Copying`).
Until now the consumer guessed which, scanning the library's MIR for what
may copy, hold or give such a type: a place's copy, a constant, a call of
std's that makes one of what it's given a reference to, an iterator whose
items hold one by value (#2014), a concatenation's array, a binding's
result, a supertrait's impl and a default generic over `Self` (#1927).
Each rule was a shape found missing by a wrong answer, and the scan stayed
open to the next.

The library now says it, and the scan is gone. Wherever its copy policy
answers that a type is changed in place by nothing of its crate
(`mutated_itself`, `contains_mutated`, `vec_changed`), so a copy of it is
left out, it records the type's shape (`RcShape`, as `shapes` names types
across crates) under the function being lowered (`Caches::elided`), a
closure's under its function. Every such answer is recorded, a copy's or
not: more than it left out compiles more, never less. What its crate
changes is never recorded, so a consumer that changes it too uses the
library's JS, which copies it (rd606): the consumer's own filter of what
the library changes, a second answer to that question, goes.

Its contract's `Library.elided` (library ABI 46) gives, by key, each
function and trait impl its JS has what it and what of its crate it calls
or names leave out, through their calls, a trait's method through each of
the crate's impls of it (`library::elided_through_calls`), as a consumer
that compiles one compiles the private ones it calls too; an impl's, its
methods' and the defaults it uses. A table of every one, not a fact of
each item: a derived impl, a supertrait's, is no item, and is asked too.
The consumer compiles a function or impl itself iff one of its shapes may
be a type it changes in place, or a `Vec` of it does
(`Copying::elided_changed`, `may_be_shape`); an impl's supertraits'
impls are asked too, whose dictionaries its own holds.

Measured: every crate pair and triple, 265, as native Rust; the crate
corpus's 100 crates at their rows; React's port at its pin, every
crate's JS unchanged; metamorphic's `library` rewrite of every corpus
case, 2,693, as native.

Case of [0262](0262-when-rust-and-js-disagree.md): results change where
the scan missed a copy, so Rust's behavior. Held by every pair of #1927,
#2013 and #2014 against native Rust, `program_form`'s impl called through
its dictionary, and pairs `library_elides_through_a_private_callee` and
`library_elided_copies_said`; mutations `elided-unrecorded`,
`elided-of-changed`, `elided-not-closed-over-calls`,
`elided-impl-methods-dropped` and `elided-trait-method-impls-unfollowed`.
The scan's sixteen mutations went with its code, `may_hold_changed`'s two among them.

### Whether a type is `Copy`: one place asks (2026-11-19, #2112's change D, step 1.5)

Seven places asked rustc's trait solver whether a type is `Copy`,
`type_is_copy_modulo_regions`, each in its own words: the copy policy,
the `Rc` counts, value cells, zip folds' clones and which type
parameters are given a drop. One function asks now, `copies::is_copy`,
of the typing environment its caller is in. test/architecture-traits.test.ts
holds that nothing else does. No answer changes (case of
[0262](0262-when-rust-and-js-disagree.md): none).


## Amendment: the contract is written where a copy is decided, not by the walk (2026-11-21, #2204)

`contains_mutated` recorded each type it found unchanged in the library's
contract as it answered, from its own recursion too. So the contract
depended on what was asked, not only on what was decided. A caller that
only wanted to know, #2201's first fix asking at every move whether the
moved value may change, grew `Library.elided`, and the pilot app then
compiled the models crate's `validate` itself instead of importing it.

- The walk is pure. While it runs, `elided` gathers what it finds
  unchanged into the walk's own list, kept in `TypeWalks::mutated` with
  its answer: the type, its parts, and what `mutated_itself` and
  `vec_changed` found unchanged on the way.
- `elided` writes the contract in one place: where a copy decision answers
  (`contains_mutated`, `mutated_itself`, `vec_changed`, asked outside a
  walk), it records the list its walk kept. An answer read again from the
  cache records what its walk did, whoever asked first, so contracts are
  byte-identical to before.

Case of [0262](0262-when-rust-and-js-disagree.md): none, no output
changes. Held by the library-contract suites (crates, crates-compiled-here,
cross-crate-copies, pilot), mutation `elided-of-changed` retargeted, and
`elided-walk-parts-unrecorded`, which records only the type asked of.

## Amendment: an impl the call chooses that asks the hint (2026-11-24, #2518)

Case ([0262](0262-when-rust-and-js-disagree.md)): C, results change, so
Rust's behavior holds.

A library's generic code that makes an iterator and gives it to an impl
its callers choose, `v.into_iter().take(1).sum()` into an `S: Sum`, made
it as its own compile decided for callers it can't see: knowing its hint
where the library's own impl of the trait asks it (ADR 0170, #2512), else
JS's own `values().take(1)`. A consumer that gave it its own `Sum`, which
asks `size_hint()` of what it's given, got `(0, None)` where std's `Take`
gives `(1, Some(1))`; the debug build's check of what std's code reaches
took the library's function for std's and panicked first. The export's JS
depended on a fact its contract doesn't say: which impls its callers'
types choose.

**A call that gives a library's function an impl its body chooses that
asks the hint of what it makes, the consumer's own or a third crate's,
compiles the consumer's own of it** (`hint_asked::chooses_an_asking_impl`,
asked by `gives_more`), whose analysis then makes what it gives that impl
knowing its hint, as the crate's own generic code is (ADR 0170). The body
is read of its optimized MIR as the call instantiates it, each call that
reaches an impl its callers choose (`impl_called_unresolved`) resolved and
asked `impl_asks`, with the closures it makes and its library's functions
it calls. Of a type the call leaves its caller's type parameter, where one
of the crate's own impls of the trait asks. An impl of the library's own,
which its compile asked itself, is its export's. And a call of a library
trait's method whose dictionary the library exports, its default or its
impl's own method choosing such an impl, `fn tally(&self) -> Self::Item
where Self::Item: Sum<u32>`, compiles that impl here (`chooses_unsaid`,
beside `where_unsaid`), as no consumer compiles a trait's method alone.

The debug build's check takes a library's function called through its
export for none of std's: it must reach no impl of the crate's that asks,
which this rule would have compiled it for; one compiled here is the
crate's own body, walked as one.

- Why the consumer: it's this decision's rule, Rust's codegen's, and it's
  measured: each route, a function, an inherent method, a private function
  behind a public one, a closure and a trait's default, printed native
  Rust's answer once compiled here. A contract fact of which impls a
  library's function may choose couldn't say a consumer's impl's body.
- What it doesn't decide: an iterator of the function's own type
  parameters, which its callers make, was already right; and placement
  (#2508), whose export's JS is every instance's: its wrong answers are one
  crate's (#2520), fixed there.
- Held by the crate pairs `library_generic_sum_and_collect_given_its_consumers_impls`
  (by a `sum()` and a `collect()`, and through the consumer's own generic
  function), `library_code_gives_its_consumers_impl_by_each_route` and
  `library_generic_sum_given_impls_its_export_answers` (std's, a
  non-asking and the library's own impl: the export, imported), the triple
  `library_generic_sum_given_a_middle_crates_impl_that_asks`, each against
  native Rust; test/crates-compiled-here.test.ts' "a library's generic sum
  given impls its export answers is imported, and given one that asks is
  compiled". Mutations `gives-more-hint-unasked`, `chooses-unsaid-unasked`
  (`lower/instances/needed.ts`), `asking-impl-callees-unwalked`,
  `asking-impl-closures-unwalked`, `asking-impl-std-taken-to-ask`,
  `asking-impl-of-the-callees-crate`,
  `asking-impl-of-a-callers-parameter-unasked`
  (`lower/analysis/hint_asked.ts`), `std-reach-library-taken-for-std` and
  `std-reach-instance-taken-for-export` (`lower/instances/std_reach.ts`).

## Amendment: a collect into a library's type whose impl only its dictionary reaches (2026-11-24, #2515)

Case ([0262](0262-when-rust-and-js-disagree.md)): none; a refusal lifted,
the program run as Rust runs it.

A consumer's `Hinted::from_iter(it)` or `collect()` into a library's
`Hinted` was refused, "`collect` into a `dep::Hinted`, from its MIR",
once the library's own generic code collected into it, so its JS exported
the impl's dictionary, `hintedFromIteratorU32`, and no `from_iter` by name;
without that use, the impl was the consumer's to compile, and ran. The
collect called the impl's `from_iter` only where it was the crate's own or
one the crate compiles (`is_rust_fn`), never asking the rule above.

**It asks it** (`made_by_own_from_iter`): a library impl's method its JS
reaches only through the dictionary it exports is called through it only
as its entry takes it, and `from_iter<I>` has a type parameter of its own,
so `dictionary_entry` asks the libraries for the impl, compiled here and
called by name once it is: `hintedFromIteratorU32_fromIter($taking($iter(
[1, 2, 3]), 2))`. One rule of which impls a consumer compiles, wherever its
method is called. A fallible `collect()` into a `Result` of it asks the same
of the impl compiled here.

Held by the pair `consumer_collects_into_a_type_its_library_collects_into`
(by name, by `collect()`, by a fallible `collect()`, beside the library's
own use) against native Rust, and mutation `library-from-iter-unasked`
(`lower/iterators/mir_steps/collect.ts`).

## Amendment: a constant of a struct of no size (2026-11-25, #2595)

A library's generic function a consumer compiles from its optimized MIR
gives a constant whole, `Pred(Mode::Strict)`, which `mir_const_value`
destructures. rustc gives a struct's variant too, its only one, so a
struct of no size was `[0, "Strict"]` where the same value made in code
is `["Strict"]`, and `==` of the two was `false`. Its variant's index is
now an enum's alone. Held by test/crates/pairs/zero_sized_struct_constant_of_generic_code
and the mutation `struct-constant-given-a-variant`.


## Amendment: what it makes knowing its hint is made so (2026-12-06, #2631)

A body the consumer compiles from the library's MIR has no THIR, so the
in-place adapters' ground (ADR 0871), which holds THIR calls, made none of
its adapters in place: each was std's compiled struct. But what generic
code asks the hint of is marked made knowing it by the function that
makes it (`hint_asked.rs`, ADR 0170), of the library's MIR as of the
crate's THIR, and what asks the hint read the mark: `f<T: Copy>`'s `let it
= v.iter().skip(1).copied(); it.size_hint()`, compiled here for a tuple
`T`, which its library's JS copies by no dictionary, was
`iterator_skip($iter(v), 1).map(copy)`, std's `Skip` under JS's own `map`,
and `it.len()` of it threw `it.len is not a function`.

**A body of MIR alone makes in place what its maker makes knowing its
hint** (`decide_held`'s `made_knowing_of_mir`): each call of its MIR whose
result `Hinted::made_knowing` says is made knowing its hint, by its span,
read wherever a call is asked whether it's made in place (`InPlace::made_at`),
so it's `$skipping($iter(v), 1)`, the library's own JS. `made_knowing`
is the one answer of both, which `made_knowing_its_hint` asks too. Of a
body of THIR, and of the build of std's structs, nothing changes. Held by
the pair `library_generic_hint_of_adapters_over_a_tuples_items` (a
`skip(1)`, a `take(2)`, a `rev()`, a filter, a map, an enumeration, a
`step_by(2)`, in a closure, stepped after, a `skip` of a `take`, each of a
tuple's items and of numbers', which the library's JS runs) against native
Rust in both builds, and mutations `mir-alone-decided-as-thir`,
`mir-made-whatever-its-hint`, `mir-made-of-the-closure-not-its-root` and
`mir-made-unread`.

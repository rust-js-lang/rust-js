# 1210. A change's dependants are what the map recorded reaching it

Date: 2026-11-27.

Status: accepted (#2482: the loads, in shadow; #2608: the edges, to
come). At each source's switch it supersedes part of
[1101](1101-the-inner-check-runs-what-a-change-reaches.md):
- the edges replace its name search for a line outside any function's
  counted code: `byOneName`, `seenFrom`, the short-name and N-of-its-crate
  valves (the amendments of #2288, #2523 and #2608);
- the loads replace the folder row of its 2026-11-16 table, "a package's
  or crate's folder runs everything".

Case ([0262](0262-when-rust-and-js-disagree.md)): none. This is about
which tests a change runs, not about what the JS means.

## Context

Two of the selector's rules (scripts/select.ts) guess at what reaches a
change, and each guess, when it fails, runs everything.

- **A file of a folder tests build an app from** (`tooling/`, `browser/`,
  `wasm/`, `examples/`, `serde/`, …) ran every test. No import says which
  test reaches it: a test that builds an app through `@rust-js/build`
  loads `tooling/build.js` in a child process. Of main's checks of
  2026-11-21 to 11-24 (#2288's count), 14 runs selected everything for this
  reason, 276 runner-minutes, 10 of them the change's own.
- **A line of the compiler outside any function's counted code** is
  searched to the functions that name its item, by the item's name as
  text. Each dead end of that search selects everything: a name too short
  (`Cx`, `Of`), or an item not found. 14 of the 16 compiler commits
  replayed after the map at ac9716c758 did (#2608).

The test map already records what reaches each test, for the compiler's
functions (ADR 1101). This decision records the other two sources with it,
and has one module answer from them.

## Decision

**One map, its lists keyed alike.** The map (`mapVersion` 5) keeps one
table of the checkout's files, `paths`, sorted. Every list of files the
map keeps names files by an index of it.

**Source 1, the loads (#2482, this change).** `loads.of[testFile]` lists
the files of `paths` that a test file loaded, in its own `bun test`
process and in every child it started, Bun's and Node's
(scripts/testMapLoads.ts):
- the test process: a `--preload` whose `afterAll` writes `require.cache`
  (`bun test` fires no `exit`);
- each Bun child: `BUN_OPTIONS=--preload`. It takes itself out of
  `process.execArgv`, which Next.js's dev server gives its workers: with a
  preload there, `next dev`'s page never rendered. Its list is written
  each second it grew and at `exit`, so a server the test kills still
  leaves one;
- each Node child: `NODE_OPTIONS=--import`, with `module.registerHooks`,
  appending each module as it loads.

Each process writes to the folder `RUST_JS_TEST_MAP_LOADS` names, the
unit's, and each child inherits it. That's how a child's loads are its
test's.

- **A Vite config** is bundled to `node_modules/.vite-temp/<name>.timestamp-….mjs`,
  imported, and removed. It's recorded by what its bundle was made of, the
  files its inline source map names: `browser/vitest.config.ts` for the
  browser tests. The loads are what selects a Vite config: every test
  that runs it, wherever its config is found. No rule of the config's own
  remains. A test that names the config as text is its reader too, as it
  is of any file (1101's amendment of 2026-11-09).
- **A list is `null`, unknown,** when its test failed, or when one of its
  processes started a JS runtime whose environment drops the folder (it
  then writes `lost-<pid>.txt`). Such a test runs on every change a load
  selects.
- **A test recorded in parts** gets its parts' lists together. An
  incremental recording carries each test it doesn't record from the map
  it carries from, as it carries their functions.
- **The map's own compiler wrapper**, one Bun process for each compile,
  records nothing.

**Source 2, the edges (#2608, worker-02's).** These are rustc's resolved
references, recorded by a driver in the counting build. `defs` holds each
of the compiler's definitions: `{ file, lines: [start, end], fn? }`,
`file` an index of `paths`, `fn` its function's index where it's one.
`edges` holds an `Int32Array` of pairs of `defs` indices (the namer, then
the named), or `null` where the pass didn't run: no edges arm.

Both fields are reserved in the map's type, and this section is worker-02's
to fill as the pass lands. A line outside any function's counted code
selects the functions that reach its item through the edges, walked
backwards, and through `units` the tests that ran them.

**One lookup, scripts/dependants.ts.** `dependantsOf(changes, { files,
map, reach })` gives back the test files a change reaches and why, or
everything and why. Three arms are unioned:
- `readers`: each test that imports the file, transitively, or reads it
  as text (#2480, 1101's amendment of 2026-11-09). Moved here from
  select.ts. Of a folder tests build an app from, it's what finds an
  example's sources: the tests copy those to their target, and a bundler
  reads the copy, so no process loads the original;
- `loads`: the tests that loaded the file. Of a file that's no module, a
  list or a doc (`tooling/compat/covered.txt`), the tests that loaded
  anything under its nearest folder that has loads;
- `edges`: reserved for #2608.

Unsure means everything, said why:
- no map, or a map without loads;
- a file Cargo builds as a test's dependency, which no process loads: a
  `.rs` source, a `Cargo.toml`, a `Cargo.lock`, a `build.rs`, `.cargo/`.
  When the edges' pass runs on those crates, this `all` goes;
- `.cargo/config.toml`, which every Cargo build reads, is in `everything`;
- a module no test loads, imports or reads, a new one too, until a map has
  seen it.

**In shadow, then switched.** `select.ts`'s `loadsArm` is `"shadow"`:
- the selection that runs keeps the folder rule;
- `Selection.shadows.loads` is the same selection with the loads asked,
  computed beside it. `shadows` is typed `{ items, loads, edges }` from
  the start, and the item layer's moved into it;
- each push's line says each shadow and its misses, the tests that failed
  in the check that it left out (`[loads: some (…), missed 0]`). CI's
  `selection` artifact keeps them, and `bun scripts/selector-audit.ts <dir>
  --shadow=loads` asks of the night's failures whether each check's loads
  selection ran them.

`loadsArm` goes to `"on"` after about 30 pushes and 3 nights with no loads
miss. The edges follow the same path.

## Why a skip is sound

A test runs the JS it loads. A file it didn't load, changed, can't change
what it runs, unless it reads that file as text (the readers' arm), or a
process it started loads it unrecorded (`null`: it runs). For a test T to
load a file at the working tree that it didn't load at the map's commit
`M`, T itself or a file T loaded at `M` must have changed: an import, or
a path it's given. That change selects T. So staleness is per test, as it
is for the compiler's functions.

What this can't see: a bundler's read of a file it doesn't execute, other
than a Vite config's bundle (an example's sources, found by their readers);
and a child started by something other than a JS runtime with an
environment of its own (a shell given a fresh `env`). The shadow's misses
and the nightly's audit are the backstop. Tu's direction for #2482 is a
heuristic with those behind it.

## Measured

- **The recorder's cost** (M3 Max, 14 cores, Bun 1.4.5, Node 24.17):
  - #2482's step 1, 37 files of the push suite, 3 reps under the map's
    run: +1.5% (paired reps +0.3% to +3.3%);
  - the recorder as built, on 18 app-building files back to back, plain
    then recorded: 814 s and 819 s of file time, +0.6%. Every file
    passed, `next.test.ts`'s `next dev` too, and none lost a child.
  - Its lists are a few KB a file.
- **The browser test's list** has `browser/playwright.config.ts`,
  `browser/rust-tests.spec.ts` and `browser/vitest.config.ts`, the last
  mapped from Vite's bundle.
- **`tooling/build.js` is loaded** by vite, next, deep-chain-next, docs,
  pilot, settings, cargo, playground, host-boundaries and
  rust-js-test-runners, most of them in children.

## Alternatives

- **Bun's `--coverage` lcov**: +0.5%, but only the test's own process.
  `tooling/build.js` reached 5 app-building tests only through children
  (#2482, step 1).
- **`NODE_V8_COVERAGE`**: Node's children alone, +4.3% overall (+30% for
  some files), and 300 MB of JSON for 37 files.
- **One record a test, `{ rust, loads, edges }`**: the edges are the
  commit's, not a test's, and folding `units` in would rewrite `pick`, the
  carry and `remapBits` for nothing.
- **The folder rule with readers alone**: misses every test that builds an
  app in a child.

## Consequences

- `mapVersion` 5: every older map is dropped, each machine records or
  fetches a new one. Whichever of the loads and the edges lands first
  takes 5, the other 6.
- The map's run spends about 1% more for the recorders, and the map grows
  by its `paths` and each test's indices, some hundreds of KB.
- Mutations hold each rule:
  - scripts/mutations/dependants.ts: `dependants-folder-rule-back`,
    `dependants-loads-dropped`, `dependants-unknown-loads-skipped`,
    `dependants-cargo-builds-loaded`, `dependants-folder-loads-dropped`;
  - scripts/mutations/select.ts: `loads-shadow-not-logged`, and
    `select-package-folders-read-only`, now the switch;
  - the recorder's seven: `loads-node-children-unrecorded`
    (test-map-loads.ts), `loads-preload-forwarded` (test-map-loads-bun.ts),
    `loads-vite-config-unmapped` and `loads-lost-child-unsaid`
    (test-map-loads-shared.ts), `loads-failed-test-known`,
    `loads-parts-not-joined` and `loads-not-carried` (test-map.ts).

## Amendment (2026-11-28, #2608): the edges are recorded

The lead approved worker-02's design on 2026-11-28
(https://github.com/rust-js-lang/rust-js/issues/2608#issuecomment-7235927433):
take what reaches an item outside any function from rustc's resolution,
not from its name searched as text. This step records the edges with the
map. Nothing reads them yet; the next step asks them in shadow.

**The driver, scripts/edges.** It is a rustc driver in a Cargo package of
its own, outside the compiler's workspace, built for the checkout's
toolchain into the map's target (`edgesDriver`). The counting build's
wrapper (scripts/counting-rustc.sh) runs it in place of rustc for each of
the compiler's crates, with `-C instrument-coverage` as before. It compiles
the crate as rustc does. After analysis it walks the crate's HIR and
writes one file per crate, `<crate>.json`, to `RUST_JS_EDGES_DIR`. The
file holds:
- each definition: its `DefPathHash`, which is the same in every crate's
  session that names it; its file; its lines, taken at the macro's call
  where a macro wrote it; its kind and its name. These cover the
  item-likes, and each variant and field of an enum, struct or union;
- each edge, as a pair of a namer and what it names:
  - a path's `Res::Def`;
  - a method or associated item a type decides, from `typeck`'s
    type-dependent defs;
  - a field read, by its struct's field;
  - a `type` alias, through the paths it's written of;
  - a macro's call, from every span its expansion wrote, to the macro;
  - an `impl`: its trait to it, each trait item to the impl's own, and
    its self type to it;
  - a parent to each variant, field and associated item;
- each source file it read, by rustc's hash of it.

A walk that panics writes `<crate>.failed`.

**Read into the map (scripts/testMapEdges.ts, `recordedEdges`).** Cargo
compiles a crate only where it changed, so a crate's file is its last
compile's. It's read only where each source it names under the checkout
hashes as the tree has it now. A crate with no file is compiled again
once, its package cleaned in the map's target; so is a crate whose file
is stale. If any crate's record is missing, failed, stale or of another
version, the map has no edges (`edges: null`) and says why. It is never
part of a graph.

`defs` keeps each definition in a file of the checkout once, its file an
index of `paths`, which now holds the definitions' files as well as the
loads'. A function's definition holds `fns`: the indices of the map's
functions whose code it holds innermost, its own and its closures'. The
reserved `fn?: number` became `fns?: number[]`, because a closure is a
function of the map's of its own. `edges` holds the pairs of `defs`
indices, an `Int32Array`'s bytes in base64. The map is version 6.

**What it costs, and what it finds** (worker-01, M6 12 cores, a quiet
machine: load 1.5–4.4 at the start; the map of ac9716c758, CI's, v4).
- **Recording.** The counting build of the compiler's six crates (deps
  warm, the crates cleaned) took 38 s with the driver and 38 s without it.
  The walk is lost in the noise, against the SCIP step's 38–46 s and 4 GB.
  The driver builds in seconds once.
- **Size.** 30,335 definitions and 122,979 edges: 2.5 MB of the map's
  JSON, against the item layer's 168 MB of its 174 MB. Reading the six
  crates' records (24 MB, rust-js-lower's 15 MB) takes 0.1 s. 25,442 of the
  map's 25,824 functions are in a definition; the rest are code no item
  holds (a `const`'s closure, a generated body).
- **The replay** (`sideSelection` of each commit's own change against the
  map, as a push selects it; the 16 compiler commits after ac9716c758 that
  the design cites, dedb8fc2fe among them, and #2623's 590bf56b8):

  | | today, without the layer | the layer, in shadow | the edges, in shadow |
  |---|---|---|---|
  | selects everything | 13 | 6 | 8 |
  | picks | 4 | 11 | 9 |

  Where today picks (4 commits), the edges pick the same files: 0 missed,
  0 extra. The 5 commits the edges turn from everything into picks select
  456–465 of 467 files. That's central code, as the layer found
  (1101's #2288 amendment). The 8 that still select everything are:
  - 2 of no compiler code, the selector and std's package;
  - 2 of a new file, `iterators/tests.rs` and `compiled_std/walk.rs`,
    which no map's edges hold yet;
  - 4 of lines added outside any definition, at a module's top level: a
    `use` (dedb8fc2fe's `use crate::drops::call_once::OnceDrop;`), a new
    `impl` block (261274b81e) or a new `struct` with its doc
    (facf153277), and a test module's lines (cca798a674). A new item can
    shadow a glob's or the prelude's of its name, which no edge of the
    map's commit says. These are the next step's: the definitions' names,
    and the edges' names of what the crate names outside the checkout,
    answer which functions name what a new item may shadow.
  The layer picks 3 the edges don't yet: the 2 new files, by the names
  they define (`touchedByNewFile`), and dedb8fc2fe's `use`. The edges pick
  1 the layer doesn't, 7df707f35c. Each pick takes 0.02–0.25 s, about what
  today's takes.

Tests: test/test-map-edges.test.ts' "the driver records each kind of
reference rustc resolved …" (a fixture crate compiled by the driver, an
edge of each kind) and "a crate's record is read where its sources are
the tree's …". The mutation runner now builds a test's Rust by what
builds it (`compiledSources` in scripts/source-mutations.ts: `buildReact`
for the bindings crates, `edgesDriver` for the driver). That lets the
driver's mutations, one per edge kind, run in scripts/mutations/edges.ts:
`edges-path-unrecorded`, `edges-method-unrecorded`,
`edges-field-unrecorded`, `edges-alias-unwalked`,
`edges-macro-call-unrecorded`, `edges-impl-of-its-trait-unrecorded`,
`edges-impl-item-of-its-trait-item-unrecorded`,
`edges-impl-of-its-type-unrecorded`, `edges-parent-unrecorded` and
`edges-variants-and-fields-undefined`. `edges-relative-paths-kept` holds the records to the checkout's paths:
Cargo names a workspace's sources from the workspace, and the probe's
first run read no definition at all. The reader's, in scripts/mutations/testMapEdges.ts, are
`edges-stale-record-read`, `edges-failed-walk-read` and
`edges-closure-not-its-functions`. The shadow's, in its files' lists, are `edges-reach-unasked`,
`edges-walk-past-functions` and `edges-innermost-outermost` (test/test-map-edges.test.ts'
"a change outside any function selects, by the edges, …"), and
`edges-shadow-not-computed` and `edges-in-the-carry`
(test/testMap-items.test.ts).

**In shadow from this change.** `pick` places a line outside any
function's counted code by the edges where its map has them (`edgeReach`):
- the innermost definition holding the line, or holding both lines around
  an addition;
- backwards along the edges, each definition that names it, and each of
  their functions. The walk stops at a function other than the line's own,
  since a test that runs its namers runs it.
A comment, or a definition nothing names (a `use`), selects nothing. New
items nothing names yet (`unreferencedOnly`), or a `mod` line, at a
module's top level, select nothing either. A line no definition holds that isn't
one of those selects everything, said. `selectChange` computes it as
`Selection.shadows.edges`, beside the items' and the loads' shadows, and
each push's line says it with its misses (`[edges: …, missed n]`). The
running selection, CI's carry (`carryOf`'s `fullSelection`) and the
items' shadow get the map without its edges.

Next, as the lead set them: the remaining "everything"s above. After
about 30 pushes and the nightly selector audit with none missed comes the
switch. At the switch, the name search, its valves and the SCIP item layer
are deleted, with no fallback.

## Amendment (2026-11-28, #2608): a new item's name, by what names a definition of it

The replay above left 4 commits selecting everything by the edges, each
for lines added at a module's top level. A new item, or a `use`, brings in
a name. Code that named a definition of that name, a glob's or the
prelude's, may now resolve to the new one, and no edge of the map's commit
says which code that is. Now:

- **The driver records names.** For each definition of another crate that
  a crate names, it records the name (`names` in a crate's record;
  `VERSION` 2). The map keeps `edgeNames`: for each name, the definitions
  that name a definition of that name, of the checkout's or another
  crate's.
- **What a hunk brings in** (`introducedBy`): the items its lines define
  (`definedIn`), and each `use`'s leaves, an `as` by its alias. A hunk
  outside any function's code selects the functions of each definition
  `edgeNames` lists for those names, and of what reaches each one that's
  no function (`named`), besides what reaches its own lines.
  - A glob's `use` added to a module may take the place of the prelude's
    names there. It selects each function of its file (`inFile`).
  - In a new file, its globs are seen in it alone.
  - A macro called at a module's top level may write any item, so it
    selects everything, said.
  - A hunk wholly inside a function's code is that function's alone. An
    item written there is seen only there.
- **The crate's unit tests.** The counting build compiles none of the code
  in an item marked `#[cfg(test)]`, so no definition holds it, and no test
  of the map's runs it. The edges' rule selects nothing for it
  (`unitTestsOnly`): the nearest enclosing item header, by indentation,
  with its attributes. The same goes for an `include_str!` read there.

The replay of the same 17 commits, against the same map:

| | today | the layer | the edges |
|---|---|---|---|
| selects everything | 13 | 6 | 2 |
| picks | 4 | 11 | 15 |

The 2 that the edges still select everything for are a change to the
selector and one to std's package, which every test runs under. Where
today picks, the edges pick the same files: 0 missed, 0 extra. The new
picks hold 232 to 467 of 467 files, as central code does.

Mutations: `edges-driver-names-unrecorded` (scripts/mutations/edges.ts),
`edges-names-unread` (scripts/mutations/testMapEdges.ts),
`edges-names-unasked`, `edges-glob-not-its-file`,
`edges-unit-tests-selected` and `edges-use-leaves-unnamed`
(scripts/mutations/test-map.ts). Tests: test/test-map-edges.test.ts' two
tests of the record and of `pick`.

What's left before the switch is the shadow: about 30 pushes with
`[edges: …, missed 0]`, and the nightly audit (`bun
scripts/selector-audit.ts <dir> --shadow=edges`). Then the switch deletes
the name search, its valves and the item layer.

## Amendment (2026-11-29, #2654): a hunk's lines are the items they're of

Replaying #2608's 32 commits showed the edges selecting more than the
running selection for one of them. 2fd4c9f27's lent.rs hunk ran from
`lent_from_a_holder`'s doc comment, through its header (laid out again over
lines with `mut local`), into its body, which gained `use
rustc_middle::mir::{Operand, PlaceElem, Rvalue};`. It selected 469 files
where the running selection picked 178. The cause was the names the hunk
was taken to bring in, not its doc comment. Each name the added lines
wrote counted as new:
- the body's `use` leaves, `Operand` (whose namers are 2,326 functions),
  `Rvalue` (1,676), `Write` (1,897);
- the method's own name, whose `impl` names it, and through that `impl`
  every namer of `FnCx` (6,943).

The same class held a line between two items for the definition holding
both:
- an attribute's line, which rustc's span of the item leaves out, was the
  `impl`'s. Its type's every namer ran, and the item's own callers didn't,
  though `#[track_caller]` changes what their panics say;
- lines added between two items of an `impl` were the `impl`'s;
- an attribute added above an item at a module's top level was nothing's.

Now, one rule: a hunk's line is the item it's of.
- **The names a hunk brings in** (`introducedAt`) come only from its added
  lines outside any function's body, by rustfmt's layout
  (`outsideBodies`). An item written in a body is seen in it alone.
  Removed lines that brought in the same name at the same path, as the
  same kind, cancel it (`keyedNames`):
  - an item is keyed by its block's path, its kind and its name;
  - an `impl` by its header;
  - a `use`'s leaf by its path in full, a glob by its prefix.

  So a header written again brings in nothing, but `use crate::old::Fresh`
  made `use crate::new::Fresh`, or a `struct Gone` made an `enum Gone`,
  brings in its name. `introducedBy`, which a new file's names and a
  hunk the layout can't speak for are read by, uses the same reading of
  a `use` tree, its nested braces expanded, `a::{self}` as `a`. There is
  one parser, not two. Where the layout can't say (a file holding a
  `macro_rules!` or a `#[rustfmt::skip]`, or a line indented less than its
  block), every name the added lines write counts, as before. The error
  is always to select more.
- **An attribute's line** in the gap above a definition goes to that
  definition (`attachedBelow`, `edgeReach`'s `below`), as its doc comment
  would. This holds where every line of the gap is a comment, a blank or
  an attribute's. The gap starts after the last definition ending above
  it, or after the header of the one holding it.
- **Lines added between two items**, at a module's top level or in an
  `impl` or an inline `mod` (`holder`, `itemsContainer`), count by the
  names they bring in. An attribute they end with goes to the item below
  them. Between two variants or fields, or in a trait, the definition
  holding both is still theirs, since what's added there changes it.

The recorded spans stay rustc's `def_span`. Each line is placed at lookup,
which needs no new map version. Widening each definition over its
attributes in the driver would have cost a `mapVersion` bump and a new
map on every machine, for the same answer.

Not done: the walk back from an associated item to its `impl`, then to
everything that names the `impl`'s type (#2654's (D)). The map's
definitions carry no kinds, so a parent's edge can't be told apart from a
path's. Under-selecting is the worse error.

Replayed over the same 32 commits: 2fd4c9f27's edges select 178 files, the
running selection's exactly, where they selected 469. No other commit's
selection moves, and none is narrower than the running one except
8809ed58e's (288 files for 454), judged sound before.

Tests: test/test-map-edges.test.ts' "a hunk's lines are the items they're
of: a header written again, a body's `use`, an attribute, lines between
two items". Mutations: `edges-body-names-introduced`,
`edges-rewritten-header-introduced`, `edges-use-path-by-name`,
`edges-item-kind-ignored`, `edges-unsure-layout-trusted`,
`edges-attribute-the-holders`, `edges-insertion-the-holders`,
`edges-inserted-attribute-unattached` (scripts/mutations/test-map.ts) and
`edges-gap-from-the-holder` (scripts/mutations/testMapEdges.ts).

## Amendment (2026-11-29, #2608): CI keeps each shadow's verdict, and one command counts it

The switch condition is about 30 pushes with each rule's `missed 0`, plus
the nightly audits. Each push's verdict was a line of `bun run push`'s
output, on the machine that pushed. Nobody could count them. Now CI keeps
its own:
- **Each test shard of a check of `main`** runs `bun scripts/ci.ts
  shadow-missed` after its suite (check.yml's step "Shadow selections'
  misses"). Of the tests its JUnit reports failed, it finds what each
  rule's selection in `selection.json` leaves out (`verdictOf` in
  scripts/selector-audit.ts, by select.ts's `shadowMissed`, the same
  function a push's line uses).
  - The shard says each verdict in its step summary, `shadow edges: missed
    0`.
  - It keeps the verdict as an artifact, `shadow-missed-<shard>`, a JSON
    object of each rule's misses: about 40 bytes, kept 30 days. That
    outlives the 7 days `selection` is kept, so a count can reach back past
    a week's pushes.
- **`bun scripts/ci.ts shadow-misses [--runs=30]`** reads those artifacts
  for `main`'s last completed checks (`missesAcross`). It prints one line
  per check, `<sha>\tedges missed 0, items missed 0, loads missed 0`, or
  `no verdict kept` where the check kept none (one from before this step,
  or one whose artifacts expired). Then it prints each rule's total,
  `edges: 0 missed in 28 of main's last 30 checks with a verdict`.

This is the switch's counter. A rule switches on when that total is 0
over about 30 checks with a verdict and 3 nights' `selector-audit.ts
<dir> --shadow=<rule>`.

A CI check's verdict is of the full rule (`selectChange`'s `full`), not
of the push's own selection. It judges each shadow against what that
check ran and failed, as a push's line judges it against the push's
check. The step is CI's only (`bun scripts/ci.ts` is in `leftToCi`).

Test: test/select.test.ts' "a check's shards keep each shadow's misses of
their failures, and they're counted across checks". Mutations
`shadow-verdict-blind` and `shadow-misses-unverdicted-counted`
(scripts/mutations/selector-audit.ts).

## Amendment (2026-11-29, #2608): each narrowing is judged, and the switch needs every one sound

A shadow that misses no failure can still leave out a test it should have
run, one that happened to pass. The lead approved recording each
narrowing and judging it by the map.

- **What a change touched** (`Changed`, `Picked.changed`, by the edges
  alone): the map's functions whose code it changed, its own lines' or a
  definition's with functions (an attribute's item's, a signature's).
  Also the names of the other items it changed, brought in or took away:
  a constant's, a type's, a variant's with its enum's, a `use`'s leaf.
  `Selection.changed` carries it through `select`, `sideSelection` and
  `pushSelection`.
- **The narrowing** (`narrowingOf`, select.ts): of a judged rule
  (`narrowedRules`, the edges'), the test files the running selection
  runs and the shadow's doesn't, by name, and the corpus's cases, by
  count. It's **sound** where no test it leaves out ran a function the
  change touched, nor a function whose code names, as a word, an item it
  touched. Otherwise it's **unsound**, each such test listed with what it
  ran. A test the map can't say what it ran, or a shadow that says nothing
  of what changed, is unsound. The word search is the old namer search's
  breadth, independent of the edges. It errs toward unsound.
- **Kept:** `selectChange` puts it on `shadows.edges.narrowed`, so CI's
  `plan` computes it once a check, by the check's own map. Each check's
  first test shard keeps it in its `shadow-missed-1` beside its misses
  (`--narrowing`), and its step summary says it. It's one copy a check,
  zipped by the artifact's upload: 469 file names come to a few KB.
- **Counted:** `bun scripts/ci.ts shadow-misses` prints each check's
  narrowing:
  - `narrowed none`;
  - `narrowed N files and M cases: sound`;
  - `UNSOUND (<test> ran <item>; …)`;
  - `its narrowing not judged`, where no shard kept one.

  For each rule it then prints the misses, the unsound narrowings, and
  the checks meeting its switch's condition.

**The switch's condition** for the edges: 30 checks of `main`, each with a
verdict, none of them missing a failed test, and each narrowing judged
sound. Plus 3 nights' `selector-audit.ts <dir> --shadow=edges` with none
missed. A check with no verdict, an expired one, or one whose narrowing
wasn't judged meets none. It is never counted as sound.

Replayed over #2608's 32 commits against dcc92499c's map, one narrows:
8809ed58e, 166 files and no cases. It is **sound**. None of those files
ran `dispatched_override`, whose body alone changed, nor `gives_more`, nor
a function naming `shortcuts_an_override`. They ran its callers.

Tests:
- test/select.test.ts' "a shadow's narrowing is sound where no test it
  leaves out ran what the change touched", and its "a check's shards keep
  each shadow's misses …", with the no-verdict and unjudged cases;
- test/test-map-edges.test.ts' "a hunk's lines are the items they're of
  …", for what each change touched.

Mutations:
- `narrowing-touched-functions-unread`, `narrowing-names-unread` and
  `narrowing-unknown-run-sound` (scripts/mutations/select.ts);
- `narrowing-unjudged-counted-sound` (scripts/mutations/selector-audit.ts);
- `changed-def-functions-unrecorded`, `changed-counted-unrecorded` and
  `changed-gone-names-unrecorded` (scripts/mutations/test-map.ts).

## Amendment (2026-12-03, #2658): an inherent `impl` reaches none of its fns

The walk back from an associated item went up its parent edge to its
`impl`. The `impl` holds no function, so the walk went on to the `impl`'s
self type, then to every namer of that type. A change to a method's lines
outside its counted code, its attribute or its signature, selected every
function that names the method's type. The parent edge also made the
`impl` a namer of each of its items' names. So in 2fd4c9f27's map,
`named(["lent_from_a_holder"])`, a new item of the method's name, reached
6,943 functions through `impl FnCx` (#2654's (D)).

**Now the driver records no parent edge from an inherent `impl` to its
fns** (scripts/edges, record version 3; the map is version 7). Every
observer of an inherent fn names it itself: a call by its path, a method
typeck resolved (`type_dependent_defs`), or a path taken as a function
pointer, each an edge from the observer. The `impl`'s namers, its type's
every namer, observe none of the fn's lines. A new or removed inherent
fn that shadows a trait's, or stops shadowing it, is the names rule's
(`introducedAt`).

Every other parent edge stays:
- an enum's to each variant, which a new variant needs;
- a struct's or a union's to each field;
- a trait's to each item;
- a trait `impl`'s to each of its items. Its fns may be run through the
  trait, by code that names only the type. `type Output = X;` in `impl
  Add for Foo` changes what `a + b` gives in code that names neither;
- an inherent `impl`'s to each const and type. Their observers may not
  name them.

**Why the edge isn't recorded, where the issue proposed kinds.** #2658
proposed that the map keep each definition's kind, `impl` against `impl
of trait`, and that the walk stop at an inherent `impl` reached by a
parent edge. That would have needed the same rule twice. The 6,943
functions came through `named`, whose starts are the `impl` itself, a
namer of the method's name by its parent edge, not through the walk. So
the names index (`recordedEdges`) and the walk (`edgeReach`) would each
have had to drop the edge, by a kind kept in the map for that alone. An
edge no consumer follows is one the driver, the owner of what an edge
is, doesn't record. The map's form doesn't change. Its version is bumped
because what its edges mean did: a map of version 6 has the edge, and
selects more.

**Replayed.** CI's maps of #2608's 32 commits (the 32 of `main` after
dcc92499c) have expired. So dcc92499c's map was made again, by
replay scripts kept outside the repository:
- its functions from its own counting build;
- its edges recorded at the commit by the old driver and by the new one;
- each test's runs carried by symbol from CI's map of 629ee6c05. A
  crate's disambiguator was taken out of each symbol, as the replay's
  build hashes its crates apart from CI's: 26,171 of 26,275 symbols
  matched.

The new driver drops 4,507 of 125,095 edges, each from an `impl` to a
fn it holds, and adds none. Each commit's own change was then selected as
a push's side selects it (`sideSelection`):
- **The 32 commits:** the old and new edges select the same files and
  cases for every commit. None is narrower, so nothing is under-selected.
  The map made again gives what the earlier replays measured: 2fd4c9f27
  selects 179 files (178 then), and 8809ed58e 290 where the running
  selection runs 456 (288 for 454 then). Its 166 files left out are
  judged sound. As #2658 expected, no change among them walked through
  an inherent `impl`.
- **Each of the 4,507 inherent fns**, a change to its first line (an
  attribute's or a signature's, outside its counted code), shows the shape
  #2658 is about:
  - functions reached: median 6,943 → 12, mean 5,515 → 31;
  - test files: mean 457 → 360, median 470 → 437, narrower for 3,908
    of them;
  - corpus cases: all 3,137 either way. The map's case units run on
    every compiler change;
  - `named(["lent_from_a_holder"])`: 6,943 functions → 19.

  Each of the 3,908 narrowings was judged as CI judges a check's
  (`narrowingOf`), with the change touching the fn's functions, or its
  name where it has none. All are **sound**. A stricter judge also
  searched each fn's name as a word. It flags 935, each by a function
  rustc resolved elsewhere: `writes_into_writers` of rust-js-mir's
  writer.rs, say, is flagged by rust-js-lower's `Prints::writes_into_writers`.
  A function whose call rustc resolved to the fn is one of its namers, so
  it is still selected.

Test: test/test-map-edges.test.ts' "an inherent method's lines reach its
callers, not every namer of its type; a trait impl's item and an inherent
const still do". It compiles the fixture crate with the driver and reads
its record into a map. A change to `bump`'s line, and a new item of its
name, reach `calls` alone, not `reads`, which names only `Holder`. A
trait `impl`'s `area`, and an inherent `impl`'s `LIMIT`, still reach what
names their type. The driver's test holds the edges themselves: none from
`impl Holder` to `bump`, one from `impl Area for Shape` to `area` and from
the inherent `impl` to `LIMIT`.

Mutations (scripts/mutations/edges.ts): `edges-inherent-fn-up-to-its-impl`
(the edge recorded again), `edges-inherent-const-unrecorded` (an inherent
`impl`'s every item left out) and `edges-trait-impl-fn-unrecorded` (a
trait `impl`'s fns left out).

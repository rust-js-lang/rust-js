// The test map's edges (ADR 1210, #2608): rustc's resolved references, as
// the driver the counting build compiles the compiler's crates with writes
// them (scripts/edges), read into the map's `defs` and `edges`
// (scripts/testMapEdges.ts), every crate's or none.
import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { edgePairs, edgeReach, edgesDriver, recordedEdges } from "../scripts/testMapEdges";
import { pick, type Sources, type TestMap, withDefs } from "../scripts/testMap";
import { fixture, root, target } from "./support";

const crate = `pub enum Shape {
    Circle(f64),
    Square { side: f64 },
}

pub struct Holder {
    pub count: u32,
    pub shape: Shape,
}

pub type Alias = Holder;

pub trait Area {
    fn area(&self) -> f64;
}

impl Area for Shape {
    fn area(&self) -> f64 {
        match self {
            Shape::Circle(r) => r * r,
            Shape::Square { side } => side * side,
        }
    }
}

impl Holder {
    pub fn bump(&mut self) {
        self.count += 1;
    }
}

macro_rules! doubled {
    ($e:expr) => {
        $e * 2
    };
}

pub fn reads(h: &Alias) -> u32 {
    doubled!(h.count)
}

pub fn calls(h: &mut Holder) -> f64 {
    h.bump();
    h.shape.area()
}

pub fn shown(x: &dyn std::fmt::Display) -> String {
    x.to_string()
}

impl Holder {
    pub const LIMIT: u32 = 8;
}
`;

/** The fixture crate compiled by the driver: its record, each edge by its
 * two definitions' kinds, names and first lines. */
function compiled(dir: string) {
  const driver = edgesDriver(root, join(target, "edges-build"));
  if (typeof driver === "string") throw new Error(driver);
  const out = join(dir, "edges");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(dir, "lib.rs"), crate);
  // Its root by a path from where it's compiled, as Cargo gives a
  // workspace's crate: its record names it from the root.
  const p = Bun.spawnSync([driver.path, "rustc", "--crate-type=lib", "--edition=2024", "--crate-name=fixture", "-o", join(dir, "libfixture.rlib"), "lib.rs"], { cwd: dir, env: { ...process.env, RUST_JS_EDGES_DIR: out }, stderr: "pipe" });
  expect([p.exitCode, p.stderr.toString()]).toEqual([0, ""]);
  const said: { defs: { id: string; kind: string; name: string; lines: [number, number] }[]; edges: [string, string][] } = JSON.parse(readFileSync(join(out, "fixture.json"), "utf8"));
  const by = new Map(said.defs.map((def) => [def.id, `${def.kind} ${def.name}:${def.lines[0]}`]));
  return { out, edges: new Set(said.edges.map(([namer, named]) => `${by.get(namer)} -> ${by.get(named)}`)) };
}

// Each kind of reference rustc resolves, an edge: a path, a method and a
// trait's method a type decides, a field read, an alias, a macro's call,
// an `impl`'s trait and trait item to its own and its self type to it, and
// a definition's parent to it, but an inherent `impl`'s to its fn, which no
// namer of the `impl`'s type observes (#2658). A text search guessed at
// each.
test("the driver records each kind of reference rustc resolved, an edge from what names to what's named", () => {
  const dir = fixture("edges-kinds");
  const { edges } = compiled(dir);
  const expected = [
    // A path: a type in a signature.
    "fn calls:42 -> struct Holder:6",
    // A method a type decides, inherent and a trait's.
    "fn calls:42 -> assoc fn bump:27",
    "fn calls:42 -> assoc fn area:14",
    // A field read.
    "fn reads:38 -> field count:7",
    "assoc fn bump:27 -> field count:7",
    // An alias, and what it's written of.
    "fn reads:38 -> type Alias:11",
    "type Alias:11 -> struct Holder:6",
    // A macro's call.
    "fn reads:38 -> macro doubled:32",
    // An `impl`: its trait's, its trait item's, its self type's.
    "trait Area:13 -> impl :17",
    "assoc fn area:14 -> assoc fn area:18",
    "enum Shape:1 -> impl :17",
    // A parent's: a variant, a field, a trait `impl`'s item, an inherent
    // `impl`'s const.
    "enum Shape:1 -> variant Circle:2",
    "struct Holder:6 -> field shape:8",
    "impl :17 -> assoc fn area:18",
    "impl :51 -> assoc const LIMIT:52",
  ];
  expect(expected.filter((edge) => !edges.has(edge))).toEqual([]);
  // Not an inherent `impl`'s to its fn: its callers name the fn itself.
  expect(edges.has("impl :26 -> assoc fn bump:27")).toBe(false);
}, 300_000);

// The map's edges are every crate's whole or none: a crate with no record,
// a walk that failed, or a record of sources since changed, and there are
// none, said why.
test("a crate's record is read where its sources are the tree's; none of a crate unrecorded, failed or stale", () => {
  const dir = fixture("edges-read");
  const { out } = compiled(dir);
  const functions = [{ file: "lib.rs", spans: [[39, 39]] as [number, number][] }, { file: "lib.rs", spans: [[28, 28]] as [number, number][] }];
  const read = recordedEdges(out, ["fixture"], dir, functions);
  if (typeof read === "string") throw new Error(read);
  // Each definition of the checkout's once, a function's holding its code.
  const reads = read.defs.findIndex((def) => def.lines[0] === 38);
  const bump = read.defs.findIndex((def) => def.lines[0] === 27);
  expect([read.defs[reads]!.fns, read.defs[bump]!.fns, read.defs.every((def) => def.file === "lib.rs")]).toEqual([[0], [1], true]);
  // By each name, what names one of it, another crate's too: what a new
  // item of the name may take the place of.
  const shown = read.defs.findIndex((def) => def.lines[0] === 47);
  expect([read.names.Display, read.names.to_string, read.names.Holder]).toEqual([[shown], [shown], expect.arrayContaining([read.defs.findIndex((def) => def.lines[0] === 42)])]);
  const pairs = edgePairs(read.edges);
  expect(pairs.length % 2).toBe(0);
  expect(pairs.length).toBeGreaterThan(20);
  // None whole: a crate no record names, a walk that failed, a source since.
  expect(recordedEdges(out, ["fixture", "other"], dir, functions)).toBe("no record of other: it wasn't compiled with the driver");
  writeFileSync(join(out, "failed.failed"), "");
  expect(recordedEdges(out, ["failed"], dir, functions)).toBe("the walk of failed failed");
  writeFileSync(join(dir, "lib.rs"), `${crate}\n`);
  expect(recordedEdges(out, ["fixture"], dir, functions)).toBe("fixture's record is of lib.rs as it was, not as the tree has it");
  // The map's: each definition's file in its table of paths, the loads'
  // indices with it; none and `null` where the plan has none.
  const placed = withDefs(["a.ts", "z.ts"], read);
  expect([placed.all, placed.defs[0]!.file, placed.edges]).toEqual([["a.ts", "lib.rs", "z.ts"], 1, read.edges]);
  expect(withDefs(["a.ts"], "its driver didn't build (exit 1)")).toEqual({ all: ["a.ts"], defs: [], edges: null });
}, 300_000);

// An inherent method's walk stops at its callers (#2658). The walk went up
// its `impl`'s parent edge to the `impl`'s self type and every namer of it:
// in 2fd4c9f27's map, `named(["lent_from_a_holder"])` reached 6,943
// functions through `impl FnCx`. An inherent `impl`'s namers can't observe
// a change to one of its fns' lines; the fn's callers name it themselves.
// A trait `impl`'s item, and an inherent `impl`'s const, still walk up:
// what their change reaches may name only the type.
test("an inherent method's lines reach its callers, not every namer of its type; a trait impl's item and an inherent const still do", () => {
  const dir = fixture("edges-inherent");
  const { out } = compiled(dir);
  // `reads` names `Holder` through `Alias`; `calls` calls `bump` and the
  // trait's `area`.
  const spans = { reads: [38, 40], calls: [42, 45], bump: [27, 29], area: [18, 23] } as const;
  const names = Object.keys(spans) as (keyof typeof spans)[];
  const read = recordedEdges(out, ["fixture"], dir, names.map((name) => ({ file: "lib.rs", spans: [[...spans[name]]] as [number, number][] })));
  if (typeof read === "string") throw new Error(read);
  const { all, defs, edges, edgeNames } = withDefs([], read);
  const reach = edgeReach({ paths: all, defs, edges, edgeNames })!;
  const of = (fns: number[] | undefined) => (fns ?? []).map((fn) => names[fn]).sort();
  // `bump`'s signature, and a new item of its name: its caller alone, not
  // `reads`, which names only its type.
  expect(of(reach("lib.rs", 27))).toEqual(["bump", "calls"]);
  expect(of(reach.named(["bump"]))).toEqual(["calls"]);
  // A trait `impl`'s method: through its `impl`, what names its type,
  // `bump`'s `&mut self` its `impl`.
  expect(of(reach("lib.rs", 18))).toEqual(["area", "bump", "calls", "reads"]);
  // An inherent `impl`'s const, nothing naming it: what names its type.
  expect(of(reach("lib.rs", 52))).toEqual(["bump", "calls", "reads"]);
}, 300_000);

// A line outside any function's counted code, by the edges: what reaches
// the innermost definition holding it, backwards, each function's tests;
// no name searched. A field read by one function and named, through its
// struct, by another; a constant nothing names; a line no definition
// holds, everything, said (#2608).
test("a change outside any function selects, by the edges, the functions that reach its definition", () => {
  const bits = (fn: number) => Buffer.from([1 << fn]).toString("base64");
  const pairs = (...edges: [number, number][]) => Buffer.from(new Int32Array(edges.flat()).buffer).toString("base64");
  // src/a.rs: struct S at 1-5, its field at 3; fn a at 10-20 reads the
  // field; fn b at 30-40 names S; a const at 25; a `use` at 45; at 47,
  // none.
  const map: TestMap = {
    version: 6,
    commit: "0",
    toolchain: "0",
    made: 0,
    functions: [
      { file: "src/a.rs", spans: [[10, 20]] },
      { file: "src/a.rs", spans: [[30, 40]] },
    ],
    units: { "test/one.test.ts": bits(0), "test/two.test.ts": bits(1) },
    includes: {},
    corpusReaders: [],
    noCompiler: [],
    paths: ["src/a.rs"],
    defs: [
      { file: 0, lines: [1, 5] },
      { file: 0, lines: [3, 3] },
      { file: 0, lines: [10, 20], fns: [0] },
      { file: 0, lines: [30, 40], fns: [1] },
      { file: 0, lines: [25, 25] },
      { file: 0, lines: [45, 45] },
      { file: 0, lines: [27, 27] },
    ],
    // a reads the field and the const at 27, b names S and calls a, S
    // holds its field.
    edges: pairs([2, 1], [3, 0], [0, 1], [2, 6], [3, 2]),
  };
  const text = Array.from({ length: 50 }, (_, i) => `    let x${i + 1} = ${i + 1};`);
  text[44] = "use std::fmt;";
  const sources: Sources = { text: (file) => (file === "src/a.rs" ? text.join("\n") : undefined), naming: () => [] };
  const files = ["test/one.test.ts", "test/two.test.ts"];
  const at = (hunks: [number, number, string[]?, string[]?][]) => pick(map, [{ file: "src/a.rs", hunks }], files, [], sources);
  // The field: what reads it, and what names its struct.
  expect(at([[3, 1]])).toMatchObject({ kind: "picked", functions: [0, 1] });
  // The struct's own line: what names it.
  expect(at([[1, 1]])).toMatchObject({ kind: "picked", functions: [1] });
  // A line added inside the struct, between 2 and 3: the struct's.
  expect(at([[2, 0, ["    pub more: u8,"], []]])).toMatchObject({ kind: "picked", functions: [1] });
  // A constant a names: a, not a's caller b, whose tests run a already.
  expect(at([[27, 1]])).toMatchObject({ kind: "picked", functions: [0] });
  // A constant nothing names: no function.
  expect(at([[25, 1]])).toMatchObject({ kind: "picked", functions: [] });
  // A `use`, a definition nothing names: nothing; a line no definition
  // holds: everything.
  expect(at([[45, 1]])).toMatchObject({ kind: "picked", functions: [] });
  expect(at([[47, 1]])).toEqual({ kind: "all", why: "src/a.rs's change at line 47 is outside any function's counted code and any definition the edges know" });
  // A new item or `use` at a module's top level: what names a definition
  // of its name, which may resolve to it now, a glob's or the prelude's.
  const named = { ...map, edgeNames: { Fresh: [3], Bar: [2] } };
  const added = (lines: string[]) => pick(named, [{ file: "src/a.rs", hunks: [[47, 0, lines, []]] }], files, [], sources);
  expect(added(["pub struct Fresh;"])).toMatchObject({ kind: "picked", functions: [1] });
  expect(added(["use crate::other::{Bar, Baz as Qux};"])).toMatchObject({ kind: "picked", functions: [0] });
  expect(added(["pub fn unnamed() {}"])).toMatchObject({ kind: "picked", functions: [] });
  // A glob's names no edge says: each function of its module's file, whose
  // prelude's names it may take the place of; a macro's call there may
  // write any item: everything.
  expect(added(["use crate::other::*;"])).toMatchObject({ kind: "picked", functions: [0, 1] });
  expect(added(["thread_local! { static X: u8 = 0; }"]).kind).toBe("all");
  // The crate's unit tests', which the counting build compiles none of:
  // nothing, a line of a `#[cfg(test)]` function's or of its module's.
  const tested = Array.from({ length: 50 }, (_, i) => `    let x${i + 1} = ${i + 1};`);
  tested[45] = "#[cfg(test)]";
  tested[46] = "mod tests {";
  tested[47] = "    #[test]";
  tested[48] = "    fn checks() {";
  const inTests: Sources = { text: () => tested.join("\n"), naming: () => [] };
  expect(pick(named, [{ file: "src/a.rs", hunks: [[50, 1], [47, 1]] }], files, [], inTests)).toMatchObject({ kind: "picked", functions: [] });
  expect(pick(named, [{ file: "src/a.rs", hunks: [[47, 0, ["    fn more() {}"], []]] }], files, [], inTests)).toMatchObject({ kind: "picked", functions: [] });
  // A map whose edges have no names can't say: everything.
  expect(pick(map, [{ file: "src/a.rs", hunks: [[47, 0, ["pub struct Fresh;"], []]] }], files, [], sources).kind).toBe("all");
  // Without edges, a map selects as before: here, by the names, everything.
  expect(pick({ ...map, edges: null }, [{ file: "src/a.rs", hunks: [[25, 1]] }], files, [], sources).kind).toBe("all");
});

// A line's change is the item's it's of, not the definition holding both
// (#2654). 2fd4c9f27's lent.rs hunk ran from `lent_from_a_holder`'s doc
// comment through its header, laid out over lines with `mut local`, into
// its body, which gained `use rustc_middle::mir::{Operand, PlaceElem,
// Rvalue};`: each name the added lines wrote was taken as brought in, so
// what names an `Operand` (2,326 functions), a `Write` or the method itself
// (through its `impl`, every namer of `FnCx`) ran, 469 files where today's
// selection picks 178. Likewise an attribute's line above an item, or
// lines added between two items of an `impl`, were the `impl`'s.
test("a hunk's lines are the items they're of: a header written again, a body's `use`, an attribute, lines between two items", () => {
  const bits = (fn: number) => Buffer.from([1 << fn]).toString("base64");
  const pairs = (...edges: [number, number][]) => Buffer.from(new Int32Array(edges.flat()).buffer).toString("base64");
  const text = [
    "pub struct FnCx;",
    "",
    "impl FnCx {",
    "    /// One's doc.",
    "    pub fn one(&self, local: u32) -> bool {",
    "        let x = local;",
    "        x > 0",
    "            && true",
    "    }",
    "",
    "    /// Two's doc.",
    "    #[inline]",
    "    pub fn two(&self) -> u32 {",
    "        2",
    "    }",
    "}",
    "",
    "fn user(c: &FnCx) -> u32 {",
    "    c.two()",
    "}",
    "fn other(_: FnCx) {}",
    "use crate::old::Fresh;",
    "pub struct Gone;",
  ];
  // Definitions: 0 the struct, 1 its `impl`, 2 `one`, 3 `two`, 4 `user`, 5
  // `other`, 6 the `use`, 7 `Gone`. The struct names its `impl` (its self
  // type), `one` it (`Self`); `user` names `two` and the struct, `other`
  // the struct. An inherent `impl` has no edge to its fns, as the driver
  // records none (#2658).
  const map: TestMap = {
    version: 6,
    commit: "0",
    toolchain: "0",
    made: 0,
    functions: [
      { file: "src/a.rs", spans: [[5, 9]] },
      { file: "src/a.rs", spans: [[13, 15]] },
      { file: "src/a.rs", spans: [[18, 20]] },
      { file: "src/a.rs", spans: [[21, 21]] },
    ],
    units: { "test/one.test.ts": bits(0), "test/two.test.ts": bits(1) },
    includes: {},
    corpusReaders: [],
    noCompiler: [],
    paths: ["src/a.rs"],
    defs: [
      { file: 0, lines: [1, 1] },
      { file: 0, lines: [3, 16] },
      { file: 0, lines: [5, 9], fns: [0] },
      { file: 0, lines: [13, 15], fns: [1] },
      { file: 0, lines: [18, 20], fns: [2] },
      { file: 0, lines: [21, 21], fns: [3] },
      { file: 0, lines: [22, 22] },
      { file: 0, lines: [23, 23] },
    ],
    edges: pairs([0, 1], [2, 1], [4, 3], [4, 0], [5, 0]),
    // `Ordering`, `Fresh` and `Gone`, by `other`.
    edgeNames: { Ordering: [5], Fresh: [5], Gone: [5] },
  };
  const files = ["test/one.test.ts", "test/two.test.ts"];
  const of = (lines: string[], hunks: [number, number, string[], string[]][]) => {
    const picked = pick(map, [{ file: "src/a.rs", hunks }], files, [], { text: () => lines.join("\n"), naming: () => [] });
    return picked.kind === "picked" ? [...picked.functions].sort() : picked;
  };
  const at = (hunks: [number, number, string[], string[]][]) => of(text, hunks);
  const was = (from: number, count: number) => text.slice(from - 1, from - 1 + count);
  // 2fd4c9f27's shape: `one`'s doc, its header over lines, a `use` in its
  // body. `one` alone, not what names an `Ordering` or `one`.
  const rewritten = ["    /// One's doc, longer.", "    pub fn one(", "        &self,", "        mut local: u32,", "    ) -> bool {", "        use std::cmp::Ordering;", "        let x = local;", "        x > 0"];
  expect(at([[4, 4, rewritten, was(4, 4)]])).toEqual([0]);
  // An attribute changed: `two`'s, what reaches `two`, not the `impl`'s.
  expect(at([[12, 1, ["    #[inline(always)]"], was(12, 1)]])).toEqual([1, 2]);
  // A hunk from `one`'s end to `two`'s start: both, not the `impl`.
  expect(at([[8, 6, ["            && false", ...was(9, 5)], was(8, 6)]])).toEqual([0, 1, 2]);
  // An item added between the two: by its name alone; an attribute added
  // above `two`, `two`'s; one above `user` at the top level, `user`'s.
  expect(at([[9, 0, ["", "    pub fn fresh(&self) {}"], []]])).toEqual([]);
  expect(at([[9, 0, ["", "    pub fn Fresh(&self) {}"], []]])).toEqual([3]);
  expect(at([[11, 0, ["    #[track_caller]"], []]])).toEqual([1, 2]);
  expect(at([[17, 0, ["#[track_caller]"], []]])).toEqual([2]);
  // A name brought in again at its path as its kind is none new; at
  // another path, or as another kind, it is.
  expect(at([[22, 1, ["use crate::{old::Fresh};"], was(22, 1)]])).toEqual([]);
  expect(at([[22, 1, ["use crate::new::Fresh;"], was(22, 1)]])).toEqual([3]);
  expect(at([[23, 1, ["pub struct Gone; // kept"], was(23, 1)]])).toEqual([]);
  expect(at([[23, 1, ["pub enum Gone {}"], was(23, 1)]])).toEqual([3]);
  // Where rustfmt's layout can't say, a file with a `macro_rules!`: every
  // name the added lines write, as before.
  const macros = [...text.slice(0, 23), "macro_rules! m { () => {} }"];
  expect(of(macros, [[4, 4, rewritten, was(4, 4)]])).toEqual([0, 3]);
  // What each change touched, which a narrowing's judge asks of the tests
  // a shadow leaves out (`Changed`, #2608): the functions whose code it
  // changed, and the names of the other items it changed, brought in or
  // took away.
  const changed = (hunks: [number, number, string[], string[]][]) => {
    const picked = pick(map, [{ file: "src/a.rs", hunks }], files, [], { text: () => text.join("\n"), naming: () => [] });
    return picked.kind === "picked" ? picked.changed : picked;
  };
  expect(changed([[4, 4, rewritten, was(4, 4)]])).toEqual({ functions: [0], names: [] });
  expect(changed([[12, 1, ["    #[inline(always)]"], was(12, 1)]])).toEqual({ functions: [1], names: [] });
  expect(changed([[22, 1, ["use crate::new::Fresh;"], was(22, 1)]])).toEqual({ functions: [], names: ["Fresh"] });
  expect(changed([[23, 1, ["pub enum Gone {}"], was(23, 1)]])).toEqual({ functions: [], names: ["Gone"] });
  expect(changed([[9, 0, ["", "    pub fn fresh(&self) {}"], []]])).toEqual({ functions: [], names: ["fresh"] });
  // A `use` taken away: the name it brought in, which what named it no
  // longer finds.
  expect(changed([[22, 1, [""], was(22, 1)]])).toEqual({ functions: [], names: ["Fresh"] });
  // Without edges, nothing's said of what changed.
  expect(pick({ ...map, edges: null }, [{ file: "src/a.rs", hunks: [[6, 1, ["        let x = local + 1;"], was(6, 1)]] }], files, [], { text: () => text.join("\n"), naming: () => [] })).not.toHaveProperty("changed");
});

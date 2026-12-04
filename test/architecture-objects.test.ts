// Whether a value is a JS object is one answer, the representation's
// (`representation/objects.rs`, ADR 1218):
// the analysis of what's changed in place answered it again by a type's
// kind, `object_like`, any struct an object, where the representation
// answers it by the value JS holds. Fixing one but not the other gave
// noisy copies or a `TypeId`'s string written `$assign(slot, { .. })`
// (#2676), and a `Copy` struct's `Duration`, a number, written `a.d += d`,
// changed every copy made before (#2685).
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { root } from "./support";
import { compilerRustFiles } from "../scripts/compiler-crates";

const read = (path: string) => readFileSync(join(root, path), "utf8");
const sources = compilerRustFiles().sort();
const owner = "crates/rust-js-lower/src/representation/objects.rs";
/** `file`'s lines of code, its comments left out. */
const code = (file: string) => read(file).split("\n").map((line) => line.replace(/\/\/.*$/, "")).filter((line) => line.trim() !== "");

test("only the representation answers whether a value is a JS object", () => {
  // Each function whose name says it answers it, by where it's defined.
  const answers = sources.flatMap((file) =>
    code(file).flatMap((line) => [...line.matchAll(/\bfn ((?:is|may_be)_object|[a-z_]*object_like[a-z_]*|may_be_written_in_place|shared_by_owners)\b/g)].map((m) => `${file}: ${m[1]}`)),
  );
  const representation = (found: string) => found.startsWith("crates/rust-js-lower/src/representation");
  expect(answers.filter((found) => !representation(found))).toEqual([
    // Whether an item is a `#[rust_js::object]` struct, an object of
    // methods (ADR 0943): the attribute's question, not a value's.
    "crates/rust-js-lower/src/classes.rs: is_object",
  ]);
  for (const answer of ["is_object", "may_be_object", "may_be_written_in_place", "shared_by_owners"]) {
    expect(answers).toContain(`${owner}: ${answer}`);
  }
});

// The lowering's own `is_object`, `may_be_object` and `shape` are the
// owner's, asked of its body's recognition: none decides apart from it.
test("the lowering's answers of a value's object are the owner's, forwarded", () => {
  const forwarded = read("crates/rust-js-lower/src/representation.rs");
  for (const [method, call] of [["is_object", "self.objects().is_object(ty)"], ["may_be_object", "self.objects().may_be_object(ty)"], ["shape", "self.objects().shape(ty)"]] as const) {
    const at = forwarded.search(new RegExp(`fn ${method}\\(&self, ty: Ty<'tcx>\\)`));
    expect(at, method).toBeGreaterThan(0);
    const body = forwarded.slice(forwarded.indexOf("{", at) + 1, forwarded.indexOf("\n    }\n", at)).trim();
    expect(body, method).toBe(call);
  }
});

// The analysis of what's changed in place asks the owner of each type it
// sees written, and classifies none by its kind itself: no lang item, no
// one-valued struct, no `TypeId` and no `Rc` of its own decides it.
test("the analysis of what's changed in place asks the representation whether a type is an object", () => {
  const analysis = "crates/rust-js-lower/src/analysis/mutation.rs";
  const lines = code(analysis);
  expect(lines.filter((line) => /\bobjects\.may_be_written_in_place\(/.test(line)).length).toBeGreaterThan(10);
  const deciding = /\b(?:one_valued|is_type_id_type|rc_pointee|weak_pointee|LangItem::String)\b/;
  const decided = lines.filter((line) => deciding.test(line)).map((line) => line.trim());
  expect(decided).toEqual([
    // A clone's question, `clones_itself`: text's clone is itself.
    "ty::Adt(adt, _) if tcx.is_lang_item(adt.did(), LangItem::String) => true,",
    "_ if let Some(pointee) = crate::recognition::rc_pointee(tcx, ty) => !counted.counts(tcx, pointee),",
  ]);
});

// Mutations of crates/rust-js-program/src/runtime/provided.js (ADR 0093).
import type { Mutation } from "../../mutations";

export const mutations: Mutation[] = [
  {
    name: "provided-always-the-default",
    breaks: "`$provided` always runs the trait's default, never the impl's own, so a reader of the crate's that writes `read_line` is read by std's (#2414)",
    file: "crates/rust-js-program/src/runtime/provided.js",
    find: "  return written === undefined ? byDefault() : written.apply(undefined, entry);\n",
    replace: "  return byDefault();\n",
    tests: ["test/corpus.test.ts", "-t", "^provided_methods_a_type_writes_are_its_own.rs$"],
  },
  {
    name: "provided-default-made-first",
    breaks: "`$provided` runs the default before it asks for the impl's own, so a reader's default `read_line` reads a line the crate's own `read_line` then follows (#2414)",
    file: "crates/rust-js-program/src/runtime/provided.js",
    find: "  const written = dictionary?.[key];\n  return written === undefined ? byDefault() : written.apply(undefined, entry);\n",
    replace: "  const written = dictionary?.[key];\n  const made = byDefault();\n  return written === undefined ? made : written.apply(undefined, entry);\n",
    tests: ["test/corpus.test.ts", "-t", "^provided_methods_a_type_writes_are_its_own.rs$"],
  },
  {
    name: "owned-carries-nothing",
    breaks: "what generic code's dispatch asks of a value its dictionary steps carries none of its own, so std's compiled `Filter::next` given a crate's iterator that writes `find` runs std's default, `Some(2)` where native runs the own `Some(88)` (#2653)",
    file: "crates/rust-js-program/src/runtime/provided.js",
    find: "  if (iterator.provided === undefined && !(value instanceof $Steps)) return undefined;\n",
    replace: "  return undefined;\n",
    tests: ["test/corpus.test.ts", "-t", "^next_of_an_adapter_given_to_generic_code_runs_its_sources_own_find\\.rs$"],
  },
  {
    name: "owned-of-no-js-iterator",
    breaks: "a JS iterator given by a dictionary of its own steps, which carries its own provided methods itself, is taken to carry none: generic code's `rfind` of a peekable's back, std's compiled body, of an own `rfind` iterator runs std's default (#2653)",
    file: "crates/rust-js-program/src/runtime/provided.js",
    find: "  if (iterator.provided === undefined && !(value instanceof $Steps)) return undefined;\n",
    replace: "  if (iterator.provided === undefined) return undefined;\n",
    tests: ["test/corpus.test.ts", "-t", "^next_of_an_adapter_given_to_generic_code_runs_its_sources_own_find\\.rs$"],
  },
  {
    name: "owned-dictionary-provided-unset",
    breaks: "std's struct given as it is by a dictionary that carries what its impl writes of `DoubleEndedIterator` is asked for its own alone, which a field's `F(C(0).fuse())` wasn't given where it was made: its `rfind` runs std's default, `Some(2)` where native runs the own `Some(44)` (#2653)",
    file: "crates/rust-js-program/src/runtime/provided.js",
    find: "  if (it !== value || iterator.provided === undefined) return it;\n",
    replace: "  return it;\n",
    tests: ["test/corpus.test.ts", "-t", "^rfind_an_iterator_writes_forwarded_by_fuse\\.rs$"],
  },
];

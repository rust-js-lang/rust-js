// Mutations of crates/rust-js-program/src/stable_hash.rs (ADRs 0331, 1196).
import type { Mutation } from "../mutations";

export const mutations: Mutation[] = [
  {
    name: "identity-parts-joined",
    breaks: "the stable hash of a list of parts hashes their bytes alone, so two packages whose parts join to one text, `ab`+`c` and `a`+`bc`, are one identity (ADR 1196, amended)",
    file: "crates/rust-js-program/src/stable_hash.rs",
    find: "        write(&(part.len() as u64).to_le_bytes());\n",
    replace: "",
    unitTests: "library::tests::identities_tell_apart_what_rust_does",
  },
];

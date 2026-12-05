// The wall-clock limits a file of the suite or the scripts gives what it
// runs, found where they're fixed (#2719): a child's limit, `runSync`'s,
// `run`'s, `ownPeak`'s, a test's or a hook's, written as a number of ms, or
// a `const` of one, where `underLoad` (scripts/timing.ts) makes a limit as
// long as the machine's load makes it. Under check:fast's own load, about
// three times the cores, fixed ones stopped a mutation's control's compile
// at 60 s and intervals-shadow's serde compile at 110 s, each a few seconds
// alone. test/fixed-limits.test.ts holds the suite to its list.

/** `src` with each comment, string and regex literal's text blanked, its
 * offsets and lines kept: its code's shape, which a call is read from. */
export function blanked(src: string): string {
  const out = src.split("");
  const blank = (from: number, to: number) => {
    for (let k = from; k < to; k++) if (out[k] !== "\n") out[k] = " ";
  };
  let last = "";
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (c === "/" && (src[i + 1] === "/" || src[i + 1] === "*")) {
      const end = src[i + 1] === "/" ? src.indexOf("\n", i) : src.indexOf("*/", i + 2);
      const to = end < 0 ? src.length : src[i + 1] === "/" ? end : end + 2;
      blank(i, to);
      i = to - 1;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      for (; j < src.length && src[j] !== c; j++) if (src[j] === "\\") j++;
      blank(i + 1, j);
      i = j;
      last = c;
      continue;
    }
    // A regex literal, where an expression starts: its text, whose parens
    // aren't the code's.
    if (c === "/" && (last === "" || "(,=:[!&|?{};+-*%<>~^".includes(last))) {
      let j = i + 1;
      let inClass = false;
      for (; j < src.length && src[j] !== "\n"; j++) {
        if (src[j] === "\\") j++;
        else if (src[j] === "[") inClass = true;
        else if (src[j] === "]") inClass = false;
        else if (src[j] === "/" && !inClass) break;
      }
      blank(i + 1, j);
      i = j;
      last = "/";
      continue;
    }
    if (!/\s/.test(c)) last = c;
  }
  return out.join("");
}

/** The arguments of the call whose `(` is at `open` in `code`, blanked,
 * each its text; none where it isn't closed. */
export function callArgs(code: string, open: number): string[] | undefined {
  const args: string[] = [];
  let depth = 0;
  let start = open + 1;
  for (let i = open; i < code.length; i++) {
    const c = code[i]!;
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      if (--depth > 0) continue;
      const tail = code.slice(start, i).trim();
      return tail === "" ? args : [...args, tail];
    } else if (c === "," && depth === 1) {
      args.push(code.slice(start, i).trim());
      start = i + 1;
    }
  }
  return undefined;
}

/** Of each call that gives a limit, which argument it is: test/child.ts'
 * runners', of what they run, and bun:test's, of a test or a hook. */
export const limitArgs = {
  child: { run: 2, runSync: 2, runBuilds: 2, spawnedSync: 2, ownPeak: 2 },
  bun: { test: 2, it: 2, beforeAll: 1, afterAll: 1, beforeEach: 1, afterEach: 1, setDefaultTimeout: 0 },
} as const;

/** A limit written as a number of ms, `60_000` or `10 * 60_000`. */
const number = /^[\d_]+(?:\s*[*+]\s*[\d_]+)*$/;

/** Each fixed wall-clock limit `src` gives, by its line, its call and the
 * limit: one of a call `limitArgs` names, imported from test/child.ts or
 * bun:test, written as a number or a `const` of one. */
export function fixedLimits(src: string): { line: number; call: string; limit: string }[] {
  const code = blanked(src);
  const named = (from: RegExp) =>
    new Set(
      [...src.matchAll(/import\s*\{([^}]*)\}\s*from\s*"([^"]+)"/g)]
        .filter((m) => from.test(m[2]!))
        .flatMap((m) => m[1]!.split(",").map((name) => name.trim().split(/\s+as\s+/).at(-1)!)),
    );
  const child = named(/(?:^|\/)child$/);
  const bun = named(/^bun:test$/);
  const consts = new Map([...code.matchAll(/\bconst (\w+) = ([\d_]+(?:\s*[*+]\s*[\d_]+)*);/g)].map((m) => [m[1]!, m[2]!]));
  const found: { line: number; call: string; limit: string }[] = [];
  for (const m of code.matchAll(/(?<![\w.$])(\w+)(?:\.(?:each|if|skipIf|todo|only|serial)(?:\([^()]*\))?)?\s*\(/g)) {
    const call = m[1]!;
    const at = child.has(call) ? limitArgs.child[call as keyof typeof limitArgs.child] : bun.has(call) ? limitArgs.bun[call as keyof typeof limitArgs.bun] : undefined;
    if (at === undefined) continue;
    const limit = callArgs(code, m.index! + m[0].length - 1)?.[at];
    if (limit === undefined || !(number.test(limit) || consts.has(limit))) continue;
    found.push({ line: src.slice(0, m.index).split("\n").length, call, limit: consts.has(limit) ? `${limit}, ${consts.get(limit)}` : limit });
  }
  return found;
}

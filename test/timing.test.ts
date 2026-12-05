// The loop's timings (scripts/timing.ts): how a step's time is said
// against its usual, and when it's slower.
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

import { keepFailedLogs } from "../scripts/checkLogs";
import { expected, keptJobs, keptRuns, readJobTimes, recordJobTimes } from "../scripts/jobTimes";
import { elapsedSeconds, said, strays, worktreeRoots, type Stray } from "../scripts/strays";
import { buildDirs, cargoBlocked, groupSaid, groupSeconds, jobs, lockOf, ranKey, stopGrace } from "../scripts/checkFast";
import { compared, median, shown, slower, type Timing, underLoad } from "../scripts/timing";
import { floorBytes, mainCheckoutOf } from "./bounded";
import { fixture, root } from "./support";

const runs = (step: string, seconds: number[]): Timing[] =>
  seconds.map((s, i) => ({ step, seconds: s, at: `2026-10-11T00:0${i}:00Z`, commit: "abc" }));

test("a time reads as a person says it", () => {
  expect([shown(0.85), shown(4.24), shown(38.4), shown(200), shown(120)]).toEqual(["850 ms", "4.2 s", "38 s", "3 min 20 s", "2 min"]);
});

test("a step's usual is the middle of its last runs", () => {
  expect([median([3, 1, 2]), median([4, 1, 3, 2])]).toEqual([2, 2.5]);
});

test("slower is a quarter and five seconds over the usual, not noise", () => {
  expect([slower(46, 36), slower(40, 36), slower(6, 4), slower(30, 20)]).toEqual([true, false, false, true]);
});

test("a time is said against the step's last ten runs, once there are three", () => {
  expect(compared("check:fast", 38, runs("check:fast", [36, 37]))).toBe("check:fast 38 s");
  expect(compared("check:fast", 38, runs("check:fast", [36, 37, 35]))).toBe("check:fast 38 s (usual 36 s)");
  expect(compared("check:fast", 52, runs("check:fast", [36, 37, 35]))).toBe("check:fast 52 s (usual 36 s)  ⚠ slower than usual: why?");
  // Another step's runs aren't its usual.
  expect(compared("port build", 52, runs("check:fast", [36, 37, 35]))).toBe("port build 52 s");
});

// A step the selection sizes, a corpus part or the test files, is said
// against the runs that ran what it ran: a part of a selection's 8 cases
// said against a whole run's 200 reads fast, and a whole run after selected
// ones "slower than usual".
test("a step's usual is of the runs that ran the same, a selection's never a whole run's", () => {
  const step = "check:fast corpus 1/12";
  const keyed = (seconds: number[], ran: string) => runs(step, seconds).map((t) => ({ ...t, ran }));
  const whole = keyed([75, 80, 78], "all");
  const same = keyed([8, 9, 10], "some abc");
  expect(compared(step, 9, whole, "some abc")).toBe(`${step} 9.0 s`);
  expect(compared(step, 9, [...whole, ...same], "some abc")).toBe(`${step} 9.0 s (usual 9.0 s)`);
  expect(compared(step, 80, [...same, ...whole, ...keyed([7], "some def")], "all")).toBe(`${step} 1 min 20 s (usual 1 min 18 s)`);
  // Runs kept before the key, of either, are neither's usual.
  expect(compared(step, 80, runs(step, [75, 80, 78]), "all")).toBe(`${step} 1 min 20 s`);
  // The key: of no selection, all; of one, its files, cases and forms in
  // any order; of a sanity pass's cap, said apart.
  const picked = { files: new Set(["test/a.test.ts", "test/b.test.ts"]), cases: ["x.rs", "y.rs"], forms: [] };
  expect(ranKey(undefined)).toBe("all");
  expect(ranKey(picked)).toMatch(/^some [0-9a-f]{12}$/);
  expect(ranKey({ ...picked, files: new Set(["test/b.test.ts", "test/a.test.ts"]), cases: ["y.rs", "x.rs"] })).toBe(ranKey(picked));
  expect(ranKey({ ...picked, cases: ["x.rs"] })).not.toBe(ranKey(picked));
  expect(ranKey({ ...picked, forms: ["x.rs"] })).not.toBe(ranKey(picked));
  expect(ranKey(picked, true)).toBe(`capped ${ranKey(picked).slice("some ".length)}`);
});

// What the loop left running, parented by launchd and working in a
// worktree's `target/`, is named by `check:fast` and `bun run task start`:
// one held a core for 28 hours, unseen, every timing beside it (2026-11-09).
// A shell's background `sleep`, its shell gone, is one; `ps`'s time read
// as `[[dd-]hh:]mm:ss`.
test("a process the loop left running in a target is named, with how to stop it", async () => {
  expect([elapsedSeconds("05"), elapsedSeconds("01:02"), elapsedSeconds("03:00:01"), elapsedSeconds("1-04:31:12")]).toEqual([5, 62, 10_801, 102_672]);
  const dir = fixture("stray");
  const shell = Bun.spawnSync(["sh", "-c", "sleep 30 > /dev/null 2>&1 & echo $!"], { cwd: dir });
  const pid = Number(shell.stdout.toString().trim());
  try {
    let found: Stray[] = [];
    for (let i = 0; i < 50 && !found.some((s) => s.pid === pid); i++) {
      found = strays(root, 0);
      if (!found.some((s) => s.pid === pid)) await Bun.sleep(100);
    }
    const stray = found.find((s) => s.pid === pid);
    expect(stray?.cwd).toBe(realpathSync(dir));
    expect(said([stray!])).toContain(`kill ${pid}`);
    // An hour on, it's one; a minute in, it's not yet.
    expect(strays(root).some((s) => s.pid === pid)).toBe(false);
  } finally {
    process.kill(pid);
  }
  expect(said([])).toBeUndefined();
});

// A worktree beside the main checkout, `git worktree add ../x`, is one of
// the repository's too: what the loop left in its `target/` is named from
// any of them (#1449), where only the main checkout's were searched.
test("a stray in a worktree outside the main checkout is named", async () => {
  const dir = realpathSync(fixture("strays-repo"));
  const [main, outside] = [join(dir, "main"), join(dir, "outside")];
  mkdirSync(main);
  const git = (cwd: string, ...args: string[]) => Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  git(main, "init", "-q");
  git(main, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "start");
  expect(git(main, "worktree", "add", "-q", "--detach", outside).exitCode).toBe(0);
  expect(worktreeRoots(main)).toEqual([main, outside]);
  mkdirSync(join(outside, "target"));
  const shell = Bun.spawnSync(["sh", "-c", "sleep 30 > /dev/null 2>&1 & echo $!"], { cwd: join(outside, "target") });
  const pid = Number(shell.stdout.toString().trim());
  try {
    let found: Stray[] = [];
    for (let i = 0; i < 50 && !found.some((s) => s.pid === pid); i++) {
      found = strays(main, 0);
      if (!found.some((s) => s.pid === pid)) await Bun.sleep(100);
    }
    expect(found.find((s) => s.pid === pid)?.cwd).toBe(join(outside, "target"));
  } finally {
    process.kill(pid);
  }
});

// Of rust-js checked out as another repository's submodule, git lists its
// git dir, `<parent>/.git/modules/rust-js`, as its main worktree: each
// worktree's root is the checkout, from the submodule and from a worktree
// linked to it, and so is what `mainCheckoutOf` finds (#1686).
test("a submodule's worktrees are its checkouts, not its git dir", () => {
  const dir = realpathSync(fixture("submodule-repo"));
  const [source, parent] = [join(dir, "source"), join(dir, "parent")];
  const git = (cwd: string, ...args: string[]) =>
    Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "protocol.file.allow=always", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  for (const repo of [source, parent]) {
    mkdirSync(repo);
    git(repo, "init", "-q");
    git(repo, "commit", "-q", "--allow-empty", "-m", "start");
  }
  expect(git(parent, "submodule", "add", "-q", source, "rust-js").exitCode).toBe(0);
  const sub = join(parent, "rust-js");
  const linked = join(dir, "linked");
  expect(git(sub, "worktree", "add", "-q", "--detach", linked).exitCode).toBe(0);
  expect([worktreeRoots(sub), worktreeRoots(linked)]).toEqual([
    [sub, linked],
    [sub, linked],
  ]);
  expect([mainCheckoutOf(sub), mainCheckoutOf(linked)]).toEqual([sub, sub]);
});

// check:fast's pool starts the longest job first by each job's last runs on
// the machine, in any of its checkouts (#1364): a new worktree's own
// `target/` has none. Each job's last five runs are kept, of at most a
// thousand jobs, the least recently run dropped first, and nothing is
// written below the disk's floor.
test("the machine keeps each job's last runs, bounded, for every checkout's pool", () => {
  const store = fixture("job-times");
  const roomy = () => floorBytes + 2 ** 30;
  for (let i = 1; i <= keptRuns + 2; i++) recordJobTimes([{ name: "corpus 1/12", seconds: i, cores: 1 }], { store, now: i, free: roomy });
  expect(readJobTimes(store)["corpus 1/12"]).toEqual({ seconds: [3, 4, 5, 6, 7], cores: [1, 1, 1, 1, 1], at: keptRuns + 2 });
  const many = Array.from({ length: keptJobs + 5 }, (_, i) => ({ name: `test/f${i}.test.ts`, seconds: 1, cores: 1 }));
  recordJobTimes(many, { store, now: 100, free: roomy });
  const kept = readJobTimes(store);
  expect(Object.keys(kept).length).toBe(keptJobs);
  expect(kept["corpus 1/12"]).toBeUndefined();
  recordJobTimes([{ name: "below the floor", seconds: 1, cores: 1 }], { store, now: 200, free: () => floorBytes - 1 });
  expect(readJobTimes(store)["below the floor"]).toBeUndefined();
});

// A job whose work the change sizes, the rows of the iterator tables it
// names, is expected to take its size at its last runs' pace, not its last
// time (#1364): 0.1 s after a change that named none, the rows of the next
// one started last and ran alone for two minutes. An unsized job's is its
// last times'; one not yet measured, or of no run of some size, starts first.
test("a job the change sizes is expected to take its size at its runs' pace", () => {
  const store = fixture("job-times-sized");
  const roomy = () => floorBytes + 2 ** 30;
  const rows = "the rows the change names";
  recordJobTimes([{ name: rows, seconds: 0.1, cores: 1 }], { store, now: 1, free: roomy });
  expect(expected(readJobTimes(store)[rows], 9000).longest).toBe(Number.POSITIVE_INFINITY);
  recordJobTimes([{ name: rows, seconds: 0.1, cores: 1, size: 0 }], { store, now: 2, free: roomy });
  recordJobTimes([{ name: rows, seconds: 30, cores: 5, size: 3000 }], { store, now: 3, free: roomy });
  recordJobTimes([{ name: rows, seconds: 12, cores: 5, size: 600 }], { store, now: 4, free: roomy });
  const kept = readJobTimes(store)[rows];
  expect(kept.sizes).toEqual([null, 0, 3000, 600]);
  expect(expected(kept, 9000).longest).toBeCloseTo(180);
  expect(expected(kept, 9000).usual).toBeCloseTo(135);
  expect(expected(kept, 0)).toEqual({ longest: 0, usual: 0 });
  // Of none, it's nothing, measured or not: not started first.
  expect(expected(undefined, 0)).toEqual({ longest: 0, usual: 0 });
  expect(expected(kept)).toEqual({ longest: 30, usual: 6.05 });
  expect(expected(undefined).longest).toBe(Number.POSITIVE_INFINITY);
  recordJobTimes([{ name: "fmt", seconds: 8, cores: 1 }], { store, now: 5, free: roomy });
  expect(readJobTimes(store).fmt.sizes).toBeUndefined();
});

test("check:fast keeps each failing job's whole output, a file each, in its run's directory", () => {
  const store = fixture("check-logs");
  expect(keepFailedLogs([], { store })).toBeUndefined();
  const log = `${"x".repeat(5000)}\nthe last line`;
  const run = keepFailedLogs([{ name: "corpus 6/14", log }, { name: "test/child.test.ts", log: "flaked" }], { store, now: new Date(0) });
  expect(run).toBe(join(store, `1970-01-01T00-00-00-000Z-${process.pid}`));
  expect(readdirSync(run!).sort()).toEqual(["corpus-6-14.log", "test-child.test.ts.log"]);
  expect(readFileSync(join(run!, "corpus-6-14.log"), "utf8")).toBe(log);
});

// The pool starts a job once none runs, whatever the shares the ended ones
// held left of their sum: 0.1, 1.3 and 2.7 of a core, each ended in turn,
// leave `8.9e-16`, not 0, and a job of every one of five cores waited on it
// with nothing running to wake it, the check idle until its outer limit
// (2026-11-14).
test("check:fast's pool starts a job of every core once the ones before it end, whatever their shares sum to", async () => {
  const dir = fixture("check-pool-shares");
  rmSync(join(dir, "times"), { recursive: true, force: true });
  const child = join(dir, "pool.ts");
  writeFileSync(
    child,
    `import { run } from ${JSON.stringify(join(root, "scripts/checkFast.ts"))};
import { checkLogRun } from ${JSON.stringify(join(root, "scripts/checkLogs.ts"))};
const job = (name: string, cmd: string[], weight: number, size?: number) => ({ name, cmd, env: {}, timeout: 120, weight, memory: 0, size });
// The job of every core last, its size none: of jobs never run, the rest are of no known length.
const ran = await run([job("a tenth of a core", ["sleep", "0.2"], 0.1), job("1.3 cores", ["sleep", "0.4"], 1.3), job("2.7 cores", ["sleep", "0.6"], 2.7), job("every core", ["true"], 5, 0)], "unused", 5, { began: Date.now(), samples: [] }, checkLogRun({ store: ${JSON.stringify(join(dir, "store"))} }), ${JSON.stringify(join(dir, "times"))});
console.log(\`ran \${ran.length}\`);
`,
  );
  const p = Bun.spawn(["bun", child], { cwd: root, stdout: "pipe", stderr: "pipe" });
  const timer = setTimeout(() => p.kill("SIGKILL"), 30_000);
  const out = await new Response(p.stdout).text();
  await p.exited;
  clearTimeout(timer);
  expect(out).toContain("ran 4");
}, underLoad(60_000));

// The pool starts what fits the room left, longest first, not only the
// queue's next job: of 2 cores, A of one waits for C of one to start, and
// B, of both, or of more memory than the machine's, must run alone. Waiting
// for B to fit, the pool held C back, and A's wait ran out (#1762).
test("check:fast's pool starts a later job that fits while an earlier one can't yet, of cores and of memory", async () => {
  for (const heavy of ["cores", "memory"] as const) {
    const dir = fixture(`check-pool-backfill-${heavy}`);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const released = join(dir, "released");
    const times = join(dir, "times");
    // Their usual lengths put them A, B, C; their cores, as measured, 1, 2 or 1, 1.
    recordJobTimes(
      [
        { name: "A", seconds: 30, cores: 1 },
        { name: "B", seconds: 20, cores: heavy === "cores" ? 2 : 1 },
        { name: "C", seconds: 10, cores: 1 },
      ],
      { store: times, free: () => Infinity },
    );
    const child = join(dir, "pool.ts");
    writeFileSync(
      child,
      `import { run } from ${JSON.stringify(join(root, "scripts/checkFast.ts"))};
import { checkLogRun } from ${JSON.stringify(join(root, "scripts/checkLogs.ts"))};
const job = (name: string, cmd: string[], memory = 0) => ({ name, cmd, env: {}, timeout: 120, weight: 1, memory });
const ran = await run([
  job("A", ["sh", "-c", "for i in $(seq 1 50); do [ -e ${released} ] && exit 0; sleep 0.1; done; exit 1"]),
  job("B", ["true"], ${heavy === "memory" ? "1e6" : "0"}),
  job("C", ["touch", ${JSON.stringify(released)}]),
], "unused", 2, { began: Date.now(), samples: [] }, checkLogRun({ store: ${JSON.stringify(join(dir, "logs"))} }), ${JSON.stringify(times)}, ${JSON.stringify(join(dir, "leases"))});
console.log(ran.map((r) => \`\${r.job.name} \${r.code}\`).join(", "));
`,
    );
    const p = Bun.spawn(["bun", child], { cwd: root, stdout: "pipe", stderr: "pipe", env: { ...process.env, RUST_JS_LEASED: "" } });
    const out = await new Response(p.stdout).text();
    await p.exited;
    expect([heavy, out.trim().split("\n").at(-1)]).toEqual([heavy, "A 0, C 0, B 0"]);
  }
}, underLoad(60_000));

// The pool runs its jobs in the cores the machine has free as it asks
// (scripts/shard.ts' `machine`), not in every core it counted as it began,
// and tells each job the cores it counts it holding, so what the job starts
// sizes to them (#2684). Of 3 cores free, `wide`, measured at 2.3, and
// `narrow`, at 0.4, start together, told 3 and 1; `after`, of one core,
// fits only once `wide` has ended, though the run was given 8 as its
// machine's own.
test("check:fast's pool starts each job in the cores the machine has free, and tells it the cores it holds", async () => {
  const dir = fixture("check-pool-free-cores");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const times = join(dir, "times");
  recordJobTimes(
    [
      { name: "wide", seconds: 30, cores: 2.3 },
      { name: "narrow", seconds: 20, cores: 0.4 },
      { name: "after", seconds: 10, cores: 1 },
    ],
    { store: times, free: () => Infinity },
  );
  const told = (name: string) => `echo "$RUST_JS_CORES $CARGO_BUILD_JOBS $RUST_TEST_THREADS" > ${join(dir, name)}`;
  const child = join(dir, "pool.ts");
  writeFileSync(
    child,
    `import { run } from ${JSON.stringify(join(root, "scripts/checkFast.ts"))};
import { checkLogRun } from ${JSON.stringify(join(root, "scripts/checkLogs.ts"))};
const job = (name: string, cmd: string[]) => ({ name, cmd, env: {}, timeout: 120, weight: 1, memory: 0 });
const ran = await run([
  job("wide", ["sh", "-c", ${JSON.stringify(`${told("wide")}; sleep 0.5; touch ${join(dir, "wide-done")}`)}]),
  job("narrow", ["sh", "-c", ${JSON.stringify(told("narrow"))}]),
  job("after", ["test", "-e", ${JSON.stringify(join(dir, "wide-done"))}]),
], "unused", { all: 8, free: () => 3 }, { began: Date.now(), samples: [] }, checkLogRun({ store: ${JSON.stringify(join(dir, "logs"))} }), ${JSON.stringify(times)}, ${JSON.stringify(join(dir, "leases"))});
console.log(ran.map((r) => \`\${r.job.name} \${r.code}\`).join(", "));
`,
  );
  const p = Bun.spawn(["bun", child], { cwd: root, stdout: "pipe", stderr: "pipe", env: { ...process.env, RUST_JS_LEASED: "" } });
  const timer = setTimeout(() => p.kill("SIGKILL"), 30_000);
  const out = await new Response(p.stdout).text();
  await p.exited;
  clearTimeout(timer);
  expect(out.trim().split("\n").at(-1)).toBe("wide 0, narrow 0, after 0");
  expect(["wide", "narrow"].map((name) => readFileSync(join(dir, name), "utf8").trim())).toEqual(["3 3 3", "1 1 1"]);
}, underLoad(60_000));

// The last job to start is told the room nothing queued will take: alone,
// the crate corpus was told 7 of a quiet machine's 15 and took 21.5 s
// where it took 20.2 s with all 15, clippy 3.6 s against 3.1 s told 2,
// `cargo test` 5.7 s against 5.4 s (#2684). One started while others
// still wait is told its own count, so a whole check's jobs don't take
// more than the machine has between them.
test("check:fast tells the last job to start the room nothing queued will take", async () => {
  const dir = fixture("check-pool-unclaimed-room");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const times = join(dir, "times");
  recordJobTimes(
    [
      { name: "first", seconds: 30, cores: 0.8 },
      { name: "last", seconds: 20, cores: 0.8 },
    ],
    { store: times, free: () => Infinity },
  );
  const told = (name: string) => `echo "$RUST_JS_CORES $CARGO_BUILD_JOBS" > ${join(dir, name)}`;
  const child = join(dir, "pool.ts");
  writeFileSync(
    child,
    `import { run } from ${JSON.stringify(join(root, "scripts/checkFast.ts"))};
import { checkLogRun } from ${JSON.stringify(join(root, "scripts/checkLogs.ts"))};
const job = (name: string, cmd: string[], weight: number) => ({ name, cmd, env: {}, timeout: 120, weight, memory: 0 });
const ran = await run([
  job("first", ["sh", "-c", ${JSON.stringify(told("first"))}], 2),
  job("last", ["sh", "-c", ${JSON.stringify(told("last"))}], 2),
], "unused", { all: 15, free: () => 15 }, { began: Date.now(), samples: [] }, checkLogRun({ store: ${JSON.stringify(join(dir, "logs"))} }), ${JSON.stringify(times)}, ${JSON.stringify(join(dir, "leases"))});
console.log(ran.map((r) => \`\${r.job.name} \${r.code}\`).join(", "));
`,
  );
  const p = Bun.spawn(["bun", child], { cwd: root, stdout: "pipe", stderr: "pipe", env: { ...process.env, RUST_JS_LEASED: "" } });
  const timer = setTimeout(() => p.kill("SIGKILL"), 30_000);
  const out = await new Response(p.stdout).text();
  await p.exited;
  clearTimeout(timer);
  expect(out.trim().split("\n").at(-1)).toBe("first 0, last 0");
  expect(["first", "last"].map((name) => readFileSync(join(dir, name), "utf8").trim())).toEqual(["2 2", "13 13"]);
}, underLoad(60_000));

// A job said to fan out to more than a core is told at least that many,
// whatever its last runs measured: the change's mutations, measured at 1.2
// cores over runs of a few, were told 2 for a run of 96, which ran two
// tests at once and was stopped at its limit (#2684). A job of a core,
// measured at less, is told one, where another still waits behind it.
test("check:fast tells a job said to fan out at least the cores it's said to, whatever its last runs measured", async () => {
  const dir = fixture("check-pool-said-cores");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const times = join(dir, "times");
  recordJobTimes(
    [
      { name: "fans", seconds: 30, cores: 1.2 },
      { name: "one", seconds: 20, cores: 0.4 },
      { name: "after", seconds: 10, cores: 1 },
    ],
    { store: times, free: () => Infinity },
  );
  const told = (name: string) => `echo "$RUST_JS_CORES" > ${join(dir, name)}`;
  const child = join(dir, "pool.ts");
  writeFileSync(
    child,
    `import { run } from ${JSON.stringify(join(root, "scripts/checkFast.ts"))};
import { checkLogRun } from ${JSON.stringify(join(root, "scripts/checkLogs.ts"))};
const job = (name: string, cmd: string[], weight: number) => ({ name, cmd, env: {}, timeout: 120, weight, memory: 0 });
const ran = await run([
  job("fans", ["sh", "-c", ${JSON.stringify(told("fans"))}], 7),
  job("one", ["sh", "-c", ${JSON.stringify(told("one"))}], 1),
  job("after", ["true"], 1),
], "unused", { all: 15, free: () => 15 }, { began: Date.now(), samples: [] }, checkLogRun({ store: ${JSON.stringify(join(dir, "logs"))} }), ${JSON.stringify(times)}, ${JSON.stringify(join(dir, "leases"))});
console.log(ran.map((r) => \`\${r.job.name} \${r.code}\`).join(", "));
`,
  );
  const p = Bun.spawn(["bun", child], { cwd: root, stdout: "pipe", stderr: "pipe", env: { ...process.env, RUST_JS_LEASED: "" } });
  const timer = setTimeout(() => p.kill("SIGKILL"), 30_000);
  const out = await new Response(p.stdout).text();
  await p.exited;
  clearTimeout(timer);
  expect(out.trim().split("\n").at(-1)).toBe("fans 0, one 0, after 0");
  expect(["fans", "one"].map((name) => readFileSync(join(dir, name), "utf8").trim())).toEqual(["7", "1"]);
}, underLoad(60_000));

// A job's group goes as the job ends, its watcher with it, while the check
// runs on: each job's watcher stayed until the check ended, and asked each
// second whether it had, 121 of them at once (#2637). Ten quick jobs end
// while a long one waits to be let go; then none of theirs is left.
test("check:fast stops a job's group as the job ends, while the check runs on", async () => {
  const dir = fixture("check-job-group-ends");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const started = join(dir, "started");
  const released = join(dir, "released");
  // Of this run alone, in each quick job's command and so in its watcher's.
  const marker = `quick-job-${process.pid}-${Date.now()}`;
  const child = join(dir, "pool.ts");
  writeFileSync(
    child,
    `import { run } from ${JSON.stringify(join(root, "scripts/checkFast.ts"))};
import { checkLogRun } from ${JSON.stringify(join(root, "scripts/checkLogs.ts"))};
const job = (name: string, cmd: string[]) => ({ name, cmd, env: {}, timeout: 120, weight: 1, memory: 0 });
const quick = Array.from({ length: 10 }, (_, i) => job("quick " + i, ["sh", "-c", "touch " + ${JSON.stringify(dir)} + "/quick-$1", "${marker}", String(i)]));
const ran = await run([job("long", ["sh", "-c", "touch ${started}; while [ ! -e ${released} ]; do sleep 0.05; done"]), ...quick], "unused", 4, { began: Date.now(), samples: [] }, checkLogRun({ store: ${JSON.stringify(join(dir, "logs"))} }), ${JSON.stringify(join(dir, "times"))}, ${JSON.stringify(join(dir, "leases"))});
console.log(ran.map((r) => r.code).join(" "));
`,
  );
  const left = () => Bun.spawnSync(["pgrep", "-f", marker]).stdout.toString().split("\n").filter(Boolean).length;
  const p = Bun.spawn(["bun", child], { cwd: root, stdout: "pipe", stderr: "pipe", env: { ...process.env, RUST_JS_LEASED: "" } });
  try {
    const ended = () => existsSync(started) && Array.from({ length: 10 }, (_, i) => existsSync(join(dir, `quick-${i}`))).every(Boolean);
    for (let i = 0; i < 400 && !ended(); i++) await Bun.sleep(25);
    expect(ended()).toBe(true);
    for (let i = 0; i < 100 && left() > 0; i++) await Bun.sleep(50);
    // The long job still runs, held until it's let go.
    expect([left(), p.exitCode]).toEqual([0, null]);
  } finally {
    writeFileSync(released, "");
  }
  const out = await new Response(p.stdout).text();
  await p.exited;
  expect(out.trim().split("\n").at(-1)).toBe(Array(11).fill(0).join(" "));
}, underLoad(60_000));

// A check an outer limit stops mid-pool keeps each failure it had: its
// whole output written as its job fails, not as the pool ends (#1706).
// The pool runs a job that fails at once beside one that would run on; the
// check is killed as the failure is said, and its log is there.
test("check:fast keeps a failing job's whole output as it fails, though the check is killed before its pool ends", async () => {
  const dir = fixture("check-logs-killed");
  const store = join(dir, "store");
  const child = join(dir, "pool.ts");
  writeFileSync(
    child,
    `import { run } from ${JSON.stringify(join(root, "scripts/checkFast.ts"))};
import { checkLogRun } from ${JSON.stringify(join(root, "scripts/checkLogs.ts"))};
const job = (name: string, cmd: string[]) => ({ name, cmd, env: {}, timeout: 120, weight: 1, memory: 0 });
await run([job("fails", ["sh", "-c", "echo the whole output of a failure; exit 1"]), job("runs on", ["sleep", "60"])], "unused", 4, { began: Date.now(), samples: [] }, checkLogRun({ store: ${JSON.stringify(store)} }));
`,
  );
  const p = Bun.spawn(["bun", child], { cwd: root, stdout: "pipe", stderr: "pipe" });
  const reader = p.stdout.getReader();
  let out = "";
  const deadline = Date.now() + 60_000;
  while (!out.includes("FAIL fails") && Date.now() < deadline) {
    const { value, done } = await reader.read();
    if (done) break;
    out += new TextDecoder().decode(value);
  }
  // The job still running, then the check: killed before its pool ends.
  const running = Bun.spawnSync(["pgrep", "-P", String(p.pid), "sleep"]).stdout.toString().trim();
  for (const pid of running.split("\n").filter(Boolean)) process.kill(Number(pid), "SIGKILL");
  p.kill("SIGKILL");
  await p.exited;
  expect(out).toContain("FAIL fails");
  const runs = existsSync(store) ? readdirSync(store) : [];
  expect(runs.length).toBe(1);
  expect(out).toContain(`its whole output: ${join(store, runs[0])}`);
  expect(readFileSync(join(store, runs[0], "fails.log"), "utf8")).toContain("the whole output of a failure");
}, underLoad(90_000));

// A fail-fast run's stop ends the run at once: each job running is stopped
// with what it started, its group, and a pipe of its that a process in a
// group of its own still holds is let go `stopGrace` on. The stop told the
// job alone, and the pool waited on the pipes what it started held: a
// retirement's suite stopped at its first failure in 2 min and ended at its
// 2,400 s limit, saying it said nothing (2026-11-24).
test("check:fast's fail-fast stop ends the run within seconds, though what a job started holds its output", async () => {
  const dir = fixture("check-fail-fast-stop");
  const child = join(dir, "pool.ts");
  // Of this run alone, by its pid: a mutation run tests its control and its
  // mutants at once, each finding or killing the others'.
  const own = (process.pid % 100_000) / 1e6;
  const holders = { group: `sleep ${117 + own}`, apart: `sleep ${118 + own}` };
  writeFileSync(
    child,
    `import { run } from ${JSON.stringify(join(root, "scripts/checkFast.ts"))};
import { checkLogRun } from ${JSON.stringify(join(root, "scripts/checkLogs.ts"))};
const job = (name: string, cmd: string[]) => ({ name, cmd, env: {}, timeout: 600, weight: 1, memory: 0 });
const holding = process.argv[2] === "group"
  ? ["sh", "-c", "${holders.group} & ${holders.group}"]
  : [process.execPath, "-e", "Bun.spawn(['sleep', '${118 + own}'], { detached: true, stdout: 'inherit', stderr: 'inherit' }); await Bun.sleep(120000)"];
const began = Date.now();
await run([job("fails", ["sh", "-c", "sleep 0.5; exit 1"]), job("holds its output", holding)], "unused", 4, { began: Date.now(), samples: [] }, checkLogRun({ store: ${JSON.stringify(join(dir, "logs"))} }), ${JSON.stringify(join(dir, "times"))}, ${JSON.stringify(join(dir, "leases"))}, true);
console.log("ended after", Date.now() - began);
`,
  );
  const ended = async (holder: "group" | "apart") => {
    const p = Bun.spawn(["bun", child, holder], { cwd: root, stdout: "pipe", stderr: "pipe", env: { ...process.env, RUST_JS_LEASED: "" } });
    const timer = setTimeout(() => p.kill("SIGKILL"), 60_000);
    const out = await new Response(p.stdout).text();
    await p.exited;
    clearTimeout(timer);
    const after = Number(/ended after (\d+)/.exec(out)?.[1] ?? Number.NaN);
    expect([holder, out.includes("stopped at its first failure"), Number.isFinite(after)]).toEqual([holder, true, true]);
    return after;
  };
  try {
    // The failure at 0.5 s; the run's end within seconds of it: at once of
    // its group, at `stopGrace` of a pipe held apart.
    for (const [holder, within] of [["group", 2_500], ["apart", stopGrace + 2_500]] as const) {
      const after = await ended(holder);
      expect([holder, after < 500 + within]).toEqual([holder, true]);
    }
    // Nothing of the job's own group left running.
    expect(Bun.spawnSync(["pgrep", "-f", holders.group]).stdout.toString().trim()).toBe("");
  } finally {
    for (const holder of Object.values(holders)) Bun.spawnSync(["pkill", "-f", holder]);
  }
}, underLoad(150_000));

// A passing job's output is normally hidden. An observed child overrun is
// still a slow spot and must remain visible, labelled by that actual job.
test("check:fast preserves a passing job's child observation warning", () => {
  const dir=fixture("child-observation-job");
  const deadline=underLoad(500);
  const command=[
    'import {run} from '+JSON.stringify(join(root,"test/child.ts"))+';',
    'const pending=run([process.execPath,"-e","void 0"],process.cwd(),'+deadline+');',
    'Bun.spawnSync(["/bin/sleep",'+JSON.stringify(String((deadline+200)/1000))+'],{timeout:'+(deadline+1000)+'});',
    'const answer=await pending;if(answer.code!==0||answer.timedOut)throw new Error("child did not complete");',
  ].join("\n");
  const job={name:"child observation job",cmd:[process.execPath,"-e",command],env:{},timeout:30,weight:1,memory:0};
  const source=[
    'import {run} from '+JSON.stringify(join(root,"scripts/checkFast.ts"))+';',
    'import {checkLogRun} from '+JSON.stringify(join(root,"scripts/checkLogs.ts"))+';',
    'const results=await run('+JSON.stringify([job])+',"unused",1,{began:Date.now(),samples:[]},checkLogRun({store:'+JSON.stringify(join(dir,"logs"))+'}),'+JSON.stringify(join(dir,"times"))+','+JSON.stringify(join(dir,"leases"))+');',
    'if(results.some(result=>result.code!==0))throw new Error("job did not pass");',
  ].join("\n");
  const result=Bun.spawnSync([process.execPath,"-e",source],{cwd:root,timeout:underLoad(10000),env:{...process.env,RUST_JS_LEASED:""}});
  expect([result.exitCode,result.signalCode ?? null]).toEqual([0,null]);
  expect(result.stderr.toString()).toContain("child observation job: warning: child observed ");
  expect(result.stderr.toString()).toContain("a blocked parent or a slow child");
});

// A test file whose Bun crashed in its own start, of a signal before its
// preload said it had started, is run once more, said so, and its crash's
// output kept: Bun 1.4.5 trapped once 1 ms in, in JavaScriptCore's first
// JIT write, failing a push whose three reruns passed (#2472). A crash
// once its preload ran, a second crash, or an exit with no signal fails as
// it is. A `bun` of the test's own, first on the path, crashes as each
// file's name says, counting its runs: no Bun's test runner runs, so
// the job's command, the pool's form of a test file's, is no `bunTest`'s.
test("check:fast runs a test file once more where Bun crashed before its first test, and only then", async () => {
  const dir = fixture("check-crashed-start");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "bin"), { recursive: true });
  writeFileSync(
    join(dir, "bin", "bun"),
    `#!/bin/sh
n=$(($(cat "$COUNT" 2>/dev/null || echo 0) + 1)); echo $n > "$COUNT"
case "$MODE:$n" in
  crash-once:1|crash-twice:*) kill -TRAP $$ ;;
  crash-started:*) touch "$RUST_JS_STARTED"; kill -TRAP $$ ;;
  exit-unstarted:*) exit 1 ;;
esac
touch "$RUST_JS_STARTED"
`,
    { mode: 0o755 },
  );
  const modes = ["crash-once", "crash-twice", "crash-started", "exit-unstarted"];
  const store = join(dir, "logs");
  const child = join(dir, "pool.ts");
  writeFileSync(
    child,
    `import { run } from ${JSON.stringify(join(root, "scripts/checkFast.ts"))};
import { checkLogRun } from ${JSON.stringify(join(root, "scripts/checkLogs.ts"))};
const job = (mode: string) => ({ name: \`test/\${mode}.test.ts\`, cmd: \`bun test test/\${mode}.test.ts\`.split(" "), env: { MODE: mode, COUNT: ${JSON.stringify(dir)} + "/" + mode }, timeout: 60, weight: 1, memory: 0 });
const ran = await run(${JSON.stringify(modes)}.map(job), "unused", 4, { began: Date.now(), samples: [] }, checkLogRun({ store: ${JSON.stringify(store)} }), ${JSON.stringify(join(dir, "times"))}, ${JSON.stringify(join(dir, "leases"))});
console.log(JSON.stringify(ran.map((r) => [r.job.name, r.code])));
`,
  );
  const p = Bun.spawn([process.execPath, child], { cwd: root, stdout: "pipe", stderr: "pipe", env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}`, RUST_JS_LEASED: "" } });
  const timer = setTimeout(() => p.kill("SIGKILL"), underLoad(30_000));
  const out = await new Response(p.stdout).text();
  await p.exited;
  clearTimeout(timer);
  const codes = Object.fromEntries(JSON.parse(out.trim().split("\n").at(-1)!) as [string, number][]);
  const runs = Object.fromEntries(modes.map((mode) => [mode, Number(readFileSync(join(dir, mode), "utf8"))]));
  expect({ codes, runs }).toEqual({
    codes: { "test/crash-once.test.ts": 0, "test/crash-twice.test.ts": 133, "test/crash-started.test.ts": 133, "test/exit-unstarted.test.ts": 1 },
    runs: { "crash-once": 2, "crash-twice": 2, "crash-started": 1, "exit-unstarted": 1 },
  });
  expect(out).toContain("RERUN test/crash-once.test.ts: Bun died of SIGTRAP before its first test (#2472), run once more; its output: ");
  expect(out).not.toContain("RERUN test/crash-started.test.ts");
  expect(readdirSync(join(store, readdirSync(store)[0]!)).sort()).toEqual([
    "test-crash-once.test.ts-crashed-at-start.log",
    "test-crash-started.test.ts.log",
    "test-crash-twice.test.ts-crashed-at-start.log",
    "test-crash-twice.test.ts.log",
    "test-exit-unstarted.test.ts.log",
  ]);
}, underLoad(60_000));

// A group of files, the browsers' or every other one, is said by its files'
// own seconds, summed, beside its longest and its span: the span, first
// start to last end, held most of a check where the pool starts small
// files last, 250-276 s of nine files whose longest took 73 s (2026-11-17).
test("a group's time is its files' own, summed, its longest and its span beside", () => {
  const done = [
    { job: { name: "test/next.test.ts" }, start: 0, end: 70 },
    { job: { name: "test/playground.test.ts" }, start: 240, end: 241 },
    { job: { name: "test/pilot.test.ts" }, start: 10, end: 52 },
  ];
  expect(groupSeconds(done)).toBe(113);
  expect(groupSaid(done, 241)).toBe("(3 files, summed; the longest test/next.test.ts 1 min 10 s, all 4 min 1 s from the first's start)");
});

// A Cargo job waits on another's lock of its build directory, `cargo
// test`'s while it builds the compiler, which its limit didn't count: the
// crates for WASI, 279 of its 359 s waiting under a push's load, and a run
// stopped at its 599 s with an empty log, `--quiet` hiding Cargo's line
// (#2719). Its wait is said, and not counted; the check stopped as it
// waits keeps what it said and names the lock.
test("check:fast's job waiting on Cargo's lock isn't stopped for the wait, and says what it waited on", async () => {
  const dir = fixture("check-pool-lock-wait");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const child = join(dir, "pool.ts");
  // Its limit 1 s, three at the most for the load; its wait 6 s.
  const waits = `echo '    Blocking waiting for file lock on artifact directory' >&2; sleep 6; echo '    Checking rust-js-emit' >&2`;
  writeFileSync(
    child,
    `import { run } from ${JSON.stringify(join(root, "scripts/checkFast.ts"))};
import { checkLogRun } from ${JSON.stringify(join(root, "scripts/checkLogs.ts"))};
const ran = await run([{ name: "waits", cmd: ["sh", "-c", ${JSON.stringify(waits)}], env: {}, timeout: 1, weight: 1, memory: 0, builds: ${JSON.stringify(join(dir, "target"))} }], "unused", 4, { began: Date.now(), samples: [] }, checkLogRun({ store: ${JSON.stringify(join(dir, "logs"))} }), ${JSON.stringify(join(dir, "times"))}, ${JSON.stringify(join(dir, "leases"))});
console.log(\`ended \${ran[0].code}\`);
`,
  );
  const p = Bun.spawn(["bun", child], { cwd: root, stdout: "pipe", stderr: "pipe" });
  const timer = setTimeout(() => p.kill("SIGKILL"), underLoad(30_000));
  const out = await new Response(p.stdout).text();
  await p.exited;
  clearTimeout(timer);
  expect(out).toContain("ended 0");
  expect(out).toMatch(/ok {3}check:fast waits .*, [\d.]+ s more waiting on Cargo's locks, not counted \(#2719\)/);
}, underLoad(60_000));

test("check:fast stopped as a job waits on Cargo's lock keeps what it said and names the lock", async () => {
  const dir = fixture("check-pool-stopped-on-lock");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const child = join(dir, "pool.ts");
  const started = join(dir, "started");
  const waits = `echo '   Compiling rust-js-program' >&2; echo '    Blocking waiting for file lock on artifact directory' >&2; touch ${started}; sleep 60`;
  const store = join(dir, "logs");
  writeFileSync(
    child,
    `import { run } from ${JSON.stringify(join(root, "scripts/checkFast.ts"))};
import { checkLogRun } from ${JSON.stringify(join(root, "scripts/checkLogs.ts"))};
// As a run in the machine's lease ends at its \`--limit\` (scripts/leases.ts).
process.once("SIGTERM", () => process.exit(143));
await run([{ name: "the crates for WASI", cmd: ["sh", "-c", ${JSON.stringify(waits)}], env: {}, timeout: 600, weight: 1, memory: 0, builds: ${JSON.stringify(join(root, "target", "wasi-check"))} }], "unused", 4, { began: Date.now(), samples: [] }, checkLogRun({ store: ${JSON.stringify(store)} }), ${JSON.stringify(join(dir, "times"))}, ${JSON.stringify(join(dir, "leases"))});
`,
  );
  const p = Bun.spawn(["bun", child], { cwd: root, stdout: "pipe", stderr: "pipe" });
  const deadline = Date.now() + underLoad(30_000);
  while (!existsSync(started) && Date.now() < deadline) await Bun.sleep(50);
  // Its said wait read before the stop.
  await Bun.sleep(300);
  p.kill("SIGTERM");
  const out = await new Response(p.stdout).text();
  await p.exited;
  expect(out).toContain("STOPPED the crates for WASI: stopped with the check after");
  expect(out).toContain("waiting on Cargo's lock of the artifact directory, target/wasi-check/debug/.cargo-lock");
  const runs = readdirSync(store);
  const log = readFileSync(join(store, runs[0]!, "the-crates-for-WASI.log"), "utf8");
  expect(log).toContain("Blocking waiting for file lock on artifact directory");
  expect(log).toContain("[check:fast] the crates for WASI stopped with the check");
}, underLoad(60_000));

// The check's Cargo jobs say their waits on a lock, none `--quiet`; the
// crates for WASI build in a directory of their own, inside the
// checkout's, so they never wait on `cargo test`'s build of the compiler;
// clippy and `cargo test` share the checkout's (`buildDirs`, #2719).
test("check:fast's Cargo jobs say their waits, and the crates for WASI build in a directory of their own", () => {
  const cargo = jobs({ all: true, changed: [], branch: [], extra: [], cores: 8 }).jobs.filter((job) => job.cmd[0] === "cargo");
  expect(cargo.map((job) => job.name)).toEqual(["clippy", "cargo test", "the crates for WASI"]);
  expect(cargo.filter((job) => job.cmd.includes("--quiet")).map((job) => job.name)).toEqual([]);
  const dirs = buildDirs();
  expect(dirs.wasi.startsWith(`${dirs.compiler}/`)).toBe(true);
  const named = (name: string) => cargo.find((job) => job.name === name)!;
  expect(named("the crates for WASI").env.CARGO_TARGET_DIR).toBe(dirs.wasi);
  expect(named("the crates for WASI").builds).toBe(dirs.wasi);
  for (const name of ["clippy", "cargo test"]) {
    expect(named(name).env.CARGO_TARGET_DIR).toBeUndefined();
    expect(named(name).builds).toBe(dirs.compiler);
  }
});

// Cargo's own words as it waits on its build directory's lock, the WASI
// job's command as the check runs it, its directory's lock held: what
// `lockWaits` reads and `lockOf` names (#2719). The lock is held until the
// test lets it go, or 600 s, longer than its limit at any load: Cargo takes
// the package cache's lock first, which another test's Cargo may hold, and
// a holder that slept 60 s let the lock go while a runner's load, ×3, had
// the test wait 90 s, so Cargo, given the cache after it, took the build
// directory without a wait to say (nightly 47542442358). Cargo's wait has
// a deadline of its own, started once the holder holds the lock, long
// enough for the package cache's lock and resolution under load: one
// deadline shared with the holder's start ran out on a busy runner before
// Cargo said anything (#2739).
test("Cargo says its wait on a build directory's lock as the check's job runs it", async () => {
  const dir = fixture("cargo-lock-said");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "debug"), { recursive: true });
  const held = join(dir, "held");
  const holder = Bun.spawn(
    ["perl", "-e", 'use Fcntl ":flock"; open(F, ">>", $ARGV[0]) or die; flock(F, LOCK_EX) or die; open(H, ">", $ARGV[1]) or die; close(H); sleep 600', join(dir, "debug", ".cargo-lock"), held],
    { stdout: "ignore", stderr: "inherit" },
  );
  let said = "";
  let blocked: RegExpMatchArray | undefined;
  try {
    const holding = Date.now() + underLoad(30_000);
    while (!existsSync(held) && Date.now() < holding) await Bun.sleep(20);
    expect(existsSync(held), "the holder never held the build directory's lock").toBe(true);
    const deadline = Date.now() + underLoad(90_000);
    const wasi = jobs({ all: true, changed: [], branch: [], extra: [], cores: 4 }).jobs.find((job) => job.name === "the crates for WASI")!;
    const p = Bun.spawn(wasi.cmd, { cwd: root, env: { ...process.env, ...wasi.env, CARGO_TARGET_DIR: dir }, stdout: "ignore", stderr: "pipe" });
    try {
      const reader = p.stderr.getReader();
      let reading = reader.read();
      while (blocked === undefined && Date.now() < deadline) {
        const next = await Promise.race([reading, Bun.sleep(500).then(() => undefined)]);
        if (next === undefined) continue;
        if (next.done) break;
        said += new TextDecoder().decode(next.value);
        reading = reader.read();
        blocked = said.split("\n").map((line) => line.match(cargoBlocked)).find((m): m is RegExpMatchArray => m !== null && /director/.test(m[1]!));
      }
    } finally {
      p.kill("SIGKILL");
      await p.exited;
    }
  } finally {
    holder.kill("SIGKILL");
    await holder.exited;
  }
  expect(blocked, `no wait on a build directory; Cargo said: ${JSON.stringify(said)}`).toBeDefined();
  expect(lockOf(blocked![1]!, dir)).toContain(join(relative(root, dir), "debug", ".cargo-lock"));
}, underLoad(150_000));

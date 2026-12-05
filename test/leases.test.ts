// What concurrent runs share of the machine (scripts/leases.ts): each run's
// share by the live leases, a lease of a process gone not counted; locks
// whose owner is gone taken; the job times written by two at once, each
// one's kept; and a check's pool held to its share beside another run's.
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readJobTimes } from "../scripts/jobTimes";
import { acquire, childrenOf, fairShare, holdLease, inUse, relayed, sharers, turnLock, liveLeases, liveWaiters, lockState, nextWaiter, ownMemory, ownPart, ownShare, pausedStore, runLimit, withLock } from "../scripts/leases";
import { bytesOfStore, holdToBudget, mutantsLock, mutantsStore, targetStores } from "../scripts/disk";
import { busyCheckoutRefusal } from "../scripts/push";
import { underLoad } from "../scripts/timing";
import { fixture, root } from "./support";

/** A process that lives until killed, to hold a lease in a test. */
function living(): { pid: number; kill: () => void } {
  const p = Bun.spawn(["sleep", "120"]);
  return { pid: p.pid, kill: () => p.kill("SIGKILL") };
}

/** A pid no process has: one that lived, and ended. */
async function ended(): Promise<number> {
  const p = Bun.spawn(["true"]);
  await p.exited;
  return p.pid;
}

test("a run's share is the machine divided by the live leases, and a lease of a process gone counts for none and goes", async () => {
  const store = join(fixture("leases-share"), "leases");
  rmSync(store, { recursive: true, force: true });
  mkdirSync(store, { recursive: true });
  const other = living();
  try {
    writeFileSync(join(store, `${other.pid}.json`), JSON.stringify({ pid: other.pid, checkout: "/elsewhere", kind: "check" }));
    const gone = await ended();
    writeFileSync(join(store, `${gone}.json`), JSON.stringify({ pid: gone, checkout: "/gone", kind: "check" }));
    writeFileSync(join(store, `${process.pid}.json`), JSON.stringify({ pid: process.pid, checkout: root, kind: "check" }));
    const live = liveLeases(store);
    expect(live.map((lease) => lease.pid).sort()).toEqual([other.pid, process.pid].sort());
    expect(existsSync(join(store, `${gone}.json`))).toBe(false);
    expect(fairShare(14, live.length)).toBe(7);
    expect(fairShare(14, 0)).toBe(14);
    expect([inUse("/elsewhere", store), inUse("/gone", store)]).toEqual([[{ pid: other.pid, kind: "check", waiting: false }], []]);
  } finally {
    other.kill();
  }
  // What a pool started takes the whole it's given, the pool's share
  // holding it; and holds no lease of its own.
  expect(ownShare(14, { RUST_JS_LEASED: "1" })).toBe(14);
  // Its cores and its memory one part of the machine, `ownPart`'s, so
  // neither is sized for what other runs hold (#1767).
  expect([ownPart({}, 2), ownShare(14, {}, 2), ownMemory(30, {}, 2)]).toEqual([0.5, 7, 15]);
  expect([ownPart({ RUST_JS_LEASED: "1" }, 3), ownShare(14, { RUST_JS_LEASED: "1" }, 3), ownMemory(30, { RUST_JS_LEASED: "1" }, 3)]).toEqual([1, 14, 30]);
  expect([ownShare(14, {}, 3), ownMemory(30, {}, 3)]).toEqual([4, 10]);
  const none = join(fixture("leases-held"), "leases");
  rmSync(none, { recursive: true, force: true });
  expect(holdLease("check", { store: none, env: { RUST_JS_LEASED: "1" } })).toBeUndefined();
  expect(existsSync(none)).toBe(false);
});

test("a lock is one holder's at a time, and one whose owner is gone, or never named itself, is taken", async () => {
  const dir = fixture("leases-locks");
  const lock = join(dir, "lock");
  rmSync(lock, { recursive: true, force: true });
  // Held: another waits, and past its wait gives up.
  const release = acquire(lock);
  expect(release).toBeDefined();
  expect(acquire(lock, { wait: 100 })).toBeUndefined();
  // And says it waits as it starts to and again each `every`, whose process
  // holds it: its wait sleeps the process, so no timer of the run's says
  // anything meanwhile (#2418). Of a clock of its own, whose time is its
  // sleeps': the machine's, loaded, overslept the whole wait in one sleep,
  // and said no tick (#2603).
  const said: string[] = [];
  let time = 0;
  const slept: number[] = [];
  const clock = { now: () => time, sleep: (ms: number) => { slept.push(ms); time += ms; } };
  expect(acquire(lock, { wait: 200, waiting: "waiting for the lock", every: 40, say: (line) => said.push(line), clock })).toBeUndefined();
  expect(said).toEqual(["waiting for the lock", ...Array(4).fill(`waiting for the lock: 0 min so far, held by process ${process.pid}`)]);
  expect(slept.length).toBe(9);
  expect(time).toBe(225);
  release!();
  expect(withLock(lock, () => "ran")).toBe("ran");
  expect(existsSync(lock)).toBe(false);
  // Its owner gone: taken at once.
  mkdirSync(lock);
  writeFileSync(join(lock, "owner"), String(await ended()));
  expect(withLock(lock, () => "taken", { wait: 100 })).toBe("taken");
  // Made 6 s ago and no owner named: its maker gone between.
  mkdirSync(lock);
  const past = (Date.now() - 6_000) / 1000;
  utimesSync(lock, past, past);
  expect(withLock(lock, () => "taken", { wait: 100 })).toBe("taken");
});

// Two checks ending together each read the job times, added their own and
// wrote what they had: the first's were lost. Under the store's lock, each
// writer's runs are kept.
test("the job times two runs record at once keep each one's", async () => {
  const store = join(fixture("leases-job-times"), "times");
  rmSync(store, { recursive: true, force: true });
  const writer = (who: string) =>
    Bun.spawn(
      [
        "bun",
        "-e",
        `import { recordJobTimes } from ${JSON.stringify(join(root, "scripts/jobTimes.ts"))};
for (let i = 0; i < 40; i++) recordJobTimes([{ name: "${who} " + i, seconds: 1, cores: 1 }], { store: ${JSON.stringify(store)}, free: () => Infinity });`,
      ],
      { stdout: "ignore", stderr: "inherit" },
    );
  const [a, b] = [writer("a"), writer("b")];
  expect([await a.exited, await b.exited]).toEqual([0, 0]);
  const names = Object.keys(readJobTimes(store));
  expect(names.filter((name) => name.startsWith("a ")).length).toBe(40);
  expect(names.filter((name) => name.startsWith("b ")).length).toBe(40);
}, underLoad(60_000));

// Beside another run's live lease, a pool of 4 cores runs jobs of a core
// each two at a time, not four.
test("check:fast's pool keeps to its share of the cores beside another run's lease", async () => {
  const dir = fixture("leases-pool");
  const leases = join(dir, "leases");
  const marks = join(dir, "marks");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(leases, { recursive: true });
  mkdirSync(marks, { recursive: true });
  const other = living();
  try {
    writeFileSync(join(leases, `${other.pid}.json`), JSON.stringify({ pid: other.pid, checkout: "/elsewhere", kind: "check" }));
    const child = join(dir, "pool.ts");
    const mark = (i: number) => ["sh", "-c", `date +%s%N > ${join(marks, `${i}.start`)}; sleep 0.6; date +%s%N > ${join(marks, `${i}.end`)}`];
    writeFileSync(
      child,
      `import { run } from ${JSON.stringify(join(root, "scripts/checkFast.ts"))};
import { checkLogRun } from ${JSON.stringify(join(root, "scripts/checkLogs.ts"))};
const job = (name: string, cmd: string[]) => ({ name, cmd, env: {}, timeout: 120, weight: 1, memory: 0, size: 0 });
await run(${JSON.stringify([0, 1, 2, 3])}.map((i) => job("a core " + i, ${JSON.stringify([0, 1, 2, 3].map(mark))}[i])), "unused", 4, { began: Date.now(), samples: [] }, checkLogRun({ store: ${JSON.stringify(join(dir, "logs"))} }), ${JSON.stringify(join(dir, "times"))}, ${JSON.stringify(leases)});
`,
    );
    const p = Bun.spawn(["bun", child], { cwd: root, stdout: "ignore", stderr: "inherit", env: { ...process.env, RUST_JS_LEASED: "" } });
    expect(await p.exited).toBe(0);
  } finally {
    other.kill();
  }
  const spans = [0, 1, 2, 3].map((i) => ["start", "end"].map((end) => Number(readFileSync(join(marks, `${i}.${end}`), "utf8"))));
  const most = Math.max(...spans.map(([start]) => spans.filter(([s, e]) => s <= start && start < e).length));
  expect(most).toBe(2);
}, underLoad(60_000));

// A lock is held while its owner lives, or for 5 s past its making before
// it names one; `acquire` waits on it, and the pruner leaves a mutation
// run's store alone by it (#2272).
test("a lock is held while its owner lives, and a run's mutants store isn't pruned while its lock is", () => {
  const tree = fixture("leases-lock-held");
  const lock = mutantsLock(tree);
  rmSync(lock, { recursive: true, force: true });
  expect(lockState(lock)).toBe("absent");
  const free = mutantsStore(tree, "mutants", true);
  expect(free.bound).toBeDefined();
  expect(free.kept).toBeDefined();
  const release = acquire(lock)!;
  expect(lockState(lock)).toBe("held");
  // Its run's snapshot, which a check:fast's pruning evicted from under a
  // retirement: neither bounded nor offered to `holdToBudget` now.
  const running = mutantsStore(tree, "mutants", true);
  expect(running.bound).toBeUndefined();
  expect(running.kept).toBeUndefined();
  release();
  expect(lockState(lock)).toBe("absent");
  // One whose owner is gone isn't held; one made just now naming none is.
  mkdirSync(lock, { recursive: true });
  expect(lockState(lock)).toBe("held");
  writeFileSync(join(lock, "owner"), "999999999");
  expect(lockState(lock)).toBe("stale");
  rmSync(lock, { recursive: true, force: true });
  // Another checkout's, leased, stays unbounded as before.
  expect(mutantsStore(tree, "another checkout's mutants", false).bound).toBeUndefined();
});

// The lock is read as the stores are listed, but an entry goes later: by
// the prune beside a check's build, or its detached measure. A mutation run
// that took the lock between lost its snapshot half-deleted, and its build
// and its split's halves read it gone (#2736). Each entry is removed only
// under the lock, and kept where a run holds it then.
test("a run's mutants store listed before its run took the lock keeps its entries, by its bound and by the budget", () => {
  const tree = fixture("leases-lock-taken-after-listing");
  const lock = mutantsLock(tree);
  const dir = join(tree, "target", "mutants");
  rmSync(join(tree, "target"), { recursive: true, force: true });
  const entries = ["snapshot", "crate", "target"];
  const make = () => {
    for (const name of entries) {
      mkdirSync(join(dir, name), { recursive: true });
      writeFileSync(join(dir, name, "lib.rs"), "x".repeat(4096));
      utimesSync(join(dir, name), new Date(0), new Date(0));
    }
  };
  make();
  const listed = mutantsStore(tree, "mutants", true);
  expect(listed.bound).toBeDefined();
  const release = acquire(lock)!;
  // The disk at its floor, so the bound takes all it may; the budget none,
  // and every entry stale.
  const left = () => entries.filter((name) => existsSync(join(dir, name)));
  listed.bound!(() => 0);
  expect(left()).toEqual(entries);
  holdToBudget([listed], bytesOfStore(listed), { held: 0, free: () => 0, since: Date.now() + 60_000 });
  expect(left()).toEqual(entries);
  expect(lockState(lock)).toBe("held");
  release();
  // Let go, the same listing prunes them, and leaves the lock as it found it.
  listed.bound!(() => 0);
  expect(readdirSync(dir)).toEqual([]);
  expect(lockState(lock)).toBe("absent");
  make();
  holdToBudget([listed], bytesOfStore(listed), { held: 0, free: () => 0, since: Date.now() + 60_000 });
  expect(readdirSync(dir)).toEqual([]);
  expect(lockState(lock)).toBe("absent");
});

// A checkout is in use while a run of it holds a lease or waits for the
// machine's turn, a run that let it go to a push and waits for it again
// among them, whose lease is gone meanwhile (#2651): another checkout's
// pruner bounded its stores then. None of this process's or its holder's.
test("a checkout is in use while a run of it holds a lease or waits for the turn, and its stores aren't bounded then", async () => {
  const store = join(fixture("leases-in-use"), "leases");
  rmSync(store, { recursive: true, force: true });
  mkdirSync(store, { recursive: true });
  mkdirSync(`${store}.waiting`, { recursive: true });
  const tree = fixture("leases-in-use-tree");
  const [leased, waiting] = [living(), living()];
  try {
    const bounded = () => targetStores(tree, root, store).find((each) => each.name.endsWith("/target/crate-corpus"))!.bound !== undefined;
    expect([inUse(tree, store), bounded()]).toEqual([[], true]);
    writeFileSync(join(`${store}.waiting`, `${waiting.pid}.json`), JSON.stringify({ pid: waiting.pid, kind: "mutations", since: 1, checkout: tree }));
    expect([inUse(tree, store), bounded()]).toEqual([[{ pid: waiting.pid, kind: "mutations", waiting: true }], false]);
    writeFileSync(join(store, `${leased.pid}.json`), JSON.stringify({ pid: leased.pid, checkout: tree, kind: "check" }));
    expect(inUse(tree, store)).toEqual([{ pid: leased.pid, kind: "check", waiting: false }, { pid: waiting.pid, kind: "mutations", waiting: true }]);
    // Not this process's, nor its holder's: a push's own check is its push's.
    expect(inUse(tree, store, { RUST_JS_LEASED: String(leased.pid) })).toEqual([{ pid: waiting.pid, kind: "mutations", waiting: true }]);
    expect(inUse("/elsewhere", store)).toEqual([]);
  } finally {
    leased.kill();
    waiting.kill();
  }
});

// A push rebases its checkout and rebuilds what a run of it judges, its
// tree, its compiler and its `target/mutants`: beside a run of its own
// checkout, under way or yielded to a push, it's refused at once, before
// it waits for the turn, naming the run (#2651). Of another checkout's, it
// isn't.
test("a push beside a run of its own checkout, leased or yielded to a push, is refused at once, naming it; beside another checkout's it isn't", async () => {
  const { store, start, until, mark } = turnFixture("leases-busy-checkout");
  const env = { RUST_JS_LEASED: "" };
  expect(busyCheckoutRefusal(root, store, env)).toBeUndefined();
  const run = start("run", "mutations", 2, "direct");
  expect(await until("run.held")).toBe(true);
  expect(busyCheckoutRefusal(root, store, env)).toBe(
    `push: this checkout's mutations run, process ${run.pid}, is under way: a push rebases this checkout and rebuilds what that run judges, its tree, its compiler and target/mutants, under it; let it end or stop it, then push (#2651)`,
  );
  expect(busyCheckoutRefusal("/elsewhere", store, env)).toBeUndefined();
  // Yielded to another push, its lease let go: waiting for the turn again.
  const push = start("push", "push");
  expect(await until("push.waited")).toBe(true);
  mark("run.go1");
  expect(await until("push.held")).toBe(true);
  expect(busyCheckoutRefusal(root, store, env)).toContain(`mutations run, process ${run.pid}, is waiting for the machine's turn`);
  expect(busyCheckoutRefusal("/elsewhere", store, env)).toBeUndefined();
  mark("push.end");
  mark("run.go2");
  expect([await push.exited, await run.exited]).toEqual([0, 0]);
  expect(busyCheckoutRefusal(root, store, env)).toBeUndefined();
  // And the push asks it first, before it waits for the turn.
  const pushSource = readFileSync(join(root, "scripts/push.ts"), "utf8");
  const asked = pushSource.indexOf("  const busy = busyCheckoutRefusal();\n");
  expect(asked).toBeGreaterThan(0);
  expect(asked).toBeLessThan(pushSource.indexOf('  const waited = holdLease("push") ?? 0;'));
}, underLoad(60_000));

// A lock gone between `mkdir` refusing it and its state asked, its holder
// done, is made again, never removed: in that instant another run may
// make it, and removing that one let both hold it, two job-time writers
// each writing what it read (#2283). Here the state is asked as the lock
// is absent, and another live process makes it right then: it's left
// as it is, and waited on.
test("a lock found absent is made again, never removing what another run made then", () => {
  const dir = fixture("leases-lock-absent");
  const lock = join(dir, "lock");
  rmSync(lock, { recursive: true, force: true });
  mkdirSync(lock, { recursive: true });
  let asked = 0;
  const released = acquire(lock, { wait: 100 }, (at) => {
    asked++;
    if (asked === 1) {
      // Its holder done, and another run, alive, takes it at once.
      rmSync(at, { recursive: true, force: true });
      const state = lockState(at);
      mkdirSync(at);
      writeFileSync(join(at, "owner"), String(process.ppid));
      return state;
    }
    return lockState(at);
  });
  expect(released).toBeUndefined();
  expect(readFileSync(join(lock, "owner"), "utf8")).toBe(String(process.ppid));
  expect(lockState(join(dir, "never-made"))).toBe("absent");
  rmSync(lock, { recursive: true, force: true });
});

// A lock's release lets go what this process holds, once: a holder's
// release ran twice, as its signal's handler and again as it exited, and
// the second removed the lock the next holder had just taken, so two runs
// held the machine's turn at once (#2613).
test("a lock's release lets it go once, and only while it names this process", () => {
  const lock = join(fixture("leases-release"), "lock");
  rmSync(lock, { recursive: true, force: true });
  // Another's since: left as it is.
  const first = acquire(lock)!;
  writeFileSync(join(lock, "owner"), String(process.ppid));
  first();
  expect(readFileSync(join(lock, "owner"), "utf8")).toBe(String(process.ppid));
  rmSync(lock, { recursive: true, force: true });
  // Called again once this process has taken it anew, as a run that let
  // the turn go to a push takes it again: spent, it removes nothing.
  const used = acquire(lock)!;
  used();
  expect(lockState(lock)).toBe("absent");
  const again = acquire(lock)!;
  used();
  expect(lockState(lock)).toBe("held");
  again();
  expect(lockState(lock)).toBe("absent");
});

// Two waiters find the lock let go, or its holder gone, in one instant:
// one takes it, and the other waits on what the first made, never removing
// it. Two that found a stale turn at once each removed it, the second what
// the first had made of it meanwhile, and two runs held the machine's turn
// in one second (#2613). Here the other's whole take runs as the first asks
// what the lock is.
test("of two waiters that find a lock let go or stale in one instant, one takes it and the other never removes it", async () => {
  const lock = join(fixture("leases-lock-race"), "lock");
  for (const found of ["let go", "stale"]) {
    rmSync(lock, { recursive: true, force: true });
    const holder = living();
    try {
      mkdirSync(lock, { recursive: true });
      writeFileSync(join(lock, "owner"), String(found === "stale" ? await ended() : holder.pid));
      let other: (() => void) | undefined;
      const taken = acquire(lock, { wait: 100 }, (at) => {
        if (found === "let go" && other === undefined) rmSync(at, { recursive: true, force: true });
        const state = lockState(at);
        other ??= acquire(at, { wait: 100 });
        return state;
      });
      expect([found, other !== undefined, taken]).toEqual([found, true, undefined]);
      expect(readFileSync(join(lock, "owner"), "utf8")).toBe(String(process.pid));
      other!();
      expect(lockState(lock)).toBe("absent");
    } finally {
      holder.kill();
    }
  }
});

// One heavy run at a time where agents share a machine (Tu's rule,
// 2026-11-24): a lease is taken with the machine's turn, so a second run
// waits for the first to end; a lane's run starts only where none holds a
// lease and takes no turn, so a run started after it goes on beside it, the
// lane's share not counted against it; and what a run starts is in its
// lease, not another sharer.
test("one heavy run at a time: a second waits for the first's turn, a lane only for no run at all", async () => {
  const dir = fixture("leases-turn");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const store = join(dir, "leases");
  const marks = join(dir, "marks");
  mkdirSync(marks, { recursive: true });
  // A run: holds its lease, marks when it has it, and ends when told.
  const child = join(dir, "run.ts");
  writeFileSync(
    child,
    `import { existsSync, writeFileSync } from "node:fs";
import { holdLease } from ${JSON.stringify(join(root, "scripts/leases.ts"))};
const [name, store, marks] = process.argv.slice(2);
holdLease(name, { store, every: 50, say: () => writeFileSync(marks + "/" + name + ".waited", "") });
writeFileSync(marks + "/" + name + ".held", String(Date.now()));
while (!existsSync(marks + "/" + name + ".end")) Bun.sleepSync(20);
`,
  );
  const env = { ...process.env, RUST_JS_LEASED: "", RUST_JS_LANE: "" };
  const start = (name: string, lane = false) => Bun.spawn(["bun", child, name, store, marks], { cwd: root, stdout: "inherit", stderr: "inherit", env: { ...env, RUST_JS_LANE: lane ? "1" : "" } });
  const until = async (file: string) => {
    for (let i = 0; i < 400 && !existsSync(join(marks, file)); i++) await Bun.sleep(25);
    return existsSync(join(marks, file));
  };
  const end = (name: string) => writeFileSync(join(marks, `${name}.end`), "");

  const first = start("first");
  expect(await until("first.held")).toBe(true);
  const second = start("second");
  // The second waits, and says so, while the first holds the turn.
  expect(await until("second.waited")).toBe(true);
  await Bun.sleep(300);
  expect(existsSync(join(marks, "second.held"))).toBe(false);
  // A lane waits too, while any run holds a lease.
  const lane = start("lane", true);
  expect(await until("lane.waited")).toBe(true);
  end("first");
  expect(await first.exited).toBe(0);
  expect(await until("second.held")).toBe(true);
  await Bun.sleep(300);
  expect(existsSync(join(marks, "lane.held"))).toBe(false);
  end("second");
  expect(await second.exited).toBe(0);
  // With no run, the lane goes, taking no turn.
  expect(await until("lane.held")).toBe(true);
  expect(lockState(turnLock(store))).toBe("absent");
  // A run started beside the lane goes at once, and the lane isn't one of
  // its sharers, though it is the lane's.
  const beside = start("beside");
  expect(await until("beside.held")).toBe(true);
  expect(existsSync(join(marks, "beside.waited"))).toBe(false);
  const leases = liveLeases(store);
  expect(leases.map((lease) => [lease.kind, lease.lane ?? false]).sort()).toEqual([["beside", false], ["lane", true]]);
  const lanePid = leases.find((lease) => lease.lane)!.pid;
  const runPid = leases.find((lease) => !lease.lane)!.pid;
  expect(sharers({ RUST_JS_LEASED: String(runPid) }, store)).toBe(1);
  expect(sharers({ RUST_JS_LEASED: String(lanePid), RUST_JS_LANE: "1" }, store)).toBe(2);
  end("beside");
  end("lane");
  expect([await beside.exited, await lane.exited]).toEqual([0, 0]);
  // Each let go of what it held.
  expect(liveLeases(store)).toEqual([]);
  expect(lockState(turnLock(store))).toBe("absent");
}, underLoad(60_000));

/** A run of `kind` named `name` in a fixture's `store`: holds its lease,
 * marks when it has it, and does `batches` batches, each on its `go<i>`
 * mark, as `form` runs them: `direct`, `yieldToPush` after each; `pool`,
 * a mutation run's pool (`runYielding`); `check`, check:fast's pool, each batch a job of
 * its own, a process, on one core (#2585); `job`, check:fast's pool of one
 * job, a mutation run's pool of the batches in a process of its own, on
 * its check's turn (#2585); `beside`, that job and a plain one beside it,
 * `plain`'s one batch, on two cores; `push`, the check of a push, a
 * process in the push's lease, of `suite`'s jobs, the push ending when
 * told once its check has; `grand`, a check
 * whose one job starts that pool, its grandchild; `deadline`, a run that
 * lends its turn running that pool as a child of `timeout` seconds
 * (test/child.ts' `run`); `retire`, a retirement's shape, which lends its
 * turn: a control step, `control`'s one batch, then a name's port and
 * crate corpus, `judged`'s, and beside them its suite, `suite`, a check in
 * its lease of the jobs `case`, a batch each (#2651). Of none, it ends
 * when told. A check's job is given `timeout` seconds. Each mark of a run's
 * and of a job's is said in `events` first, with the turn's holder then. */
function turnFixture(name: string) {
  const dir = fixture(name);
  rmSync(dir, { recursive: true, force: true });
  const store = join(dir, "leases");
  const marks = join(dir, "marks");
  mkdirSync(marks, { recursive: true });
  const child = join(dir, "run.ts");
  const leases = JSON.stringify(join(root, "scripts/leases.ts"));
  // Of a run's and a job's: its mark, said first in `events` with the
  // turn's holder as it's made.
  const marking = `const owner = () => { try { return readFileSync(turnLock(store) + "/owner", "utf8").trim(); } catch { return "none"; } };
const mark = (what: string) => {
  appendFileSync(marks + "/events", name + " " + what + " " + owner() + "\\n");
  writeFileSync(marks + "/" + name + "." + what, String(Date.now()));
};
const batch = async (i: number) => {
  mark("started" + i);
  while (!existsSync(marks + "/" + name + ".go" + i)) await Bun.sleep(20);
  mark("batch" + i);
};`;
  // A check's job, a process: its batch, as `batch` below.
  const job = join(dir, "job.ts");
  writeFileSync(
    job,
    `import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { turnLock } from ${leases};
const [name, store, marks, i] = process.argv.slice(2);
${marking}
await batch(Number(i));
`,
  );
  // A check's job that is a mutation run, its batches a pool in its
  // check's lease (\`RUST_JS_LEASED\`), as scripts/mutations.ts' are.
  const pooled = join(dir, "pooled.ts");
  writeFileSync(
    pooled,
    `import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { holdLease, runYielding, turnLock } from ${leases};
const [name, store, marks, batches] = process.argv.slice(2);
holdLease("mutations", { store });
${marking}
await runYielding(Array.from({ length: Number(batches) }, (_, i) => i + 1), 1, batch, { poll: 20 });
`,
  );
  // A check's job that starts that pool and waits for it: the pool its
  // grandchild, in the check's lease all the same.
  const grand = join(dir, "grand.ts");
  writeFileSync(
    grand,
    `const [name, store, marks, batches] = process.argv.slice(2);
const p = Bun.spawn([process.execPath, ${JSON.stringify(pooled)}, name, store, marks, batches], { env: process.env, stdout: "inherit", stderr: "inherit" });
process.exitCode = await p.exited;
`,
  );
  writeFileSync(
    child,
    `import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { holdLease, runYielding, turnLock, yieldToPush } from ${leases};
const [name, kind, store, marks, batches, form, timeout] = process.argv.slice(2);
const pooled = form === "job" || form === "beside" || form === "push";
const relays = ["check", "grand", "deadline", "retire", "suite"].includes(form) || (pooled && kind !== "push");
holdLease(kind, { store, every: 50, say: () => writeFileSync(marks + "/" + name + ".waited", ""), relays, limit: form === "retire" ? 600 : undefined });
${marking}
mark("held");
const items = Array.from({ length: Number(batches) }, (_, i) => i + 1);
const check = async (jobs: unknown[], cores: number) => {
  const { run } = await import(${JSON.stringify(join(root, "scripts/checkFast.ts"))});
  const { checkLogRun } = await import(${JSON.stringify(join(root, "scripts/checkLogs.ts"))});
  const ran = await run(jobs, "unused", cores, { began: Date.now(), samples: [] }, checkLogRun({ store: marks + "/logs" }), marks + "/times", store);
  for (const each of ran) if (each.code !== 0) {
    console.error(each.job.name + " failed: " + each.log);
    process.exitCode = 1;
  }
};
const job = (at: string, name: string, ...args: string[]) => ({ name, cmd: [process.execPath, at, ...args], env: {}, timeout: Number(timeout), weight: 1, memory: 0 });
const ofPool = () => job(${JSON.stringify(pooled)}, "job", name, store, marks, batches);
if (form === "pool") await runYielding([...items], 1, batch, { poll: 20 });
else if (form === "check") await check(items.map((i) => job(${JSON.stringify(job)}, "job " + i, name, store, marks, String(i))), 1);
else if (form === "job") await check([ofPool()], 1);
else if (form === "beside") await check([ofPool(), job(${JSON.stringify(job)}, "plain", "plain", store, marks, "1")], 2);
else if (form === "push") {
  // The push's check, a process of its own in the push's lease, its
  // pool the jobs \`suite\`'s.
  const inner = Bun.spawn([process.execPath, import.meta.path, name, "check", store, marks, batches, "suite", timeout], { env: process.env, stdout: "inherit", stderr: "inherit" });
  process.exitCode = await inner.exited;
  mark("checked");
}
else if (form === "grand") await check([job(${JSON.stringify(grand)}, "grand", name, store, marks, batches)], 1);
else if (form === "suite") await check(items.map((i) => job(${JSON.stringify(job)}, "case " + i, "case", store, marks, String(i))), 1);
else if (form === "deadline" || form === "retire") {
  // Its children run as a retirement's are (test/child.ts' \`run\`).
  const { run } = await import(${JSON.stringify(join(root, "test/child.ts"))});
  const ended = (exit: { code: number | null; timedOut: boolean; stderr: string }, what: string) => {
    if (exit.code === 0 && !exit.timedOut) return;
    console.error(what + " ended " + exit.code + (exit.timedOut ? ", past its deadline" : "") + ": " + exit.stderr);
    process.exitCode = 1;
  };
  if (form === "deadline") ended(await run([process.execPath, ${JSON.stringify(pooled)}, name, store, marks, batches], ${JSON.stringify(root)}, Number(timeout) * 1000), "the pool");
  else {
    const step = (...args: string[]) => run([process.execPath, ...args], ${JSON.stringify(root)}, 600_000);
    ended(await step(${JSON.stringify(job)}, "control", store, marks, "1"), "control");
    const judged = step(${JSON.stringify(job)}, "judged", store, marks, "1");
    while (!existsSync(marks + "/judged.started1")) await Bun.sleep(20);
    const suite = step(import.meta.path, "suite", "check", store, marks, batches, "suite", timeout);
    const [j, t] = await Promise.all([judged, suite]);
    ended(j, "judged");
    ended(t, "suite");
  }
}
else for (const i of items) {
  await batch(i);
  yieldToPush();
}
// A push holds its turn until told, as one waiting behind it may otherwise
// have it as it ends, before a test asks it hasn't (#2585's flake).
if (items.length === 0 || form === "push") {
  while (!existsSync(marks + "/" + name + ".end")) Bun.sleepSync(20);
  mark("ending");
}
`,
  );
  const env = { ...process.env, RUST_JS_LEASED: "", RUST_JS_LANE: "" };
  const start = (name: string, kind: string, batches = 0, form = "direct", { timeout = 600 } = {}) =>
    Bun.spawn(["bun", child, name, kind, store, marks, String(batches), form, String(timeout)], { cwd: root, stdout: "inherit", stderr: "inherit", env });
  const until = async (file: string) => {
    for (let i = 0; i < 400 && !existsSync(join(marks, file)); i++) await Bun.sleep(25);
    return existsSync(join(marks, file));
  };
  const mark = (file: string) => writeFileSync(join(marks, file), "");
  const at = (file: string) => Number(readFileSync(join(marks, file), "utf8"));
  // What was said, in order, each `<who> <what> <the turn's holder>`.
  const events = () => (existsSync(join(marks, "events")) ? readFileSync(join(marks, "events"), "utf8").trim().split("\n") : []);
  return { store, marks, start, until, mark, at, events, has: (file: string) => existsSync(join(marks, file)) };
}

// A run takes a turn that's free only where it's the next waiter: a push
// waiting is ahead of it, so it waits, even where the lock is let go, until
// that push has had it (#2516). Forced: a push's waiter written by hand, of
// a live process, ahead of a run that finds the lock free. A run that took
// a free lock whoever was next took it at once, saying no wait, and the
// order test could only catch that where the push polled second.
test("a run waits for a free turn while a push waits ahead of it, and takes it once that push is gone", async () => {
  const { store, start, until, mark } = turnFixture("leases-ahead");
  mkdirSync(`${store}.waiting`, { recursive: true });
  const push = Bun.spawn(["sleep", "30"]);
  writeFileSync(join(`${store}.waiting`, `${push.pid}.json`), JSON.stringify({ pid: push.pid, kind: "push", since: Date.now(), checkout: "/elsewhere" }));
  expect(lockState(turnLock(store))).toBe("absent");
  const run = start("run", "mutations");
  expect(await until("run.waited")).toBe(true);
  expect(lockState(turnLock(store))).toBe("absent");
  push.kill("SIGKILL");
  await push.exited;
  expect(await until("run.held")).toBe(true);
  mark("run.end");
  expect(await run.exited).toBe(0);
}, underLoad(60_000));

// The turn has an order (#2516): a push's fix of a red `main` waited 34
// minutes behind a retirement, then behind the next, which polled first as
// the turn was let go. A push goes before any other waiter, whenever it
// began to wait; the rest go longest waiting first.
test("a push waiting goes before a run that waited longer, and the rest by how long each waited", async () => {
  const { store, start, until, mark, at, has } = turnFixture("leases-order");
  const first = start("first", "mutations");
  expect(await until("first.held")).toBe(true);
  const older = start("older", "mutations");
  expect(await until("older.waited")).toBe(true);
  const push = start("push", "push");
  expect(await until("push.waited")).toBe(true);
  mark("first.end");
  expect(await first.exited).toBe(0);
  expect(await until("push.held")).toBe(true);
  await Bun.sleep(300);
  expect(has("older.held")).toBe(false);
  mark("push.end");
  expect(await push.exited).toBe(0);
  expect(await until("older.held")).toBe(true);
  expect(at("older.held")).toBeGreaterThan(at("push.held"));
  mark("older.end");
  expect(await older.exited).toBe(0);
  expect(liveWaiters(store)).toEqual([]);
  expect(nextWaiter([{ pid: 3, kind: "check", since: 10 }, { pid: 2, kind: "mutations", since: 5 }])?.pid).toBe(2);
  expect(nextWaiter([{ pid: 3, kind: "check", since: 10 }, { pid: 2, kind: "push", since: 50 }])?.pid).toBe(2);
  expect(nextWaiter([])).toBeUndefined();
}, underLoad(60_000));

// A long run lets the turn go between its batches where a push waits, and
// waits for it again, next after the push (#2516): never mid-batch, so no
// work is lost, and none of it runs beside the push. So does a mutation
// run's pool, its batches running ending first, and a retirement between
// its names. And check:fast's pool, between its jobs: three pushes waited
// about 1,600 s each behind a whole check (#2585).
// And a check's job that is itself long, a mutation run's pool in its
// check's lease, between its batches on its check's turn: the push waited
// for the job whole, past 3,600 s (#2585).
for (const form of ["direct", "pool", "check", "job"]) {
  test(`a run of three batches lets a push have the turn between two, and finishes its third after it (${form})`, async () => {
    const { store, start, until, mark, at, has } = turnFixture(`leases-yield-${form}`);
    const run = start("run", "mutations", 3, form);
    expect(await until("run.held")).toBe(true);
    mark("run.go1");
    expect(await until("run.batch1")).toBe(true);
    // Its second batch under way, a push begins to wait: it waits for it.
    // Under way as the run says it began it, past where the run lets the
    // turn go: a push that began waiting before that point, its own start
    // quicker than the run's step past its first batch, had the turn then,
    // in the pool's form under a whole `check:fast --all`.
    expect(await until("run.started2")).toBe(true);
    const push = start("push", "push");
    expect(await until("push.waited")).toBe(true);
    await Bun.sleep(300);
    expect(has("push.held")).toBe(false);
    // The second batch done, the run lets the push go; the third waits.
    mark("run.go2");
    expect(await until("run.batch2")).toBe(true);
    expect(await until("push.held")).toBe(true);
    expect(liveLeases(store).map((lease) => lease.kind)).toEqual(["push"]);
    mark("run.go3");
    await Bun.sleep(300);
    expect(has("run.batch3")).toBe(false);
    mark("push.end");
    expect(await push.exited).toBe(0);
    expect(await until("run.batch3")).toBe(true);
    expect(at("run.batch3")).toBeGreaterThan(at("push.held"));
    expect(await run.exited).toBe(0);
    expect(liveLeases(store)).toEqual([]);
    expect(lockState(turnLock(store))).toBe("absent");
  }, underLoad(60_000));
}

/** The jobs paused for their check in `store`'s leases, each a mark. */
const pausedIn = (store: string) => (existsSync(pausedStore(store)) ? readdirSync(pausedStore(store)) : []);

// A check whose job is paused for a push keeps the turn while another job
// of its runs: the push waits for that one's end, as for any job's. And a
// push that stops waiting lets the paused job go on, none to yield to.
test("a check's paused job waits for a job beside it that doesn't pause, and goes on when the push stops waiting", async () => {
  const { store, start, until, mark, has } = turnFixture("leases-yield-beside");
  const run = start("run", "mutations", 3, "beside");
  expect(await until("run.held")).toBe(true);
  expect(await until("plain.started1")).toBe(true);
  mark("run.go1");
  expect(await until("run.started2")).toBe(true);
  const push = start("push", "push");
  expect(await until("push.waited")).toBe(true);
  mark("run.go2");
  expect(await until("run.batch2")).toBe(true);
  // Paused, its batches running ended; the plain job runs on, so the
  // check keeps the turn.
  for (let i = 0; i < 400 && pausedIn(store).length === 0; i++) await Bun.sleep(25);
  expect(pausedIn(store)).toHaveLength(1);
  await Bun.sleep(1_000);
  expect(has("push.held")).toBe(false);
  push.kill("SIGKILL");
  await push.exited;
  // No push waits: the job goes on, the plain one still running.
  mark("run.go3");
  expect(await until("run.batch3")).toBe(true);
  expect(has("plain.batch1")).toBe(false);
  expect(pausedIn(store)).toEqual([]);
  mark("plain.go1");
  expect(await run.exited).toBe(0);
  expect(has("push.held")).toBe(false);
  expect(lockState(turnLock(store))).toBe("absent");
}, underLoad(60_000));

// A push's own check holds no turn of its own (`holdLease` in its push's
// lease), so its job's holder is the push, which lends it no pause: a job
// that paused there would wait for a resume none gives, and the push never
// end. Another push waiting waits for the whole push, as before.
test("a push's own check never pauses for another push, between its jobs", async () => {
  const { store, start, until, mark, at, has } = turnFixture("leases-yield-in-push");
  const run = start("run", "push", 2, "push");
  expect(await until("case.started1")).toBe(true);
  const other = start("other", "push");
  expect(await until("other.waited")).toBe(true);
  // Its next job starts, the push waiting: a check that paused here, its
  // holder lending nothing, would wait for ever.
  mark("case.go1");
  expect(await until("case.started2")).toBe(true);
  mark("case.go2");
  expect(await until("case.batch2")).toBe(true);
  // Its check ended, the push still holding its turn: none went to the
  // other, its check never paused. Until it ends, none can.
  expect(await until("run.checked")).toBe(true);
  expect(has("other.held")).toBe(false);
  expect(pausedIn(store)).toEqual([]);
  mark("run.end");
  expect(await run.exited).toBe(0);
  expect(await until("other.held")).toBe(true);
  expect(at("other.held")).toBeGreaterThan(at("case.batch2"));
  mark("other.end");
  expect(await other.exited).toBe(0);
  expect(lockState(turnLock(store))).toBe("absent");
}, underLoad(60_000));

// A job's time is its own, not its check's yield: a job given 3 s, paused
// 10 s for a push, more than its 3 s at the load's most (×3), isn't
// stopped, and the machine's times keep its run alone, which its next run
// is given time by.
test("a check's job paused for a push isn't stopped by its timeout, and its recorded time leaves out the wait", async () => {
  const { marks, start, until, mark } = turnFixture("leases-yield-job-time");
  const run = start("run", "mutations", 2, "job", { timeout: 3 });
  expect(await until("run.started1")).toBe(true);
  const push = start("push", "push");
  expect(await until("push.waited")).toBe(true);
  mark("run.go2");
  mark("run.go1");
  expect(await until("push.held")).toBe(true);
  await Bun.sleep(10_000);
  mark("push.end");
  expect(await push.exited).toBe(0);
  expect(await run.exited).toBe(0);
  expect(await until("run.batch2")).toBe(true);
  const [seconds] = readJobTimes(join(marks, "times")).job!.seconds;
  expect(seconds).toBeLessThan(9);
}, underLoad(60_000));

// Two pushes, each waiting in turn while a check's job runs its batches:
// each has the turn once, between two batches, and the check has it again
// after each, its job going on where it paused. Never two holders: each
// mark is made by the turn's holder of the moment, the check's job's by
// the check, a push's by the push, and as a push has the turn the check's
// job is paused, its lease let go (#2613's shape).
test("a check's job lets each of two pushes have the turn once, between its batches, and goes on after each, never two holding it", async () => {
  const { store, start, until, mark, events } = turnFixture("leases-yield-two-pushes");
  const run = start("run", "check", 4, "job");
  expect(await until("run.held")).toBe(true);
  mark("run.go1");
  expect(await until("run.started2")).toBe(true);
  const first = start("first", "push");
  expect(await until("first.waited")).toBe(true);
  mark("run.go2");
  expect(await until("first.held")).toBe(true);
  // As the push holds it: the job paused, the check's lease let go.
  expect(pausedIn(store)).toHaveLength(1);
  expect(liveLeases(store).map((lease) => lease.kind)).toEqual(["push"]);
  mark("first.end");
  expect(await first.exited).toBe(0);
  expect(await until("run.started3")).toBe(true);
  // The check's again, its job going on.
  expect(pausedIn(store)).toEqual([]);
  expect(liveLeases(store).map((lease) => lease.kind)).toEqual(["check"]);
  const second = start("second", "push");
  expect(await until("second.waited")).toBe(true);
  mark("run.go3");
  expect(await until("second.held")).toBe(true);
  expect(pausedIn(store)).toHaveLength(1);
  expect(liveLeases(store).map((lease) => lease.kind)).toEqual(["push"]);
  mark("second.end");
  expect(await second.exited).toBe(0);
  expect(await until("run.started4")).toBe(true);
  mark("run.go4");
  expect(await run.exited).toBe(0);
  const [check, one, two] = [run.pid, first.pid, second.pid];
  expect(events()).toEqual([
    `run held ${check}`,
    `run started1 ${check}`,
    `run batch1 ${check}`,
    `run started2 ${check}`,
    `run batch2 ${check}`,
    `first held ${one}`,
    `first ending ${one}`,
    `run started3 ${check}`,
    `run batch3 ${check}`,
    `second held ${two}`,
    `second ending ${two}`,
    `run started4 ${check}`,
    `run batch4 ${check}`,
  ]);
  expect(lockState(turnLock(store))).toBe("absent");
}, underLoad(60_000));

// What a run that lends its turn does where a push waits, by its child
// processes (#2651): of one that holds the turn, it lets it go once each
// has paused for it or none runs, a child still running its to wait for,
// the port or crate corpus of a retirement's last name beside its paused
// check; of one in its holder's lease, a retirement's check, it pauses once
// none runs. Its children are `ps`'s, but the `ps` itself.
test("a run that lends its turn lets it go once each child has paused or none runs, and in its holder's lease pauses once none runs", async () => {
  expect(relayed([], new Set(), true)).toBe("yield");
  expect(relayed([1, 2], new Set([1, 2]), true)).toBe("yield");
  expect(relayed([1, 2], new Set([1]), true)).toBe("wait");
  expect(relayed([], new Set(), false)).toBe("pause");
  expect(relayed([1], new Set([1]), false)).toBe("wait");
  const before = childrenOf();
  const child = Bun.spawn(["sleep", "30"]);
  expect(childrenOf()).toEqual([...before, child.pid]);
  child.kill("SIGKILL");
  await child.exited;
  expect(childrenOf()).toEqual(before);
});

// A retirement lends its turn (#2651): its controls, before its first name,
// let a push have it between their steps, and so does a one-name
// retirement; and its suite, a check in its lease, pauses between its jobs,
// the push having the turn once the name before's port and crate corpus,
// beside it, has ended. Two pushes, each waiting in turn: each has it once,
// and every mark is made by the turn's holder of its moment, the
// retirement's children's by the retirement. Its limit's watcher, a child
// of its own, isn't one it waits for.
test("a retirement lets a push have the turn before its first name and between its suite's jobs, once what runs beside them ends, never two holding it", async () => {
  const { store, start, until, mark, events } = turnFixture("leases-retire");
  const run = start("run", "mutations", 2, "retire");
  expect(await until("control.started1")).toBe(true);
  const first = start("first", "push");
  expect(await until("first.waited")).toBe(true);
  mark("control.go1");
  expect(await until("first.held")).toBe(true);
  expect(liveLeases(store).map((lease) => lease.kind)).toEqual(["push"]);
  mark("first.end");
  expect(await first.exited).toBe(0);
  expect(await until("case.started1")).toBe(true);
  const second = start("second", "push");
  expect(await until("second.waited")).toBe(true);
  mark("case.go1");
  // The suite paused, its next job unstarted; the port beside it runs on.
  for (let i = 0; i < 400 && pausedIn(store).length === 0; i++) await Bun.sleep(25);
  expect(pausedIn(store)).toHaveLength(1);
  mark("judged.go1");
  expect(await until("second.held")).toBe(true);
  expect(liveLeases(store).map((lease) => lease.kind)).toEqual(["push"]);
  mark("second.end");
  expect(await second.exited).toBe(0);
  expect(await until("case.started2")).toBe(true);
  mark("case.go2");
  expect(await run.exited).toBe(0);
  const [holder, one, two] = [run.pid, first.pid, second.pid];
  expect(events()).toEqual([
    `run held ${holder}`,
    `control started1 ${holder}`,
    `control batch1 ${holder}`,
    `first held ${one}`,
    `first ending ${one}`,
    `judged started1 ${holder}`,
    `suite held ${holder}`,
    `case started1 ${holder}`,
    `case batch1 ${holder}`,
    `judged batch1 ${holder}`,
    `second held ${two}`,
    `second ending ${two}`,
    `case started2 ${holder}`,
    `case batch2 ${holder}`,
  ]);
  expect(pausedIn(store)).toEqual([]);
  expect(lockState(turnLock(store))).toBe("absent");
}, underLoad(60_000));

// A job pauses only for the holder that started it: every job's
// `RUST_JS_LEASED` names the run that holds the turn, so a mutation run a
// check's job starts, its grandchild, would pause for a check that waits
// for its own child, the job, to pause, and the push for the check (#2651).
test("a check's grandchild never pauses for it; the push has the turn once the job ends", async () => {
  const { start, until, mark, at } = turnFixture("leases-grandchild");
  const run = start("run", "check", 2, "grand");
  expect(await until("run.started1")).toBe(true);
  const push = start("push", "push");
  expect(await until("push.waited")).toBe(true);
  mark("run.go1");
  expect(await until("run.started2")).toBe(true);
  mark("run.go2");
  expect(await until("push.held")).toBe(true);
  expect(at("push.held")).toBeGreaterThan(at("run.batch2"));
  mark("push.end");
  expect([await push.exited, await run.exited]).toEqual([0, 0]);
}, underLoad(60_000));

// A child's deadline is its own time (test/child.ts' `run`): a pool of
// 3 s, paused 10 s for a push while its parent yielded, isn't past it.
test("a child's deadline leaves out the time its parent yielded to a push", async () => {
  const { start, until, mark } = turnFixture("leases-deadline");
  const run = start("run", "mutations", 2, "deadline", { timeout: 3 });
  expect(await until("run.started1")).toBe(true);
  const push = start("push", "push");
  expect(await until("push.waited")).toBe(true);
  mark("run.go2");
  mark("run.go1");
  expect(await until("push.held")).toBe(true);
  await Bun.sleep(10_000);
  mark("push.end");
  expect([await push.exited, await run.exited]).toEqual([0, 0]);
  expect(await until("run.batch2")).toBe(true);
}, underLoad(60_000));

// The mutation runner's pool and its retirement go through these, so what
// they hold holds of them.
test("a mutation run's pool and a retirement let the turn go through leases' own", async () => {
  // The runner loaded, as a mutant of it is judged by a test that runs it.
  expect(typeof (await import("../scripts/mutations")).batches).toBe("function");
  const runner = readFileSync(join(root, "scripts/mutations.ts"), "utf8");
  expect(runner).toContain("  await runYielding(queue, jobs, one, { beside: () => Promise.all(buildsTesting) });");
  // A retirement lends its turn to what it runs, and its steps' times leave
  // out its yields (#2651).
  expect(runner).toContain('  phaseBegan += holdLease("mutations", { relays: retiring !== undefined }) ?? 0;');
  expect(runner).toContain("  const own = ownClock();\n  try {\n    return await step();\n");
  // And check:fast lends its turn to its jobs, so its job of the change's
  // mutations, that runner's pool in the check's lease, pauses for a push
  // between its batches (#2585).
  expect(readFileSync(join(root, "scripts/checkFast.ts"), "utf8")).toContain('  const waited = (holdLease("check", { relays: true }) ?? 0) / 1000;');
  // And a sweep of mutation-reach.ts' between its cases: one of 36
  // survivors held the turn some 50 min, a push waiting behind it (#2585).
  // Loaded, as a mutant of it is judged by a test that runs it.
  expect(typeof (await import("../scripts/mutation-reach")).said).toBe("function");
  expect(readFileSync(join(root, "scripts/mutation-reach.ts"), "utf8")).toContain("  await runYielding([...cases], Math.max(1, cores), one);");
});

/** A run of `kind` named `name` in a fixture's `store`, given `limit`
 * seconds of its run (none of 0): holds its lease, marks when it has it,
 * then as `mode` says: `end`, ends when told; `spawn`, starts a process
 * that sleeps, marks its pid, and never ends; `yield`, lets the turn go to a
 * waiting push on its `go` mark, marks when it has it again, and ends when
 * told; `line`, writes its line to the machine's log, `log`, of a step `x`
 * of 1 s, and ends. A run's limit (#2517). */
function limitFixture(name: string) {
  const dir = fixture(name);
  rmSync(dir, { recursive: true, force: true });
  const store = join(dir, "leases");
  const marks = join(dir, "marks");
  const log = join(dir, "times.log");
  mkdirSync(marks, { recursive: true });
  const child = join(dir, "run.ts");
  writeFileSync(
    child,
    `import { existsSync, writeFileSync } from "node:fs";
import { holdLease, yieldToPush } from ${JSON.stringify(join(root, "scripts/leases.ts"))};
import { devTimes } from ${JSON.stringify(join(root, "scripts/devTimes.ts"))};
const [name, kind, store, marks, limit, mode] = process.argv.slice(2);
const mark = (what: string) => writeFileSync(marks + "/" + name + "." + what, String(Date.now()));
const until = async (what: string) => { while (!existsSync(marks + "/" + name + "." + what)) await Bun.sleep(20); };
holdLease(kind, { store, every: 50, say: () => mark("waited"), limit: Number(limit) || undefined });
mark("held");
if (mode === "spawn") {
  mark("child." + Bun.spawn(["sleep", "30"], { stdio: ["ignore", "ignore", "ignore"] }).pid);
  for (;;) await Bun.sleep(20);
}
if (mode === "yield") {
  await until("go");
  while (!yieldToPush()) await Bun.sleep(20);
  mark("again");
}
if (mode === "line") devTimes(kind, { started: 0, phases: [["x", 1]], ok: true });
else await until("end");
`,
  );
  const env = { ...process.env, RUST_JS_LEASED: "", RUST_JS_LANE: "", RUST_JS_DEV_TIMES: log, RUST_JS_MACHINE: "m", RUST_JS_AGENT: "a" };
  // Of `mode` "piped", its run as a caller that reads its output does,
  // Python's `communicate()`: read through a pipe and the run reaped only
  // once that ends, then printed.
  const start = (name: string, kind: string, { limit = 0, mode = "end", lane = false, leased = "" } = {}) =>
    Bun.spawn(
      mode === "piped"
        ? ["python3", "-I", "-c", "import subprocess, sys\nrun = subprocess.Popen(sys.argv[1:], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)\nsys.stdout.write(run.communicate()[0].decode())", "bun", child, name, kind, store, marks, String(limit), "end"]
        : ["bun", child, name, kind, store, marks, String(limit), mode],
      {
        cwd: root,
        stdout: mode === "piped" ? "pipe" : "inherit",
        stderr: "pipe",
        env: { ...env, RUST_JS_LANE: lane ? "1" : "", RUST_JS_LEASED: leased },
      },
    );
  const has = (file: string) => existsSync(join(marks, file));
  const until = async (file: string) => {
    for (let i = 0; i < 400 && !has(file); i++) await Bun.sleep(25);
    return has(file);
  };
  const mark = (file: string) => writeFileSync(join(marks, file), "");
  return { store, marks, log, start, until, mark, has };
}

/** What `run` said on its stderr, once it's ended. */
const saidBy = (run: { stderr: ReadableStream<Uint8Array> }) => new Response(run.stderr).text();

// A heavy command's limit counted its wait for the machine's turn: a
// one-mutant run's `timeout 900` killed it still waiting, and the same run
// waited 24 minutes more (#2517). `--limit=<s>` is armed once the turn is
// taken, so a run that waits past it, for the turn or as a lane for no run
// at all, runs its whole limit after.
test("a run's limit counts its run, not its wait for the machine's turn", async () => {
  const { start, until, mark } = limitFixture("leases-limit-wait");
  const first = start("first", "check");
  expect(await until("first.held")).toBe(true);
  const limited = start("limited", "check", { limit: 2 });
  const lane = start("lane", "check", { limit: 2, lane: true });
  expect(await until("limited.waited")).toBe(true);
  expect(await until("lane.waited")).toBe(true);
  await Bun.sleep(3_500);
  mark("first.end");
  expect(await first.exited).toBe(0);
  expect(await until("limited.held")).toBe(true);
  mark("limited.end");
  expect(await limited.exited).toBe(0);
  expect(await until("lane.held")).toBe(true);
  mark("lane.end");
  expect(await lane.exited).toBe(0);
  expect(await saidBy(limited)).not.toContain("past its limit");
  expect(await saidBy(lane)).not.toContain("past its limit");
}, underLoad(60_000));

// Past its limit once it has the turn, a run is stopped, with what it
// started, and says it was its run, not its wait; its turn and lease are
// let go for the next.
test("a run past its limit once it has the turn is stopped, with what it started, and says it was its run", async () => {
  const { store, marks, start, until } = limitFixture("leases-limit-run");
  const run = start("run", "mutations", { limit: 1, mode: "spawn" });
  expect(await until("run.held")).toBe(true);
  const spawned = () => readdirSync(marks).find((file) => file.startsWith("run.child."));
  for (let i = 0; i < 200 && spawned() === undefined; i++) await Bun.sleep(25);
  const child = Number(spawned()!.slice("run.child.".length));
  const held = Date.now();
  // Stopped within its limit and the watcher's grace, or not at all: then
  // killed here, with its child, so a run never stopped fails, not hangs.
  const ended = await Promise.race([run.exited, Bun.sleep(15_000).then(() => "never")]);
  let gone = false;
  try {
    expect(ended).not.toBe("never");
    expect(ended).not.toBe(0);
    expect(Date.now() - held).toBeGreaterThanOrEqual(500);
    expect(await saidBy(run)).toMatch(/^mutations: past its limit, \d+ s of its run against --limit=1, its 0 s waiting for the machine's turn not counted: stopped, with what it started \(#2517\)\n$/);
    for (let i = 0; i < 200 && !gone; i++) {
      try {
        process.kill(child, 0);
        await Bun.sleep(25);
      } catch {
        gone = true;
      }
    }
  } finally {
    run.kill("SIGKILL");
    try {
      process.kill(child, "SIGKILL");
    } catch {}
  }
  expect(gone).toBe(true);
  expect(liveLeases(store)).toEqual([]);
  expect(lockState(turnLock(store))).not.toBe("held");
}, underLoad(60_000));

// A caller that reads a run's output through a pipe, `communicate()`, reaps it
// only once the pipe ends: its limit's watcher, which shares the run's
// stderr, ends once the run has, a zombie too, so the caller goes on at
// once, not at the limit, with no "past its limit" line (#2667).
test("a run whose caller reads its output through a pipe and reaps it after the pipe ends ends with it, not at its limit", async () => {
  const { store, marks, start, mark } = limitFixture("leases-limit-piped");
  const run = start("run", "mutations", { limit: 60, mode: "piped" });
  for (let i = 0; i < 400 && !existsSync(join(marks, "run.held")); i++) await Bun.sleep(25);
  expect(existsSync(join(marks, "run.held"))).toBe(true);
  mark("run.end");
  const asked = Date.now();
  const ended = await Promise.race([run.exited, Bun.sleep(15_000).then(() => "never")]);
  try {
    expect(ended).toBe(0);
    expect(Date.now() - asked).toBeLessThan(underLoad(3_000));
    expect(await new Response(run.stdout).text()).not.toContain("past its limit");
  } finally {
    run.kill("SIGKILL");
  }
  expect(lockState(turnLock(store))).not.toBe("held");
}, underLoad(60_000));

// A long run lets the turn go to a push between its batches (#2516): its
// wait for the turn again isn't its run either.
test("a run's wait for the turn again, after it let it go to a push, isn't counted against its limit", async () => {
  const { start, until, mark } = limitFixture("leases-limit-yield");
  const run = start("run", "mutations", { limit: 2, mode: "yield" });
  expect(await until("run.held")).toBe(true);
  const push = start("push", "push");
  expect(await until("push.waited")).toBe(true);
  mark("run.go");
  expect(await until("push.held")).toBe(true);
  await Bun.sleep(3_500);
  mark("push.end");
  expect(await push.exited).toBe(0);
  expect(await until("run.again")).toBe(true);
  mark("run.end");
  expect(await run.exited).toBe(0);
  expect(await saidBy(run)).not.toContain("past its limit");
}, underLoad(60_000));

// A run that let the turn go to a push and is told to end as it waits for
// it again lets go only what it holds: the push's turn is left to it, and
// none waiting after takes it meanwhile (#2613). Its handler runs once it
// has the turn again, its wait being the process's own, and lets that go.
test("a run told to end while it waits for the turn it let go to a push leaves the push's turn alone", async () => {
  const { store, start, until, mark, has } = limitFixture("leases-yield-ended");
  const run = start("run", "mutations", { mode: "yield" });
  expect(await until("run.held")).toBe(true);
  const push = start("push", "push");
  expect(await until("push.waited")).toBe(true);
  mark("run.go");
  expect(await until("push.held")).toBe(true);
  const later = start("later", "check");
  expect(await until("later.waited")).toBe(true);
  run.kill("SIGTERM");
  await Bun.sleep(500);
  expect(readFileSync(join(turnLock(store), "owner"), "utf8")).toBe(String(push.pid));
  expect(has("later.held")).toBe(false);
  mark("push.end");
  expect([await push.exited, await run.exited]).toEqual([0, 143]);
  expect(await until("later.held")).toBe(true);
  expect(readFileSync(join(turnLock(store), "owner"), "utf8")).toBe(String(later.pid));
  mark("later.end");
  expect(await later.exited).toBe(0);
  expect(liveLeases(store)).toEqual([]);
  expect(lockState(turnLock(store))).toBe("absent");
}, underLoad(60_000));

// A run's line says its wait apart, `turn <s>`, first (#2517), where it
// took the turn itself: a run in its holder's lease, push run again in its
// first's, says none, where it said `turn 0s` a second time.
test("a run's line says its wait for the turn first, and a run in its holder's lease says none", async () => {
  const { log, start, until, mark } = limitFixture("leases-limit-line");
  const first = start("first", "check");
  expect(await until("first.held")).toBe(true);
  const waiting = start("waiting", "check", { mode: "line" });
  expect(await until("waiting.waited")).toBe(true);
  await Bun.sleep(2_000);
  mark("first.end");
  expect([await first.exited, await waiting.exited]).toEqual([0, 0]);
  const leased = start("leased", "push", { mode: "line", leased: String(process.pid) });
  expect(await leased.exited).toBe(0);
  const [waited, inLease] = readFileSync(log, "utf8").trim().split("\n").map((line) => line.split(" | ")[6]);
  expect(waited).toMatch(/^turn [2-9]s, x 1s$/);
  expect(inLease).toBe("x 1s");
}, underLoad(60_000));

test("a run's limit is one `--limit=<seconds>`, refused otherwise, and the mutation runner takes it", async () => {
  expect([runLimit([]), runLimit(["--all", "--limit=600"]), runLimit(["--limit=1.5"])]).toEqual([undefined, 600, 1.5]);
  for (const args of [["--limit"], ["--limit="], ["--limit=0"], ["--limit=10m"], ["--limit=5", "--limit=6"]]) expect(() => runLimit(args)).toThrow("--limit=<seconds>");
  const { refusedFlags } = await import("../scripts/mutations");
  expect(refusedFlags(["--limit=600"])).toEqual([]);
});

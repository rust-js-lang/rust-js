// How a child process ended, and how a failed compile is told apart:
// rust-js's rejection, or a crash, whatever it said first.

import { expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { askedOf, childWarnings, compileFailure, footprintLimit, footprints, longestArgument, ownPeak, processTree, run, runSync, stopGroup, treeBytes, type Exit } from "./child";
import { nativeCommand, nativeShare, runProcess } from "./programs";
import { childrenOf } from "../scripts/leases";
import { underLoad } from "../scripts/timing";
import { contentDirectory, fixture, nativeBinary, run as setUp } from "./support";

const exit = (code: number | null, stderr: string, more: Partial<Exit> = {}): Exit => ({
  code,
  signal: null,
  timedOut: false,
  overflowed: false,
  stdout: "",
  stderr,
  bytes: { stdout: Buffer.alloc(0), stderr: Buffer.from(stderr) },
  ...more,
});
const rejection = "error: rust-js does not support 128-bit integers yet\n --> case.rs:1:1\n\nerror: aborting due to 1 previous error\n";

test("rust-js's own errors, and exit 1, are a rejection", () => {
  expect(compileFailure(exit(1, rejection), 1000)).toEqual({ kind: "rejected", reason: "error: rust-js does not support 128-bit integers yet" });
  expect(compileFailure(exit(1, "error: rust-js: generated trait implementation name `x` collides\n"), 1000).kind).toBe("rejected");
});

// A tree `js::validate` refuses is rust-js's error, and says it's a bug of
// rust-js's: no refusal of the program's, which a suite may excuse (ADR 1143).
test("rust-js's error that's a bug of rust-js's is a crash", () => {
  const broken = "error: rust-js: rust-js made case.js wrong as it was lowered: `_14$1` is read, and nothing declares it nor made it a global: a bug of rust-js's\n";
  expect(compileFailure(exit(1, broken), 1000)).toEqual({ kind: "crashed", reason: broken.trim() });
  const unread = "error: rust-js: rust-js can't read the module it wrote: Unexpected token, at line 19: `const 3 = n + 1 >>> 0;`: a bug of rust-js's\n";
  expect(compileFailure(exit(1, unread), 1000).kind).toBe("crashed");
});

test("a rejection followed by a crash is a crash", () => {
  const panicked = `${rejection}thread 'rustc' panicked at crates/rust-js-lower/src/lib.rs:1:1:\nboom\n`;
  expect(compileFailure(exit(101, panicked), 1000)).toEqual({ kind: "crashed", reason: "thread 'rustc' panicked at crates/rust-js-lower/src/lib.rs:1:1:" });
  expect(compileFailure(exit(1, panicked), 1000).kind).toBe("crashed");
  // As rustc says it, with the thread's number.
  const numbered = `${rejection}thread 'rustc' (21196015) panicked at crates/rust-js-lower/src/representation.rs:226:34:\n`;
  expect(compileFailure(exit(101, numbered), 1000).reason).toBe("thread 'rustc' (21196015) panicked at crates/rust-js-lower/src/representation.rs:226:34:");
  expect(compileFailure(exit(101, "error: internal compiler error: oops\n"), 1000).reason).toBe("error: internal compiler error: oops");
});

test("another exit code, rustc's own error, a signal or a deadline is a crash", () => {
  expect(compileFailure(exit(2, rejection), 1000)).toEqual({ kind: "crashed", reason: "exited 2: error: rust-js does not support 128-bit integers yet" });
  expect(compileFailure(exit(1, `${rejection}error[E0277]: the trait bound is not satisfied\n`), 1000)).toEqual({
    kind: "crashed",
    reason: "error[E0277]: the trait bound is not satisfied",
  });
  expect(compileFailure(exit(1, ""), 1000).kind).toBe("crashed");
  expect(compileFailure(exit(null, rejection, { signal: "SIGSEGV" }), 1000)).toEqual({ kind: "crashed", reason: "killed by SIGSEGV" });
  expect(compileFailure(exit(null, rejection, { signal: "SIGTERM", timedOut: true }), 2000)).toEqual({ kind: "crashed", reason: "didn't finish in 2s" });
});

test("a process that doesn't end, or prints without end, is stopped and says so", async () => {
  const slow = await run(["sh", "-c", "sleep 30"], ".", 200);
  expect([slow.timedOut, slow.signal]).toEqual([true, "SIGKILL"]);
  expect(runSync(["sh", "-c", "sleep 30"], ".", 200).timedOut).toBe(true);
  const loud = await run(["sh", "-c", "yes"], ".", 10_000);
  expect([loud.overflowed, loud.timedOut]).toEqual([true, false]);
  expect(runSync(["sh", "-c", "yes"], ".", 10_000).overflowed).toBe(true);
  const failed = await run(["sh", "-c", "echo out; echo err >&2; exit 3"], ".", 10_000);
  expect(failed).toEqual({ code: 3, signal: null, timedOut: false, overflowed: false, stdout: "out\n", stderr: "err\n", bytes: { stdout: Buffer.from("out\n"), stderr: Buffer.from("err\n") } });
});

// What a process started, holding its output open, is stopped with it, so
// a deadline is kept. Found in review: `sleep 3 & wait` took 3s of 100ms.
// The fixture must have started its descendant before the deadline stops
// it, or there's nothing to see stopped: under load `sh` took more than
// 100 ms to get there, and the test read a PID file never written (#1770).
// So that's its precondition, said where it isn't met: the async run is
// watched for the file, written whole by a rename, as it runs to its
// deadline; the sync one finds it once it returns.
test("a process's descendants are stopped with it, and its deadline kept", async () => {
  const pidFile = join(fixture("child-descendant"), "pid");
  const fixtureCmd = ["sh", "-c", `sleep 30 & echo $! > ${pidFile}.part && mv ${pidFile}.part ${pidFile}; wait`];
  const deadline = 1000;
  const unmet = `precondition not met: the fixture didn't start its descendant within the ${deadline} ms deadline`;
  const descendant = () => (existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8")) : undefined);
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  // Stopped, it's gone once whoever it's left to reaps it: at once alone,
  // past a fixed 50 ms on a machine at a load of 20 or more (#750). So it's
  // asked again until it's gone, for 5 s at most: still there then, it was
  // left running.
  const gone = async (pid: number) => {
    for (const until = Date.now() + 5000; alive(pid) && Date.now() < until; ) await Bun.sleep(20);
    return !alive(pid);
  };
  rmSync(pidFile, { force: true });
  const started = Date.now();
  let ended = false;
  const running = run(fixtureCmd, ".", deadline).finally(() => (ended = true));
  let pid = descendant();
  while (pid === undefined && !ended) {
    await Bun.sleep(10);
    pid = descendant();
  }
  const slow = await running;
  pid ??= descendant();
  expect(pid, unmet).toBeDefined();
  expect(slow.timedOut).toBe(true);
  expect(Date.now() - started).toBeLessThan(deadline + 2000);
  expect(await gone(pid!)).toBe(true);
  rmSync(pidFile, { force: true });
  const sync = runSync(fixtureCmd, ".", deadline);
  const syncPid = descendant();
  expect(syncPid, unmet).toBeDefined();
  expect(sync.timedOut).toBe(true);
  expect(await gone(syncPid!)).toBe(true);
}, underLoad(30_000));

// A process that ends, leaving what it started holding its output open,
// ended as it did; what it started goes with it. Found in review: it
// waited out its deadline, and said it had run out of time. `run` sees the
// end at once; `runSync` can't before the output closes, so only says it.
test("a process that ends is seen to, whatever it left running", async () => {
  const pidFile = join(fixture("child-left-running"), "pid");
  const started = Date.now();
  const done = await run(["sh", "-c", `sleep 30 & echo $! > ${pidFile}; echo done`], ".", 5000);
  expect(done).toEqual({ code: 0, signal: null, timedOut: false, overflowed: false, stdout: "done\n", stderr: "", bytes: { stdout: Buffer.from("done\n"), stderr: Buffer.alloc(0) } });
  expect(Date.now() - started).toBeLessThan(2000);
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  await Bun.sleep(50);
  expect(alive(Number(readFileSync(pidFile, "utf8")))).toBe(false);
  const sync = runSync(["sh", "-c", `sleep 30 & echo $! > ${pidFile}; echo done`], ".", 500);
  expect([sync.code, sync.signal, sync.timedOut, sync.stdout]).toEqual([0, null, false, "done\n"]);
  await Bun.sleep(50);
  expect(alive(Number(readFileSync(pidFile, "utf8")))).toBe(false);
});

// A setting for a child is given to it, as `process.env` changed later
// isn't. Found by the mutation runner, whose tests never saw its compiler.
test("a process gets the environment it's given", async () => {
  expect(runSync(["sh", "-c", "echo $CHILD_SETTING"], ".", 10_000, { CHILD_SETTING: "given" }).stdout).toBe("given\n");
  expect((await run(["sh", "-c", "echo $CHILD_SETTING"], ".", 10_000, { CHILD_SETTING: "given" })).stdout).toBe("given\n");
});

// A setting given as `undefined` is left out, as qualification leaves out
// what would weaken its checks, such as `BLESS`.
test("a setting given as undefined isn't passed on", () => {
  process.env.CHILD_LEFT_OUT = "set";
  try {
    expect(runSync(["sh", "-c", "echo ${CHILD_LEFT_OUT:-none}"], ".", 10_000, { CHILD_LEFT_OUT: undefined }).stdout).toBe("none\n");
  } finally {
    delete process.env.CHILD_LEFT_OUT;
  }
});

// A command the tests set up with, as they load, keeps a deadline too, or
// a native program that doesn't end would stall them before any test's
// deadline applies. Found in review.
test("a setup command that doesn't end is stopped, and says so", () => {
  const started = Date.now();
  expect(() => setUp(["sh", "-c", "sleep 30"], 200)).toThrow("didn't finish in 0.2s");
  expect(Date.now() - started).toBeLessThan(2000);
});

// A run past its memory cap, it and what it started, is stopped and said
// so, `overgrown`: a mutant compiler that ran away took CI's runners down
// (#1097). The whole tree is counted, a child's in a group of its own too.
test("a run that holds more than its memory cap is stopped, its children too", async () => {
  const grow = `const a = []; for (;;) { a.push(new Array(1e6).fill(1)); await Bun.sleep(1); }`;
  const child = `Bun.spawn([process.execPath, "-e", ${JSON.stringify(grow)}], { detached: true }); await Bun.sleep(60000);`;
  const started = Date.now();
  const p = await run([process.execPath, "-e", child], ".", 60_000, {}, 300 * 2 ** 20);
  expect([p.overgrown, p.timedOut, Date.now() - started < 30_000]).toEqual([true, false, true]);
  expect(processTree(process.pid).length).toBeGreaterThan(0);
}, underLoad(60_000));

// What a run holds is each process's footprint, its resident set where
// none is read: under memory pressure macOS's compressor holds most of a
// process's pages, which `rss` leaves out, 400 MB of ones seen as 10 MB,
// so a memory cap by `rss` let a variant past its share (#1499); the
// footprint is what memory-watch reads of a native run too (#1515).
test("what a run holds counts what the memory compressor holds of it", async () => {
  expect(treeBytes([{ pid: 1, bytes: 10 << 20 }], new Map([[1, 400 << 20]]))).toBe(400 << 20);
  expect(treeBytes([{ pid: 1, bytes: 10 << 20 }, { pid: 2, bytes: 5 << 20 }], new Map([[2, 1 << 20]]))).toBe(11 << 20);
  if (process.platform !== "darwin") return;
  // A process holding 64 MB it wrote: its footprint says so, by pid.
  const hold = `const a = new Uint8Array(64 << 20).fill(1); await Bun.sleep(30000); a[0];`;
  const p = Bun.spawn([process.execPath, "-e", hold]);
  let held = 0;
  for (let i = 0; i < 50 && held < 64 << 20; i++) {
    await Bun.sleep(100);
    held = footprints([p.pid]).get(p.pid) ?? 0;
  }
  p.kill("SIGKILL");
  await p.exited;
  expect(held).toBeGreaterThanOrEqual(64 << 20);
  expect(footprints([])).toEqual(new Map());
}, underLoad(30_000));

// A `footprint` that hangs, as macOS's now and then does for minutes, is
// stopped past its limit, and what it didn't say is read of `rss`: it
// stalled every part's watch with it, a check's and a mutation run's.
// On every platform: the stand-in that hangs is asked as `footprint` is,
// apart from `footprints`' darwin alone, so Linux's CI sees it too (#2329).
test("a footprint that hangs is stopped past its limit", () => {
  const started = Date.now();
  const hangs = [process.execPath, "-e", "await Bun.sleep(600000)"];
  expect(askedOf(hangs, [process.pid])).toEqual(new Map());
  expect(Date.now() - started).toBeLessThan(footprintLimit + 5_000);
  // And not asked again in this process, where each job of a run waited its
  // limit out (#2329); another tool, the real one, still asked.
  const again = Date.now();
  expect(askedOf(hangs, [process.pid])).toEqual(new Map());
  expect(Date.now() - again).toBeLessThan(1_000);
  if (process.platform === "darwin") expect(footprints([process.pid]).get(process.pid) ?? 0).toBeGreaterThan(0);
}, underLoad(30_000));

// A run's command goes with the process that ran it: one SIGKILLed, by a
// `timeout -s KILL` or an agent's stopped task, left a compile running in
// its own group, reparented to launchd, for two hours (#1444).
test("a run's command is stopped when the process that ran it is killed", async () => {
  // A duration no other process sleeps, 30 s at most, so one this test
  // leaves, failing, ends by itself.
  const marker = `29.${process.pid % 1000}${Date.now() % 1000}`;
  const runner = `import { runSync } from ${JSON.stringify(import.meta.dir + "/child.ts")}; runSync(["sleep", "${marker}"], ".", 60_000);`;
  const left = () => Bun.spawnSync(["pgrep", "-f", `^sleep ${marker}$`]).stdout.toString().trim();
  const parent = Bun.spawn([process.execPath, "-e", runner]);
  for (let i = 0; i < 100 && left() === ""; i++) await Bun.sleep(50);
  expect(left()).not.toBe("");
  parent.kill("SIGKILL");
  await parent.exited;
  for (let i = 0; i < 60 && left() !== ""; i++) await Bun.sleep(100);
  expect(left()).toBe("");
}, underLoad(30_000));

// Every command a runner has running goes with it, not some: each watcher
// waits on the one pipe its runner holds the write end of, and a named
// pipe's readers, on macOS, mostly sleep on through its writer's end, 109
// of 120 commands left running (#2637).
test("each of a run's commands at once is stopped when the process that ran them is killed", async () => {
  const marker = `28.${process.pid % 1000}${Date.now() % 1000}`;
  const runner = `import { run } from ${JSON.stringify(import.meta.dir + "/child.ts")}; await Promise.all(Array.from({ length: 16 }, () => run(["sleep", "${marker}"], ".", 60_000)));`;
  const left = () => Bun.spawnSync(["pgrep", "-f", `^sleep ${marker}$`]).stdout.toString().split("\n").filter(Boolean).length;
  const parent = Bun.spawn([process.execPath, "-e", runner]);
  for (let i = 0; i < 200 && left() < 16; i++) await Bun.sleep(50);
  expect(left()).toBe(16);
  parent.kill("SIGKILL");
  await parent.exited;
  for (let i = 0; i < 60 && left() > 0; i++) await Bun.sleep(100);
  expect(left()).toBe(0);
}, underLoad(30_000));

// A command's watcher waits for its runner's end without starting anything:
// one that asked each second forked a `sleep` each second, 120 a second of
// a check's 121 watchers, a third of the CPU the system's (#2637). And it's
// no child of the command, whose run, lending its turn, lets it go once its
// children have paused or ended (#2651).
test("a guarded command's watcher starts nothing as it waits, and is no child of the command", async () => {
  const dir = fixture("child-guard-waits");
  const mark = join(dir, "pid");
  rmSync(mark, { force: true });
  const ran = run(["/bin/sh", "-c", `echo $$ > ${mark}.writing && mv ${mark}.writing ${mark} && exec sleep 30`], dir, 60_000);
  for (let i = 0; i < 200 && !existsSync(mark); i++) await Bun.sleep(25);
  const command = Number(readFileSync(mark, "utf8"));
  // Its group's processes, the command's and its watcher's, forked before
  // the command was `exec`'d, which then wrote its mark.
  const group = () =>
    Bun.spawnSync(["ps", "-A", "-o", "pid=,pgid="])
      .stdout.toString()
      .trim()
      .split("\n")
      .map((row) => row.trim().split(/\s+/).map(Number))
      .filter(([, pgid]) => pgid === command)
      .map(([pid]) => pid);
  try {
    for (let look = 0; look < 3; look++) {
      if (look > 0) await Bun.sleep(600);
      expect([group().length, childrenOf(command)]).toEqual([2, []]);
    }
  } finally {
    stopGroup(command);
  }
  expect((await ran).signal).toBe("SIGKILL");
}, underLoad(30_000));

// A command has the files it's given and none of its guard's: the pipe's
// ends are its runner's alone, each close-on-exec, the read end given to
// its watcher and closed before the command is `exec`'d (#2637).
test("a guarded command holds none of its guard's files", async () => {
  const listed = 'f=3; while [ $f -lt 256 ]; do [ -e /dev/fd/$f ] && echo $f; f=$((f + 1)); done; :';
  const sync = runSync(["/bin/sh", "-c", listed], ".", 30_000);
  const async = await run(["/bin/sh", "-c", listed], ".", 30_000);
  expect([sync.code, sync.stdout, async.code, async.stdout]).toEqual([0, "", 0, ""]);
}, underLoad(30_000));


// A native run on macOS, which keeps no memory limit an allocator heeds, is
// killed by its watchdog past its share of the machine, what the system
// compressed of it counted too, and said so (#1515): three runs that held
// 9 GB each froze a 16 GB Mac. The program touches every page it takes, as
// one that never ends does, and would print once it held twice its share.
test.skipIf(process.platform !== "darwin")("a native run past its memory share is stopped and said so", () => {
  const share = nativeShare();
  const source = `fn main() {
    let mut held: Vec<Vec<u8>> = Vec::new();
    while held.len() * (64 << 20) < ${2 * share} {
        held.push(vec![7; 64 << 20]);
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
    println!("held {}", held.len());
}
`;
  const built = nativeBinary(source, contentDirectory(source), ["--edition=2024", "-O"]);
  if ("error" in built) throw new Error(built.error);
  const mark = join(fixture("native-memory-share"), "native");
  const started = Date.now();
  const ran = runProcess(nativeCommand(built.binary, mark), mark, 60_000);
  expect([ran.stopped, String(ran.outcome).startsWith("stopped past its memory share"), ran.stdout]).toEqual([true, true, ""]);
  expect(Date.now() - started).toBeLessThan(30_000);
}, underLoad(90_000));

// #1861: a source workspace copy blocked the runner for seconds. A child
// had already exited 0 after 25 ms, but an overdue parent timer recorded a
// timeout before its queued exit callback. Promise callbacks expose the race.
test("a completed child is never timed out by a blocked parent loop", () => {
  const directory = fixture("child-blocked-parent-fast");
  const deadline = underLoad(500);
  const source = [
    'import {run} from ' + JSON.stringify(join(import.meta.dir,"child.ts")) + ';',
    'import {writeFileSync,readFileSync} from "node:fs";',
    'const deadline = ' + deadline + ';',
    'const contexts = {direct: async f => f(), timer:f=>new Promise((resolve,reject)=>setTimeout(()=>f().then(resolve,reject),0)), check:f=>new Promise((resolve,reject)=>setImmediate(()=>f().then(resolve,reject))), microtask:f=>Promise.resolve().then(f)};',
    'const results = []; let sequence = 0;',
    'for (const [kind, context] of Object.entries(contexts)) {',
    '  const row = await context(async () => {',
    '    const start=Date.now();',
    '    const files=Array.from({length:4},()=>"ended-"+sequence++);',
    '    const pending=files.map(file=>run([process.execPath,"-e",\'require("node:fs").writeFileSync(\'+JSON.stringify(file)+\',String(Date.now()))\'],process.cwd(),deadline));',
    '    const blocked=Bun.spawnSync(["/bin/sleep",String((deadline+200)/1000)],{timeout:deadline+1000});',
    '    if(blocked.exitCode!==0)throw new Error("blocking fixture failed");',
    '    const answers=await Promise.all(pending);',
    '    return answers.map((answer,index)=>({finishedIn:Number(readFileSync(files[index],"utf8"))-start,code:answer.code,signal:answer.signal,timedOut:answer.timedOut}));',
    '  }); results.push({kind,row});',
    '}',
    'console.log(JSON.stringify(results));',
  ].join("\n");
  const answer=runSync([process.execPath,"-e",source],directory,underLoad(12000));
  expect([answer.code,answer.signal,answer.timedOut]).toEqual([0,null,false]);
  const warnings=childWarnings(answer.stderr);
  expect(warnings.length).toBeGreaterThan(0);
  expect(answer.stderr.trim().split("\n")).toEqual(warnings);
  const results=JSON.parse(answer.stdout);
  expect(results).toHaveLength(4);
  for(const context of results) for(const row of context.row) {
    // This is genuinely an exit within the child's deadline, not a late exit.
    expect(row.finishedIn).toBeLessThan(deadline);
    expect([row.code,row.signal,row.timedOut]).toEqual([0,null,false]);
  }
});

// With no child-reported clock a late observation cannot distinguish a slow
// child from a blocked parent. Surface the slow spot, without inventing a kill.
test("a late child observation warns without guessing its lifetime", async () => {
  const directory = fixture("child-blocked-parent-slow");
  const late = join(directory, "late");
  const deadline = underLoad(500);
  const answer = await Promise.resolve().then(async () => {
    const source = 'await Bun.sleep(' + (deadline + 100) + '); require("node:fs").writeFileSync(' + JSON.stringify(late) + ', "too late");';
    const pending = run([process.execPath,"-e",source],directory,deadline);
    const blocked = Bun.spawnSync(["/bin/sleep",String((deadline+400)/1000)],{timeout:deadline+1500});
    expect(blocked.exitCode).toBe(0);
    return pending;
  });
  expect([answer.code,answer.signal,answer.timedOut]).toEqual([0,null,false]);
  expect(answer.observedOverdueMs).toBeGreaterThan(0);
  expect(existsSync(late)).toBe(true);
});

// Own-kill provenance remains distinct from the child's own external signal.
test("an external SIGKILL is not reported as a timeout", async () => {
  const answer=await run(["sh","-c","kill -KILL $$"],".",underLoad(2000));
  expect([answer.code,answer.signal,answer.timedOut]).toEqual([null,"SIGKILL",false]);
});

// A command's peak memory is its own, whatever the process that asks it
// holds: spawned by a Bun of its own, so Linux's high-water mark of memory,
// kept across `exec`, is that Bun's, never this test's (8b4a77c53's check
// said a compile of 0.27 GB held 1.2 GB). On a Mac either would pass the
// peak's check; the spawner's is held everywhere.
test("a command's peak memory is its own, not its spawner's", () => {
  const held = Buffer.alloc(512 * 2 ** 20, 1);
  const peak = ownPeak(["sh", "-c", "exit 3"], ".", underLoad(10_000));
  expect(held[held.length - 1]).toBe(1);
  expect([peak.code, peak.spawner === process.pid]).toEqual([3, false]);
  expect(peak.maxRSS).toBeLessThan(256 * 2 ** 20);
});

// Linux refuses one argument of `longestArgument` bytes, its NUL with it,
// and takes one a byte shorter, as a mutant's tests run again by a `-t` of
// 600 names found (#2617); macOS bounds only all of them, so takes both.
test("the longest one argument a spawn takes is longestArgument's, a byte short of it", async () => {
  const spawned = async (bytes: number) => {
    try {
      return await Bun.spawn(["/bin/sh", "-c", ":", "a".repeat(bytes)]).exited;
    } catch (error) {
      return (error as { code?: string }).code;
    }
  };
  expect(await spawned(longestArgument - 1)).toBe(0);
  expect(await spawned(longestArgument)).toBe(process.platform === "linux" ? "E2BIG" : 0);
});

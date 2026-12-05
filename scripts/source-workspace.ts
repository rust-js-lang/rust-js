// The source workspace's worker: the one owner of its files, aliases and
// disk-floor checks, off the mutation runner's loop (#1861, #2692): its
// copy, its clone of a template, and its end, measured and removed. One
// task a worker, scripts/source-mutations.ts' `WorkspaceTask`.
import {constants,copyFileSync,existsSync,lstatSync,mkdirSync,readdirSync,readFileSync,rmSync,statSync,symlinkSync,writeFileSync} from "node:fs";
import {dirname,join,relative} from "node:path";
import {parentPort,workerData} from "node:worker_threads";
import {dlopen,FFIType,ptr} from "bun:ffi";
import type {WorkspaceTask} from "./source-mutations";
import {bytesOf} from "../tooling/bounded.js";
import {floorBytes} from "../test/bounded";

/** An independently writable source tree, without generated stores. The
 * caller supplies Git's tracked files, including current working-tree edits.
 * Its workspace packages' links are relative, so a clone of the whole tree
 * (`makeSourceWorkspace`, #2503) resolves them inside itself; and it's
 * marked made of `files`, by `key`, with its size, so a clone of it knows
 * it's what a copy would be. */
function copySourceWorkspace(
  root: string,
  workspace: string,
  files: string[],
  free: number,
  key: string,
  marker: string,
): number {
  const kept = files.filter(
    (file) =>
      !file
        .split("/")
        .some((part) => ["target", "node_modules", ".git"].includes(part)),
  );
  const needed = kept.reduce(
    (total, file) => total + lstatSync(join(root, file)).blocks * 512,
    0,
  );
  if (free - needed < floorBytes)
    throw new Error(
      "a source mutation workspace would cross the development disk floor",
    );
  // Made fresh, it's no more than `files`: one copied over another's isn't
  // marked, as what was there before is in it too.
  const fresh = !existsSync(workspace);
  mkdirSync(workspace, { recursive: true });
  for (const file of kept) {
    const from = join(root, file),
      to = join(workspace, file);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to, constants.COPYFILE_FICLONE);
  }
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const packages = new Map<string, string>();
  for (const pattern of manifest.workspaces ?? []) {
    for (const directory of new Bun.Glob(pattern).scanSync({
      cwd: root,
      onlyFiles: false,
    })) {
      const file = join(root, directory, "package.json");
      if (existsSync(file))
        packages.set(JSON.parse(readFileSync(file, "utf8")).name, directory);
    }
  }
  const linkDependencies = (directory: string) => {
    const installed = join(root, directory, "node_modules");
    const local = join(workspace, directory, "node_modules");
    mkdirSync(local, { recursive: true });
    for (const name of existsSync(installed) ? readdirSync(installed) : []) {
      if (name === ".bin") continue;
      const source = join(installed, name);
      if (name.startsWith("@") && statSync(source).isDirectory()) {
        mkdirSync(join(local, name), { recursive: true });
        for (const child of readdirSync(source)) {
          if (!packages.has(name + "/" + child))
            symlinkSync(join(source, child), join(local, name, child));
        }
      } else if (!packages.has(name)) symlinkSync(source, join(local, name));
    }
    for (const [name, path] of packages) {
      const to = join(local, name);
      mkdirSync(dirname(to), { recursive: true });
      symlinkSync(relative(dirname(to), join(workspace, path)), to);
    }
  };
  linkDependencies("");
  for (const directory of packages.values()) linkDependencies(directory);
  const bytes = bytesOf(workspace);
  if (fresh) writeFileSync(join(workspace, marker), JSON.stringify({ key, bytes }));
  return bytes;
}

/** clonefile(2) of the tree `from` as `to`, which mustn't be there: APFS's
 * copy of a whole tree in one call, each file shared until it's written.
 * Whether it cloned: not where the volume can't. */
function systemClone(from: string, to: string): boolean {
  try {
    const lib = dlopen("libSystem.B.dylib", { clonefile: { args: [FFIType.ptr, FFIType.ptr, FFIType.u32], returns: FFIType.i32 } });
    const [a, b] = [Buffer.from(`${from}\0`), Buffer.from(`${to}\0`)];
    return lib.symbols.clonefile(ptr(a), ptr(b), 0) === 0;
  } catch {
    return false;
  }
}

/** What `workspace` holds, by `bytesOf`'s rule, then it removed. */
function retired(workspace: string): number {
  const bytes = bytesOf(workspace);
  rmSync(workspace, { recursive: true, force: true });
  return bytes;
}

const task = workerData as WorkspaceTask;
parentPort!.postMessage(
  "copy" in task
    ? copySourceWorkspace(task.copy.root, task.copy.workspace, task.copy.files, task.copy.free, task.copy.key, task.copy.marker)
    : "clone" in task
      ? systemClone(task.clone.from, task.clone.to)
      : retired(task.retire),
);
parentPort!.close();

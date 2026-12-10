/**
 * The radar's answer, built on a worker thread and shared by everyone. A build serves ten seconds;
 * after that the last one is still given while the next is made.
 */
import { resolve } from "node:path";
import { Worker } from "node:worker_threads";

const FRESH_MS = 10_000;
/** Older than this is not shown: the request waits for a new build. */
const STALE_MS = 30_000;
const GIVE_UP_MS = 30_000;

export function createRadarService({ dataDir, script = new URL("./radar-worker.js", import.meta.url) }) {
  let worker = null;
  let held = null;
  let pending = null;
  let sent = 0;

  function start() {
    const next = new Worker(script, { workerData: { dataDir: resolve(dataDir) }, resourceLimits: { maxOldGenerationSizeMb: 1024 } });
    const gone = (why) => {
      if (worker !== next) return;
      worker = null;
      pending?.reject(new Error(why));
    };
    next.on("error", (err) => gone(err.message));
    next.on("exit", () => gone("radar thread stopped"));
    next.on("message", ({ id, text, error }) => {
      if (!pending || pending.id !== id) return;
      if (error) pending.reject(new Error(error));
      else pending.resolve(text);
    });
    next.unref();
    return next;
  }

  function build() {
    if (pending) return pending.done;
    const id = ++sent;
    const at = Date.now();
    worker ??= start();
    const owner = worker;
    let settle;
    const done = new Promise((resolveBuild, reject) => {
      // A build that hangs takes its thread with it; the next request starts another.
      const timer = setTimeout(() => {
        owner.terminate();
        settle.reject(new Error("radar build took too long"));
      }, GIVE_UP_MS);
      const finish = () => {
        clearTimeout(timer);
        pending = null;
        owner.unref();
      };
      settle = {
        resolve: (text) => {
          finish();
          held = { at, text };
          resolveBuild();
        },
        reject: (err) => {
          finish();
          reject(err);
        },
      };
    });
    pending = { id, done, ...settle };
    // Keep the process alive while an answer is owed.
    owner.ref();
    owner.postMessage({ id });
    return done;
  }

  /** The JSON to send. `now` is this answer's own time, for clients to set their clocks by. */
  async function answer() {
    const age = held ? Date.now() - held.at : Infinity;
    if (age > STALE_MS) await build();
    else if (age > FRESH_MS) build().catch((err) => console.error("radar:", err.message));
    return `{"now":${Math.round(Date.now() / 1000)},${held.text.slice(1)}`;
  }

  const close = () => worker?.terminate();

  return { answer, close };
}

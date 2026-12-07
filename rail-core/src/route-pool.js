/**
 * Draws service lines on worker threads. Routing is solid computation and a line that cannot be
 * drawn takes many seconds, during which the thread running it can answer nothing else, so it must
 * not be the thread that serves requests. Each worker loads its own copy of the rail graph.
 */
import { Worker } from "node:worker_threads";
import { NO_ANSWER } from "./service-route.js";

/** The proxy in front of this server gives up after eight seconds. */
const ANSWER_WITHIN_MS = 6000;
const SIZE = Math.min(4, Math.max(1, Number(process.env.ROUTE_WORKERS) || 2));
const REMEMBERED = 2000;

export function createRoutePool({ size = SIZE, script = new URL("./route-worker.js", import.meta.url) } = {}) {
  const workers = Array.from({ length: size }, () => null);
  /** The same service goes back to the worker that already holds its answer. */
  const homes = new Map();
  let nextId = 0;

  function start(slot) {
    const worker = new Worker(script);
    const entry = { worker, waiting: new Map() };
    worker.on("message", ({ id, answer, error }) => {
      const job = entry.waiting.get(id);
      if (!job) return;
      entry.waiting.delete(id);
      if (!entry.waiting.size) worker.unref();
      if (error) job.reject(new Error(error));
      else job.resolve(answer);
    });
    const gone = (error) => {
      if (workers[slot] === entry) workers[slot] = null;
      for (const job of entry.waiting.values()) job.reject(error instanceof Error ? error : new Error("route worker stopped"));
      entry.waiting.clear();
    };
    worker.on("error", gone);
    worker.on("exit", gone);
    worker.unref();
    workers[slot] = entry;
    return entry;
  }

  function slotFor(key) {
    const home = homes.get(key);
    if (home !== undefined) return home;
    let best = 0;
    for (let i = 1; i < size; i++) if ((workers[i]?.waiting.size ?? 0) < (workers[best]?.waiting.size ?? 0)) best = i;
    homes.set(key, best);
    if (homes.size > REMEMBERED) homes.delete(homes.keys().next().value);
    return best;
  }

  /**
   * Answers as `serviceRoute` does. A line that is not ready in time carries on in the worker and
   * this says `pending`, so the client asks again.
   */
  async function draw(body, { withinMs = ANSWER_WITHIN_MS } = {}) {
    const slot = slotFor(JSON.stringify([body?.toc ?? "", body?.stops ?? null]));
    const entry = workers[slot] ?? start(slot);
    const id = ++nextId;
    const answered = new Promise((resolve, reject) => entry.waiting.set(id, { resolve, reject }));
    // Keep the process alive while a reply is owed; an idle worker must not hold it open.
    entry.worker.ref();
    entry.worker.postMessage({ id, body });
    let timer;
    const late = new Promise((resolve) => {
      timer = setTimeout(() => resolve({ ...NO_ANSWER, complete: false, pending: true }), withinMs);
    });
    try {
      return await Promise.race([answered, late]);
    } finally {
      clearTimeout(timer);
      answered.catch(() => {});
    }
  }

  const close = () => Promise.all(workers.filter(Boolean).map((entry) => entry.worker.terminate()));

  return { draw, close };
}

export const routePool = createRoutePool();

import { readdirSync, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { scanFile } from './scan.mjs';

function chatFiles(root) {
  let names;
  try {
    names = readdirSync(root, { recursive: true });
  } catch {
    return [];
  }
  return names.filter((n) => n.endsWith('.jsonl')).flatMap((n) => {
    const file = join(root, n);
    try {
      const s = statSync(file);
      return s.isFile() ? [{ file, size: s.size, born: s.birthtimeMs || s.mtimeMs }] : [];
    } catch {
      return [];
    }
  });
}

// A chat deleted or locked while we read is left out instead of stopping the count.
const tryScan = (file) => scanFile(file).catch(() => null);

export async function scanAll(root, { workers = Math.max(1, Math.min(8, availableParallelism() - 1)) } = {}) {
  const files = chatFiles(root);
  const queue = files.toSorted((a, b) => b.size - a.size).map((f) => f.file);
  const done = new Map();

  if (workers === 1) {
    for (const file of queue) done.set(file, await tryScan(file));
  } else {
    await Promise.all(
      Array.from({ length: Math.min(workers, queue.length) }, () =>
        new Promise((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url), { workerData: 'scan' });
          const next = () => (queue.length ? worker.postMessage(queue.shift()) : resolve(worker.terminate()));
          worker.on('message', ({ file, scan }) => { done.set(file, scan); next(); });
          worker.on('error', reject);
          next();
        })),
    );
  }
  return files
    .toSorted((a, b) => a.born - b.born || (a.file < b.file ? -1 : 1))
    .map((f) => done.get(f.file))
    .filter(Boolean);
}

if (!isMainThread && workerData === 'scan') {
  parentPort.on('message', async (file) => parentPort.postMessage({ file, scan: await tryScan(file) }));
}

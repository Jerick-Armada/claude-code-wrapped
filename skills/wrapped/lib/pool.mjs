import { readdirSync, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { scanFile } from './scan.mjs';

// Folder by folder, so one that is locked or just got deleted does not lose the rest.
function chatFiles(folder) {
  let entries;
  try {
    entries = readdirSync(folder, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return chatFiles(path);
    if (!entry.name.endsWith('.jsonl')) return [];
    try {
      const s = statSync(path);
      return s.isFile() ? [{ file: path, size: s.size, born: s.birthtimeMs || s.mtimeMs }] : [];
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

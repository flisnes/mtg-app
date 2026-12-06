/// <reference lib="webworker" />
import { parseOrderFile, type ReadRequest, type ReadResponse } from './readFile.js';

// One file in, one order or one sentence out. readOrder.ts starts this worker
// per file and ends it when the answer arrives or the budget runs out.

const post = (msg: ReadResponse) => (self as DedicatedWorkerGlobalScope).postMessage(msg);

self.onmessage = (e: MessageEvent<ReadRequest>) => {
  post({ type: 'started' });
  try {
    post({ type: 'done', order: parseOrderFile(e.data) });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};

import { isCardmarketPdf, isCardtraderPdf, parseCardmarketPdf, parseCardtraderPdf, type PurchaseOrder } from './parse.js';
import type { ReadRequest, ReadResponse } from './readFile.js';
import { MAX_XLS_BYTES } from './xls.js';

// A picked file to an order, with two limits set here and not by the file: how
// big it may be before anything reads it, and how long reading it may take.
//
// The spreadsheet and CSV readers run in a worker that is ended when the time
// is up, so a file that sends a parser round in circles costs a sentence in
// the panel and the app goes on answering. xls.ts bounds its own loops as
// well; this is for the loop nobody thought of.

const MB = 1024 * 1024;
/** By extension. An order is kilobytes; these are a hundred times the biggest seen. */
const MAX_BYTES = { xls: MAX_XLS_BYTES, csv: 2 * MB, pdf: 20 * MB } as const;

/** From the worker saying it has the file to its answer. A real export parses in milliseconds. */
export const READ_BUDGET_MS = 10_000;
/** From asking for the worker to it saying so: its script may still have to come over the network. */
export const START_BUDGET_MS = 30_000;
/** pdf.js fetches its megabyte of worker inside this, so it is the long one. */
const PDF_BUDGET_MS = 45_000;

export const TOO_SLOW = "Couldn't read this file: it took too long, so it is probably damaged";
export const NO_START = "Couldn't start reading the file. Check your connection and try again";

/** What readInWorker needs of a Worker, so a test can hand it one that never answers. */
export interface ReaderWorker {
  onmessage: ((e: MessageEvent<ReadResponse>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  postMessage(msg: ReadRequest, transfer: Transferable[]): void;
  terminate(): void;
}

const spawnReader = (): ReaderWorker => new Worker(new URL('./read.worker.ts', import.meta.url), { type: 'module' });

/**
 * Parse in a worker, and end the worker when the answer is in or the time is
 * up, whichever comes first. Settles exactly once.
 */
export function readInWorker(
  req: ReadRequest,
  spawn: () => ReaderWorker = spawnReader,
  budget: { startMs: number; readMs: number } = { startMs: START_BUDGET_MS, readMs: READ_BUDGET_MS },
): Promise<PurchaseOrder> {
  return new Promise((resolve, reject) => {
    const worker = spawn();
    let timer: ReturnType<typeof setTimeout>;
    let settled = false;
    const end = (settle: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate();
      settle();
    };
    const giveUpAfter = (ms: number, message: string) => {
      clearTimeout(timer);
      timer = setTimeout(() => end(() => reject(new Error(message))), ms);
    };
    worker.onmessage = (e) => {
      const msg = e.data;
      if (msg.type === 'started') giveUpAfter(budget.readMs, TOO_SLOW);
      else if (msg.type === 'done') end(() => resolve(msg.order));
      else end(() => reject(new Error(msg.message)));
    };
    worker.onerror = (e) => end(() => reject(new Error(e.message || NO_START)));
    giveUpAfter(budget.startMs, NO_START);
    worker.postMessage(req, req.kind === 'xls' ? [req.bytes] : []);
  });
}

const tooBig = (bytes: number) => `This file is too big to be an order (${Math.round(bytes / MB)} MB at most)`;

export async function readOrder(file: File): Promise<PurchaseOrder> {
  const ext = file.name.toLowerCase().split('.').pop();
  if (ext === 'xlsx') throw new Error('Only the older .xls format can be read. CardTrader exports that one.');
  const kind = ext === 'pdf' || ext === 'xls' ? ext : 'csv';
  // Before a byte of it is read into memory.
  if (file.size > MAX_BYTES[kind]) throw new Error(tooBig(MAX_BYTES[kind]));

  if (kind === 'pdf') {
    const { pdfRows } = await import('./pdfText.js');
    const rows = await pdfRows(await file.arrayBuffer(), PDF_BUDGET_MS);
    if (isCardmarketPdf(rows)) return parseCardmarketPdf(rows);
    if (isCardtraderPdf(rows)) return parseCardtraderPdf(rows);
    throw new Error("This PDF isn't a Cardmarket purchase or a CardTrader packing slip");
  }
  if (kind === 'xls') return readInWorker({ kind, name: file.name, bytes: await file.arrayBuffer() });
  return readInWorker({ kind, name: file.name, text: await file.text() });
}

import { isCardmarketCsv, isCardtraderSheet, parseCardmarketCsv, parseCardtraderSheet, type PurchaseOrder } from './parse.js';
import { readXls } from './xls.js';

// A picked file's bytes to an order: the part of reading one that runs on
// whatever the file says, so it runs in a worker (read.worker.ts) and never on
// the thread the app is drawn from. Pure, so the tests call it directly.
//
// PDFs are not here. pdf.js parses in a worker of its own (pdfText.ts).

export type ReadRequest = { kind: 'xls'; name: string; bytes: ArrayBuffer } | { kind: 'csv'; name: string; text: string };

export type ReadResponse =
  /** Sent before the first byte is looked at: the clock on the parse starts here. */
  | { type: 'started' }
  | { type: 'done'; order: PurchaseOrder }
  | { type: 'error'; message: string };

export const NOT_AN_ORDER = "This file isn't a Cardmarket CSV, CardTrader XLS or either site's PDF";

export function parseOrderFile(req: ReadRequest): PurchaseOrder {
  if (req.kind === 'xls') {
    const sheet = readXls(req.bytes);
    if (isCardtraderSheet(sheet.rows)) return parseCardtraderSheet(sheet.name, sheet.rows);
    throw new Error("This spreadsheet isn't a CardTrader order export");
  }
  if (isCardmarketCsv(req.text)) return parseCardmarketCsv(req.text, req.name);
  throw new Error(NOT_AN_ORDER);
}

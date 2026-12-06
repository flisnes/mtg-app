import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { PdfRow } from './parse.js';

// A PDF's text, laid out as rows. Only ever loaded through a dynamic import, so
// pdf.js (and its worker) download the first time someone picks a PDF, not
// with the app.
//
// The order the text comes out of a PDF is the order it was drawn, which for
// both marketplaces' receipts is not the reading order (CardTrader draws every
// price after every name). So words are placed by where they sit on the page
// and grouped into rows by height instead.
//
// pdf.js parses in its own worker, so a PDF that sends it round in circles
// does not freeze the app; it leaves "Reading…" up for good. `budgetMs` ends
// that: when it runs out the document is destroyed, which ends the worker, and
// the caller gets a sentence to show.

export const PDF_TOO_SLOW = "Couldn't read this PDF: it took too long. Try again, or use the CSV or XLS export";

export async function pdfRows(data: ArrayBuffer, budgetMs: number): Promise<PdfRow[]> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(data) });
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Raced, not awaited on its own: a destroyed task is not promised to reject
  // every call still waiting on it.
  const outOfTime = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      void task.destroy();
      reject(new Error(PDF_TOO_SLOW));
    }, budgetMs);
  });
  try {
    return await Promise.race([layOut(await Promise.race([task.promise, outOfTime])), outOfTime]);
  } finally {
    clearTimeout(timer);
    void task.destroy();
  }
}

/** Every page's words, placed by where they sit and grouped into rows. */
async function layOut(doc: PDFDocumentProxy): Promise<PdfRow[]> {
  const rows: PdfRow[] = [];
  for (let page = 1; page <= doc.numPages; page++) {
    const content = await (await doc.getPage(page)).getTextContent();
    const lines: { y: number; words: { x: number; s: string }[] }[] = [];
    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const x = item.transform[4] as number;
      const y = item.transform[5] as number;
      // Same row within a couple of points: baselines of one line wobble.
      let line = lines.find((l) => Math.abs(l.y - y) <= 2);
      if (!line) lines.push((line = { y, words: [] }));
      line.words.push({ x, s: item.str.trim() });
    }
    lines.sort((a, b) => b.y - a.y); // PDF y grows upwards: top of the page first
    for (const l of lines) rows.push({ page, y: l.y, words: l.words.sort((a, b) => a.x - b.x) });
  }
  return rows;
}

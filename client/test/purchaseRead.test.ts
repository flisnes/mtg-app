import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseOrderFile, NOT_AN_ORDER, type ReadRequest, type ReadResponse } from '../src/import/purchase/readFile.js';
import { NO_START, readInWorker, TOO_SLOW, type ReaderWorker } from '../src/import/purchase/readOrder.js';
import { MAX_XLS_BYTES, readXls, XLS_TOO_BIG } from '../src/import/purchase/xls.js';
import { buildXls, type XlsCell } from './xlsFixture.js';

// An order file is whatever the user picked, so reading one has two jobs
// beyond getting the cells out: a damaged file is answered in one sentence
// and at once, and a reader that does get stuck is ended from outside.
//
// Before v0.202.8 a 55 KB workbook whose cells all claimed column 65535 took
// eleven seconds and 1.6 GB on the main thread, and a looped sector chain was
// read as if it were the sheet.

const DAMAGED = "Couldn't read this .xls file";
const SECTOR = 512;
const HEAD = ['Item Name', 'Set Code', 'Price in EUR Cents', 'Quantity', 'Condition', 'Language', 'Foil/Reverse', 'Collector Number'];
const order = (rows: XlsCell[][] = [['Insight', 'TMP', 281, 1, 'Near Mint', 'en', false, '068']]) =>
  buildXls('CardTrader order #20260819mf4dnh', [HEAD, ...rows]);
const setU32 = (file: Uint8Array, at: number, n: number) => new DataView(file.buffer).setUint32(at, n >>> 0, true);
/** Where sector `n` starts: the header is the first 512 bytes. */
const sectorAt = (n: number) => (n + 1) * SECTOR;

describe('a damaged .xls', () => {
  it('reads the fixture it is about to damage', () => {
    expect(readXls(order()).rows[1]).toEqual(['Insight', 'TMP', 281, 1, 'Near Mint', 'en', false, '068']);
  });

  it('is refused by size before anything looks inside', () => {
    expect(() => readXls(new Uint8Array(MAX_XLS_BYTES + 1))).toThrow(XLS_TOO_BIG);
    // Up to the limit it is read, and found to be nothing.
    expect(() => readXls(new Uint8Array(MAX_XLS_BYTES))).toThrow(DAMAGED);
  });

  it('cut short, at every length, says so', () => {
    const file = order();
    for (const cut of [0, 100, 511, 512, 513, 1024, 2000, file.length - SECTOR, file.length - 1]) {
      expect(() => readXls(file.subarray(0, cut)), `first ${cut} bytes`).toThrow(DAMAGED);
    }
  });

  it('with a sector size the format does not have is not read by it', () => {
    for (const shift of [0, 3, 10, 16, 31, 0xffff]) {
      const file = order();
      new DataView(file.buffer).setUint16(0x1e, shift, true);
      expect(() => readXls(file), `sector shift ${shift}`).toThrow(DAMAGED);
    }
    const mini = order();
    new DataView(mini.buffer).setUint16(0x20, 9, true);
    expect(() => readXls(mini)).toThrow(DAMAGED);
  });

  it("whose stream's sector chain loops is a damaged file, not a longer sheet", () => {
    // The fixture's stream starts at sector 2: point sector 3 back at it.
    const file = order();
    setU32(file, sectorAt(0) + 3 * 4, 2);
    expect(() => readXls(file)).toThrow(DAMAGED);
    // And a chain that never ends because it points at itself.
    const self = order();
    setU32(self, sectorAt(0) + 2 * 4, 2);
    expect(() => readXls(self)).toThrow(DAMAGED);
  });

  it('whose directory chain loops is a damaged file', () => {
    // The directory is sector 1 and its FAT entry is the second word of the FAT.
    const file = order();
    setU32(file, sectorAt(0) + 1 * 4, 1);
    expect(() => readXls(file)).toThrow(DAMAGED);
  });

  it('whose list of FAT sectors loops is a damaged file', () => {
    // The list continues in a sector of zeros (stream padding) whose last word
    // points back at itself: every entry names sector 0, which exists, forever.
    const zeros = order();
    setU32(zeros, 0x44, 9);
    setU32(zeros, sectorAt(9) + SECTOR - 4, 9);
    expect(() => readXls(zeros)).toThrow(DAMAGED);
    // The same through the directory sector, whose words are not sectors at all.
    const dir = order();
    setU32(dir, 0x44, 1);
    setU32(dir, sectorAt(1) + SECTOR - 4, 1);
    expect(() => readXls(dir)).toThrow(DAMAGED);
    // And one that starts past the end of the file.
    const past = order();
    setU32(past, 0x44, 5000);
    expect(() => readXls(past)).toThrow(DAMAGED);
  });

  it('with a cell past the last column the format has is damaged', () => {
    // Three thousand NUMBER records, each rewritten to say column 65535: laid
    // out as rows that is 196 million cells from 55 KB.
    const file = buildXls('x', Array.from({ length: 3000 }, () => [1.5]));
    let patched = 0;
    for (let i = 0; i + 8 < file.length; i++) {
      // NUMBER: type 0x0203, length 14, then row, column.
      if (file[i] === 0x03 && file[i + 1] === 0x02 && file[i + 2] === 14 && file[i + 3] === 0) {
        file[i + 6] = 0xff;
        file[i + 7] = 0xff;
        patched++;
        i += 17;
      }
    }
    expect(patched).toBe(3000);
    expect(() => readXls(file)).toThrow(DAMAGED);
  });

  it('that is small on disk and huge laid out is too big, said before the rows are built', () => {
    // One cell per row, all in the last column the format allows.
    const wide = buildXls('x', Array.from({ length: 3000 }, () => [...Array<null>(255).fill(null), 1.5]));
    expect(() => readXls(wide)).toThrow(XLS_TOO_BIG);
    // The same number of cells in the first column is an ordinary sheet.
    expect(readXls(buildXls('x', Array.from({ length: 3000 }, () => [1.5]))).rows).toHaveLength(3000);
    // And so is a sparse one: a lone cell far down is its row and nothing above it.
    const sparse = readXls(buildXls('x', [...Array.from({ length: 2000 }, () => []), [null, null, 'last']]));
    expect(sparse.rows).toHaveLength(2001);
    expect(sparse.rows[2000]).toEqual([null, null, 'last']);
    expect(sparse.rows[0]).toEqual([]);
  });

  it('with a directory name longer than its field is read no further than the field', () => {
    // The Workbook entry is the second in the directory; its name length says 60000.
    const file = order();
    new DataView(file.buffer).setUint16(sectorAt(1) + 128 + 0x40, 60000, true);
    // The name no longer matches, so there is no workbook to find. What
    // matters is that it says so instead of reading 60000 bytes of name.
    expect(() => readXls(file)).toThrow(/No workbook|Couldn't read/);
  });
});

describe('a picked file to an order', () => {
  it('reads a CardTrader workbook and a Cardmarket CSV', () => {
    const file = order();
    const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
    const xls = parseOrderFile({ kind: 'xls', name: 'order.xls', bytes });
    expect(xls).toMatchObject({ source: 'cardtrader', fileKind: 'xls', orderId: '20260819mf4dnh' });
    expect(xls.lines).toHaveLength(1);

    const text = ['idProduct;groupCount;price;idLanguage;condition;isFoil;isSigned;isAltered;isPlayset', '11862;1;12.96;1;3;;;;'].join('\n');
    const csv = parseOrderFile({ kind: 'csv', name: 'ArticlesFromShipment1128566936.csv', text });
    expect(csv).toMatchObject({ source: 'cardmarket', fileKind: 'csv', orderId: '1128566936' });
  });

  it('says what a file is not, in the words the panel shows', () => {
    const notOrder = buildXls('Budget', [['Month', 'Spent'], ['May', 12]]);
    const bytes = notOrder.buffer.slice(0) as ArrayBuffer;
    expect(() => parseOrderFile({ kind: 'xls', name: 'budget.xls', bytes })).toThrow("This spreadsheet isn't a CardTrader order export");
    expect(() => parseOrderFile({ kind: 'xls', name: 'x.xls', bytes: new ArrayBuffer(4096) })).toThrow(DAMAGED);
    expect(() => parseOrderFile({ kind: 'csv', name: 'notes.txt', text: 'hello' })).toThrow(NOT_AN_ORDER);
  });
});

/** A worker the test answers for, or leaves silent. */
function fakeWorker() {
  const w = {
    onmessage: null as ReaderWorker['onmessage'],
    onerror: null as ReaderWorker['onerror'],
    posted: [] as { msg: ReadRequest; transfer: Transferable[] }[],
    terminated: 0,
    postMessage(msg: ReadRequest, transfer: Transferable[]) {
      w.posted.push({ msg, transfer });
    },
    terminate() {
      w.terminated++;
    },
    say(data: ReadResponse) {
      w.onmessage?.({ data } as MessageEvent<ReadResponse>);
    },
  };
  return w;
}

const CSV: ReadRequest = { kind: 'csv', name: 'a.csv', text: 'x' };
const BUDGET = { startMs: 30_000, readMs: 10_000 };
const DONE: ReadResponse = { type: 'done', order: { source: 'cardmarket', fileKind: 'csv', orderId: '1', date: null, lines: [] } };

describe('reading in a worker, on a budget', () => {
  afterEach(() => vi.useRealTimers());

  it('hands the answer back and ends the worker', async () => {
    const w = fakeWorker();
    const p = readInWorker(CSV, () => w, BUDGET);
    expect(w.posted).toEqual([{ msg: CSV, transfer: [] }]);
    w.say({ type: 'started' });
    w.say(DONE);
    await expect(p).resolves.toMatchObject({ orderId: '1' });
    expect(w.terminated).toBe(1);
  });

  it('moves a workbook over to the worker and does not copy it', () => {
    const w = fakeWorker();
    const bytes = new ArrayBuffer(16);
    void readInWorker({ kind: 'xls', name: 'a.xls', bytes }, () => w, BUDGET).catch(() => {});
    expect(w.posted[0]!.transfer).toEqual([bytes]);
    w.say(DONE);
  });

  it("passes the reader's own sentence on", async () => {
    const w = fakeWorker();
    const p = readInWorker(CSV, () => w, BUDGET);
    w.say({ type: 'started' });
    w.say({ type: 'error', message: "Couldn't read this .xls file" });
    await expect(p).rejects.toThrow("Couldn't read this .xls file");
    expect(w.terminated).toBe(1);
  });

  it('ends a reader that started and never answered, when the budget runs out', async () => {
    vi.useFakeTimers();
    const w = fakeWorker();
    const p = readInWorker(CSV, () => w, BUDGET);
    const settled = vi.fn();
    p.then(settled, settled);
    w.say({ type: 'started' });
    await vi.advanceTimersByTimeAsync(BUDGET.readMs - 1);
    expect(settled).not.toHaveBeenCalled();
    expect(w.terminated).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    await expect(p).rejects.toThrow(TOO_SLOW);
    expect(w.terminated).toBe(1);
  });

  it('gives a worker that never starts longer, and a different sentence', async () => {
    vi.useFakeTimers();
    const w = fakeWorker();
    const p = readInWorker(CSV, () => w, BUDGET);
    const settled = vi.fn();
    p.then(settled, settled);
    // Past the read budget and still waiting: the script may be on its way.
    await vi.advanceTimersByTimeAsync(BUDGET.readMs + 1);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(BUDGET.startMs);
    await expect(p).rejects.toThrow(NO_START);
    expect(w.terminated).toBe(1);
  });

  it('starts the read clock when the worker says it has the file, not before', async () => {
    vi.useFakeTimers();
    const w = fakeWorker();
    const p = readInWorker(CSV, () => w, BUDGET);
    const settled = vi.fn();
    p.then(settled, settled);
    // A slow start uses most of the start budget, then the parse gets all of its own.
    await vi.advanceTimersByTimeAsync(BUDGET.startMs - 1);
    w.say({ type: 'started' });
    await vi.advanceTimersByTimeAsync(BUDGET.readMs - 1);
    expect(settled).not.toHaveBeenCalled();
    w.say(DONE);
    await expect(p).resolves.toMatchObject({ orderId: '1' });
  });

  it('settles once: an answer after the budget is not a second answer', async () => {
    vi.useFakeTimers();
    const w = fakeWorker();
    const p = readInWorker(CSV, () => w, BUDGET);
    w.say({ type: 'started' });
    const failed = expect(p).rejects.toThrow(TOO_SLOW);
    await vi.advanceTimersByTimeAsync(BUDGET.readMs);
    await failed;
    w.say(DONE);
    w.onerror?.({ message: 'late' } as ErrorEvent);
    expect(w.terminated).toBe(1);
  });

  it('a worker that crashes is an error and not a wait', async () => {
    const w = fakeWorker();
    const p = readInWorker(CSV, () => w, BUDGET);
    w.onerror?.({ message: 'boom' } as ErrorEvent);
    await expect(p).rejects.toThrow('boom');
    expect(w.terminated).toBe(1);
    // A script that failed to load has no message of its own.
    const w2 = fakeWorker();
    const p2 = readInWorker(CSV, () => w2, BUDGET);
    w2.onerror?.({ message: '' } as ErrorEvent);
    await expect(p2).rejects.toThrow(NO_START);
  });
});

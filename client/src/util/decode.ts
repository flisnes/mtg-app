// Reading JSON off the wire. A fetch hands back `unknown`; these turn it into
// a typed value, or throw Malformed naming the field that was wrong. A
// surprising reply then fails at the fetch, where the caller already handles
// failure, and not three components later in a render.

export class Malformed extends Error {
  constructor(
    /** Where in the reply, e.g. "changes[3].rowId". */
    readonly path: string,
    expected: string,
  ) {
    super(`${path}: expected ${expected}`);
    this.name = 'Malformed';
  }
}

/** Turns a parsed reply into a T, or throws Malformed. */
export type Decoder<T> = (raw: unknown) => T;

/** A field the sender may leave out. Null counts as left out. */
export const absent = (v: unknown): v is null | undefined => v === undefined || v === null;

export function rec(v: unknown, path: string): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Malformed(path, 'an object');
  return v as Record<string, unknown>;
}

export function str(v: unknown, path: string): string {
  if (typeof v !== 'string') throw new Malformed(path, 'a string');
  return v;
}

/** A finite number: NaN and Infinity cannot come out of JSON, but a string can. */
export function num(v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Malformed(path, 'a number');
  return v;
}

export function bool(v: unknown, path: string): boolean {
  if (typeof v !== 'boolean') throw new Malformed(path, 'true or false');
  return v;
}

/** A list whose items are checked elsewhere (a sanitizer that drops bad ones). */
export function arr(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) throw new Malformed(path, 'a list');
  return v;
}

/** A list where one bad item fails the whole reply. */
export function list<T>(v: unknown, path: string, item: (v: unknown, path: string) => T): T[] {
  return arr(v, path).map((x, i) => item(x, `${path}[${i}]`));
}

/** `null` stays null; anything else must decode. */
export function orNull<T>(v: unknown, path: string, item: (v: unknown, path: string) => T): T | null {
  return v === null ? null : item(v, path);
}

import { describe, expect, it } from 'vitest';
import { runChores } from '../src/util/chores.js';
import { requestPersistentStorage, type AskedStore } from '../src/util/persistStorage.js';

describe('runChores', () => {
  it('runs every chore even when one throws and another rejects', async () => {
    const ran: string[] = [];
    const failed: string[] = [];
    runChores(
      [
        ['first', () => void ran.push('first')],
        [
          'throws',
          () => {
            throw new Error('counterspell');
          },
        ],
        ['rejects', () => Promise.reject(new Error('fizzled'))],
        ['last', async () => void ran.push('last')],
      ],
      (name, err) => failed.push(`${name}: ${(err as Error).message}`),
    );
    // Let the rejected promise reach its handler.
    await new Promise((r) => setTimeout(r, 0));
    expect(ran).toEqual(['first', 'last']);
    expect(failed).toEqual(['throws: counterspell', 'rejects: fizzled']);
  });
});

describe('requestPersistentStorage', () => {
  const WEEK = 7 * 24 * 60 * 60 * 1000;
  const memory = (initial: string | null = null): AskedStore & { value: string | null } => {
    const store = {
      value: initial,
      read: () => store.value,
      write: (v: string) => void (store.value = v),
    };
    return store;
  };
  const storage = (persisted: boolean, answer: boolean) => {
    const s = {
      asks: 0,
      persisted: async () => persisted,
      persist: async () => {
        s.asks++;
        return answer;
      },
    };
    return s;
  };

  it('does nothing where the browser has no persist()', async () => {
    expect(await requestPersistentStorage(undefined, memory())).toBe(false);
    expect(await requestPersistentStorage({}, memory())).toBe(false);
  });

  it('does not ask when storage is already persistent', async () => {
    const s = storage(true, true);
    expect(await requestPersistentStorage(s, memory())).toBe(true);
    expect(s.asks).toBe(0);
  });

  it('asks once, remembers when, and leaves a refusal alone for a week', async () => {
    const s = storage(false, false);
    const asked = memory();
    const t0 = 1_800_000_000_000;
    expect(await requestPersistentStorage(s, asked, t0)).toBe(false);
    expect(asked.value).toBe(String(t0));
    expect(await requestPersistentStorage(s, asked, t0 + WEEK - 1)).toBe(false);
    expect(s.asks).toBe(1);
    expect(await requestPersistentStorage(s, asked, t0 + WEEK)).toBe(false);
    expect(s.asks).toBe(2);
  });

  it('asks straight away when the remembered time is not a number', async () => {
    const s = storage(false, true);
    expect(await requestPersistentStorage(s, memory('yesterday'))).toBe(true);
    expect(s.asks).toBe(1);
  });
});

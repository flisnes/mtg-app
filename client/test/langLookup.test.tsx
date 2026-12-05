import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { langName } from '@mtg/shared';
import { LangFlag, langMark } from '../src/components/LangFlag.js';

// A copy's language is a free string: it arrives from other users' published
// lists, from imports and from sync, capped in length but not checked against
// a set. Both lookups here used to index a plain object with it, so a stored
// "__proto__" came back as Object.prototype and React threw while rendering,
// which replaced the whole app with the error screen.

const HOSTILE = ['__proto__', 'constructor', 'toString', 'hasOwnProperty'];

describe('language lookups with a stored key that is not a language', () => {
  it('langName falls back to the raw code', () => {
    for (const lang of HOSTILE) expect(langName(lang)).toBe(lang);
    expect(langName('xx')).toBe('xx');
    expect(langName('de')).toBe('German');
  });

  it('LangFlag renders the code instead of throwing', () => {
    for (const lang of HOSTILE) {
      const html = renderToStaticMarkup(<LangFlag lang={lang} />);
      expect(html).toBe(`<span class="lang-code">${lang}</span>`);
    }
  });

  it('LangFlag still draws a flag for a known language', () => {
    expect(renderToStaticMarkup(<LangFlag lang="de" />)).toContain('<svg');
  });

  it('langMark gives a renderable node and a plain-text title', () => {
    const mark = langMark('__proto__');
    expect(mark).toBeDefined();
    expect(typeof mark!.title).toBe('string');
    expect(mark!.title).toContain('__proto__');
    expect(() => renderToStaticMarkup(<>{mark!.node}</>)).not.toThrow();
  });
});

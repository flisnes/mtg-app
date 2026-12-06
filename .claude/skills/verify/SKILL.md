---
name: verify
description: Build, launch, and drive the MTG PWA end-to-end to verify a change against the real app (card-DB sync, search, collection flows).
---

# Verifying changes in this repo

The user-facing surface is the PWA (`client/`). Drive it in a real browser. `npm test` covers pure logic only (`client/test`, `sim/test`); it says nothing about what a user sees.

## Launch

1. **Card-DB fixture** (needed for anything touching cardDb/sync/prices — the app gates on it):
   ```powershell
   $env:MAX_CARDS='5000'; $env:OUT_DIR="$env:TEMP\claude\pipeline-out"; npm run pipeline
   ```
   Streams Scryfall's real bulk file but stops after N cards (~30 s). NOTE: `default_cards` is sorted by scryfallId, so a capped run only covers ids starting with `0` — printings chunk skew in the output is an artifact of the cap, not a bug.
2. **Serve the fixture** with CORS + `Cache-Control: no-store` on some port (a 15-line `http.createServer` is fine; log request paths — the request log is how you verify which artifacts the client downloads).
3. **Dev server**:
   ```powershell
   $env:VITE_CARD_DB_URL='http://127.0.0.1:8787/'; npm run dev --workspace client -- --host 127.0.0.1 --port 5173 --strictPort
   ```
4. **Browser**: Playwright (not a repo dep — install in scratchpad) with `channel: 'chrome'`, headless is fine.

## Verify in grid view first

**Grid is how the app is actually used.** It's the default (`localStorage.cardViewMode`) and it's the view the maintainer browses cards in, so it's the one a change has to look right in. Check grid first and treat list as the secondary pass, not the other way round.

This matters beyond "which selector do I query". The two views render cards completely differently, and a fix that works in one can be invisible in the other — grid tiles are full-bleed card art with their own black border, so anything subtle (a 2px outline, a low-contrast tint) that reads fine on a flat dark list row vanishes on a tile. v0.140.2 shipped exactly that bug: the keyboard cursor's highlight was correct in list view and effectively invisible in grid.

- Tiles are `.card-tile` (the image button inside is `.card-tile-img`); list rows are `.result-row`.
- Don't judge a visual change from the DOM. A class being applied is not the same as a user seeing it — screenshot the element and look. `deviceScaleFactor: 2` plus a `clip` around the element's bounding box gives a crop you can actually judge.
- Shoot the states that stack, not just the happy one. On the deck page most tiles are **dimmed** (`.card-tile-dim`, `opacity: 0.5`, for "you don't own enough"), and a tile can be dimmed *and* under the cursor *and* selected at once. Seed some owned and some unowned cards so both show up in the same shot.

## Verify at phone height

**Use a phone-sized viewport (393x873 is a good default), not a tall desktop one.** A 1400px-tall window hides an entire class of layout bug in this app, and has shipped one at least twice.

`.sheet` is `display: flex; flex-direction: column; max-height: 90dvh; overflow-y: auto`. Children default to `flex-shrink: 1`, so the moment a sheet's content exceeds 90dvh **every child is squashed to make it fit** — and anything with a fixed pixel height collapses to its content. On a tall viewport the sheet fits, nothing shrinks, and the screenshots look perfect.

- v0.150.0 shipped the deck-stats mana curve and draw-odds chart both flattened to their axis labels on a phone. Fixed in v0.150.1 with `.deck-stats-sheet > * { flex-shrink: 0 }`; `.sheet-tabs` carries the same guard for the same reason, having been crushed to ~2px before that.
- Any change that **adds content to an existing sheet** can break something further up that sheet which you never touched. Screenshot the whole sheet, not just your new section.
- Measure, don't squint: `page.evaluate` the `getBoundingClientRect().height` of the fixed-height element and compare it to the CSS. A 140px chart reporting 33px is unambiguous in a way a screenshot of a short bar is not. Comparing `sheet.scrollHeight` against its client height tells you whether the sheet is overflowing at all.
- A sheet that overflows is normal and fine — it is supposed to scroll. The bug is children shrinking instead.

## Driving gotchas

- **Two gates before the real UI, and both must be clicked through in order** (this bites every time). On a fresh IndexedDB:
  1. **"Download"** — the card-DB download prompt (`boot/BootScreen.tsx`, the `confirm` state of the boot sequence in `boot/boot.ts`). One-time ~1 MB fetch.
  2. **"Get started"** — the onboarding/welcome screen. Only appears after the download completes.

  Only then does the app proper render. Any Playwright script that jumps straight to app selectors will hang on these — click both first. Prefer in-app hash navigation (`window.location.hash = '#/…'`) over `page.goto` for subsequent steps so you don't re-trigger onboarding.
- Ready = `.search-input` visible. The card-DB gate can take a while on first import; use a generous timeout.
- Search result rows are `.result-row`, price is `.result-price`. Those are list-view selectors — switching to list with `addInitScript(() => localStorage.setItem('cardViewMode','list'))` is fine when an assertion needs row text, but do the grid pass too.
- Card DB state lives in IndexedDB database `mtg` (stores: `oracleCards`, `printings`, `priceShards`, `settings`). Read counts/settings via `page.evaluate` with raw `indexedDB.open('mtg')`.
- The app fetches `manifest.json` once per load and once per return to the tab (v0.198.2: every caller goes through `cardDb/manifest.ts`, which shares one fetch for 60 s). A second fetch inside a minute means a caller bypassed it. To exercise the return-to-tab path headless, override `document.visibilityState` with `Object.defineProperty` and dispatch `visibilitychange`, more than 60 s after the last fetch.
- Cheaper than variant fixtures for update paths: tamper the installed state instead. Set the `settings` row `pricesSha256` to `'stale'` for a prices-only run, or one `cardDbChunks.value.oracle['00'].sha256` for a card-data run; with `prefs` `cardDbPolicy`/`pricesPolicy` set to `'always'` in localStorage the next check downloads it without a prompt.
- To prove nothing reads the whole card DB, wrap `IDBObjectStore.prototype.getAll` / `openCursor` (and `IDBIndex`'s) in an `addInitScript` that counts calls per store name. `oracleCards.getAll` should stay at 0 on boot until a search or a `set:` term runs.
- Simulate "prices-only day" / "data changed" by generating variant fixture dirs (different `MAX_CARDS`, or hand-patch the prices file + manifest v2 block, gzip + sha256 must match) and switching the static server's root between page reloads — IndexedDB persists across reloads in one browser context, so update paths are exercised realistically.

## Clean up after yourself

Always terminate the dev/static/relay servers and any Playwright processes you started once verification is done (and definitely after pushing) — don't leave them holding ports (5173 Vite, 8787 fixture static, the trade relay).

Shell job control (`kill %1`) does NOT stop these background tool processes. Kill the actual PID tree and confirm the ports are clear:

```bash
netstat -ano | grep -E ':5173|:8787'
taskkill //PID <pid> //T //F
```

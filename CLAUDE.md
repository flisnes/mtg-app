# CLAUDE.md

MTG (Magic: The Gathering) collection & trading PWA. Local-first: all user data lives in IndexedDB on the device; an optional account syncs it. In-person trading runs over a WebSocket relay with a QR or 6-character join code.

## Layout (npm workspaces — use npm, not pnpm)

- `client/` — the PWA. **HashRouter** (GitHub Pages has no SPA rewrite, so routes live under `#/…`).
- `server/` — the relay. Trade sessions, accounts/sync API (`/api/*`), price archive. Persists to SQLite via `node:sqlite`.
- `shared/` — protocol types shared by client and server (`@mtg/shared`).
- `pipeline/` — builds the slimmed Scryfall card DB served to the client.

## Commands

```bash
npm run build:client      # run this before committing client changes
npm run pipeline          # build the card DB (env: MAX_CARDS caps it for fixtures)
```

Other scripts (`dev:client`, `dev:server`, `typecheck`) are in the root `package.json`.

## Verifying a change

`npm test` runs the vitest suites for pure logic (`client/test`: sync engine, transfer sanitizers, legality, stacking; `sim/test`: the simulator). Run it when you touch that code, and add a case when you fix a bug there. Everything user-facing is verified in a real browser: use the `/verify` skill; it covers the fixture build, the boot gates that trip every naive Playwright script, and the selectors.

**Verify in grid view first.** Grid is the default and the way the app is actually used day to day; list is the secondary pass. Cards render very differently in the two, so a change that reads fine on a flat list row can be invisible on a full-bleed card tile. And screenshot the result — a class being in the DOM is not proof anyone can see it.

**Clean up after yourself:** kill any dev/static/relay servers and Playwright processes you start (5173 Vite, 8787 fixture static, the trade relay) before you finish. `kill %1` does NOT stop them — taskkill the PID tree and confirm the ports are clear.

## Deploy

- **Client → GitHub Pages, automatic on every push to `main`.** As this is still early in development, we keep pushing to main for now as deployment is our main way of testing the application.
- **Server → Oracle Cloud VM, automatic on push to `main` only when `server/` or `shared/` change.** A Pages deploy does NOT touch the server — separate workflow.
- Details (env vars, secrets, health check, manual scp fallback): the `/deploy` skill.

## Conventions

- Do not use em-dashes, florid language or other AI-generated text typicalities. Be concise instead! MtG references and humor, however, is welcome!
- Icons: add to the `IconName` union + `PATHS` in `client/src/components/icons.tsx` (24×24 Feather-style, `currentColor`). Avoid new inline emoji for affordances.
- Adding or bumping a **runtime** dependency of `client/` means rerunning `node client/scripts/gen-licenses.mjs`, which regenerates `client/src/licenses.ts` behind About -> Open source licenses. MIT/BSD/Apache-2.0 all require the notices ship with the app, so a new dep without this is a compliance gap, not a cosmetic one.
- Each user-facing release bumps `client/package.json` `version` and tags it in the commit subject, e.g. `... (v0.24.0)`.
- Each version bump also adds an entry to `CHANGELOG.md` (repo root), newest-first, in the existing user/tester-facing voice (what changed for the user, not the implementation).
- Each version bump also adds an entry to the top of `CHANGELOG_RECENT` in `client/src/changelog.ts` — this feeds the in-app "What's changed" popup shown after an update. Keep it short (a sentence or two, shorter than the `CHANGELOG.md` entry), tag it `added`/`changed`/`fixed`/`removed`, and follow the same language rules (no em-dashes, concise). Skip it only for changes with nothing user-visible to say (pure refactors, internal fixes). When `CHANGELOG_RECENT` grows past about fifteen entries, move the oldest ones to the top of `client/src/changelogArchive.ts` so they stay out of the bundle everyone downloads.
- `npm run release-check` compares the four pieces above (version, `CHANGELOG.md`, `CHANGELOG_RECENT`, `licenses.ts`) and the Pages workflow runs it before the build, so a bump with one missing fails the deploy. Run it before pushing. A release with nothing user-visible keeps its `CHANGELOG.md` entry and puts `<!-- no-popup -->` on a line under the heading; that is the only way past the `CHANGELOG_RECENT` check.
- Commit and push only when asked, and when asked, do it on `main`. **Do not create a feature branch.** The user is usually connected to this session remotely, and pushing to `main` is how the work gets deployed and tested (see the Deploy section and the `/commit-push` skill). A branch parks finished work somewhere the deploy cannot see it.

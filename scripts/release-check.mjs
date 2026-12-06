// Release check. A release is four hand edits, and until this script nothing
// compared them:
//
//   1. `version` in client/package.json
//   2. a `## <version>` entry at the top of CHANGELOG.md
//   3. an entry at the top of CHANGELOG_RECENT in client/src/changelog.ts,
//      which feeds the in-app "What's changed" popup
//   4. client/src/licenses.ts, regenerated after a runtime dependency changes
//      (the notices have to ship with the app, so a stale file is a compliance
//      gap, not a cosmetic one)
//
// The Pages workflow runs this before it builds, so a version bump with a
// piece missing stops the deploy. Run it yourself before pushing:
//
//   npm run release-check
//
// A release with nothing a user would notice still gets its CHANGELOG.md
// entry, and says so with `<!-- no-popup -->` on a line under its heading.
// That is the one way to skip the popup entry.
//
//   --root <dir>   read the release files from a copy of the tree at <dir>
//                  instead of this checkout. For trying the check against a
//                  doctored copy without breaking the real one. The licence
//                  text is still generated from this checkout's node_modules.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Past this many entries, the tail of CHANGELOG_RECENT belongs in the archive (CLAUDE.md, Conventions). */
const MAX_RECENT = 15;
const NO_POPUP = /<!--\s*no-popup\s*-->/;

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..');

/** The file with Windows line endings folded away, so a CRLF checkout compares equal to an LF one. */
const read = (root, ...path) => readFileSync(join(root, ...path), 'utf8').replace(/\r\n/g, '\n');

/** CHANGELOG.md as its version sections, in file order. */
function changelogSections(md) {
  const heads = [...md.matchAll(/^## +(\S+).*$/gm)];
  return heads.map((h, i) => ({
    version: h[1],
    body: md.slice(h.index + h[0].length, heads[i + 1]?.index ?? md.length),
  }));
}

/** The `version:` of each entry of an exported changelog array, in file order; null when the array is not found. */
function entryVersions(ts, name) {
  const start = ts.indexOf(`export const ${name}`);
  const end = start < 0 ? -1 : ts.indexOf('\n];', start);
  if (end < 0) return null;
  return [...ts.slice(start, end).matchAll(/^\s*version:\s*['"]([^'"]+)['"]/gm)].map((m) => m[1]);
}

/** Negative when version a is older than b. */
function compareVersions(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** Where two texts first part ways, for a message a person can act on. */
function firstDifference(a, b) {
  const la = a.split('\n');
  const lb = b.split('\n');
  const i = la.findIndex((line, n) => line !== lb[n]);
  const n = i < 0 ? la.length : i;
  const show = (line) => (line === undefined ? '(end of file)' : JSON.stringify(line.length > 100 ? `${line.slice(0, 100)}…` : line));
  return `line ${n + 1}: on disk ${show(la[n])}, generated ${show(lb[n])}`;
}

/**
 * Everything wrong with the release as it stands, one sentence each; empty
 * when it is fit to ship. Pure: the files come in as text.
 */
function releaseProblems({ version, changelogMd, changelogTs, archiveTs, licensesOnDisk, licenses }) {
  const problems = [];

  // 2. CHANGELOG.md, newest first, opens with this version.
  const sections = changelogSections(changelogMd);
  const section = sections.find((s) => s.version === version);
  if (!section) {
    problems.push(`CHANGELOG.md has no "## ${version}" entry. Add one at the top: what changed for the user.`);
  } else if (sections[0] !== section) {
    problems.push(
      `CHANGELOG.md opens with ${sections[0].version}, but client/package.json says ${version}. The file is newest first: bump the version or move the entry.`,
    );
  }

  // 3. The popup's list opens with this version, unless the release says it has nothing to show.
  const recent = entryVersions(changelogTs, 'CHANGELOG_RECENT');
  const archive = entryVersions(archiveTs, 'CHANGELOG_ARCHIVE');
  if (!recent?.length || !archive) {
    problems.push(
      'Could not read CHANGELOG_RECENT (client/src/changelog.ts) or CHANGELOG_ARCHIVE (client/src/changelogArchive.ts). If their shape changed, teach scripts/release-check.mjs the new one.',
    );
  } else {
    const silent = !!section && NO_POPUP.test(section.body);
    if (silent && recent[0] === version) {
      problems.push(`${version} is marked <!-- no-popup --> in CHANGELOG.md but has an entry in CHANGELOG_RECENT. Drop one of the two.`);
    } else if (!silent && recent[0] !== version) {
      problems.push(
        `CHANGELOG_RECENT (client/src/changelog.ts) opens with ${recent[0]}, not ${version}. Add the entry at the top, or put <!-- no-popup --> under the ${version} heading in CHANGELOG.md if nothing in this release shows to a user.`,
      );
    }
    if (recent.length > MAX_RECENT) {
      problems.push(
        `CHANGELOG_RECENT has ${recent.length} entries, over the limit of ${MAX_RECENT}. Move the oldest to the top of client/src/changelogArchive.ts, down to ten or so, so the next few releases need no move.`,
      );
    }
    const all = [...recent, ...archive];
    const outOfOrder = all.find((v, i) => i > 0 && compareVersions(all[i - 1], v) <= 0);
    if (outOfOrder) {
      problems.push(
        `The in-app changelog is not newest first at ${outOfOrder}: CHANGELOG_RECENT followed by CHANGELOG_ARCHIVE must only go down, with no version twice.`,
      );
    }
  }

  // 4. The shipped notices are what the installed dependencies call for.
  if (licenses.error) {
    problems.push(`Could not generate the licence notices: ${licenses.error}`);
  } else {
    if (licenses.text !== licensesOnDisk) {
      problems.push(
        `client/src/licenses.ts is stale (${firstDifference(licensesOnDisk, licenses.text)}). A runtime dependency was added or bumped: run "node client/scripts/gen-licenses.mjs" and commit the result.`,
      );
    }
    if (licenses.missing.length) {
      problems.push(`No licence text on disk for ${licenses.missing.join(', ')}. Add client/licenses/<spdx>.txt and regenerate.`);
    }
  }

  return problems;
}

async function main() {
  const at = process.argv.indexOf('--root');
  const root = at < 0 ? repo : resolve(process.argv[at + 1] ?? '');

  // Always this checkout's generator and node_modules: a doctored copy has neither.
  let licenses;
  try {
    const { buildLicenses } = await import(pathToFileURL(join(repo, 'client', 'scripts', 'licenses.mjs')).href);
    const built = buildLicenses();
    licenses = { text: built.text.replace(/\r\n/g, '\n'), missing: built.missing };
  } catch (err) {
    licenses = { error: err instanceof Error ? err.message : String(err) };
  }

  const version = JSON.parse(read(root, 'client', 'package.json')).version;
  const problems = releaseProblems({
    version,
    changelogMd: read(root, 'CHANGELOG.md'),
    changelogTs: read(root, 'client', 'src', 'changelog.ts'),
    archiveTs: read(root, 'client', 'src', 'changelogArchive.ts'),
    licensesOnDisk: read(root, 'client', 'src', 'licenses.ts'),
    licenses,
  });

  if (!problems.length) {
    console.log(`release-check: ${version} is consistent (CHANGELOG.md, in-app changelog, licence notices).`);
    return;
  }
  console.error(`release-check: ${version} is not fit to ship.`);
  for (const p of problems) {
    console.error(`  - ${p}`);
    // An annotation on the workflow run, so the reason shows without opening the log.
    if (process.env.GITHUB_ACTIONS) console.log(`::error title=Release check::${p}`);
  }
  process.exitCode = 1;
}

await main();

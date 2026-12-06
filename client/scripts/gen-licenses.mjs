// Writes src/licenses.ts, the third-party notices behind About -> Open source
// licenses. What goes in it and why is in licenses.mjs.
//
// Run `node scripts/gen-licenses.mjs` after adding or bumping a runtime
// dependency. The release check fails the deploy when this file is stale.
import { writeFileSync } from 'node:fs';
import { buildLicenses, LICENSES_FILE } from './licenses.mjs';

const { text, entries, texts, missing } = buildLicenses();
writeFileSync(LICENSES_FILE, text);
console.log(`gen-licenses: ${entries} entries, ${texts} licence texts -> src/licenses.ts`);
if (missing.length) console.warn(`gen-licenses: WARNING no text on disk for ${missing.join(', ')} (add client/licenses/<spdx>.txt)`);

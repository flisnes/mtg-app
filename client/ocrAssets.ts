import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

// Tesseract's worker script, its WASM core and the English trained data,
// shipped with the app (src/scan/ocr.ts reads them).
//
// They used to be copied to the scan server by hand and loaded from there. A
// worker script runs with the app's origin: it can read the collection, the
// account token and the caches. Code like that has to come from the same place
// as the rest of the app, not from a second host. Shipping it here also means
// the copy can never drift from the tesseract.js version in package.json, and
// OCR works on the dev server with nothing extra to serve.
//
// The files are taken from node_modules as they are and emitted under
// ocr/<hash>/, where <hash> covers their bytes. A new tesseract.js therefore
// gets a new path, which is what lets the service worker cache them for good
// (vite.config.ts, 'ocr-engine'). They are far too big to precache: about
// 4 MB of core and 11 MB of trained data, wanted only by someone who scans.

const here = dirname(fileURLToPath(import.meta.url));

/** A package's directory, found the way Node resolution would from `from`. */
function packageDir(name: string, from: string): string {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) return candidate;
    if (dirname(dir) === dir) throw new Error(`ocr-assets: cannot find ${name} (run npm install)`);
  }
}

interface OcrFile {
  /** File name under the ocr/<hash>/ directory. */
  name: string;
  /** Where it sits on disk. */
  path: string;
}

function ocrFiles(): OcrFile[] {
  const tesseract = packageDir('tesseract.js', here);
  const core = packageDir('tesseract.js-core', tesseract);
  const data = packageDir('@tesseract.js-data/eng', here);
  // ocr.ts asks for the LSTM engine only, and the worker then picks one core
  // by what the device's WebAssembly supports. Ship every LSTM-only build, by
  // pattern, so a variant added by a later tesseract.js comes along by itself.
  const cores = readdirSync(core)
    .filter((f) => /^tesseract-core(-[a-z]+)*-lstm\.wasm\.js$/.test(f))
    .sort();
  if (cores.length === 0) throw new Error('ocr-assets: no LSTM core found in tesseract.js-core');
  const files = [
    { name: 'worker.min.js', path: join(tesseract, 'dist', 'worker.min.js') },
    ...cores.map((f) => ({ name: f, path: join(core, f) })),
    // The 4.0.0 data, byte for byte what the scan server served and what the
    // reads were tuned against. The smaller 4.0.0_best_int is a different file.
    { name: 'eng.traineddata.gz', path: join(data, '4.0.0', 'eng.traineddata.gz') },
  ];
  for (const f of files) {
    if (!existsSync(f.path)) throw new Error(`ocr-assets: ${f.path} is missing`);
  }
  return files;
}

export function ocrAssets(): Plugin {
  const files = ocrFiles();
  const hash = createHash('sha256');
  for (const f of files) hash.update(f.name).update(readFileSync(f.path));
  const dir = `ocr/${hash.digest('hex').slice(0, 12)}/`;
  let base = '/';

  return {
    name: 'ocr-assets',
    // The client reads the directory from this constant (src/vite-env.d.ts).
    config: () => ({ define: { __OCR_ASSETS__: JSON.stringify(dir) } }),
    configResolved(config) {
      base = config.base;
    },
    // Dev: answer the same URLs straight from node_modules.
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0] ?? '';
        const prefix = base + dir;
        const file = path.startsWith(prefix) ? files.find((f) => f.name === path.slice(prefix.length)) : undefined;
        if (!file) return next();
        // No Content-Encoding on the .gz: tesseract.js unpacks it itself.
        res.setHeader('Content-Type', file.name.endsWith('.js') ? 'text/javascript' : 'application/gzip');
        res.setHeader('Content-Length', statSync(file.path).size);
        createReadStream(file.path).pipe(res);
      });
    },
    // Build: copy them into the output, untouched.
    generateBundle() {
      for (const f of files) {
        this.emitFile({ type: 'asset', fileName: dir + f.name, source: readFileSync(f.path) });
      }
    },
  };
}

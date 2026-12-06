/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

// Injected by Vite `define` from package.json version (beta plan §3.1).
declare const __APP_VERSION__: string;

// Injected by the ocr-assets plugin (client/ocrAssets.ts): the directory this
// build keeps Tesseract's worker, core and trained data in, relative to the
// app's base, with a trailing slash. Not defined outside a Vite build.
declare const __OCR_ASSETS__: string;

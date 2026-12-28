// Shared set-up for the browser checks: where the built page is, which Chrome to drive, and a scratch folder
// (test/work) for the screenshots and downloads they produce. Use CHROME=/path/to/chrome to pick another browser.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
export const SRC = new URL('../index.html', import.meta.url).href;
export const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const work = fileURLToPath(new URL('./work/', import.meta.url));
fs.mkdirSync(work + 'out', { recursive: true }); fs.mkdirSync(work + 'dl', { recursive: true });
process.chdir(work);

// Bundles src/ into one self-contained index.html: code, map data, surface textures and the pictures of the globe are all inside the file.
// (The only thing fetched at run time is the pair of web fonts; the page falls back to system fonts without them.)
//   node build.mjs          production build
//   node build.mjs --dev    unminified, easier to debug
import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPage } from './src/shell.js';

const root = path.dirname(fileURLToPath(import.meta.url)), dev = process.argv.includes('--dev');
const rd = f => fs.readFileSync(path.join(root, f), 'utf8');
const out = await esbuild.build({ entryPoints: [path.join(root, 'src/main.js')], bundle: true, minify: !dev, format: 'iife', target: 'es2020', write: false, legalComments: 'none', logLevel: 'warning' });
const app = out.outputFiles[0].text;
if (/<\/script/i.test(app) || app.includes('<!--')) throw new Error('bundle contains a sequence that would break the inline script');
const json = f => JSON.stringify(JSON.parse(rd(f))).replace(/</g, '\\u003c');
// the Earth of the opening: one picture for each view listed in globe.json
const earth = JSON.stringify(JSON.parse(rd('src/data/globe/globe.json')).map(v => fs.readFileSync(path.join(root, 'src/data/globe', v.name + '.webp')).toString('base64')));
// surface materials: [colour, direction + roughness] per layer, in the order of tex.json
const b64 = f => fs.readFileSync(path.join(root, 'src/data/tex', f)).toString('base64');
const surfaces = JSON.stringify(JSON.parse(rd('src/data/tex/tex.json')).layers.map(l => [b64(l.name + '_c.webp'), b64(l.name + '_n.webp')]));
const state = JSON.parse(rd('src/state.json'));
const html = buildPage({ title: state.brand, css: rd('src/style.css'), state: json('src/state.json'), map: json('src/data/map.json'), surfaces, earth, app });
fs.writeFileSync(path.join(root, 'index.html'), html);
const kb = n => (n / 1024).toFixed(0) + ' KB';
console.log('index.html', kb(html.length), '| app', kb(app.length), '| map', kb(rd('src/data/map.json').length), '| surfaces', kb(surfaces.length), '| globe', kb(earth.length));

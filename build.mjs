import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
await rm('dist', { recursive: true, force: true });
await mkdir('dist');
await cp('extension', 'dist', { recursive: true });
const options = { bundle: true, platform: 'browser', target: 'chrome120', format: 'iife', minify: true, legalComments: 'external', define: { 'process.env.NODE_ENV': '"production"' }, loader: { '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl', '.svg': 'dataurl', '.png': 'dataurl' } };
await build({ ...options, entryPoints: ['src/content.mjs'], outfile: 'dist/content.js' });
await build({ ...options, entryPoints: ['src/mermaid.mjs'], outfile: 'dist/mermaid.js' });
console.log('Built dist/ — load unpacked in chrome://extensions');

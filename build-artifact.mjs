// Assemble a self-contained Artifact page (body content only — no doctype/
// html/head/body, since the Artifact host wraps it). Inlines the built JS+CSS
// bundle plus the photo index with images embedded as data URIs.
import { promises as fs } from 'node:fs';
import path from 'node:path';

const built = await fs.readFile('dist-single/index.html', 'utf8');

const styleMatch = built.match(/<style[^>]*>([\s\S]*?)<\/style>/);
const scriptMatch = built.match(/<script type="module"[^>]*>([\s\S]*?)<\/script>/);
if (!styleMatch || !scriptMatch) throw new Error('Could not extract style/script from build');
const css = styleMatch[1];
const js = scriptMatch[1];

// Load the index and embed each image as a data URI.
const index = JSON.parse(await fs.readFile('public/photos.json', 'utf8'));
const mime = (p) => (p.endsWith('.webp') ? 'image/webp'
  : p.endsWith('.png') ? 'image/png' : 'image/jpeg');

async function toDataUri(webPath) {
  const rel = webPath.replace(/^\//, '');
  const buf = await fs.readFile(path.join('public', rel));
  return `data:${mime(rel)};base64,${buf.toString('base64')}`;
}

for (const photo of index.photos) {
  if (photo.src?.startsWith('/')) photo.src = await toDataUri(photo.src);
  if (photo.thumb?.startsWith('/')) photo.thumb = await toDataUri(photo.thumb);
}

const dataScript =
  `<script>window.__PHOTO_INDEX__ = ${JSON.stringify(index)};</script>`;

// Order: data first (classic script, runs immediately), then styles, root, and
// the deferred module bundle.
const page = [
  dataScript,
  `<style>${css}</style>`,
  `<div id="root"></div>`,
  `<script type="module">${js}</script>`,
].join('\n');

const out = path.join(process.env.SCRATCH || '.', 'photo-index-app.html');
await fs.writeFile(out, page);
console.log('wrote', out, `(${(page.length / 1024).toFixed(0)} KB)`);

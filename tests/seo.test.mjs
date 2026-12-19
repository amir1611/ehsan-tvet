import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';

const read = name => readFile(new URL('../public/' + name, import.meta.url), 'utf8');
const base = 'https://ehsantvet.edu.my';
const catalogue = JSON.parse(await read('content.json'));
const pages = ['/', '/banding-program', ...catalogue.courses.map(course => '/program/' + course.id)];

test('public sitemap and canonical links agree with the published catalogue', async () => {
  const sitemap = await read('sitemap.xml');
  const locations = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
  assert.deepEqual(locations.sort(), pages.map(path => base + path).sort());
  const titles = new Set();
  for (const path of pages) {
    const html = await read(path === '/' ? 'index.html' : path.slice(1) + '.html');
    const canonical = [...html.matchAll(/<link rel="canonical" href="([^"]+)"/g)];
    assert.deepEqual(canonical.map(match => match[1]), [base + path], path);
    assert.equal((html.match(/<h1\b/g) || []).length, 1, path);
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
    assert.ok(title && !titles.has(title), path);
    titles.add(title);
    for (const course of catalogue.courses) {
      if (path !== '/program/' + course.id) assert.ok(html.includes('href="/program/' + course.id + '"'), path);
    }
    assert.doesNotMatch(html, /href="\/program\/[^"]*\.html"/);
  }
});

test('visible questions and answers match the structured FAQ', async () => {
  const home = await read('index.html');
  const graph = JSON.parse(home.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
  const faq = graph.find(item => item['@type'] === 'FAQPage').mainEntity;
  const escapeText = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
  assert.equal(faq.length, catalogue.site.faq.items.length);
  for (const [index, question] of faq.entries()) {
    assert.ok(home.includes(`<summary data-t="site.faq.items.${index}.q">${escapeText(question.name)}</summary>`));
    assert.ok(home.includes(`<p data-t="site.faq.items.${index}.a">${escapeText(question.acceptedAnswer.text)}</p>`));
  }
});

const files = ['index.html', 'banding-program.html', '404.html', ...catalogue.courses.map(course => `program/${course.id}.html`)];
const manifest = await read('assets/opt/manifest.json').then(JSON.parse, () => ({}));
const attr = (tag, name) => tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1];

test('pages use the self-hosted fonts and load the Instagram feed script only on demand', async () => {
  for (const file of files) assert.doesNotMatch(await read(file), /fonts\.(googleapis|gstatic)\.com/, file);
  const home = await read('index.html');
  assert.doesNotMatch(home.slice(0, home.indexOf('</head>')), /elfsight/i);
  assert.ok(home.includes('data-elfsight-app-lazy'));
  const css = await read('style.css');
  const fonts = new Set([...css.matchAll(/url\((\/assets\/fonts\/[^)]+\.woff2)\)/g), ...home.matchAll(/<link rel="preload" href="(\/assets\/fonts\/[^"]+)"/g)].map(match => match[1]));
  assert.ok(fonts.size >= 4);
  for (const font of fonts) await readFile(new URL('../public' + font, import.meta.url));
  for (const family of ['DM Sans', 'Manrope']) assert.match(css, new RegExp(`@font-face\\{font-family:'${family}'[^}]*font-display:swap`));
});

test('every image with optimized variants has srcset and sizes, and the homepage carries the manifest', async () => {
  for (const file of files) {
    for (const [tag] of (await read(file)).matchAll(/<img\b[^>]*>/g)) {
      const src = attr(tag, 'src');
      if (!src?.startsWith('/assets/')) continue;
      const variants = manifest[decodeURIComponent(src.slice(8))];
      assert.equal(attr(tag, 'srcset'), variants?.srcset, `${file}: ${src}`);
      if (variants) assert.ok(attr(tag, 'sizes'), `${file}: ${src} needs sizes`);
    }
  }
  const home = await read('index.html');
  assert.deepEqual(JSON.parse(home.match(/<script type="application\/json" id="image-variants">([\s\S]*?)<\/script>/)[1]), manifest);
  const cardSizes = (await read('app.js')).match(/cardSizes='([^']+)'/)[1];
  for (const [tag] of home.match(/<!-- courses:start -->[\s\S]*?<!-- courses:end -->/)[0].matchAll(/<img\b[^>]*>/g)) {
    if (attr(tag, 'srcset')) assert.equal(attr(tag, 'sizes'), cardSizes, 'app.js renders course cards with the same sizes');
  }
});

test('social previews use the light JPEG', async () => {
  await readFile(new URL('../public/assets/link-preview-tvet.jpg', import.meta.url));
  for (const file of files.filter(file => file !== '404.html')) {
    const html = await read(file);
    assert.deepEqual([...html.matchAll(/<meta property="og:image" content="([^"]+)"/g)].map(match => match[1]), [base + '/assets/link-preview-tvet.jpg'], file);
    assert.ok(html.includes('<meta property="og:image:width" content="1200">') && html.includes('<meta property="og:image:height" content="1200">'), file);
    assert.doesNotMatch(html, /link-preview-tvet\.png/, file);
  }
});

test('own CSS and JS URLs carry the hash of the current file', async () => {
  const hash = async path => createHash('sha256').update(await read(path)).digest('hex').slice(0, 8);
  for (const file of [...files, 'app.js']) {
    const text = await read(file);
    for (const [, path, version] of text.matchAll(/(?:href|src)="(\/[\w/.-]+\.(?:css|js))(?:\?v=([0-9a-f]{8}))?"/g)) assert.equal(version, await hash(path.slice(1)), `${file}: ${path}`);
    for (const [, name, version] of text.matchAll(/\bfrom\s*'\.\/([\w.-]+\.js)(?:\?v=([0-9a-f]{8}))?'/g)) assert.equal(version, await hash(name), `${file}: ${name}`);
  }
});

test('npm run build has nothing left to change', async () => {
  const {stdout} = await promisify(execFile)(process.execPath, [fileURLToPath(new URL('../scripts/generate-seo.mjs', import.meta.url)), '--check']);
  assert.match(stdout, /up to date/);
});

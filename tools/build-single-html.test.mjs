import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSingleHtml, readSources, readVersion, checkVersionTag } from './build-single-html.mjs';

const source = readSources();
const sha = 'a'.repeat(40);
const build = (overrides = {}) => buildSingleHtml({ ...source, ...overrides }, sha);

test('deterministic standalone output preserves CSS, script contents and execution order', () => {
  const html = build();
  assert.equal(html, build());
  assert.ok(html.includes('<style>\n' + source.css + '\n</style>'));
  const embedded = [...html.matchAll(/<script>\n([\s\S]*?)\n<\/script>/g)].map(match => match[1]);
  assert.deepEqual(embedded, source.scripts);
  assert.doesNotMatch(html, /<script[^>]+\bsrc\s*=|<link[^>]+rel="stylesheet"|href="LICENSE\.txt"/i);
  assert.ok(html.includes(source.license.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')));
  assert.ok(html.includes('name="pcskillup-source-commit" content="' + sha + '"'));
  assert.ok(html.includes('インターネット接続は不要です'));
  assert.ok(html.includes('教材情報・ライセンス'));
  assert.equal(readVersion(html), readVersion(source.html));
});

test('rejects missing, duplicate, reordered or newly added asset tags', () => {
  const tag = '<script src="app.js"></script>';
  assert.throws(() => build({ html: source.html.replace(tag, '') }), /exactly one/);
  assert.throws(() => build({ html: source.html.replace(tag, tag + tag) }), /exactly one/);
  assert.throws(() => build({ html: source.html.replace(tag, '').replace('<script src="patterns.js"></script>', tag + '<script src="patterns.js"></script>') }), /order changed/);
  assert.throws(() => build({ html: source.html.replace('</body>', '<img src="extra.png"></body>') }), /asset dependency/);
  assert.throws(() => build({ css: source.css + '\n@import "extra.css";' }), /asset dependency/);
});

test('rejects unsafe raw-text closing tags and an unidentifiable source revision', () => {
  assert.throws(() => build({ scripts: [...source.scripts.slice(0, 2), 'const marker = "</script>";'] }), /closing tag/);
  assert.throws(() => build({ css: '/* </style> */' }), /closing tag/);
  assert.throws(() => buildSingleHtml(source, 'main'), /SHA/);
});

test('requires exactly one displayed version and rejects a different release tag', () => {
  const version = readVersion(source.html);
  assert.equal(checkVersionTag(source.html, version), version);
  assert.throws(() => checkVersionTag(source.html, version + '-other'), /does not match/);
  assert.throws(() => build({ html: source.html.replace('id="appVersion"', 'id="other"') }), /version in the app footer/);
  assert.throws(() => build({ html: source.html.replace(version, 'unknown') }), /version in the app footer/);
});

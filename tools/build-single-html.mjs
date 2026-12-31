import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (name) => readFileSync(resolve(root, name), 'utf8');
const scriptNames = ['patterns.js', 'bmp.js', 'app.js'];

function replaceOnce(text, before, after) {
  const index = text.indexOf(before);
  if (index < 0 || text.indexOf(before, index + before.length) >= 0) {
    throw new Error('Expected exactly one occurrence: ' + before);
  }
  return text.slice(0, index) + after + text.slice(index + before.length);
}

function escapeHtml(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

// The displayed version in docs/index.html is the single version source.
export function readVersion(html) {
  const matches = [...html.matchAll(/<span id="appVersion">(v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))<\/span>/g)];
  if (matches.length !== 1 || (html.match(/id="appVersion"/g) ?? []).length !== 1) {
    throw new Error('Expected one stable vMAJOR.MINOR.PATCH version in the app footer');
  }
  return matches[0][1];
}

export function checkVersionTag(html, tag) {
  const version = readVersion(html);
  if (tag !== version) throw new Error('Release tag ' + tag + ' does not match the displayed version ' + version);
  return version;
}

export function readSources() {
  const license = read('LICENSE');
  if (license !== read('docs/LICENSE.txt')) {
    throw new Error('LICENSE and docs/LICENSE.txt differ');
  }
  return {
    html: read('docs/index.html'),
    css: read('docs/styles.css'),
    scripts: scriptNames.map((name) => read('docs/' + name)),
    license,
  };
}

// The current application uses classic scripts with shared globals.
// Keep script boundaries, position and order; do not transpile or minify.
export function buildSingleHtml({ html, css, scripts, license }, commit) {
  readVersion(html);
  if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error('Expected full source commit SHA');
  if (scripts.length !== scriptNames.length) throw new Error('Unexpected script count');
  if (/<\/style/i.test(css) || scripts.some((script) => /<\/script/i.test(script))) {
    throw new Error('Inline HTML closing tag in source; review the bundler before proceeding');
  }
  const tags = ['<link rel="stylesheet" href="styles.css">',
    ...scriptNames.map((name) => '<script src="' + name + '"></script>')];
  let remaining = html;
  for (const tag of tags) remaining = replaceOnce(remaining, tag, '');
  // Fail closed when a new markup dependency is introduced. Explicitly
  // reviewed local/embedded resources can be supported in a future change.
  if (/<(?:script|link|base|img|iframe|audio|video|source|object|embed)\b/i.test(remaining)
      || /\b(?:src|srcset|poster)\s*=/i.test(remaining)
      || /@import\b|url\s*\(/i.test(css)) {
    throw new Error('Unexpected asset dependency; review the bundler before proceeding');
  }
  // Validate the expected script order independently of replacement order.
  const positions = tags.map((tag) => html.indexOf(tag));
  if (positions.some((position, index) => index > 0 && position <= positions[index - 1])) {
    throw new Error('Source asset order changed');
  }

  let output = replaceOnce(html, tags[0], '<style>\n' + css + '\n</style>');
  scriptNames.forEach((name, index) => {
    output = replaceOnce(output, tags[index + 1], '<script>\n' + scripts[index] + '\n</script>');
  });
  output = replaceOnce(output, '<meta charset="UTF-8">',
    '<meta charset="UTF-8">\n  <meta name="pcskillup-source-commit" content="' + commit + '">');
  output = replaceOnce(output,
    '教材のファイルはGitHub Pagesから配信されます。通常のWebアクセスに伴うアクセスログは配信元で発生する場合があります。',
    'このHTMLファイルを端末で開く場合、インターネット接続は不要です。Webサイトから配信される場合は、通常のWebアクセスに伴うアクセスログが配信元で発生する場合があります。');
  output = replaceOnce(output,
    '<p>ライセンス：<a href="LICENSE.txt">MIT License</a> © 2026 Yuichiroh-Kobayashi</p>',
    '<p>ライセンス：MIT License © 2026 Yuichiroh-Kobayashi</p>\n' +
    '        <details>\n          <summary>MIT License 全文</summary>\n' +
    '          <pre style="white-space: pre-wrap; overflow-wrap: anywhere;">' + escapeHtml(license) + '</pre>\n' +
    '        </details>\n        <p>配布元コミット：<code style="overflow-wrap: anywhere;">' + commit + '</code></p>');
  return output;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  const source = readSources();
  const version = readVersion(source.html);
  if (process.env.GITHUB_REF_TYPE === 'tag') checkVersionTag(source.html, process.env.GITHUB_REF_NAME);
  const output = buildSingleHtml(source, commit);
  const target = resolve(root, 'dist/PCSkillUp.html');
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, output, 'utf8');
  console.log('Generated ' + target + ' (' + Buffer.byteLength(output) + ' bytes), version ' + version + ', source ' + commit);
}

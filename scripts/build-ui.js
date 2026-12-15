#!/usr/bin/env node

/**
 * Bundles MCP App UIs into self-contained single-file HTML documents
 * compliant with strict MCP App CSP (zero external script/style requests).
 */

const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const UI_DIR = path.join(ROOT, 'ui');
const DIST_UI_DIR = path.join(ROOT, 'dist', 'ui');

async function buildSingleHtml({ entryFile, outFile, title }) {
  const css = fs.readFileSync(path.join(UI_DIR, 'styles.css'), 'utf8');

  const result = await esbuild.build({
    entryPoints: [path.join(UI_DIR, entryFile)],
    bundle: true,
    minify: true,
    format: 'esm',
    target: ['es2022'],
    write: false
  });

  const jsCode = result.outputFiles[0].text;
  const safeJs = jsCode.replace(/<\/script>/gi, '<\\/script>');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <style>${css}</style>
</head>
<body>
  <div id="root"></div>
  <script type="module">${safeJs}</script>
</body>
</html>
`;

  fs.mkdirSync(DIST_UI_DIR, { recursive: true });
  const outPath = path.join(DIST_UI_DIR, outFile);
  fs.writeFileSync(outPath, html, 'utf8');
  const sizeKb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
  console.log(`Built ${path.relative(ROOT, outPath)} (${sizeKb} KB)`);
}

async function main() {
  await buildSingleHtml({
    entryFile: 'dashboard.js',
    outFile: 'dashboard.html',
    title: 'OpenCode Workhorse Studio'
  });

  await buildSingleHtml({
    entryFile: 'task-card.js',
    outFile: 'task-card.html',
    title: 'OpenCode Subagent Result'
  });
}

main().catch((err) => {
  console.error('UI build failed:', err);
  process.exit(1);
});

import { build } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const tempOut = path.resolve(root, 'dist/standalone-tmp');
const outHtml = path.resolve(root, 'pitch-black-run.html');

fs.rmSync(tempOut, { recursive: true, force: true });

// Force Vite to inline ?url assets (such as foley.wav) as base64 data URIs.
function inlineUrlAssets() {
  return {
    name: 'inline-url-assets',
    enforce: 'pre',
    load(id) {
      if (!id.endsWith('?url')) return null;
      const filePath = id.slice(0, -4);
      if (!fs.existsSync(filePath)) return null;
      const ext = path.extname(filePath).toLowerCase();
      const mime =
        ext === '.wav'
          ? 'audio/wav'
          : ext === '.png'
            ? 'image/png'
            : ext === '.woff2'
              ? 'font/woff2'
              : 'application/octet-stream';
      const b64 = fs.readFileSync(filePath).toString('base64');
      return `export default "data:${mime};base64,${b64}";`;
    },
  };
}

await build({
  root,
  logLevel: 'warn',
  configFile: false,
  plugins: [inlineUrlAssets(), react()],
  resolve: {
    alias: {
      '@devvit/web/client': path.resolve(here, 'devvit-shim.ts'),
    },
  },
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
    __PBR_ZH__: true,
  },
  build: {
    outDir: tempOut,
    emptyOutDir: true,
    sourcemap: false,
    cssCodeSplit: false,
    assetsInlineLimit: 1024 * 1024,
    rollupOptions: {
      input: path.resolve(here, 'main.tsx'),
      output: {
        format: 'iife',
        name: 'PitchBlackRun',
        inlineDynamicImports: true,
        entryFileNames: 'bundle.js',
        assetFileNames: '[name][extname]',
      },
    },
  },
});

const builtFiles = fs.readdirSync(tempOut);
const cssFile = builtFiles.find((f) => f.endsWith('.css'));
const jsFile = builtFiles.find((f) => f === 'bundle.js');
if (!cssFile || !jsFile) {
  throw new Error(`Missing built CSS/JS artifacts in ${tempOut}: ${builtFiles}`);
}

const css = fs.readFileSync(path.join(tempOut, cssFile), 'utf8');
const js = fs
  .readFileSync(path.join(tempOut, jsFile), 'utf8')
  .replace(/<\/script/gi, '<\\/script');
const faviconB64 = fs
  .readFileSync(path.resolve(root, 'src/client/assets/runner.png'))
  .toString('base64');

const html = `<!doctype html>
<!--
  Pitch Black Run - Standalone Edition
  Third-party attributions:
  - DawnLike v1.81 by DragonDePlatino & DawnBringer (CC BY 4.0, modified): https://creativecommons.org/licenses/by/4.0/
  - Gatehouse Pixel / Press Start 2P by The Press Start 2P Project Authors (SIL OFL 1.1)
  - DungeonTileset II v1.7 (0x72 / GrafxKid), Kenney RPG Audio, Creepy Ambient Loop (epb9000): CC0 1.0
  - NES.css (B.C.Rikko), Animate.css (Daniel Eden), Pixelarticons (Gerrit Halfmann): MIT; Jfxr (Thomas ten Cate): BSD-3-Clause
-->
<html lang="zh-CN" class="h-full">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>暗黑迷宫逃生 · Pitch Black Run</title>
    <link rel="icon" href="data:image/png;base64,${faviconB64}" />
    <style>${css}</style>
  </head>
  <body class="h-full">
    <div id="root" class="h-full"></div>
    <script>${js}</script>
  </body>
</html>
`;

fs.writeFileSync(outHtml, html, 'utf8');
fs.rmSync(tempOut, { recursive: true, force: true });
console.log(
  `Built ${path.basename(outHtml)}: ${(Buffer.byteLength(html) / 1024).toFixed(2)} KB`
);

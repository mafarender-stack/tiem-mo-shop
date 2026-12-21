import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const ASSETS_DIR = path.join(DIST_DIR, 'assets');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

fs.rmSync(DIST_DIR, { recursive: true, force: true });
fs.mkdirSync(ASSETS_DIR, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(ROOT_DIR, 'src', 'main.tsx')],
  bundle: true,
  minify: true,
  sourcemap: false,
  legalComments: 'none',
  drop: ['debugger'],
  format: 'esm',
  target: ['es2020'],
  jsx: 'automatic',
  outfile: path.join(ASSETS_DIR, 'app.js'),
  define: {
    'process.env.NODE_ENV': '"production"',
  },
});

if (fs.existsSync(PUBLIC_DIR)) {
  fs.cpSync(PUBLIC_DIR, DIST_DIR, { recursive: true });
}

const buildVersion = Date.now();
const rawHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf-8');
const builtHtml = rawHtml.replace(
  '<script type="module" src="/src/main.tsx"></script>',
  `<link rel="stylesheet" href="/assets/app.css?v=${buildVersion}" />\n    <script type="module" src="/assets/app.js?v=${buildVersion}"></script>`,
);
fs.writeFileSync(path.join(DIST_DIR, 'index.html'), builtHtml, 'utf-8');

const requiredFiles = [
  path.join(DIST_DIR, 'index.html'),
  path.join(ASSETS_DIR, 'app.js'),
  path.join(ASSETS_DIR, 'app.css'),
];
for (const file of requiredFiles) {
  if (!fs.existsSync(file)) {
    throw new Error(`Missing build output: ${file}`);
  }
}

const imageCount = fs.existsSync(path.join(DIST_DIR, 'images'))
  ? fs.readdirSync(path.join(DIST_DIR, 'images')).length
  : 0;

console.log(`Built dist/ cleanly (${imageCount} images copied).`);

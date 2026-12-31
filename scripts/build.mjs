import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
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

// Pre-compress JS & CSS at maximum Brotli (11) / Gzip (9) for zero-CPU, minimum-bandwidth serving
for (const assetName of ['app.js', 'app.css']) {
  const fullPath = path.join(ASSETS_DIR, assetName);
  const raw = fs.readFileSync(fullPath);
  const br = zlib.brotliCompressSync(raw, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
  });
  const gz = zlib.gzipSync(raw, { level: 9 });
  fs.writeFileSync(`${fullPath}.br`, br);
  fs.writeFileSync(`${fullPath}.gz`, gz);
  const rawKB = (raw.length / 1024).toFixed(1);
  const brKB = (br.length / 1024).toFixed(1);
  const gzKB = (gz.length / 1024).toFixed(1);
  console.log(`  Compressed ${assetName}: ${rawKB} KB -> br ${brKB} KB | gz ${gzKB} KB`);
}

const imageCount = fs.existsSync(path.join(DIST_DIR, 'images'))
  ? fs.readdirSync(path.join(DIST_DIR, 'images')).length
  : 0;

console.log(`Built dist/ cleanly (${imageCount} images copied).`);

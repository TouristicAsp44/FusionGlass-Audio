#!/usr/bin/env node
/**
 * Deterministic release packager for FusionGlass Audio.
 * Creates release/fusionglass-audio-v<version>.zip with a single canonical root
 * directory (`fusionglass-audio/`), LF-normalized text files, strict exclusions,
 * and release/SHA256SUMS.txt.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const RELEASE_DIR = path.join(REPO_ROOT, 'release');
const CANONICAL_ROOT = 'fusionglass-audio';

const FORBIDDEN_PATTERNS = [
  'node_modules',
  '.git',
  '.github',
  '.env',
  '.DS_Store',
  'Thumbs.db',
  '__pycache__',
];

const TEXT_EXTENSIONS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.cjs',
  '.css',
  '.map',
  '.json',
  '.svg',
  '.txt',
  '.md',
]);

const ROOT_DOCS = ['LICENSE', 'README.md', 'CHANGELOG.md'];

const parseTagArg = () => {
  const idx = process.argv.indexOf('--tag');
  if (idx !== -1 && process.argv[idx + 1]) {
    return process.argv[idx + 1].trim();
  }
  return null;
};

const walkFiles = (dir, base = dir) => {
  const results = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name, 'en')
  );
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relPosix = path.relative(base, fullPath).split(path.sep).join('/');
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath, base));
    } else if (entry.isFile()) {
      results.push({ fullPath, relPosix });
    }
  }
  return results;
};

const assertNotForbidden = (relPosix) => {
  const parts = relPosix.split('/');
  for (const pat of FORBIDDEN_PATTERNS) {
    if (parts.some((p) => p === pat || (pat === '.env' && p.startsWith('.env')))) {
      throw new Error(`Archivo prohibido detectado en el paquete: ${relPosix}`);
    }
  }
};

const readNormalized = (fullPath, relPosix) => {
  const ext = path.extname(relPosix).toLowerCase();
  const isText = TEXT_EXTENSIONS.has(ext) || path.basename(relPosix) === 'LICENSE';
  const raw = fs.readFileSync(fullPath);
  if (!isText) return raw;
  const text = raw.toString('utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  return Buffer.from(text, 'utf8');
};

const main = async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const version = String(pkg.version || '').trim();
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error(`Versión inválida en package.json: "${version}"`);
  }

  const tagArg = parseTagArg();
  if (tagArg && tagArg.replace(/^v/, '') !== version) {
    throw new Error(`El tag "${tagArg}" no coincide con package.json ("${version}").`);
  }

  const indexPath = path.join(DIST_DIR, 'index.html');
  if (!fs.existsSync(indexPath)) {
    throw new Error('No se encontró dist/index.html. Ejecuta "npm run build" primero.');
  }

  const indexHtml = fs.readFileSync(indexPath, 'utf8');
  if (!indexHtml.includes('./assets/')) {
    throw new Error('dist/index.html no usa rutas relativas "./assets/" (revisa base: "./" en vite.config.ts).');
  }

  const distFiles = walkFiles(DIST_DIR);
  if (distFiles.length === 0) {
    throw new Error('La carpeta dist/ está vacía.');
  }

  const zip = new JSZip();
  const fixedDate = new Date('2026-01-01T00:00:00.000Z');
  const packedEntries = [];

  for (const docName of ROOT_DOCS) {
    const docPath = path.join(REPO_ROOT, docName);
    if (!fs.existsSync(docPath)) {
      throw new Error(`Falta archivo documental obligatorio: ${docName}`);
    }
    const zipPath = `${CANONICAL_ROOT}/${docName}`;
    zip.file(zipPath, readNormalized(docPath, docName), { date: fixedDate });
    packedEntries.push(zipPath);
  }

  for (const file of distFiles) {
    assertNotForbidden(file.relPosix);
    const zipPath = `${CANONICAL_ROOT}/${file.relPosix}`;
    zip.file(zipPath, readNormalized(file.fullPath, file.relPosix), { date: fixedDate });
    packedEntries.push(zipPath);
  }

  const zipBuffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });

  fs.mkdirSync(RELEASE_DIR, { recursive: true });
  const zipName = `fusionglass-audio-v${version}.zip`;
  const zipOutPath = path.join(RELEASE_DIR, zipName);
  fs.writeFileSync(zipOutPath, zipBuffer);

  const sha256 = crypto.createHash('sha256').update(zipBuffer).digest('hex');
  const sumsPath = path.join(RELEASE_DIR, 'SHA256SUMS.txt');
  fs.writeFileSync(sumsPath, `${sha256}  ${zipName}\n`, 'utf8');

  console.log(`PACKAGE_OK: ${zipName}`);
  console.log(`FILES: ${packedEntries.length}`);
  console.log(`SIZE_BYTES: ${zipBuffer.length}`);
  console.log(`SHA256: ${sha256}`);
  console.log(`OUTPUT: ${path.relative(REPO_ROOT, zipOutPath)}`);
  console.log(`SUMS: ${path.relative(REPO_ROOT, sumsPath)}`);
};

main().catch((err) => {
  console.error(`PACKAGE_ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});

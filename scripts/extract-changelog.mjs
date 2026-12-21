#!/usr/bin/env node
/**
 * Extracts a single version section from CHANGELOG.md to stdout.
 * Usage: node scripts/extract-changelog.mjs [version|tag]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const main = () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const rawInput = (process.argv[2] || String(pkg.version || '')).trim();
  const version = rawInput.replace(/^v/, '');

  if (!version) {
    throw new Error('No se especificó ninguna versión.');
  }

  const changelogPath = path.join(REPO_ROOT, 'CHANGELOG.md');
  const content = fs.readFileSync(changelogPath, 'utf8').replace(/\r\n/g, '\n');
  const lines = content.split('\n');

  const headingRe = new RegExp(`^##\\s+\\[${escapeRegex(version)}\\](?:\\s|$)`);
  const startIdx = lines.findIndex((line) => headingRe.test(line));
  if (startIdx === -1) {
    throw new Error(`No se encontró la sección [${version}] en CHANGELOG.md.`);
  }

  const bodyLines = [];
  for (let i = startIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^##\s+\[/.test(line)) break;
    if (/^\[[^\]]+\]:\s+https?:\/\//.test(line)) break;
    bodyLines.push(line);
  }

  const body = bodyLines.join('\n').trim();
  if (!body) {
    throw new Error(`La sección [${version}] en CHANGELOG.md está vacía.`);
  }

  process.stdout.write(`${body}\n`);
};

try {
  main();
} catch (err) {
  console.error(`CHANGELOG_ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}

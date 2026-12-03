#!/usr/bin/env node
// One-time setup: install Playwright next to the scripts and fetch a Chromium build. Safe to re-run.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const run = (cmd) => execSync(cmd, { cwd: root, stdio: 'inherit' });
try {
  if (!fs.existsSync(path.join(root, 'node_modules/playwright'))) run('npm install --no-audit --no-fund --omit=dev');
  const { chromium } = await import(path.join(root, 'node_modules/playwright/index.mjs'));
  const exe = chromium.executablePath();
  if (!fs.existsSync(exe) && !fs.existsSync(process.env.PLAYWRIGHT_BROWSERS_PATH || '/opt/pw-browsers')) run('npx playwright install chromium');
  console.log('ready');
} catch (e) {
  console.error('Setup failed:', e.message, '\nNeeds Node 18+ and permission to download Chromium (about 150 MB).');
  process.exit(1);
}

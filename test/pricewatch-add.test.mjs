// Regression test: a failed `add` must leave nothing behind (no watchlist entry, no empty snapshot folder).
//   node test/pricewatch-add.test.mjs   (needs Playwright + Chromium: run the pricewatch plugin's setup.mjs once)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const server = http.createServer((req, res) => {
  if (req.url === '/robots.txt') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('User-agent: *\nAllow: /\n'); return; }
  res.writeHead(403, { 'content-type': 'text/html' }); res.end('<!doctype html><title>Access denied</title><body>Access denied</body>'); // a bot wall
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-add-test-'));
const out = await new Promise((resolve) => { const c = spawn('node', [path.resolve(import.meta.dirname, '../plugins/pricewatch/scripts/pw.mjs'), 'add', `http://127.0.0.1:${server.address().port}/pricing`, '--dir', dir]); let o = ''; c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', () => {}); const k = setTimeout(() => c.kill(), 120000); c.on('close', () => { clearTimeout(k); resolve(o); }); }); // async: a sync spawn would freeze the fake server
server.close();

let failures = 0;
const t = (name, ok, detail = '') => { console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : detail); if (!ok) failures++; };
const r = JSON.parse(out.trim().split('\n').pop());
t('a bot-walled page is reported as blocked', /blocked or empty/.test(r.error ?? ''), out);
t('the failed page is not kept on the watchlist', JSON.parse(fs.readFileSync(path.join(dir, 'watchlist.json'), 'utf8')).pages.length === 0);
const snaps = path.join(dir, 'snapshots');
const left = fs.existsSync(snaps) ? fs.readdirSync(snaps) : [];
t('no empty snapshot folder is left behind', left.length === 0, JSON.stringify(left));
fs.rmSync(dir, { recursive: true, force: true });
console.log(failures ? `${failures} failing` : 'all passed');
process.exit(failures ? 1 : 0);

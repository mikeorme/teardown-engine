// Regression test for app-first sites: the home page is the product (tiny text, 3 nav links, sign-up in a panel)
// and the marketing site lives under /hub. The survey must find /hub on its own, survey it, and record the app surface.
//   node test/survey.test.mjs   (needs Playwright + Chromium: run the teardown plugin's setup.mjs once)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const filler = (t) => `${t}. `.repeat(1) + 'This page explains what the product does, who it is for, how it is priced and how teams adopt it. '.repeat(14);
const nav = `<header><nav><a href="/ar-SA/hub/blog/about-the-lawsuit">About the lawsuit</a> <a href="/hub/pricing">Pricing</a> <a href="/hub/product">Product</a> <a href="/hub/enterprise">Enterprise</a> <a href="/hub/docs">Developer docs</a> <a href="/hub/customers">Customers</a> <a href="/hub/about">About</a></nav></header>`;
const page = (title, body, withNav = true) => `<!doctype html><title>${title}</title><body>${withNav ? nav : ''}<main><h1>${title}</h1><p>${body}</p></main></body>`;
const routes = {
  '/': `<!doctype html><title>Acme Answers</title><body><header><nav><a href="/automations">Automations</a> <a href="/artifacts">Artifacts</a></nav></header><main><textarea placeholder="Ask anything"></textarea><button>Search</button><button>Model</button><div>Login or sign up for free <button>Continue with Google</button> <button>Continue with email</button></div></main></body>`,
  '/hub': page('Acme Answers for teams', filler('Acme Answers is an answer engine for teams')),
  '/hub/pricing': page('Pricing', filler('Free, Pro for $20 a month, Enterprise on request') + ' <a href="/signup">Get started</a>'),
  '/hub/product': page('Product', filler('Search, research and automations')),
  '/hub/enterprise': page('Enterprise', filler('Security and admin controls')),
  '/hub/docs': page('Developer docs', filler('API reference and SDKs')),
  '/hub/customers': page('Customers', filler('Case studies')),
  '/hub/about': page('About', filler('Company story')),
  '/ar-SA/hub/blog/about-the-lawsuit': page('About the lawsuit', filler('A blog post in another locale')),
  '/signup': `<!doctype html><title>Sign up</title><body><main><h1>Create your account</h1><input type="email" placeholder="Enter your email"><button>Continue</button></main></body>`,
  '/robots.txt': 'User-agent: *\nAllow: /$\nAllow: /hub\nAllow: /signup\nAllow: /ar-SA\nAllow: /automations\nAllow: /artifacts\nDisallow: /\nSitemap: ORIGIN/sitemap.xml\n', // an allow-list, like chatgpt.com's
  '/sitemap.xml': '<urlset><url><loc>ORIGIN/hub</loc></url><url><loc>ORIGIN/hub/pricing</loc></url></urlset>'
};
const server = http.createServer((req, res) => {
  const body = routes[req.url.split('?')[0]];
  if (body === undefined) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'content-type': req.url.endsWith('.xml') ? 'application/xml' : req.url === '/robots.txt' ? 'text/plain' : 'text/html' });
  res.end(body.replaceAll('ORIGIN', `http://127.0.0.1:${server.address().port}`));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'survey-test-'));
const r = await new Promise((resolve) => { const c = spawn('node', [path.resolve(import.meta.dirname, '../plugins/teardown/scripts/survey.mjs'), url, '--out', out, '--lite']); let err = ''; c.stderr.on('data', (d) => (err += d)); c.stdout.on('data', () => {}); const k = setTimeout(() => c.kill(), 180000); c.on('close', () => { clearTimeout(k); resolve({ stderr: err }); }); }); // async: a sync spawn would freeze the fake server
server.close();
let failures = 0;
const t = (name, ok, detail = '') => { console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : detail); if (!ok) failures++; };
const s = JSON.parse(fs.readFileSync(path.join(out, 'survey.json'), 'utf8'));
t('the home page is recognised as app-first', s.appFirst === true);
t('the marketing site is found without being told', (s.marketingEntry ?? '').endsWith('/hub'), String(s.marketingEntry));
t('the marketing home is surveyed as a page', s.steps.some((x) => x.kind === 'marketing-home'));
t('pricing is reached through the marketing nav', s.steps.some((x) => x.kind === 'pricing' && x.url.endsWith('/hub/pricing')), JSON.stringify(s.steps.map((x) => x.kind + ' ' + x.url)));
t('a blog post in another locale is not mistaken for the company page', !s.steps.some((x) => x.url.includes('ar-SA')), JSON.stringify(s.steps.map((x) => x.kind + ' ' + x.url)));
t('at least 4 pages are captured (the old behaviour gave 1 or 2)', s.steps.length >= 4, String(s.steps.length));
t('what the app shows before sign-up is recorded', (s.steps[0].appSurface?.inputs ?? []).includes('Ask anything') && (s.steps[0].appSurface?.buttons ?? []).includes('Continue with Google'), JSON.stringify(s.steps[0].appSurface));
t('a sign-up outcome is recorded', !!s.signupEnd && s.signupEnd.state !== 'no-signup-path', JSON.stringify(s.signupEnd));
fs.rmSync(out, { recursive: true, force: true });
console.log(failures ? `${failures} failing\n${r.stderr.slice(0, 600)}` : 'all passed');
process.exit(failures ? 1 : 0);

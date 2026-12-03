#!/usr/bin/env node
// Pricing Watch: snapshot public pricing pages, diff them, and keep the written commentary honest.
//
//   node pw.mjs add <url> [--label "Name"] [--dir pricewatch]   add a page to the watchlist and take its baseline
//   node pw.mjs check [--dir pricewatch]                        snapshot every watched page, diff against the last snapshot
//   node pw.mjs list [--dir pricewatch]
//   node pw.mjs verify [--dir pricewatch]                       check the commentary Claude wrote against the snapshots
//   node pw.mjs digest [--dir pricewatch]                       write reports/<date>/digest.md (refuses if verify fails)
//
// Everything is stored as plain files under ./pricewatch so it can live in git and be diffed by humans.
// One page per watched URL, logged out, robots.txt honoured, honest user agent. Never types, never buys.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const argv = process.argv.slice(2);
const cmd = argv[0];
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
const dir = path.resolve(opt('dir', 'pricewatch'));
const today = () => new Date().toISOString().slice(0, 10);
const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const writeJson = (p, v) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(v, null, 2)); };
const watchFile = path.join(dir, 'watchlist.json');

// ---------- pure helpers (exported for tests) ----------
export const PRICE_RE = /(?:US)?[$€£]\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:\/|per)\s?[a-z]+)?|\b\d+(?:\.\d+)?\s?%|\b\d+¢/gi;
const stripC = (t) => t.toLowerCase().replace(/(\d),(?=\d{3})/g, '$1').replace(/([$€£])\s+(?=\d)/g, '$1');
export const specifics = (t) => stripC(t).match(/[$€£]\d[\d]*(?:\.\d+)?[kmb]?\b|\d+(?:\.\d+)?(?:%|¢)|\d+\.\d+|\b\d{3,}\b/g) ?? [];
const normLine = (l) => l.replace(/\s+/g, ' ').trim();
const priceTokens = (l) => (l.match(PRICE_RE) ?? []).map((t) => stripC(t).replace(/\s+/g, ''));
const shape = (l) => normLine(l).replace(PRICE_RE, '#').toLowerCase(); // the line with its prices blanked

const multiset = (arr) => { const m = new Map(); for (const x of arr) m.set(x, (m.get(x) ?? 0) + 1); return m; };
function setDiff(a, b) { const mb = multiset(b); const out = []; for (const x of a) { const c = mb.get(x) ?? 0; if (c > 0) mb.set(x, c - 1); else out.push(x); } return out; }

export function diffSnapshots(prev, next) {
  const pl = prev.lines.map(normLine), nl = next.lines.map(normLine);
  const removed = setDiff(pl, nl), added = setDiff(nl, pl);
  // Repriced: the same sentence with different numbers, e.g. "Pro $399 /month" became "Pro $449 /month".
  const repriced = [], usedAdd = new Set(), usedRem = new Set();
  removed.forEach((r, i) => {
    if (!priceTokens(r).length) return;
    const j = added.findIndex((a, k) => !usedAdd.has(k) && shape(a) === shape(r));
    if (j >= 0) { usedAdd.add(j); usedRem.add(i); repriced.push({ line: r, from: priceTokens(r), to: priceTokens(added[j]), now: added[j] }); }
  });
  const rest = (arr, used) => arr.filter((_, i) => !used.has(i));
  const linesRemoved = rest(removed, usedRem), linesAdded = rest(added, usedAdd);
  const pick = (k) => ({ added: setDiff(next[k] ?? [], prev[k] ?? []), removed: setDiff(prev[k] ?? [], next[k] ?? []) });
  const d = {
    id: next.id, url: next.url, from: prev.capturedAt, to: next.capturedAt,
    repriced,
    pricesAdded: linesAdded.filter((l) => priceTokens(l).length), pricesRemoved: linesRemoved.filter((l) => priceTokens(l).length),
    headings: pick('headings'), ctas: pick('ctas'), badges: pick('badges'), promos: pick('promos'), billingToggles: pick('billingToggles'),
    planCards: prev.planCards !== next.planCards ? { from: prev.planCards, to: next.planCards } : null,
    linesAdded: linesAdded.slice(0, 60), linesRemoved: linesRemoved.slice(0, 60),
    linesChangedTotal: linesAdded.length + linesRemoved.length
  };
  const priceMoves = repriced.length + d.pricesAdded.length + d.pricesRemoved.length;
  const promoMoves = d.promos.added.length + d.promos.removed.length + d.badges.added.length + d.badges.removed.length + d.billingToggles.added.length + d.billingToggles.removed.length;
  d.significance = priceMoves ? 'major' : (promoMoves || d.planCards || d.headings.added.length + d.headings.removed.length || d.ctas.added.length + d.ctas.removed.length) ? 'minor' : d.linesChangedTotal > 0 ? 'copy-only' : 'none';
  d.noiseWarning = d.linesChangedTotal > 40 ? 'More than 40 lines changed: this page may rotate content (testimonials, banners, counters). Treat the line list as noisy.' : null;
  return d;
}

// ---------- browser snapshot ----------
async function launch(chromium) {
  try { return await chromium.launch(); } catch (first) {
    const root = process.env.PLAYWRIGHT_BROWSERS_PATH || '/opt/pw-browsers';
    const dirs = fs.existsSync(root) ? fs.readdirSync(root).filter((d) => /^chromium(_headless_shell)?-\d+$/.test(d)).sort().reverse() : [];
    for (const d of dirs) for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-headless-shell-linux64/chrome-headless-shell']) {
      const p = `${root}/${d}/${rel}`; if (fs.existsSync(p)) { try { return await chromium.launch({ executablePath: p }); } catch { /* next */ } }
    }
    throw first;
  }
}
// robots.txt per RFC 9309: groups of consecutive User-agent lines; a group naming our own agent beats "*";
// the longest matching pattern wins and Allow wins a tie. Exported for tests.
export function robotsVerdict(text, target, token = 'pricingwatch') {
  const groups = []; let cur = null, lastWasUA = false;
  for (const raw of text.split(/\r?\n/)) {
    const m = raw.replace(/#.*/, '').trim().match(/^([a-z-]+)\s*:\s*(.*)$/i); if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === 'user-agent') { if (!lastWasUA || !cur) { cur = { agents: [], rules: [] }; groups.push(cur); } cur.agents.push(v.toLowerCase()); lastWasUA = true; continue; }
    lastWasUA = false;
    if (cur && (k === 'allow' || k === 'disallow') && v) cur.rules.push({ allow: k === 'allow', pat: v });
  }
  const own = groups.filter((g) => g.agents.some((a) => a !== '*' && token.includes(a)));
  const use = own.length ? own : groups.filter((g) => g.agents.includes('*'));
  let best = null;
  for (const r of use.flatMap((g) => g.rules)) {
    const re = new RegExp('^' + r.pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    if (!re.test(target)) continue;
    if (!best || r.pat.length > best.pat.length || (r.pat.length === best.pat.length && r.allow)) best = r;
  }
  return best ? best.allow : true;
}
async function robotsAllows(url) {
  try {
    const u = new URL(url);
    const r = await fetch(new URL('/robots.txt', u.origin), { headers: { 'user-agent': 'PricingWatch/0.1' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return true;
    return robotsVerdict(await r.text(), u.pathname + u.search);
  } catch { return true; }
}

async function snapshotAll(items) {
  const here = path.resolve(import.meta.dirname, '..');
  const local = path.join(here, 'node_modules/playwright/index.mjs');
  const { chromium } = await import(fs.existsSync(local) ? pathToFileURL(local).href : 'playwright'); // plugin install first, else the host project's playwright
  const browser = await launch(chromium);
  const base = await (await browser.newContext()).newPage().then((p) => p.evaluate(() => navigator.userAgent));
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, userAgent: base + ' PricingWatch/0.1 (public-pages research; +https://github.com/mikeorme/teardown-engine)' });
  const results = [];
  for (const it of items) {
    const res = { id: it.id, ok: false };
    try {
      if (!(await robotsAllows(it.url))) { res.error = 'robots.txt disallows this page'; results.push(res); continue; }
      const page = await ctx.newPage();
      const resp = await page.goto(it.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForLoadState('domcontentloaded'); await page.waitForTimeout(2500);
      for (const t of [/accept all/i, /^accept$/i, /i agree/i, /got it/i]) { const b = page.getByRole('button', { name: t }).first(); if (await b.isVisible({ timeout: 300 }).catch(() => false)) { await b.click({ timeout: 1000 }).catch(() => {}); break; } }
      await page.evaluate(async () => { for (let y = 0; y < Math.min(document.body.scrollHeight, 9000); y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } window.scrollTo(0, 0); });
      await page.waitForTimeout(600);
      const x = await page.evaluate(() => {
        const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
        const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
        const chrome = [...document.querySelectorAll('header,nav,footer,[role=banner],[role=navigation],[role=contentinfo]')];
        const prev = chrome.map((e) => e.style.display); chrome.forEach((e) => (e.style.display = 'none'));
        let text = document.body.innerText ?? ''; chrome.forEach((e, i) => (e.style.display = prev[i]));
        if (text.length < 400) text = document.body.innerText ?? '';
        const badgeRe = /^(most popular|popular|recommended|best value|best for [a-z ]{2,24}|new|beta|limited time|save \d+%|free|included|add[- ]on|add on|coming soon)$/i;
        const leaf = [...document.querySelectorAll('body *')].filter((e) => e.children.length === 0 && vis(e));
        const planCards = (() => { const c = [...document.querySelectorAll('section,div,ul')].filter((e) => vis(e) && e.children.length >= 2 && e.children.length <= 6); let best = 0; for (const e of c) { const n = [...e.children].filter((k) => /[$€£]\s?\d/.test(k.innerText ?? '') && k.innerText.length < 900).length; if (n > best) best = n; } return best; })();
        return {
          title: clean(document.title), text,
          headings: [...document.querySelectorAll('h1,h2,h3')].filter(vis).map((h) => clean(h.innerText)).filter((h) => h.length > 3 && h.length < 200),
          ctas: [...new Set([...document.querySelectorAll('a,button')].filter(vis).map((e) => clean(e.innerText)).filter((t) => t.length > 2 && t.length < 40 && /(get started|start|try|sign up|free|buy|contact|demo|talk to|book|see (pricing|plans))/i.test(t)))],
          badges: [...new Set(leaf.map((e) => clean(e.innerText)).filter((t) => badgeRe.test(t)))],
          promos: [...new Set(leaf.map((e) => clean(e.innerText)).filter((t) => t.length > 12 && t.length < 140 && /(limited time|% off|save up to|free trial|no credit card|money[- ]back|first month|discount|offer (ends|expires|worth)|special offer)/i.test(t) && !/\?$/.test(t)))],
          billingToggles: [...new Set([...document.querySelectorAll('button,[role=switch],[role=tab],label')].filter(vis).map((e) => clean(e.innerText || e.getAttribute('aria-label') || '')).filter((t) => /^(monthly|yearly|annual|annually|pay (monthly|yearly|annually)|billed (monthly|annually))/i.test(t)))],
          planCards
        };
      });
      const lines = [...new Set(x.text.split('\n').map(normLine).filter((l) => l.length > 1 && l.length <= 300))];
      const date = today(), sdir = path.join(dir, 'snapshots', it.id);
      fs.mkdirSync(sdir, { recursive: true });
      await page.screenshot({ type: 'jpeg', quality: 70, path: path.join(sdir, `${date}.jpg`) });
      const snap = { id: it.id, url: page.url(), requestedUrl: it.url, status: resp?.status() ?? null, capturedAt: date, title: x.title, planCards: x.planCards, headings: x.headings, ctas: x.ctas, badges: x.badges, promos: x.promos, billingToggles: x.billingToggles, lines };
      const blocked = (resp?.status() ?? 200) >= 400 || /^(429|403|503)\b|too many requests|access denied|just a moment/i.test((x.text.slice(0, 160) + ' ' + x.title).trim());
      if (blocked || lines.length < 8) { res.error = `page looks blocked or empty (status ${snap.status}, ${lines.length} lines); not saved`; fs.rmSync(path.join(sdir, `${date}.jpg`), { force: true }); await page.close(); results.push(res); continue; }
      writeJson(path.join(sdir, `${date}.json`), snap);
      res.ok = true; res.snapshot = snap; await page.close();
    } catch (e) { res.error = String(e.message).slice(0, 140); }
    results.push(res);
    await new Promise((r) => setTimeout(r, 2000)); // polite pacing
  }
  await browser.close();
  return results;
}

const slug = (url) => new URL(url).hostname.replace(/^www\./, '').split('.').slice(-2, -1)[0] + (new URL(url).pathname.replace(/\/+$/, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-/, '-') || '');
const snapDates = (id) => { const d = path.join(dir, 'snapshots', id); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort() : []; };
const loadSnap = (id, date) => readJson(path.join(dir, 'snapshots', id, `${date}.json`));

const has = (corpus, tok) => new RegExp('(?<![\\d.])' + tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?!\\d|\\.\\d*[1-9]|[kmb]\\b)').test(corpus); // whole-figure match: $9 must not match $99 or $9.50, but $15 may match $15.00 and $100 must not match $100K
// ---------- verify commentary ----------
// reports/<date>/<id>.commentary.json = { headline, items: [{ observation, soWhat }], tests?: [...] }
// Every price, percentage and count in the commentary must appear in the old or new snapshot of that page.
export function verifyCommentary(id, date, commentary, prevSnap, nextSnap) {
  const problems = [];
  const corpus = stripC(JSON.stringify(prevSnap ?? {}) + ' ' + JSON.stringify(nextSnap ?? {}));
  const strings = [commentary.headline, ...(commentary.items ?? []).flatMap((i) => [i.observation, i.soWhat]), ...(commentary.tests ?? []).flatMap((t) => Object.values(t))].filter(Boolean).map(String);
  if (!commentary.headline) problems.push(`${id}: headline missing`);
  for (const s of strings) for (const tok of specifics(s)) if (!has(corpus, tok)) problems.push(`${id}: commentary cites "${tok}", which is in neither snapshot: "${s.slice(0, 70)}"`);
  return problems;
}

// ---------- commands ----------
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const wl = readJson(watchFile, { pages: [] });
  if (cmd === 'add') {
    const url = argv[1]?.startsWith('http') ? argv[1] : argv[1] ? 'https://' + argv[1] : null;
    if (!url) { console.error('usage: pw.mjs add <url> [--label name]'); process.exit(2); }
    const id = slug(url);
    if (!wl.pages.some((p) => p.id === id)) wl.pages.push({ id, url, label: opt('label', id), added: today() });
    writeJson(watchFile, wl);
    const existed = snapDates(id).length > 0;
    const [r] = await snapshotAll(wl.pages.filter((p) => p.id === id));
    if (!r.ok && !existed) { wl.pages = wl.pages.filter((p) => p.id !== id); writeJson(watchFile, wl); fs.rmSync(path.join(dir, 'snapshots', id), { recursive: true, force: true }); } // never keep a page with no baseline, nor its folder
    console.log(JSON.stringify(r.ok ? { id, baseline: r.snapshot.capturedAt, lines: r.snapshot.lines.length, planCards: r.snapshot.planCards } : { id, error: r.error, kept: existed }));
    process.exit(r.ok ? 0 : 1);
  } else if (cmd === 'list') {
    for (const p of wl.pages) console.log(p.id.padEnd(24), p.url, `(${snapDates(p.id).length} snapshots)`);
  } else if (cmd === 'check') {
    if (!wl.pages.length) { console.error('Watchlist is empty: run add <url> first.'); process.exit(2); }
    const out = [];
    const prevOf = Object.fromEntries(wl.pages.map((p) => [p.id, snapDates(p.id).filter((d) => d < today()).pop() ?? snapDates(p.id).filter((d) => d !== today()).pop() ?? null]));
    const results = await snapshotAll(wl.pages);
    for (const r of results) {
      if (!r.ok) { out.push({ id: r.id, error: r.error }); continue; }
      const pd = prevOf[r.id];
      if (!pd) { out.push({ id: r.id, baseline: true, capturedAt: r.snapshot.capturedAt }); continue; }
      out.push({ ...diffSnapshots(loadSnap(r.id, pd), r.snapshot), comparedWith: pd });
    }
    writeJson(path.join(dir, 'reports', today(), 'changes.json'), { date: today(), pages: out });
    for (const o of out) console.log(o.error ? `${o.id}: ERROR ${o.error}` : o.baseline ? `${o.id}: baseline recorded` : `${o.id}: ${o.significance} (${o.repriced.length} repriced, ${o.pricesAdded.length} added, ${o.pricesRemoved.length} removed, ${o.linesChangedTotal} lines changed) vs ${o.comparedWith}`);
    console.log(`wrote ${path.join(dir, 'reports', today(), 'changes.json')}`);
  } else if (cmd === 'verify' || cmd === 'digest') {
    const rdir = path.join(dir, 'reports', today());
    const ch = readJson(path.join(rdir, 'changes.json'), null);
    if (!ch) { console.error('No changes.json for today: run check first.'); process.exit(2); }
    const problems = []; const comm = {};
    for (const p of ch.pages.filter((x) => !x.error && !x.baseline && x.significance !== 'none')) {
      const c = readJson(path.join(rdir, `${p.id}.commentary.json`), null);
      if (!c) { problems.push(`${p.id}: commentary missing (write ${p.id}.commentary.json)`); continue; }
      comm[p.id] = c; problems.push(...verifyCommentary(p.id, ch.date, c, loadSnap(p.id, p.comparedWith), loadSnap(p.id, p.to)));
    }
    for (const m of problems) console.error('FAIL', m);
    if (problems.length) { console.error(`${problems.length} problem(s): fix the commentary, do not weaken the check`); process.exit(1); }
    if (cmd === 'verify') { console.log('ok: commentary traces to the snapshots'); process.exit(0); }
    const md = [`# Pricing Watch · ${ch.date}`, ''];
    const order = { major: 0, minor: 1, 'copy-only': 2, none: 3 };
    for (const p of [...ch.pages].sort((a, b) => (order[a.significance] ?? 4) - (order[b.significance] ?? 4))) {
      const label = wl.pages.find((w) => w.id === p.id)?.label ?? p.id;
      if (p.error) { md.push(`## ${label}`, '', `Could not check: ${p.error}`, ''); continue; }
      if (p.baseline) { md.push(`## ${label}`, '', 'Baseline recorded. Changes will show from the next check.', ''); continue; }
      if (p.significance === 'none') { md.push(`## ${label}`, '', `No change since ${p.comparedWith}.`, ''); continue; }
      md.push(`## ${label}: ${comm[p.id].headline}`, '', `[${p.url}](${p.url}) · ${p.significance} · compared with ${p.comparedWith}`, '');
      for (const r of p.repriced) md.push(r.line.length > 110 ? `- **Repriced:** ${r.from.join(', ')} → ${r.to.join(', ')} in: “${r.line.slice(0, 90).trim()}…”` : `- **Repriced:** ${r.line} → ${r.now}`);
      for (const l of p.pricesAdded) md.push(`- **New price line:** ${l}`);
      for (const l of p.pricesRemoved) md.push(`- **Price line gone:** ${l}`);
      for (const k of ['promos', 'badges', 'billingToggles', 'ctas', 'headings']) { for (const x of p[k].added) md.push(`- **${k} added:** ${x}`); for (const x of p[k].removed) md.push(`- **${k} removed:** ${x}`); }
      if (p.planCards) md.push(`- **Plan cards:** ${p.planCards.from} → ${p.planCards.to}`);
      if (p.noiseWarning) md.push(`- _${p.noiseWarning}_`);
      md.push('');
      for (const i of comm[p.id].items ?? []) md.push(`**${i.observation}** ${i.soWhat}`, '');
      for (const t of comm[p.id].tests ?? []) md.push(`_Test idea (untested):_ ${t.hypothesis} · metric: ${t.metric} · guardrail: ${t.guardrail}`, '');
    }
    md.push('---', 'Generated with Pricing Watch. Every figure above was checked against the saved snapshots; interpretation is the model\'s.');
    fs.writeFileSync(path.join(rdir, 'digest.md'), md.join('\n') + '\n');
    console.log('wrote ' + path.join(rdir, 'digest.md'));
  } else { console.error('commands: add <url> | check | list | verify | digest'); process.exit(2); }
}

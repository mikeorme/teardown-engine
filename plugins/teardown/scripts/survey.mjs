#!/usr/bin/env node
// Teardown Engine: discovery survey of a public website, logged out and polite.
//
//   node survey.mjs <url> [--out <dir>] [--lite] [--pages <n>]
//
// Phases
//   1. Home      screenshot (desktop + phone), nav map, tech-stack hints.
//   2. Discover  follow the site's own top-level nav by kind (pricing, product, platform, solutions,
//                customers, company, resources), a few pages per kind, honouring robots.txt.
//   3. Signup    click the primary call to action up to 3 steps and stop at the first form. Nothing is typed.
//
// Writes <dir>/survey.json, page-N.txt (the text every later claim is checked against) and step-N.jpg.
// Never creates accounts, never types into a form, never buys. Public pages only.
import fs from 'node:fs';
import path from 'node:path';
import { chromium, devices } from 'playwright';

const argv = process.argv.slice(2);
const flag = (n) => argv.includes(`--${n}`);
const opt = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };
const positional = argv.filter((a, i) => !a.startsWith('--') && !(argv[i - 1] ?? '').match(/^--(out|pages)$/));
const startUrl = (() => { const u = positional[0]; if (!u) { console.error('usage: survey.mjs <url> [--out dir] [--lite] [--pages n]'); process.exit(2); } return /^https?:\/\//.test(u) ? u : 'https://' + u; })();
const lite = flag('lite');
const maxPages = Math.min(Number(opt('pages') ?? (lite ? 6 : 14)), 16); // hard cap on pages visited
const host0 = new URL(startUrl).hostname.replace(/^www\./, '');
const outDir = path.resolve(opt('out') ?? path.join('teardowns', host0));
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const UA_SUFFIX = ' TeardownEngine/0.1 (public-pages research; +https://github.com/mikeorme/teardown-engine)';
const PRIMARY = /(sign up|get started|start (for )?free|start (your|now|selling|building)|create (your )?(account|store|site)|free trial|try (it |for |it for )?free)/i;
const SKIP = /(log ?in|sign ?in|login|signin|privacy|terms|legal|cookie|status\.|mailto:|tel:|\/locale|language|investor|careers\/|jobs\.|\.pdf$|\/search)/i;
const KINDS = [
  ['pricing', /(pricing|\bfees?\b|price)/i, lite ? 1 : 2],
  ['product', /(product|payments?|billing|checkout|connect|terminal|tax|radar|email|sms|automation|flows?|features?|store|pos\b|capital|how-it-works|marketing|analytics|segmentation|subscriptions?)/i, lite ? 2 : 4],
  ['platform', /(developers?|docs|api|platform|integrations?|apps?\b|app-store|extensib|marketplace|partners?|sdk|webhooks?)/i, lite ? 1 : 2],
  ['solutions', /(solutions?|industr|use-cases?|enterprise|startups?|small-business|by-(size|industry)|for-[a-z]+)/i, lite ? 0 : 2],
  ['customers', /(case-stud|customer-stor|success-stor|stories|showcase|testimonial|\/customers\/?$|^customers?$)/i, lite ? 0 : 1],
  ['company', /(about|company|press|newsroom|mission|why-)/i, lite ? 0 : 1],
  ['resources', /(blog|resources|learn|guides|academy|events|webinar|community|support|help|changelog|releases)/i, lite ? 0 : 1]
];

// ---- robots.txt per RFC 9309: groups of consecutive User-agent lines; a group naming our own agent beats "*";
// the longest matching pattern wins and Allow wins a tie. Checked on every page we choose to visit.
async function loadRobots(origin) {
  try {
    const r = await fetch(new URL('/robots.txt', origin), { headers: { 'user-agent': 'TeardownEngine/0.1' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return [];
    const groups = []; let cur = null, lastWasUA = false;
    for (const raw of (await r.text()).split(/\r?\n/)) {
      const m = raw.replace(/#.*/, '').trim().match(/^([a-z-]+)\s*:\s*(.*)$/i); if (!m) continue;
      const k = m[1].toLowerCase(), v = m[2].trim();
      if (k === 'user-agent') { if (!lastWasUA || !cur) { cur = { agents: [], rules: [] }; groups.push(cur); } cur.agents.push(v.toLowerCase()); lastWasUA = true; continue; }
      lastWasUA = false;
      if (cur && (k === 'allow' || k === 'disallow') && v) cur.rules.push({ allow: k === 'allow', pat: v });
    }
    const own = groups.filter((g) => g.agents.some((a) => a !== '*' && 'teardownengine'.includes(a)));
    return (own.length ? own : groups.filter((g) => g.agents.includes('*'))).flatMap((g) => g.rules);
  } catch { return []; }
}
const disallowed = (rules, u) => { try { const p = new URL(u); const target = p.pathname + p.search; let best = null; for (const r of rules) { const re = new RegExp('^' + r.pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')); if (!re.test(target)) continue; if (!best || r.pat.length > best.pat.length || (r.pat.length === best.pat.length && r.allow)) best = r; } return best ? !best.allow : false; } catch { return false; } };

async function launch() {
  try { return await chromium.launch(); } catch (first) {
    const root = process.env.PLAYWRIGHT_BROWSERS_PATH || '/opt/pw-browsers';
    const dirs = fs.existsSync(root) ? fs.readdirSync(root).filter((d) => /^chromium(_headless_shell)?-\d+$/.test(d)).sort().reverse() : [];
    for (const d of dirs) for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-headless-shell-linux64/chrome-headless-shell']) {
      const p = `${root}/${d}/${rel}`; if (fs.existsSync(p)) { try { return await chromium.launch({ executablePath: p }); } catch { /* try next */ } }
    }
    throw first;
  }
}

const browser = await launch();
const dev = { viewport: { width: 1440, height: 900 } };
const probeUA = (await (await browser.newContext()).newPage().then((p) => p.evaluate(() => navigator.userAgent))) + UA_SUFFIX;
const ctx = await browser.newContext({ ...dev, userAgent: probeUA });
const page = await ctx.newPage();
const mctx = await browser.newContext({ ...devices['iPhone 14'], userAgent: devices['iPhone 14'].userAgent + UA_SUFFIX });
const mpage = await mctx.newPage();
const popups = []; ctx.on('page', (p) => { if (p !== page) popups.push(p); });
const t0 = Date.now();
const steps = [];
const brandOf = (h) => { const l = h.replace(/^www\./, '').split('.'); return l.length >= 2 && !/^\d+$/.test(l.at(-1)) ? l.at(-2) : l.join('.'); };
const brands = new Set([brandOf(host0)]);
let blockedReason, stack = {}, navMap = [], signupEnd = null, robots = [], appFirst = false, marketingEntry = null;

const settle = async (p, ms = 1500) => { await p.waitForLoadState('domcontentloaded').catch(() => {}); await p.waitForTimeout(ms); };
async function dismissBanners(p) {
  for (const t of [/accept all/i, /^accept$/i, /i agree/i, /got it/i, /allow all/i, /^ok$/i]) {
    const b = p.getByRole('button', { name: t }).first();
    if (await b.isVisible({ timeout: 300 }).catch(() => false)) { await b.click({ timeout: 1000 }).catch(() => {}); break; }
  }
}
const shot = (p, file) => p.screenshot({ type: 'jpeg', quality: 72, path: file });
async function lazyScroll(p) {
  await p.evaluate(async () => { for (let y = 0; y < Math.min(document.body.scrollHeight, 9000); y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } }).catch(() => {});
  await p.waitForTimeout(400);
  for (let i = 0; i < 6; i++) { // smooth-scroll sites do not snap back on one call
    await p.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; document.body.style.scrollBehavior = 'auto'; window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); }).catch(() => {});
    await p.waitForTimeout(250);
    if ((await p.evaluate(() => window.scrollY).catch(() => 0)) < 2) break;
  }
}
async function extract(p, keepChrome = false) {
  return p.evaluate((keepChrome) => {
    const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
    const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    // Page body only: hide header/nav/footer while reading so repeated mega-menus do not bury the content.
    const chrome = keepChrome ? [] : [...document.querySelectorAll('header,nav,footer,[role=banner],[role=navigation],[role=contentinfo]')];
    const prev = chrome.map((e) => e.style.display); chrome.forEach((e) => (e.style.display = 'none'));
    let text = (document.body.innerText ?? '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    chrome.forEach((e, i) => (e.style.display = prev[i]));
    if (text.length < 400) text = (document.body.innerText ?? '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const headings = [...document.querySelectorAll('h1,h2,h3')].filter(vis).map((h) => `${h.tagName.toLowerCase()}: ${clean(h.innerText)}`).filter((h) => h.length > 8 && h.length < 200).slice(0, 40);
    const ctaRe = /(get started|start|try|sign up|free|buy|contact|demo|talk to|book|learn more|see (pricing|plans)|explore)/i;
    const ctas = [...new Set([...document.querySelectorAll('a,button')].filter(vis).map((e) => clean(e.innerText)).filter((t) => t.length > 2 && t.length < 40 && ctaRe.test(t)))].slice(0, 14);
    const priceRe = /((?:US)?[$€£]\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:\/|per)\s?[a-z]+)?|\b\d+(?:\.\d+)?\s?%(?:\s?\+\s?[$€£]?\d+(?:\.\d+)?¢?)?|\b\d+¢)/gi;
    const prices = []; let m;
    while ((m = priceRe.exec(text)) && prices.length < 30) { const a = Math.max(0, m.index - 50), b = Math.min(text.length, m.index + m[0].length + 50); prices.push(clean(text.slice(a, b))); }
    return { title: clean(document.title), description: clean(document.querySelector('meta[name=description],meta[property="og:description"]')?.content), headings, ctas, prices: [...new Set(prices)].slice(0, 25), text: text.slice(0, 10000) };
  }, keepChrome).catch(() => ({ title: '', headings: [], ctas: [], prices: [], text: '' }));
}

// Measured design and merchandising signals for the current page: numbers and strings, no judgement.
async function extractSignals(p) {
  return p.evaluate(() => {
    const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
    const vis = (e) => { const r = e.getBoundingClientRect(); const st = getComputedStyle(e); return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none'; };
    const rgb = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return a === 0 ? null : { r, g, b }; };
    const hex = ({ r, g, b }) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
    const sat = ({ r, g, b }) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx === 0 ? 0 : (mx - mn) / mx; };
    const family = (e) => (e ? getComputedStyle(e).fontFamily.split(',')[0].replace(/["']/g, '').trim() : null);
    const fs_ = (e) => parseFloat(getComputedStyle(e).fontSize);
    const h1 = [...document.querySelectorAll('h1')].filter(vis).sort((a, b) => fs_(b) - fs_(a))[0];
    const pSizes = {}; for (const e of [...document.querySelectorAll('p')].filter(vis).slice(0, 200)) { const k = Math.round(fs_(e)); pSizes[k] = (pSizes[k] ?? 0) + 1; }
    const bodyPxMode = Number(Object.entries(pSizes).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0) || null;
    const body = document.querySelector('main p, p') ?? document.body;
    const area = {}; for (const e of [...document.querySelectorAll('body, body *')].slice(0, 1500)) { if (!vis(e)) continue; const c = rgb(getComputedStyle(e).backgroundColor); if (!c) continue; const r = e.getBoundingClientRect(); area[hex(c)] = (area[hex(c)] ?? 0) + Math.min(r.width, innerWidth) * Math.min(r.height, innerHeight * 3); }
    const bgs = Object.entries(area).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([h]) => h);
    const acc = {}; for (const e of document.querySelectorAll('a,button')) { if (!vis(e)) continue; const c = rgb(getComputedStyle(e).backgroundColor); if (!c || sat(c) < 0.25) continue; acc[hex(c)] = (acc[hex(c)] ?? 0) + 1; }
    const accent = Object.entries(acc).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([h]) => h);
    const btn = [...document.querySelectorAll('a,button')].filter((e) => vis(e) && rgb(getComputedStyle(e).backgroundColor) && /get started|sign up|start|try|buy|contact|demo/i.test(e.innerText))[0];
    const fonts = new Set([...document.querySelectorAll('h1,h2,h3,p,a,button,li')].filter(vis).slice(0, 300).map(family));
    const nav = performance.getEntriesByType('navigation')[0];
    const badgeRe = /^(most popular|popular|recommended|best value|best for [a-z ]{2,24}|new|beta|limited time|save \d+%|free|included|add[- ]on|add on|coming soon)$/i;
    const badges = [...new Set([...document.querySelectorAll('span,div,p,small,li,strong,em')].filter((e) => e.children.length === 0 && vis(e) && badgeRe.test(clean(e.innerText))).map((e) => clean(e.innerText)))].slice(0, 12);
    const toggles = [...document.querySelectorAll('button,[role=switch],[role=tab],label,input[type=radio],input[type=checkbox]')].filter((e) => vis(e) && /^(monthly|yearly|annual|annually|pay (monthly|yearly|annually)|billed (monthly|annually))/i.test(clean(e.innerText || e.getAttribute('aria-label') || ''))).map((e) => clean(e.innerText || e.getAttribute('aria-label'))).slice(0, 4);
    const promos = [...document.querySelectorAll('body *')].filter((e) => e.children.length === 0 && vis(e)).map((e) => clean(e.innerText)).filter((t) => t.length > 12 && t.length < 140 && /(limited time|% off|save up to|free trial|no credit card|money[- ]back|first month|\$\d+ for|discount|offer worth)/i.test(t)).slice(0, 6);
    const planCards = (() => { const cands = [...document.querySelectorAll('section,div,ul')].filter((e) => vis(e) && e.children.length >= 2 && e.children.length <= 6); let best = 0; for (const e of cands) { const n = [...e.children].filter((c) => /[$€£]\s?\d/.test(c.innerText ?? '') && c.innerText.length < 900).length; if (n > best) best = n; } return best; })();
    return {
      design: {
        fonts: { h1: family(h1), body: family(body), distinct: [...fonts].filter(Boolean).slice(0, 5) },
        h1Px: h1 ? Math.round(fs_(h1)) : null, bodyPx: bodyPxMode ?? Math.round(fs_(body)), bodyLineHeight: getComputedStyle(body).lineHeight,
        backgrounds: bgs, accents: accent, textColor: rgb(getComputedStyle(body).color) ? hex(rgb(getComputedStyle(body).color)) : null,
        buttonRadius: btn ? getComputedStyle(btn).borderRadius : null, buttonHeightPx: btn ? Math.round(btn.getBoundingClientRect().height) : null,
        images: document.images.length, videos: document.querySelectorAll('video').length, svgs: document.querySelectorAll('svg').length,
        stickyHeader: !!document.querySelector('header') && ['sticky', 'fixed'].includes(getComputedStyle(document.querySelector('header')).position),
        pageHeightPx: document.documentElement.scrollHeight, domNodes: document.getElementsByTagName('*').length,
        domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null, loadMs: nav ? Math.round(nav.loadEventEnd) : null
      },
      merch: { planCards, badges, billingToggles: toggles, tables: document.querySelectorAll('table').length, promos }
    };
  }).catch(() => ({ design: {}, merch: {} }));
}

// Describe what the signup page asks for (no typing, no clicking): fields, alternatives, consent lines.
async function describeForm(p) {
  return p.evaluate(() => {
    const clean = (t) => (t ?? '').replace(/\s+/g, ' ').trim();
    const vis = (e) => { const r = e.getBoundingClientRect(); const st = getComputedStyle(e); return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none'; };
    const labelOf = (e) => clean(e.getAttribute('aria-label') || (e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`)?.innerText) || e.closest('label')?.innerText || e.getAttribute('placeholder') || e.getAttribute('name') || e.type);
    const fields = [...document.querySelectorAll('input,select,textarea')].filter((e) => vis(e) && !['hidden', 'checkbox', 'radio', 'submit', 'button', 'search'].includes(e.type)).map((e) => ({ type: e.tagName === 'SELECT' ? 'select' : e.type || 'text', label: labelOf(e).slice(0, 40) }));
    const alts = [...new Set([...document.querySelectorAll('a,button')].filter(vis).map((e) => clean(e.innerText)).filter((t) => /^(continue|sign up|log in|sign in|create).{0,6}(with|using)\b|^(continue with|or sign up with)/i.test(t) || /^(google|apple|facebook|microsoft)$/i.test(t)))].slice(0, 5);
    const submit = [...new Set([...document.querySelectorAll('button,input[type=submit]')].filter(vis).map((e) => clean(e.innerText || e.value)).filter((t) => /^(create|continue|sign up|next|get started|start|submit)/i.test(t) && t.length < 40))].slice(0, 4);
    const consent = [...document.querySelectorAll('p,span,label,small,div')].filter((e) => e.children.length <= 2 && vis(e)).map((e) => clean(e.innerText)).filter((t) => t.length > 15 && t.length < 160 && /(you agree|by (continuing|creating|signing)|marketing emails|terms of|privacy)/i.test(t)).slice(0, 3);
    return { fields, alternatives: alts, submit, consent, passwordAsked: fields.some((f) => f.type === 'password') };
  }).catch(() => ({ fields: [], alternatives: [], submit: [], consent: [], passwordAsked: false }));
}
const classifyEnd = (f) => { const real = f.fields.filter((x) => !(x.type === 'select' && /language|locale|country|region|currency/i.test(x.label))); return f.passwordAsked || real.length >= 3 ? 'account-form' : real.some((x) => x.type === 'email') ? 'email-capture' : 'no-form'; };
async function navLinks(p) {
  return p.evaluate(() => {
    const out = []; const seen = new Set();
    for (const a of document.querySelectorAll('header a[href], nav a[href], [role=banner] a[href], footer a[href]')) {
      const label = (a.textContent ?? '').replace(/\s+/g, ' ').trim();
      let href; try { href = new URL(a.href, location.href); } catch { continue; }
      if (!label || label.length > 50 || !/^https?:$/.test(href.protocol)) continue;
      href.hash = ''; if (seen.has(href.href)) continue; seen.add(href.href);
      out.push({ label, href: href.href, area: a.closest('footer') ? 'footer' : 'header' });
    }
    return out;
  }).catch(() => []);
}
const sameBrand = (u) => { try { const h = new URL(u).hostname; return [...brands].some((b) => h.includes(b)); } catch { return false; } };


// What an app-first product shows before any sign-up: its prompt box, its buttons, any sign-up panel text.
async function appSurface(p) {
  return p.evaluate(() => {
    const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
    const vis = (e) => { const r = e.getBoundingClientRect(); const st = getComputedStyle(e); return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none'; };
    const inputs = [...document.querySelectorAll('input,textarea,[contenteditable=true]')].filter(vis).map((e) => clean(e.getAttribute('placeholder') || e.getAttribute('aria-label') || e.getAttribute('data-placeholder') || '')).filter(Boolean).slice(0, 6);
    const buttons = [...new Set([...document.querySelectorAll('button,a[role=button],[role=tab]')].filter(vis).map((e) => clean(e.innerText || e.getAttribute('aria-label') || '')).filter((t) => t.length > 1 && t.length < 40))].slice(0, 30);
    const dialog = clean(document.querySelector('[role=dialog]:not([hidden])')?.innerText ?? '').slice(0, 400) || null;
    return { inputs, buttons, dialog };
  }).catch(() => ({ inputs: [], buttons: [], dialog: null }));
}
// URLs the site lists for crawlers: robots.txt Sitemap lines, /sitemap.xml, and one level of sitemap index.
async function loadSitemapUrls(origin) {
  const get = async (u) => { try { const r = await fetch(u, { headers: { 'user-agent': 'TeardownEngine/0.1' }, signal: AbortSignal.timeout(8000) }); return r.ok ? await r.text() : ''; } catch { return ''; } };
  const locs = (x) => [...x.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  const robotsTxt = await get(new URL('/robots.txt', origin));
  const roots = [...new Set([...robotsTxt.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]).concat([new URL('/sitemap.xml', origin).href]))].slice(0, 3);
  const urls = new Set(); let children = 0;
  for (const r of roots) {
    const x = await get(r); if (!x) continue;
    if (/<sitemapindex/i.test(x)) { for (const c of locs(x).slice(0, 6)) { children++; for (const u of locs(await get(c))) { urls.add(u); if (urls.size > 3000) break; } } }
    else for (const u of locs(x)) { urls.add(u); if (urls.size > 3000) break; }
  }
  return [...urls];
}

async function record(p, kind, via, keepChrome = false) {
  const n = steps.length + 1;
  await lazyScroll(p);
  const x = await extract(p, keepChrome);
  const screenshot = `step-${n}.jpg`, textFile = `page-${n}.txt`;
  await shot(p, path.join(outDir, screenshot));
  fs.writeFileSync(path.join(outDir, textFile), `URL: ${p.url()}\nTITLE: ${x.title}\nDESCRIPTION: ${x.description ?? ''}\n\n${x.text}\n`);
  const step = { n, kind, title: (x.title || `Page ${n}`).slice(0, 110), url: p.url(), screenshot, textFile, via, headings: x.headings, ctas: x.ctas, prices: x.prices, signals: await extractSignals(p) };
  if (x.description) step.description = x.description.slice(0, 300);
  steps.push(step);
  return step;
}

try {
  // ---- 1. Home
  robots = await loadRobots(new URL(startUrl).origin);
  const homeResp = await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await settle(page, 2000); await dismissBanners(page);
  brands.add(brandOf(new URL(page.url()).hostname));
  const links = await navLinks(page);
  const triggers = await page.locator('header [aria-haspopup], header button[aria-expanded], nav button[aria-expanded]').all().catch(() => []);
  for (const t of triggers.slice(0, 8)) { await t.hover({ timeout: 500 }).catch(() => {}); await page.waitForTimeout(150); } // lazy mega-menus
  await page.mouse.move(2, 2); await page.keyboard.press('Escape').catch(() => {}); await page.waitForTimeout(400);
  let all = [...new Map([...links, ...(await navLinks(page))].map((l) => [l.href, l])).values()];
  const headers = homeResp ? homeResp.headers() : {};
  stack = await page.evaluate(() => ({
    generator: document.querySelector('meta[name=generator]')?.content ?? null,
    scriptHosts: [...new Set([...document.scripts].map((s) => { try { return new URL(s.src).hostname; } catch { return null; } }).filter(Boolean))].slice(0, 14),
    signals: [window.Shopify && 'Shopify global', window.__NEXT_DATA__ && 'Next.js', window.__NUXT__ && 'Nuxt', window.React && 'React global', window.dataLayer && 'Google Tag Manager dataLayer', window.analytics && 'Segment analytics', window.Stripe && 'Stripe.js'].filter(Boolean)
  })).catch(() => ({}));
  stack.server = headers['server'] ?? null; stack.poweredBy = headers['x-powered-by'] ?? null;
  const home = await record(page, 'home', 'entry');
  await mpage.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {}); await settle(mpage); await dismissBanners(mpage);
  await shot(mpage, path.join(outDir, 'step-1-mobile.jpg')); home.mobileScreenshot = 'step-1-mobile.jpg';

    // ---- 1b. Thin navigation? Many products open straight into the app. Find the marketing site, and keep what the product itself shows.
  const homeOrigin = new URL(page.url()).origin;
  const useful = (ls) => ls.filter((l) => sameBrand(l.href) && !SKIP.test(l.href + ' ' + l.label) && KINDS.some(([, re]) => re.test(new URL(l.href).pathname + ' ' + l.label))).length;
  const homeTextLen = fs.readFileSync(path.join(outDir, home.textFile), 'utf8').length;
  appFirst = useful(all) < 4 || homeTextLen < 1500;
  if (appFirst) {
    home.appSurface = await appSurface(page);
    const sm = (await loadSitemapUrls(homeOrigin)).filter((u) => sameBrand(u) && !disallowed(robots, u));
    const ENTRY = ['/hub', '/product', '/products', '/platform', '/features', '/solutions', '/enterprise', '/pricing', '/plans', '/about', '/company', '/customers', '/learn', '/blog'];
    const fromMap = sm.map((u) => new URL(u)).filter((u) => u.origin === homeOrigin && ENTRY.includes(u.pathname.replace(/\/+$/, ''))).map((u) => u.pathname.replace(/\/+$/, ''));
    const tries = [...new Set([...fromMap, ...ENTRY])].slice(0, 9);
    let best = null;
    for (const pa of tries) {
      const href = new URL(pa, homeOrigin).href; if (disallowed(robots, href)) continue;
      const resp = await page.goto(href, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => null);
      if (!resp || resp.status() >= 400 || !new URL(page.url()).pathname.startsWith(pa)) continue; // must land where asked, not bounce to login or the app
      await settle(page, 1500); await dismissBanners(page);
      const body = (await page.locator('body').innerText().catch(() => '')) ?? '';
      if (body.length < 1200 || /too many requests|access denied|just a moment/i.test(body.slice(0, 200))) continue;
      const ls = await navLinks(page); const score = useful(ls);
      if (score >= 4) { best = { href: page.url(), links: ls, score }; break; }
      if (!best || score > best.score) best = { href: page.url(), links: ls, score };
    }
    if (best && best.score >= 2) {
      marketingEntry = best.href;
      await page.goto(marketingEntry, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {}); await settle(page, 1500); await dismissBanners(page);
      for (const t of (await page.locator('header [aria-haspopup], header button[aria-expanded], nav button[aria-expanded]').all().catch(() => [])).slice(0, 8)) { await t.hover({ timeout: 500 }).catch(() => {}); await page.waitForTimeout(150); }
      await page.mouse.move(2, 2); await page.keyboard.press('Escape').catch(() => {}); await page.waitForTimeout(400);
      const entryLinks = [...best.links, ...(await navLinks(page))];
      const mapLinks = sm.map((u) => { const x = new URL(u); return { label: x.pathname.split('/').filter(Boolean).pop()?.replace(/[-_]/g, ' ') ?? '', href: x.href, area: 'sitemap' }; }).filter((l) => l.label && KINDS.some(([, re]) => re.test(new URL(l.href).pathname))).slice(0, 80);
      all = [...new Map([...all, ...entryLinks, ...mapLinks].map((l) => [l.href, l])).values()];
      await record(page, 'marketing-home', `marketing site found at ${new URL(marketingEntry).pathname}`);
    }
  }

  // ---- 2. Discover
  const origin = homeOrigin;
  const LOCALE = /^\/(?:[a-z]{2}-[A-Za-z]{2,4}|en|fr|de|es|it|pt|ja|ko|zh|nl|sv|pl|ru|tr|ar|hi)\//; // other-language copies of the site
  const homeLocale = LOCALE.test(new URL(page.url()).pathname);
  const cand = all.filter((l) => sameBrand(l.href) && !SKIP.test(l.href + ' ' + l.label) && !disallowed(robots, l.href) && (homeLocale || !LOCALE.test(new URL(l.href).pathname))
    && !(new URL(l.href).pathname === '/' && new URL(l.href).hostname.replace(/^www\./, '') === host0) && !/^(dashboard|admin|accounts?)\./i.test(new URL(l.href).hostname));
  const kindOf = (l) => { const pa = new URL(l.href).pathname; if (/\/(blog|articles?|news)\//i.test(pa)) return 'resources'; for (const [k, re] of KINDS) if (re.test(pa + ' ' + l.label)) return k; return null; };
  navMap = cand.map((l) => ({ label: l.label, href: l.href, area: l.area, kind: kindOf(l) ?? 'other' })).slice(0, 80);
  const used = new Set([page.url()]);
  const pref = (k, l) => { // within a kind, the pages that answer the key question come first
    const t = new URL(l.href).hostname + new URL(l.href).pathname + ' ' + l.label;
    if (k === 'platform') return /(^|\.)(docs|developers?|dev)\.|\/docs|\/api|api reference|developer/i.test(t) ? 0 : /integrations?|app-?store|marketplace/i.test(t) ? 1 : 2;
    if (k === 'pricing') return /^pricing$/i.test(l.label.trim()) || /\/pricing\/?$/i.test(new URL(l.href).pathname) ? 0 : 1;
    return 0;
  };
  const pools = KINDS.map(([k, , quota]) => ({ k, quota, pool: cand.filter((l) => kindOf(l) === k)
    .sort((a, b) => pref(k, a) - pref(k, b) || (a.area === 'header' ? 0 : 1) - (b.area === 'header' ? 0 : 1) || new URL(a.href).pathname.split('/').length - new URL(b.href).pathname.split('/').length) }));
  const picks = [];
  for (let round = 0; round < 4; round++) for (const { k, quota, pool } of pools) { // round-robin so no kind is crowded out by the page cap
    if (round >= quota) continue;
    const l = pool.find((x) => !used.has(x.href));
    if (l) { used.add(l.href); picks.push({ ...l, k }); }
  }
  const PROBES = { customers: ['/customers', '/customer-stories', '/case-studies'], company: ['/about', '/company'], pricing: ['/pricing'] };
  if (!lite) for (const [k, paths] of Object.entries(PROBES)) { // conventional paths when the nav never linked a kind
    if (picks.some((p) => p.k === k)) continue;
    for (const pa of paths) { const href = new URL(pa, origin).href; if (!used.has(href) && !disallowed(robots, href)) { used.add(href); picks.push({ label: `probe ${pa}`, href, area: 'probe', k }); break; } }
  }
  for (const pk of picks.slice(0, maxPages - 1)) {
    const resp = await page.goto(pk.href, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => null);
    if (!resp || (pk.area === 'probe' && (resp.status() >= 400 || !new URL(page.url()).pathname.startsWith(new URL(pk.href).pathname)))) continue;
    await settle(page, 1200); await dismissBanners(page);
    const probe = ((await page.locator('body').innerText().catch(() => '')).slice(0, 160) + ' ' + (await page.title().catch(() => ''))).toLowerCase();
    if (resp.status() >= 400 || /^(429|403|503)\b|too many requests|access denied|request blocked|just a moment/.test(probe.trim())) { await page.waitForTimeout(4000); continue; } // never record an error page as a survey page
    const finalUrl = page.url().replace(/[#?].*$/, '').replace(/\/$/, '');
    if (steps.some((x) => x.url.replace(/[#?].*$/, '').replace(/\/$/, '') === finalUrl)) continue; // redirected to a page already captured
    const s = await record(page, pk.k, `nav: ${pk.label}`);
    if (pk.k === 'pricing' && !steps.some((x) => x.n > 1 && x.mobileScreenshot)) {
      await mpage.goto(pk.href, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {}); await settle(mpage); await dismissBanners(mpage);
      await shot(mpage, path.join(outDir, `step-${s.n}-mobile.jpg`)); s.mobileScreenshot = `step-${s.n}-mobile.jpg`;
    }
    await page.waitForTimeout(1500); // polite pacing
  }

  // ---- 3. Signup funnel from home (or from pricing when the homepage has no call to action)
  await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }); await settle(page, 3500); await dismissBanners(page);
  const homeHasCta = await page.locator('a,button').filter({ hasText: PRIMARY }).evaluateAll((els) => els.some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; })).catch(() => false);
  let funnelStart = 'home';
  if (!homeHasCta) { const pr = steps.find((x) => x.kind === 'pricing'); if (pr) { await page.goto(pr.url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {}); await settle(page); await dismissBanners(page); funnelStart = 'pricing'; } }
  const tried = new Set(); let funnelClicks = 0; const tf = Date.now();
  for (let f = 0; f < 3; f++) {
    const cands = page.locator('a,button').filter({ hasText: PRIMARY });
    const total = Math.min(await cands.count().catch(() => 0), 12);
    let label = '', clicked = false;
    for (let k = 0; k < total && !clicked; k++) {
      const c = cands.nth(k);
      if (!(await c.isVisible().catch(() => false))) continue;
      label = (await c.innerText().catch(() => '')).trim().replace(/\s+/g, ' ').slice(0, 60);
      if (!label || tried.has(label) || /terms|conditions|policy|learn more|compare/i.test(label)) continue; tried.add(label); // never follow legal or comparison links
      clicked = await c.click({ timeout: 3000 }).then(() => true).catch(() => false);
      if (!clicked) clicked = await c.click({ timeout: 3000, force: true }).then(() => true).catch(() => false);
      if (!clicked) { const href = await c.getAttribute('href').catch(() => null); if (href && !disallowed(robots, new URL(href, page.url()).href)) clicked = await page.goto(new URL(href, page.url()).href, { waitUntil: 'domcontentloaded', timeout: 20000 }).then(() => true).catch(() => false); }
    }
    if (!clicked) { blockedReason = blockedReason ?? (total ? 'signup CTA not clickable' : 'no signup CTA found'); break; }
    const urlBefore = page.url().replace(/[#].*$/, '');
    funnelClicks++;
    if (!popups.length) await page.waitForURL((u) => u.href.replace(/#.*$/, '') !== urlBefore, { timeout: 6000 }).catch(() => {});
    await settle(page); await dismissBanners(page);
    const tp = popups.length ? popups[popups.length - 1] : page; // a button may open a new tab: follow it
    if (tp !== page) { await tp.waitForLoadState('domcontentloaded').catch(() => {}); await tp.waitForTimeout(1500); }
    const dialogOpen = await tp.locator('[role=dialog]:visible, dialog[open]').count().catch(() => 0);
    if (tp === page && page.url().replace(/[#].*$/, '') === urlBefore && !dialogOpen) { if (!signupEnd) signupEnd = { state: 'no-navigation', clicks: funnelClicks, from: funnelStart, clicked: label }; break; }
    const formUp = await tp.locator('input[type=password], input[type=email]').first().isVisible().catch(() => false);
    const body = (await tp.locator('body').innerText().catch(() => '')).slice(0, 3000);
    const wall = formUp || /captcha|verify you are human|are you a robot/i.test(body);
    const s = await record(tp, 'signup', `click: "${label}"`, true); // keep chrome: the form may live in a dialog or header
    s.elapsedMs = Date.now() - tf; s.clicks = funnelClicks;
    s.form = await describeForm(tp);
    signupEnd = { state: classifyEnd(s.form), url: s.url, clicks: funnelClicks, from: funnelStart, ...s.form };
    if (wall) { s.note = 'Stopped here: the page asks for an email or password. Nothing is typed.'; break; }
  }
  if (!signupEnd || signupEnd.state === 'no-navigation') { // app-first products often sign you up in a panel on the page itself
    await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {}); await settle(page, 3000); await dismissBanners(page);
    const f = await describeForm(page);
    if (f.alternatives.length || f.fields.length) signupEnd = { state: f.fields.length ? classifyEnd(f) : 'inline-signup-panel', from: 'home-panel', clicks: 0, ...f };
  }
  if (!signupEnd) signupEnd = { state: 'no-signup-path' };
} catch (e) { blockedReason = 'survey error: ' + String(e.message).slice(0, 140); }
await browser.close();

const survey = {
  tool: 'teardown-engine 0.1.3',
  site: { host: host0, url: startUrl, surveyedAt: new Date().toISOString().slice(0, 10) },
  mode: lite ? 'lite' : 'full', status: steps.length ? 'captured' : 'blocked',
  ...(blockedReason ? (steps.length ? { signupNote: blockedReason } : { blockedReason }) : {}),
  appFirst, marketingEntry, robotsRules: robots.length, durationSec: Math.round((Date.now() - t0) / 1000),
  signupEnd, steps, navMap, stack
};
fs.writeFileSync(path.join(outDir, 'survey.json'), JSON.stringify(survey, null, 2));
console.log(JSON.stringify({ out: outDir, status: survey.status, pages: steps.map((s) => `${s.n}:${s.kind}`), signup: signupEnd?.state, blockedReason: steps.length ? null : blockedReason ?? null, signupNote: steps.length ? blockedReason ?? null : null }, null, 1));
process.exit(survey.status === 'captured' ? 0 : 1);

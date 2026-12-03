#!/usr/bin/env node
// Teardown Engine: turn teardown.json + survey.json into teardown.md and a self-contained teardown.html.
//   node render.mjs <dir>
import fs from 'node:fs';
import path from 'node:path';
import { verify, SECTION_IDS } from './verify.mjs';

const dir = path.resolve(process.argv[2] ?? '');
if (!process.argv[2]) { console.error('usage: render.mjs <dir>'); process.exit(2); }
const problems = verify(dir);
if (problems.length) { for (const p of problems) console.error('FAIL', p); console.error('Refusing to render an unverified teardown.'); process.exit(1); }
const survey = JSON.parse(fs.readFileSync(path.join(dir, 'survey.json'), 'utf8'));
const td = JSON.parse(fs.readFileSync(path.join(dir, 'teardown.json'), 'utf8'));
const name = td.name ?? survey.site.host;
const titles = { positioning: 'Positioning', offerings: 'Offerings', pricing: 'Pricing', merchandising: 'Merchandising', platform: 'Platform and developers', design: 'Design', company: 'Company' };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const sections = SECTION_IDS.map((id) => td.sections.find((s) => s.id === id));
const hasShot = (f) => f && fs.existsSync(path.join(dir, f));

// ---- Markdown
const md = [];
md.push(`# ${name}`, '', `${survey.site.url} · surveyed ${survey.site.surveyedAt} · ${survey.steps.length} pages (${survey.mode})`, '');
md.push('## First look', '', td.firstLook, '');
md.push('## Site survey', '', '| # | Page | Kind | How we got there |', '|---|---|---|---|');
for (const s of survey.steps) md.push(`| ${s.n} | [${s.title.replace(/\|/g, '/')}](${s.url}) | ${s.kind} | ${s.via.replace(/\|/g, '/')} |`);
md.push('', `**Sign-up path.** ${td.signupPath}`, '');
md.push('## Site messaging', '');
for (const s of sections) {
  md.push(`### ${titles[s.id]}`, '', s.summary, '');
  for (const k of s.keyPoints) md.push(`- ${k}`);
  md.push('');
  if (s.table) { md.push(`| ${s.table.columns.join(' | ')} |`, `|${s.table.columns.map(() => '---').join('|')}|`); for (const r of s.table.rows) md.push(`| ${r.join(' | ').replace(/\n/g, ' ')} |`); md.push(''); }
  if (s.gaps?.length) { md.push('_Not found on the site:_ ' + s.gaps.join(' · '), ''); }
}
if (td.hypotheses?.length) {
  md.push('## Tests worth running', '', '_Hypotheses, not findings. Nothing here has been tested._', '');
  td.hypotheses.forEach((h, i) => md.push(`${i + 1}. **Observed:** ${h.observation}`, `   - **Hypothesis:** ${h.hypothesis}`, `   - **Test:** ${h.test}`, `   - **Metric:** ${h.metric} · **Guardrail:** ${h.guardrail}`));
  md.push('');
}
if (td.confidence) md.push('## Confidence', '', td.confidence, '');
md.push('---', `Generated with [Teardown Engine](https://github.com/mikeorme/teardown-engine). Every figure above was checked against the captured page text; interpretation is the model's. Public pages only, logged out.`);
fs.writeFileSync(path.join(dir, 'teardown.md'), md.join('\n') + '\n');

// ---- HTML
const css = `:root{--bg:#fbfaf7;--ink:#1d1d1b;--mut:#6a6a64;--line:#e2dfd6;--acc:#0b5d56}@media(prefers-color-scheme:dark){:root{--bg:#141412;--ink:#ecebe6;--mut:#9b9a92;--line:#2c2b27;--acc:#6fcfc4}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,sans-serif}main{max-width:860px;margin:0 auto;padding:32px 16px 64px}
h1{font-size:2rem;margin:0}h2{margin:2.2rem 0 .6rem;font-size:1.25rem}h3{margin:1.6rem 0 .3rem;font-size:1.05rem}.sub{color:var(--mut);margin:.2rem 0 1rem}
.strip{display:flex;gap:10px;overflow-x:auto;padding:4px 0 10px}.strip a{flex:0 0 auto}.strip img{height:150px;border:1px solid var(--line);border-radius:6px;display:block}
table{border-collapse:collapse;width:100%;font-size:.92rem;margin:.6rem 0}th,td{border-bottom:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}th{color:var(--mut);font-weight:600}
ul{padding-left:1.1rem}li{margin:.25rem 0}.gap{color:var(--mut);font-size:.9rem}.card{border:1px solid var(--line);border-radius:8px;padding:12px 14px;margin:10px 0}.foot{color:var(--mut);font-size:.85rem;margin-top:3rem}a{color:var(--acc)}`;
const h = [];
h.push(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(name)} teardown</title><style>${css}</style></head><body><main>`);
h.push(`<h1>${esc(name)}</h1><p class="sub"><a href="${esc(survey.site.url)}">${esc(survey.site.url)}</a> · surveyed ${esc(survey.site.surveyedAt)} · ${survey.steps.length} pages</p>`);
h.push(`<h2>First look</h2><p>${esc(td.firstLook)}</p>`);
h.push(`<h2>Site survey</h2><div class="strip">${survey.steps.filter((s) => hasShot(s.screenshot)).map((s) => `<a href="${esc(s.url)}" title="${esc(s.title)}"><img loading="lazy" src="${esc(s.screenshot)}" alt="Page ${s.n}: ${esc(s.title)}"></a>`).join('')}</div>`);
h.push(`<table><tr><th>#</th><th>Page</th><th>Kind</th></tr>${survey.steps.map((s) => `<tr><td>${s.n}</td><td><a href="${esc(s.url)}">${esc(s.title)}</a></td><td>${esc(s.kind)}</td></tr>`).join('')}</table><p><strong>Sign-up path.</strong> ${esc(td.signupPath)}</p>`);
h.push('<h2>Site messaging</h2>');
for (const s of sections) {
  h.push(`<h3>${titles[s.id]}</h3><p>${esc(s.summary)}</p><ul>${s.keyPoints.map((k) => `<li>${esc(k)}</li>`).join('')}</ul>`);
  if (s.table) h.push(`<table><tr>${s.table.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>${s.table.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`);
  if (s.gaps?.length) h.push(`<p class="gap">Not found on the site: ${s.gaps.map(esc).join(' · ')}</p>`);
}
if (td.hypotheses?.length) h.push(`<h2>Tests worth running</h2><p class="gap">Hypotheses, not findings. Nothing here has been tested.</p>${td.hypotheses.map((x) => `<div class="card"><strong>Observed:</strong> ${esc(x.observation)}<br><strong>Hypothesis:</strong> ${esc(x.hypothesis)}<br><strong>Test:</strong> ${esc(x.test)}<br><strong>Metric:</strong> ${esc(x.metric)} · <strong>Guardrail:</strong> ${esc(x.guardrail)}</div>`).join('')}`);
if (td.confidence) h.push(`<h2>Confidence</h2><p>${esc(td.confidence)}</p>`);
h.push(`<p class="foot">Generated with Teardown Engine. Every figure was checked against the captured page text; interpretation is the model's. Public pages only, logged out.</p></main></body></html>`);
fs.writeFileSync(path.join(dir, 'teardown.html'), h.join(''));
console.log(`wrote ${path.join(dir, 'teardown.md')} and teardown.html`);

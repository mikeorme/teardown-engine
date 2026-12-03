#!/usr/bin/env node
// Teardown Engine: the honesty check. Run it on a teardown directory before anything is published.
//
//   node verify.mjs <dir>        exit 0 = every checkable statement traces back to the captured pages
//
// Rules
//   1. teardown.json has the required shape (sections, summary, keyPoints, table widths).
//   2. Every claim quote appears verbatim in the page text it cites.
//   3. Every price, percentage, count and hex colour in a summary, key point, table cell or hypothesis
//      appears in the site's captured text or measured signals. Derived arithmetic is rejected on purpose:
//      if the site never printed "$100", the report may not say "$100".
import fs from 'node:fs';
import path from 'node:path';

export const SECTION_IDS = ['positioning', 'offerings', 'pricing', 'merchandising', 'platform', 'design', 'company'];

const norm = (t) => t.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();
const stripC = (t) => t.toLowerCase().replace(/(\d),(?=\d{3})/g, '$1').replace(/([$€£])\s+(?=\d)/g, '$1'); // "$" then "17" on separate lines, and 1,000 vs 1000
const specifics = (t) => stripC(t).match(/[$€£]\d[\d]*(?:\.\d+)?[kmb]?\b|\d+(?:\.\d+)?(?:%|¢)|\d+\.\d+|\b\d{3,}\b|#[0-9a-f]{6}/g) ?? [];

const has = (corpus, tok) => new RegExp('(?<![\\d.])' + tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?!\\d|\\.\\d*[1-9]|[kmb]\\b)').test(corpus); // whole-figure match: $9 must not match $99 or $9.50, but $15 may match $15.00 and $100 must not match $100K
export function verify(dir) {
  const problems = [];
  const fail = (m) => problems.push(m);
  const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  if (!fs.existsSync(path.join(dir, 'survey.json'))) return ['survey.json missing: run survey.mjs first'];
  if (!fs.existsSync(path.join(dir, 'teardown.json'))) return ['teardown.json missing: write the teardown first'];
  const survey = read('survey.json'), td = read('teardown.json');

  // ---- shape
  if (typeof td.firstLook !== 'string' || td.firstLook.length < 20) fail('firstLook must be a plain-language sentence or two');
  if (!td.signupPath || typeof td.signupPath !== 'string') fail('signupPath is required (what actually happened, in words)');
  const secs = Array.isArray(td.sections) ? td.sections : [];
  for (const id of SECTION_IDS) if (!secs.some((s) => s.id === id)) fail(`section "${id}" is missing`);
  for (const s of secs) {
    if (!SECTION_IDS.includes(s.id)) fail(`unknown section id "${s.id}"`);
    if (!s.summary || s.summary.length < 20) fail(`${s.id}: summary missing`);
    if (!Array.isArray(s.keyPoints) || s.keyPoints.length < 1) fail(`${s.id}: keyPoints missing`);
    if (s.table) { if (!Array.isArray(s.table.columns) || !Array.isArray(s.table.rows)) fail(`${s.id}: table needs columns and rows`); else for (const r of s.table.rows) if (r.length !== s.table.columns.length) fail(`${s.id}: table row width ${r.length} != ${s.table.columns.length} columns`); }
  }

  // ---- evidence
  const nSteps = (survey.steps ?? []).length;
  const pageText = {};
  for (const st of survey.steps ?? []) { const p = path.join(dir, st.textFile); if (fs.existsSync(p)) pageText[st.n] = norm(fs.readFileSync(p, 'utf8')); else fail(`missing page text ${st.textFile}`); }
  for (const c of td.claims ?? []) {
    if (!(c.step >= 1 && c.step <= nSteps)) { fail(`claim cites step ${c.step}, which does not exist`); continue; }
    if (!c.text || !pageText[c.step]?.includes(norm(c.text))) fail(`claim not found verbatim on page ${c.step}: "${(c.text ?? '').slice(0, 70)}"`);
  }
  const corpus = stripC(Object.values(pageText).join(' ') + ' ' + JSON.stringify((survey.steps ?? []).map((s) => s.signals ?? {})) + ' ' + JSON.stringify(survey.navMap ?? []));
  const check = (where, str) => { for (const tok of specifics(String(str))) if (!has(corpus, tok)) fail(`${where} cites "${tok}", which is not in the captured pages or signals: "${String(str).slice(0, 70)}"`); };
  check('firstLook', td.firstLook ?? ''); check('signupPath', td.signupPath ?? '');
  for (const s of secs) for (const str of [s.summary, ...(s.keyPoints ?? []), ...(s.table?.rows?.flat() ?? []), ...(s.gaps ?? [])]) check(s.id, str);
  for (const h of td.hypotheses ?? []) for (const k of ['observation', 'hypothesis', 'test', 'metric', 'guardrail']) { if (!h[k]) fail(`hypothesis missing "${k}"`); else check('hypothesis', h[k]); }
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2];
  if (!dir) { console.error('usage: verify.mjs <dir>'); process.exit(2); }
  const problems = verify(path.resolve(dir));
  for (const p of problems) console.error('FAIL', p);
  console.log(problems.length ? `${problems.length} problem(s): fix the teardown, do not weaken the check` : 'ok: every checkable statement traces to the captured pages');
  process.exit(problems.length ? 1 : 0);
}

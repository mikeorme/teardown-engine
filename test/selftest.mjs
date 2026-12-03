// The verifier is the product's promise, so it gets tests: a good teardown passes, and each way of
// cheating (invented price, invented quote, derived arithmetic, missing section, ragged table) fails.
//   node test/selftest.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { verify } from '../plugins/teardown/scripts/verify.mjs';

const src = path.resolve(import.meta.dirname, '../examples/loopwork');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'teardown-test-'));
const good = JSON.parse(fs.readFileSync(path.join(src, 'teardown.json'), 'utf8'));
let failures = 0;
const expect = (name, td, wantFail) => {
  const dir = path.join(tmp, name.replace(/\W+/g, '-'));
  fs.cpSync(src, dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'teardown.json'), JSON.stringify(td));
  const problems = verify(dir);
  const ok = wantFail ? problems.some((p) => p.includes(wantFail)) : problems.length === 0;
  console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : JSON.stringify(problems.slice(0, 3)));
  if (!ok) failures++;
};
const mutate = (fn) => { const c = structuredClone(good); fn(c); return c; };
const sec = (c, id) => c.sections.find((s) => s.id === id);

expect('the shipped example passes', good, null);
expect('an invented price is rejected', mutate((c) => { sec(c, 'pricing').keyPoints.push('Pro costs $249 a month.'); }), '$249');
expect('derived arithmetic is rejected', mutate((c) => { sec(c, 'pricing').keyPoints.push('Pro costs $300 more than Starter.'); }), '$300');
expect('a figure that is only a prefix of a real one is rejected ($9 vs $99)', mutate((c) => { sec(c, 'pricing').keyPoints.push('Starter costs $9 a month.'); }), '$9')
expect('a figure is rejected when the page shows more decimals ($399 vs $399.50)', mutate((c) => { sec(c, 'pricing').keyPoints.push('Pro costs $3 a month.'); }), '$3')
expect('an invented percentage is rejected', mutate((c) => { sec(c, 'merchandising').summary += ' It reports 41% higher conversion.'; }), '41%');
expect('an invented hex colour is rejected', mutate((c) => { sec(c, 'design').keyPoints.push('Accent is #123456.'); }), '#123456');
expect('an invented quote is rejected', mutate((c) => { c.claims.push({ step: 1, text: 'We are the best in the world', note: 'x' }); }), 'not found verbatim');
expect('a quote cited to the wrong page is rejected', mutate((c) => { c.claims[1].step = 1; }), 'not found verbatim');
expect('a claim citing a missing page is rejected', mutate((c) => { c.claims.push({ step: 99, text: 'x', note: 'x' }); }), 'does not exist');
expect('a missing section is rejected', mutate((c) => { c.sections = c.sections.filter((s) => s.id !== 'company'); }), '"company" is missing');
expect('a ragged table is rejected', mutate((c) => { sec(c, 'pricing').table.rows[0].pop(); }), 'table row width');
expect('a missing sign-up path is rejected', mutate((c) => { delete c.signupPath; }), 'signupPath');
expect('an incomplete hypothesis is rejected', mutate((c) => { delete c.hypotheses[0].guardrail; }), 'guardrail');
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failures ? `${failures} failing` : 'all passed');
process.exit(failures ? 1 : 0);

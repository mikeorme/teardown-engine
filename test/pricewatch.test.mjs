// Pricing Watch tests. Uses an invented company ("Acme") so no real company is described by fixture data.
//   node test/pricewatch.test.mjs
import { diffSnapshots, verifyCommentary, robotsVerdict } from '../plugins/pricewatch/scripts/pw.mjs';

let failures = 0;
const t = (name, ok, detail = '') => { console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : detail); if (!ok) failures++; };
const snap = (o = {}) => ({ id: 'acme', url: 'https://acme.example/pricing', capturedAt: '2026-01-01', planCards: 3, headings: ['Simple pricing'], ctas: ['Start free trial'], badges: ['MOST POPULAR'], promos: [], billingToggles: ['Monthly', 'Yearly'],
  lines: ['Starter', '$29 /month', 'Pro $399 /month', 'Business $899 /month', 'Start free trial', 'Cancel any time'], ...o });

const base = snap();
t('identical snapshots report no change', diffSnapshots(base, snap({ capturedAt: '2026-01-08' })).significance === 'none');

const up = diffSnapshots(base, snap({ capturedAt: '2026-01-08', lines: ['Starter', '$29 /month', 'Pro $449 /month', 'Business $899 /month', 'Start free trial', 'Cancel any time'] }));
t('a changed price is detected as repriced, with old and new', up.significance === 'major' && up.repriced.length === 1 && up.repriced[0].from[0].startsWith('$399') && up.repriced[0].to[0].startsWith('$449'), JSON.stringify(up.repriced));

const gone = diffSnapshots(base, snap({ capturedAt: '2026-01-08', lines: ['Starter', '$29 /month', 'Pro $399 /month', 'Start free trial', 'Cancel any time'] }));
t('a removed plan price line is detected', gone.pricesRemoved.some((l) => l.includes('$899')), JSON.stringify(gone.pricesRemoved));

const promo = diffSnapshots(base, snap({ capturedAt: '2026-01-08', promos: ['Limited time: 20% off annual plans'], billingToggles: ['Monthly'] }));
t('a promo added and a billing toggle removed are minor changes', promo.significance === 'minor' && promo.promos.added.length === 1 && promo.billingToggles.removed.includes('Yearly'));

const copy = diffSnapshots(base, snap({ capturedAt: '2026-01-08', lines: [...base.lines, 'Trusted by teams everywhere'] }));
t('a copy-only change is not called a price change', copy.significance === 'copy-only');

const noisy = diffSnapshots(base, snap({ capturedAt: '2026-01-08', lines: Array.from({ length: 60 }, (_, i) => `Review number ${i} says something`) }));
t('a page that rewrites itself gets a noise warning', !!noisy.noiseWarning);

const next = snap({ capturedAt: '2026-01-08', lines: ['Pro $449 /month'] });
const good = { headline: 'Pro moved from $399 to $449', items: [{ observation: 'Pro now shows $449 a month.', soWhat: 'Reads as a price increase; the reason is not on the page.' }] };
t('commentary that quotes real prices passes', verifyCommentary('acme', 'd', good, base, next).length === 0);
t('commentary with derived arithmetic fails', verifyCommentary('acme', 'd', { headline: 'Pro up by $50', items: [] }, base, next).length === 1);
t('commentary with an invented percentage fails', verifyCommentary('acme', 'd', { headline: 'Pro up', items: [{ observation: 'A 12.5% rise.', soWhat: 'x' }] }, base, next).length === 1);
t('a prefix of a real price is rejected ($39 vs $399)', verifyCommentary('acme', 'd', { headline: 'Pro at $39', items: [] }, base, next).length === 1);
t('a price shown with trailing zeros still matches ($29 vs $29.00)', verifyCommentary('acme', 'd', { headline: 'Starter at $29', items: [] }, snap({ lines: ['Starter $29.00 /month'] }), snap({ lines: ['Starter $29.00 /month'] })).length === 0);
t('commentary without a headline fails', verifyCommentary('acme', 'd', { items: [] }, base, next).length === 1);

// robots.txt (RFC 9309)
const allowList = 'User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /$\nAllow: /pricing\nAllow: /*/pricing\nDisallow: /\n';
t('an allow-list robots.txt allows an explicitly allowed page (the chatgpt.com shape)', robotsVerdict(allowList, '/pricing/') === true && robotsVerdict(allowList, '/en-US/pricing') === true);
t('an allow-list robots.txt still blocks everything else', robotsVerdict(allowList, '/account') === false);
t('the longest matching rule wins', robotsVerdict('User-agent: *\nDisallow: /a\nAllow: /a/public', '/a/public/x') === true && robotsVerdict('User-agent: *\nDisallow: /a\nAllow: /a/public', '/a/private') === false);
t('on a tie, Allow wins', robotsVerdict('User-agent: *\nDisallow: /x\nAllow: /x', '/x') === true);
t('consecutive User-agent lines share one group', robotsVerdict('User-agent: Foo\nUser-agent: *\nDisallow: /secret', '/secret') === false);
t('a group naming our own agent beats the * group', robotsVerdict('User-agent: *\nDisallow: /\n\nUser-agent: PricingWatch\nAllow: /', '/pricing') === true);
t('wildcards and end anchors work', robotsVerdict('User-agent: *\nDisallow: /*?q=\nDisallow: /end$', '/s?q=1') === false && robotsVerdict('User-agent: *\nDisallow: /end$', '/ending') === true);
t('no robots rules means allowed', robotsVerdict('', '/anything') === true);

console.log(failures ? `${failures} failing` : 'all passed');
process.exit(failures ? 1 : 0);

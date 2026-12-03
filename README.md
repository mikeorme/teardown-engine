# Teardown Engine

Two Claude Code plugins for competitive work that has to be right: **teardown** (survey a site, write it up) and **pricewatch** (watch a pricing page, report what changed). Both share one rule: no number in a report that isn't in the saved pages.

A Claude Code plugin that tears down a public website the way a product marketer would, and **refuses to publish a number it didn't read on the page**.

```
/teardown:site stripe.com
```

It visits the site's own navigation (pricing, products, developers, customers, company), clicks the primary sign-up button without typing anything, and writes a report on positioning, offerings, pricing, merchandising, platform, design and company, plus a few testable hypotheses.

![A teardown of Loop Subscriptions](docs/demo.png)

[Read the full demo teardown](examples/loopwork/teardown.md) (a real run against loopwork.co, with screenshots and the captured page text in [`examples/loopwork`](examples/loopwork)).

## Why this exists

An LLM asked to "analyse a competitor's pricing" will write fluent, confident prose, and some of it will be invented. For competitive work that is worse than no report, because someone will repeat the number in a meeting.

Teardown Engine splits the job so the invention has nowhere to hide:

1. **Survey** (a script, no model): a headless browser reads the site and saves every page's text, screenshots and measured design signals.
2. **Write** (the model): Claude writes the teardown from those saved pages only.
3. **Verify** (a script, no model): every price, percentage, count and hex colour in the report must appear in the captured pages, and every quoted phrase must appear word for word on the page it cites. Derived arithmetic is rejected on purpose: if the site never printed "$261", the report may not say "$261".
4. **Render** refuses to run on a report that fails verification.

The verifier has its own tests (`npm test`): an invented price, an invented quote, a quote cited to the wrong page, derived arithmetic, a missing section and a ragged table are each planted in a copy of the example and must each be caught.

## Install

```
/plugin marketplace add mikeorme/teardown-engine
/plugin install teardown@teardown-engine
```

First run installs Playwright and a Chromium build next to the plugin's scripts (about 150 MB, needs Node 18+). Then:

```
/teardown:site https://example.com          # about 14 pages, 2 to 4 minutes
/teardown:site https://example.com --lite   # about 6 pages
```

Output lands in `teardowns/<host>/`: `teardown.html` (open it), `teardown.md` (paste it), `teardown.json`, `survey.json`, `page-N.txt` and `step-N.jpg`.

## Pricing Watch: what changed on their pricing page

```
/plugin install pricewatch@teardown-engine
/pricewatch:add https://example.com/pricing --label "Example"
/pricewatch:check        # weekly, or whenever you ask "what changed?"
```

`add` stores a baseline snapshot under `./pricewatch/`. `check` re-snapshots every watched page and diffs it against the last one with a deterministic script: **repriced** lines (same sentence, new number), added or removed price lines, promos, badges, billing toggles, plan-card count, headings and calls to action. Claude then writes a short "what it may mean" for pages that moved, and the same verifier idea applies: any price or percentage in the commentary must appear in the old or new snapshot, so "Pro went from $349 to $399" passes and "a $50 increase" does not.

Limits: one page per watched URL; pages that rotate content (testimonials, banners) are flagged as noisy rather than over-read; blocked or empty pages are reported, never saved as a "change". Snapshots are plain JSON, so keep `./pricewatch/` in git and read the history with your own tools. Both plugins carry their own copy of the browser code so each installs on its own.

## What it reads and what it won't do

- Public pages, logged out. It never creates an account, types into a form, or buys anything. The sign-up step is observed (what the form asks for, which alternatives it offers, what consent text appears) and then it stops.
- It honours `robots.txt` for every page it chooses to visit, paces its requests, identifies itself in the user agent (`TeardownEngine/0.1`), and caps itself at 16 pages.
- Products that open straight into the app (no marketing navigation) are detected. The survey finds the marketing site on its own through the sitemap and common paths such as `/hub`, and the report judges the product's own screen and its marketing separately.
- If a site rate-limits or blocks it, it records that and stops; it does not work around it.
- Keep your own employer's internal material out of any teardown. The tool only reads what a stranger could see.

## What it can't tell you

- It reports what the pages say, not how customers react. Hypotheses are marked untested; the report ends with what the survey proves versus what needs real customer or market evidence.
- Pages behind a login, a bot wall or heavy client-side rendering may come back thin. A thin survey is reported as thin.
- Design findings are measurements (type sizes, colours, plan cards, badges, billing toggles) plus labelled judgement, not a usability study.
- Public pages change. Every teardown carries its survey date.

## Layout

```
.claude-plugin/marketplace.json      the marketplace
plugins/teardown/
  .claude-plugin/plugin.json
  skills/site/SKILL.md               the workflow Claude follows (/teardown:site)
  scripts/survey.mjs                 Playwright discovery survey
  scripts/verify.mjs                 the honesty check
  scripts/render.mjs                 teardown.md + teardown.html
  scripts/setup.mjs                  one-time dependency install
plugins/pricewatch/
  skills/add, skills/check           /pricewatch:add, /pricewatch:check
  scripts/pw.mjs                     snapshot, diff, verify commentary, digest
examples/loopwork/                   a real run, end to end
test/selftest.mjs                    planted-error tests for the verifier
```

## Origin and roadmap

The survey engine comes from the [Merchant Growth Lab](https://mikeorme.github.io/merchant-growth-lab/), a personal project that has surveyed and written up merchant-growth sites daily. This repo packages that method as a plugin anyone can run on their own targets.

Next: a side-by-side comparison of two teardowns, scheduled weekly digests, and an agent-readiness lens (can an AI agent find the price and buy?).

## Development

```
npm test        # planted-error tests for both plugins + claude plugin validate
```

MIT licensed. Issues and pull requests welcome.

**Third-party content.** `examples/loopwork` includes the captured text and screenshots of a public website, kept only as the evidence the demo's checks run against. It belongs to its owner; if you represent Loop and want it removed, open an issue and it will be.

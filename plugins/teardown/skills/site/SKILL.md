---
name: site
description: Tear down a public website the way a product marketer would. Visits the site's own navigation (pricing, products, developers, customers, company), walks the signup path without typing anything, then writes an evidence-checked report on positioning, offerings, pricing, merchandising, platform, design and company. Use when asked to "tear down", "survey", "audit the messaging of" or "do a competitive read on" a company's website.
argument-hint: <url> [--lite]
---

# /teardown:site

Produce a teardown of the public website at `$ARGUMENTS`. The point of this tool is that **every figure in the report is traceable to a page it actually read**. A fluent report that invents one price is worse than no report. Follow the steps in order.

`SCRIPTS` below means `${CLAUDE_PLUGIN_ROOT}/scripts`. If that variable is empty in your shell, use the `scripts/` folder next to this skill's plugin.

## Ground rules

- Public pages, logged out, only. Never create an account, type into a form, buy, or follow a login.
- Do not tear down the user's own employer using internal material. This tool reads the public site only; if the user mentions internal documents or comms, leave them out.
- If the site blocks the survey (bot wall, rate limit), say so and stop. Do not work around it.

## 1. Set up (first run only)

```bash
node "$SCRIPTS/setup.mjs"
```

## 2. Survey

```bash
node "$SCRIPTS/survey.mjs" "<url>" --out teardowns/<host>        # ~14 pages, about 2-4 minutes
node "$SCRIPTS/survey.mjs" "<url>" --out teardowns/<host> --lite # ~6 pages, when the user wants it quick
```

It writes `survey.json` (pages, nav map, measured design and merchandising signals, sign-up outcome), `page-N.txt` (the text of each page) and `step-N.jpg`. If `status` is `blocked`, report that and stop. If fewer than 3 pages were captured and `appFirst` is not true, report that and stop.

Some products open straight into the app instead of a marketing page. The survey detects this (`appFirst: true` in `survey.json`), looks for the marketing site itself (via the sitemap and conventional paths such as `/hub`, `/product`, `/pricing`), and records what the product shows a first-time visitor (`appSurface` on the home step). `marketingEntry` says where the marketing site was found, if it was.

## 3. Read before you write

Read `survey.json`, then every `page-N.txt`. Look at the home screenshot and the pricing screenshot if you can. Do not write from memory of the company: write from these files. Anything you "know" about the company that is not on these pages does not go in the report.

## 3b. If `appFirst` is true: judge the product by its value proposition

A product-first site has two surfaces and a stranger meets the first one first. Treat them separately and say which is which.

- **The product's own screen** (home step: the page text and `appSurface`: prompt-box text, buttons, sign-up options). Ask what a first-time visitor can tell about what it does, who it is for, and what to do next, without any marketing. Put this in `firstLook`, and in `positioning` under a point that starts "On its own screen:".
- **The marketing site** (`marketingEntry` and the pages found from it). Put what it claims in `positioning`, `offerings`, `pricing`, `platform` and `company` as usual, under points that start "On the marketing site:". Where the two disagree or one is silent (for example the app never mentions its price), say so: that gap is often the most useful finding.
- **Sign-up** may be an inline panel rather than a button (`signupEnd.state` of `inline-signup-panel`, or `email-capture` reached from the pricing page). Describe what the panel offers (providers, email) and what it does not say (price, plan, what you get).
- If no marketing site was found (`marketingEntry` is null), write the teardown from the app surface alone, put "no public marketing site found" under `gaps` in every section that depends on one, and lower `confidence` accordingly.

## 4. Write `teardowns/<host>/teardown.json`

```json
{
  "name": "Company name",
  "firstLook": "One or two plain sentences: what a new visitor would think this is, who it is for, and what they are asked to do next. Judge the page, not the brief.",
  "signupPath": "What actually happened when the primary CTA was clicked: where it led, what it asked for (fields, alternatives, consent lines), how many clicks. If the click went nowhere, say so.",
  "sections": [
    { "id": "positioning", "summary": "...", "keyPoints": ["..."], "table": { "columns": ["..."], "rows": [["..."]] }, "gaps": ["what the site does not say"] }
  ],
  "claims": [ { "step": 1, "text": "exact words copied from page 1", "note": "why it matters" } ],
  "hypotheses": [ { "observation": "...", "hypothesis": "...", "test": "...", "metric": "...", "guardrail": "..." } ],
  "confidence": "What this survey proves versus what needs customer or market evidence."
}
```

**Sections.** Exactly these seven ids: `positioning`, `offerings`, `pricing`, `merchandising`, `platform`, `design`, `company`. Each needs a `summary` (2 to 3 sentences) and at least one `keyPoint`. `table` is optional: use it for plans and prices, product lists, nav structure. `gaps` lists what a buyer would want and could not find (be specific: "no price for the Enterprise plan", "no public API reference").

**Rules the verifier enforces. Write to them.**
1. Every price, percentage, count (3+ digits) and hex colour must appear in a captured page or in `survey.json`. Do not add, subtract or round: if the site shows `$29` and `$290`, you may not write "$261 saved". Describe the relationship in words instead ("roughly ten months for twelve").
2. Every `claims[].text` must be copied exactly from the cited page. Use at most 5. A claim is for a phrase the reader should see in the company's own words, not a source for every sentence.
3. No section is empty. If the site really has no public pricing, say so in the summary and list it under `gaps`.

**Voice.** Plain sentences a busy marketer can scan. No quotes scattered through the prose, no citations in the text, no "robust", "seamless" or "leverage". Say what the page says, then say what that means for a buyer or a competitor.

**Design and merchandising** come from the measured `signals` in `survey.json` (type sizes, colours, plan cards, badges, billing toggles, promos) and the screenshots. Report measurements as measurements. Subjective design judgements go in `summary`, labelled as judgement ("reads as...").

**Hypotheses (1 to 4).** Where the pages show a commercial ambiguity or a missed opportunity, state it as something to test, not a finding. Each needs an observation (from the pages), a hypothesis, the simplest test, the primary metric and a guardrail metric. Do not invent savings, scarcity or results. These are for the reader to decide on; mark them as untested.

## 5. Verify, then render

```bash
node "$SCRIPTS/verify.mjs" teardowns/<host>
node "$SCRIPTS/render.mjs" teardowns/<host>
```

If `verify` fails, fix the **report** to match the pages. Never edit the page text or weaken the check. Re-run until it passes. `render` refuses to run on an unverified teardown and writes `teardown.md` and `teardown.html` beside the screenshots.

## 6. Report back

Give the user: the first-look sentence, the three most useful findings, the biggest gap, the path to `teardown.html`, and anything the survey could not reach (login walls, pages that blocked it, a sign-up click that went nowhere). Offer a comparison against a second site only if they ask.

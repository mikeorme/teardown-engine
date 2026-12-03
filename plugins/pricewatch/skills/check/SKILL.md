---
name: check
description: Re-check every page on the Pricing Watch watchlist, diff each against its last snapshot, and write a change digest (repriced plans, new or removed promos, badges, billing toggles, call to action and headline changes). Use when asked "what changed on their pricing", "check my competitors' pricing", or for a weekly pricing roundup.
argument-hint: (no arguments)
---

# /pricewatch:check

`SCRIPTS` means `${CLAUDE_PLUGIN_ROOT}/scripts`. Work from the folder that holds `./pricewatch/`.

## 1. Snapshot and diff (deterministic, no judgement)

```bash
node "$SCRIPTS/pw.mjs" check
```

This writes `pricewatch/reports/<today>/changes.json`. Pages with no previous snapshot get a baseline; pages that look blocked are reported and skipped. A page's `significance` is `major` (a price moved or appeared), `minor` (promo, badge, billing toggle, plan card, CTA or headline), `copy-only`, or `none`.

If `noiseWarning` is set the page probably rotates content (testimonials, banners). Say so; do not over-read the line list.

## 2. Write commentary for pages that changed

Read `changes.json`. For each page whose significance is not `none`, and which is not a baseline or error, write `pricewatch/reports/<today>/<id>.commentary.json`:

```json
{
  "headline": "Pro went up; annual toggle removed",
  "items": [
    { "observation": "What changed, in one sentence, using only what the diff shows.", "soWhat": "What it means for a competitor or buyer, labelled as interpretation (\"reads as\", \"may\")." }
  ],
  "tests": [
    { "hypothesis": "...", "metric": "...", "guardrail": "..." }
  ]
}
```

Rules, enforced by the verifier:
- Every price, percentage and count (3+ digits) you write must appear in the old or new snapshot of that page. Do not compute differences or percentage changes: write "from $399 to $449", not "$50 more" or "a 12.5% increase".
- Describe what changed, then what it may mean. A price change is a fact; the reason for it is a hypothesis. Never state a reason as fact.
- Keep it short: one to four items per page. `tests` are optional and always untested ideas.
- Do not invent competitors' strategy. If the diff is only copy, say it is copy.

## 3. Verify and publish the digest

```bash
node "$SCRIPTS/pw.mjs" verify
node "$SCRIPTS/pw.mjs" digest
```

If verify fails, fix the commentary to match the snapshots; never weaken the check. The digest is `pricewatch/reports/<today>/digest.md`.

## 4. Report back

Lead with the most significant change across all pages (or "nothing moved"), then list each page in one line. Mention any page that could not be checked and why. Suggest scheduling `/pricewatch:check` weekly if the user has not set that up.

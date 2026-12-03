# Changelog

## pricewatch 0.1.2 (2026-12-02)

**Fixed: a failed `add` left an empty snapshot folder** (issue #4). Found while adding 100 pricing pages: each bot-walled page was correctly refused and dropped from the watchlist, but its `snapshots/<id>/` folder stayed behind.

- A failed first `add` now removes the page's snapshot folder as well as its watchlist entry.
- Regression test: `test/pricewatch-add.test.mjs` runs `add` against a local fake bot wall (it fails on 0.1.1).

## teardown 0.1.3 and pricewatch 0.1.1 (2026-12-02)

**Fixed: robots.txt Allow rules were ignored** (issue #3). `/pricewatch:add https://chatgpt.com/pricing/` was refused as "disallowed by robots.txt", but chatgpt.com's robots.txt is an allow-list that ends in a blanket `Disallow: /` and explicitly allows `/pricing`. Both plugins only read `Disallow` lines.

- robots.txt is now parsed per RFC 9309: Allow and Disallow, consecutive `User-agent` lines as one group, a group naming our own agent beats `*`, the longest matching pattern wins, Allow wins a tie, `*` and `$` supported.
- pricewatch: a failed `add` no longer leaves a dead entry (a page with no baseline) in the watchlist.
- Tests: 8 robots cases in `test/pricewatch.test.mjs`; the fake-site survey test now serves an allow-list robots.txt (it fails on 0.1.2).

## teardown 0.1.2 (2026-12-02)

**Fixed: the company page could be a blog post in another locale** (issue #2). Found on the first real app-first survey (perplexity.ai picked `/ar-SA/hub/blog/about-the-...` as its company page).

- Any path containing `/blog/`, `/articles/` or `/news/` is now a resource page, wherever it sits.
- Locale-prefixed paths (`/ar-SA/...`, `/fr/...`) are skipped unless the starting page is itself locale-prefixed.
- Regression check added to `test/survey.test.mjs`.

## teardown 0.1.1 (2026-12-02)

**Fixed: app-first sites were surveyed as 1 or 2 pages** (issue #1). A product whose home page is the app itself (Perplexity is the example that exposed it) has almost no navigation, so the survey had nothing to follow and the skill stopped.

- The survey now detects app-first sites (thin navigation or a very short home page).
- It looks for the marketing site on its own: sitemap.xml (including robots.txt `Sitemap:` lines and one level of sitemap index), then conventional entry paths (`/hub`, `/product`, `/platform`, `/pricing`, `/about` and others). A candidate must return the page it was asked for, with real content, not a bounce to login or the app.
- It surveys the marketing site from there, using the same quotas as a normal site.
- It records what the product shows before sign-up (`appSurface`: prompt-box text, buttons, sign-up panel) and recognises an inline sign-up panel (`inline-signup-panel`).
- The skill now tells Claude to judge such products by their value proposition on two separate surfaces (the product's own screen, and the marketing site) and to call out where they disagree.
- Brand matching no longer breaks on IP addresses and single-label hosts (needed for the local test server).
- New regression test: `test/survey.test.mjs` runs the survey against a local fake app-first site. It fails on 0.1.0 (7 checks) and passes on 0.1.1.

Result on the original failing case: perplexity.ai went from 2 pages to 13, with the marketing site found at `/hub` automatically.

## 0.1.0 (2026-12-02)

First release: `teardown` (`/teardown:site`) and `pricewatch` (`/pricewatch:add`, `/pricewatch:check`).

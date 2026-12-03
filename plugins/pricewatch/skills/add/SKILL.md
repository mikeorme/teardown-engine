---
name: add
description: Add a competitor's public pricing page to the Pricing Watch watchlist and record its baseline snapshot. Use when asked to "watch", "track" or "monitor" a company's pricing or plans page.
argument-hint: <pricing-page-url> [label]
---

# /pricewatch:add

Add one public pricing page to the watchlist. `SCRIPTS` means `${CLAUDE_PLUGIN_ROOT}/scripts`.

1. First run only: `node "$SCRIPTS/setup.mjs"`
2. Pick the page that shows plans and prices (usually `/pricing`). If the user gave a homepage, ask which URL shows prices rather than guessing, unless the homepage obviously links to one you can confirm.
3. Run `node "$SCRIPTS/pw.mjs" add "<url>" --label "<Company>"`. It stores files under `./pricewatch/` in the current folder.
4. Report what was recorded: lines captured, how many plan cards were detected. If the script says the page looks blocked, empty or disallowed by robots.txt, say so and stop. Do not work around it.

Public pages only, logged out, one request per page. Never log in or try to see prices behind a form.

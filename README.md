# SalesIQ LiveChat

A personal, LiveChat-inspired view for the FACEIT Zoho SalesIQ workspace. This is an independent browser customization, not an official Zoho or LiveChat product.

## Install

1. Install [Tampermonkey from its official site](https://www.tampermonkey.net/) (works in Chrome and Chromium-based browsers such as Aside, Brave, and Edge). Right-click the Tampermonkey extension icon → **Manage extension** → enable **Allow User Scripts** ([official instructions](https://www.tampermonkey.net/faq.php?q=Q209)).
2. Click [**Install SalesIQ LiveChat**](https://github.com/humphreyyy/salesiq-livechat/raw/refs/heads/main/salesiq-livechat.user.js) (no GitHub sign-in required). Tampermonkey will open its installation screen; if the browser displays raw source instead, open **Tampermonkey Dashboard → Utilities → Install from URL** and paste that link.
3. Reload SalesIQ and open **Chats**. Use **LiveChat view** at the bottom right to adjust settings or filter loaded chats.

The script runs only at `https://salesiq.zoho.eu/faceit/*` and stays inactive on `/settings/` and non-chat views.

## Current features

- **Right sidebar priority**: Match Copilot appears first at the top of `#relinfo` above the visitor profile, with custom FACEIT fields shown above visitor metadata and a tighter label column so values wrap cleanly.
- **Compact left workspace**: Collapsible `58px` icon rail (expandable via `»` / `« Sidebar`), slide-out far-left navigation (`☰ Menu`), single circular view switcher, and a floating **Operators** popup.
- **Bot vs. Human split**: Separates bot-handled chats into **Bot chats** and a **Humans / Bots** segmented bar so **Active chats** stays focused on live human support.
- **1-click Close split button**: Splits the composer `Close ⌄` action into `[ Close | ⌄ ]` so clicking **Close** triggers *Close immediately* in one click while keeping timer options on `⌄`.
- **5-minute idle highlight & direct close overlay**: Highlights active chats with ≥ 5 minutes of inactivity and overlays a `Idle Nm` badge + `× Close` pill in the chat list while keeping the player name, chat ID, and timestamp clearly visible.
- **Native theme & controls**: Preserves SalesIQ's native dark/light theme, offers 13–18px message sizing, compact row density, case-insensitive filtering over **currently loaded** chats, and one-click reset/disable.

Layout reordering uses CSS visual ordering without moving Vue-owned widget nodes or mutating native text nodes, keeping embedded iframes and SalesIQ controls intact. This script changes UI presentation and client-side shortcuts only; backend chat routing, notifications, and permissions remain under SalesIQ's control.

## Automatic updates

The userscript declares `@version`, `@updateURL` and `@downloadURL` using [Tampermonkey's supported update mechanism](https://www.tampermonkey.net/documentation.php?q=update_url). Both URLs point to public **github.com** raw routes on `main`, so no GitHub account, token, or sign-in is needed.

In Tampermonkey, leave **Check for updates** enabled for this script and set an update interval other than Never. Updates arrive automatically after a **higher version is pushed to `main`**, or immediately via **Check for userscript updates** in Tampermonkey.

## Publish a change

Edit `salesiq-livechat.user.js`, then run with Node.js 22 or later:

```sh
npm run release -- 0.2.1
npm run check
npm test
git add salesiq-livechat.user.js salesiq-livechat.meta.js package.json
git commit -m "Release 0.2.1"
git push origin main
```

The release command updates the userscript, metadata and package version together. The repository check verifies syntax, matching metadata, version consistency, domain scope and stable update URLs. CI runs these checks on pushes and pull requests. There is no compilation or dependency installation step.

## Privacy and recovery

The running script makes no network requests and has no remote dependencies. It reads rendered chat rows only to apply the in-memory filter. It saves only view preferences in Tampermonkey storage; it does not save chat text, customer profiles, drafts or credentials.

Turn off **Enable usability tools**, use Tampermonkey's **Toggle LiveChat view** menu command, or disable the script and reload SalesIQ. If an interface change causes a problem, open an issue with the route and browser version. Remove customer information before adding screenshots.

## Local preview

Serve this folder, for example with `python -m http.server 8765 --bind 127.0.0.1`, then open `http://127.0.0.1:8765/tests/preview.html`. It uses synthetic messages and the same userscript, with mock preference storage. Its browser checks cover filtering, toggles, persistence, rerenders, navigation and duplicate injection; it does not simulate sending live chats.

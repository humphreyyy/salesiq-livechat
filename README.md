# SalesIQ LiveChat

A personal, LiveChat-inspired view for the FACEIT Zoho SalesIQ workspace. This is an independent browser customization, not an official Zoho or LiveChat product.

## Install

1. Install [Tampermonkey from its official site](https://www.tampermonkey.net/). In Chrome, right-click its icon → Manage extension → enable **Allow User Scripts** ([official instructions](https://www.tampermonkey.net/faq.php?q=Q209)).
2. Sign into GitHub with an account that can read this **private** repository, in the same browser profile as Tampermonkey.
3. [Install SalesIQ LiveChat](https://github.com/humphreyyy/salesiq-livechat/raw/refs/heads/main/salesiq-livechat.user.js). Tampermonkey should open its installation screen. If it only displays source, use Tampermonkey Dashboard → Utilities → Install from URL with that link.
4. Reload SalesIQ and open Chats. Use **LiveChat view** at the bottom right for settings.

The script runs only at `https://salesiq.zoho.eu/faceit/*`, and styling activates only when a chat list and conversation pane are present. Live view and administration pages retain their native appearance.

## Current features

- Match Copilot appears first in the right sidebar, above the visitor profile and other widgets.
- SalesIQ's native dark/light colors are preserved. Version 0.1.1 removes the light-theme overrides from 0.1.0.
- Optional 13–18px message text.
- Optional compact chat list; independently hide chat filters or visitor details to make more room.
- Search names, IDs and text in **currently loaded** chat rows. This is not a server-wide search.
- Saved view preferences and a one-click reset. Disable the tools to restore SalesIQ's native sidebar order.

The sidebar uses CSS visual ordering. Widget nodes stay in their original DOM parents, keeping Vue components and widget iframes intact. Keyboard and screen-reader traversal follow the original DOM order.

This version changes presentation. It does not claim to fix SalesIQ's chat routing, notification delivery, server performance or other backend behavior. Native chat actions, customer data and embedded widgets remain under SalesIQ's control.

## Automatic updates

The userscript declares `@version`, `@updateURL` and `@downloadURL` using [Tampermonkey's supported update mechanism](https://www.tampermonkey.net/documentation.php?q=update_url). The metadata file and script use stable, authenticated **github.com** raw routes rather than an expiring `raw.githubusercontent.com?...token=` link.

In Tampermonkey, leave **Check for updates** enabled for this script. Set an update interval other than Never and, if your version exposes it, enable automatic installation of updates. GitHub sign-in must remain valid because the repository is private. Browser cookie policies can affect private downloads; a successful installation alone does not prove a background update works. Use Tampermonkey's **Check for userscript updates** after the next version is published to verify the full path in your browser.

Updates arrive after a **higher version is pushed to `main`**, at Tampermonkey's next scheduled check. The script cannot automatically repair itself when Zoho changes its interface; a maintainer still has to publish a fix. Do not paste GitHub tokens into the script or its URLs. If GitHub sign-in expires, sign in again and retry the update.

## Publish a change

Edit `salesiq-livechat.user.js`, then run with Node.js 22 or later:

```sh
npm run release -- 0.1.2
npm run check
npm test
git add salesiq-livechat.user.js salesiq-livechat.meta.js package.json
git commit -m "Release 0.1.2"
git push origin main
```

The release command updates the userscript, metadata and package version together. The repository check verifies syntax, matching metadata, version consistency, domain scope and stable update URLs. CI runs these checks on pushes and pull requests. There is no compilation or dependency installation step.

## Privacy and recovery

The running script makes no network requests and has no remote dependencies. It reads rendered chat rows only to apply the in-memory filter. It saves only view preferences in Tampermonkey storage; it does not save chat text, customer profiles, drafts or credentials.

Turn off **Enable usability tools**, use Tampermonkey's **Toggle LiveChat view** menu command, or disable the script and reload SalesIQ. If an interface change causes a problem, open an issue with the route and browser version. Remove customer information before adding screenshots.

## Local preview

Serve this folder, for example with `python -m http.server 8765 --bind 127.0.0.1`, then open `http://127.0.0.1:8765/tests/preview.html`. It uses synthetic messages and the same userscript, with mock preference storage. Its browser checks cover filtering, toggles, persistence, rerenders, navigation and duplicate injection; it does not simulate sending live chats.

# MyEyes! privacy policy

MyEyes! does not collect your data. There are no accounts, no analytics and no telemetry, and nothing about the pages you visit is sent to the author or to anyone else.

## What stays on your device

The extension reads and restyles the pages you visit entirely in your browser, to make them dark. Your settings (themes, per-site choices, shortcuts) are saved in the browser's extension storage. If you use a Firefox account with add-on data syncing, Firefox may sync those settings between your devices; that is Mozilla's service, not ours. The same goes for Chrome: if you use Chrome with sync turned on, Chrome may sync the settings of the Chrome version of the extension, which is Google's service, not ours.

When you press **AI Enhance**, the extension takes a small screenshot of the visible tab to find its brightest area. The screenshot is analyzed on your device and is neither stored nor sent anywhere.

## The only network requests the extension makes

1. **Per-site fixes, only if you turn on *Synchronize sites fixes*** (Settings → Advanced, off by default). Unless you do, the extension uses only the copy that ships with it. With the option on, the extension downloads community-maintained configuration files of the open-source Dark Reader project, per-site fixes among them, from `raw.githubusercontent.com/darkreader/darkreader`, when you turn it on and each time the extension starts. These requests contain no page addresses or personal data. As with any download, GitHub can see your IP address.
2. **AI Enhance, only when you ask for it** (the popup button or `Alt+Shift+E`). The extension downloads the public style index from `userstyles.world`, then the community style files that match the current site. A style may import plain CSS from a short fixed list of hosts (`catppuccin.com`, `raw.githubusercontent.com`, `cdn.jsdelivr.net`, `userstyles.world`). The page address itself is never sent, but the style numbers requested can hint at which site you used it on.
3. **The page's own files.** To recolor a page, the extension may download that page's own stylesheets and images again (for example ones served from another domain than the page). These requests go to the same servers the page already loads from, and nothing is sent anywhere else.

Separately, Chrome itself (not the extension) periodically asks the Chrome Web Store for a newer version of the Chrome version of the extension; that is Google's service and is covered by Google's privacy policy. In the same way, Firefox itself (not the extension) periodically asks addons.mozilla.org for a newer version of the add-on. That is Mozilla's service and is covered by Mozilla's privacy policy. Versions 0.1.1 and 0.1.2, released before MyEyes! was listed there, check `www.pointtonull.dev/myeyes/updates.json` (a file served by GitHub Pages) instead. These update checks carry no information about you or your browsing; as with any download, the server can see your IP address.

Nothing else leaves your browser.

## Questions

Open an issue at <https://github.com/pointtonull/myeyes/issues>.

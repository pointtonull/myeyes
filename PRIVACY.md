# MyEyes! privacy policy

MyEyes! does not collect your data. There are no accounts, no analytics and no telemetry, and nothing about the pages you visit is sent to the author or to anyone else, unless you report a page yourself (see below).

## What stays on your device

The extension reads and restyles the pages you visit entirely in your browser, to make them dark. Your settings (themes, per-site choices, shortcuts) are saved in the browser's extension storage. If you use a Firefox account with add-on data syncing, Firefox may sync those settings between your devices; that is Mozilla's service, not ours. The same goes for Chrome: if you use Chrome with sync turned on, Chrome may sync the settings of the Chrome version of the extension, which is Google's service, not ours.

When you press **AI Enhance**, the extension takes a small screenshot of the visible tab to find its brightest area. The screenshot is analyzed on your device and is neither stored nor sent anywhere.

## The only network requests the extension makes

1. **Per-site fixes, only if you turn on *Synchronize sites fixes*** (Settings → Advanced, off by default). Unless you do, the extension uses only the copy that ships with it. With the option on, the extension downloads community-maintained configuration files of the open-source Dark Reader project, per-site fixes among them, from `raw.githubusercontent.com/darkreader/darkreader`, when you turn it on and each time the extension starts. These requests contain no page addresses or personal data. As with any download, GitHub can see your IP address.
2. **AI Enhance, only when you ask for it** (the popup button or `Alt+Shift+E`). The extension downloads the public style index from `userstyles.world`, then the community style files that match the current site. A style may import plain CSS from a short fixed list of hosts (`catppuccin.com`, `raw.githubusercontent.com`, `cdn.jsdelivr.net`, `userstyles.world`). The page address itself is never sent, but the style numbers requested can hint at which site you used it on.
3. **The page's own files.** To recolor a page, the extension may download that page's own stylesheets and images again (for example ones served from another domain than the page). These requests go to the same servers the page already loads from, and nothing is sent anywhere else.
4. **Reporting a broken page, only when you press the flag button.** It opens a new-issue page on `github.com/pointtonull/myeyes`, already filled in with the site's address (without the path, query string or fragment), the settings MyEyes! applies to that site and what it found there, its version, and your browser's user agent. Opening that page sends this text to GitHub. Nothing is published until you press GitHub's own button, and you can change any of it first. Issues are public. In Firefox the first press asks your permission to send *browsing activity* (the site's address) and *technical and interaction data* (the rest); what you do not allow is left out of the form, which opens either way. You can change that answer in `about:addons`, under MyEyes! > Permissions and data. In Chrome, every press first shows you in the popup what would be sent: *Allow and open* opens the filled-in form, *Open without these* opens it with none of the above, and Esc or a click outside that panel opens nothing. The same press copies a screenshot of the visible part of the page to your clipboard, with the text replaced by made-up words and the pictures turned into a few blocks of color. It is made on your device and the extension sends it nowhere: GitHub receives it only if you paste it into the issue. Look at it first, because some things are not covered, small icons and words drawn as shapes (a logo) among them. No screenshot is made if you keep the site's address back.
5. **The README, when you first install it.** The extension opens `https://github.com/pointtonull/myeyes#readme` in a new tab (updates don't). The address carries nothing about you or your browsing. It is an ordinary page visit, so GitHub sees your IP address, your browser's user agent and any cookies it has set in your browser: if you are signed in there, it knows the visit is yours.

Separately, Chrome itself (not the extension) periodically asks the Chrome Web Store for a newer version of the Chrome version of the extension; that is Google's service and is covered by Google's privacy policy. In the same way, Firefox itself (not the extension) periodically asks addons.mozilla.org for a newer version of the add-on. That is Mozilla's service and is covered by Mozilla's privacy policy. Versions 0.1.1 and 0.1.2, released before MyEyes! was listed there, check `www.pointtonull.dev/myeyes/updates.json` (a file served by GitHub Pages) instead. These update checks carry no information about you or your browsing; as with any download, the server can see your IP address.

Nothing else leaves your browser.

## Chrome Web Store Limited Use

The use of information by MyEyes! complies with the Chrome Web Store User Data Policy, including the Limited Use requirements.

## Questions

Open an issue at <https://github.com/pointtonull/myeyes/issues>.

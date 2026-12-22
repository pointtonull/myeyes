# 0014. Eight real sites are the base sanity check

Status: accepted (2026-12-21). A development tool; nothing shipped changes.

## Context

The live checks serve pages of our own (adr/0001, adr/0003). They catch the regression they were written for and say
nothing about whether the sites used every day are still dark. Carlos named the set: Amazon, eBay, Google Docs and
Sheets, Hacker News, BBC News, Goodreads and arXiv.

## Decision

`tools/sites_live_check.py` (`just myeyes test-firefox-sites` in the parent workspace) opens those eight in one
throwaway headless Firefox with the debug build, dark colour scheme and reduced motion.

- **The pages:** an Amazon and an eBay search for "kettle" (UK), Google's public sample document and spreadsheet, the
  Hacker News and BBC News front pages, one Goodreads book and one arXiv abstract. No login, no personal data.
- **The verdict:** a site fails when more than 10% of a 1366x683 screen is brighter than grey 170, at the top or one
  screen further down. Pixels decide, not whether the theme says it ran: a site that is dark by itself passes.
- **Not judged** is its own verdict (exit 2): a bot wall or changed markup is neither a pass nor a fail.
- The report's style list (adr/0013: still light, hard to read) is printed for a person to read and fails nothing.
  A contrast threshold would need its own evidence.
- Pinned cookie banners are hidden before each shot: they cover a third of the page and are themed like any other box.
- The released MyEyes! is kept out of the profile (its download hosts are blocked) and the run stops unless the only
  MyEyes! in the browser is the build under test.
- The probe runs from the background page of a temporary copy of the build, with the `management` permission added to
  that copy only. The build itself is not touched.

## Alternatives

- Saved copies of the pages: repeatable offline, but they stop being the sites, and the breakage that matters is in
  what the sites change.
- Comparing screenshots with stored ones: these pages change on every visit.

## Consequences

- It needs the network and the sites' tolerance of a headless browser, so it is run by hand and is not part of `test`.
- Logged-out views only. A signed-in Google document or an account page can look and break differently.
- The sample document has one line of text, so Docs is checked for its frame more than for its content.
- Docs and Sheets scroll inside the page, not the window, so their second shot is the same view.
- 10% lets a single product photo left white pass (seen on Amazon, 2026-12-21, with 5% bright; the cause is fixed in
  adr/0016, the check would still pass the next one). A photo missed shows as a large `<img>` with no
  `data-myeyes-image` in the page.

## Evidence

2026-12-21, debug build of commit 3ea69e6f5:

| Site | With MyEyes! (top, below) | Content scripts removed (top, below) |
|---|---|---|
| Amazon | 5%, 2% | 79%, 92% |
| eBay | 2%, 2% | 93%, 93% |
| Google Docs | 0%, 0% | 99%, 99% |
| Google Sheets | 2%, 2% | 96%, 96% |
| Hacker News | 2%, 2% | 93%, 96% |
| BBC News | 7%, 6% | 53%, 77% |
| Goodreads | 3%, 6% | 81%, 69% |
| arXiv | 4%, 1% | 86%, 97% |

Through the recipe on the working tree (449f139c4 and uncommitted popup work), the same day: 8 of 8 ok, the same
figures.

## Revisit when

- A defect reaches Carlos on one of these sites while the check passes: tighten what that site is judged by.
- A site is NOT JUDGED run after run.

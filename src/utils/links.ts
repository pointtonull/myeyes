export const REPO_URL = 'https://github.com/pointtonull/myeyes';

// The landing page (GitHub Pages, served from docs/). Its address also appears in
// tasks/bundle-api.js (the API banner), which cannot import this file.
export const SITE_URL = 'https://www.pointtonull.dev/myeyes/';

// Where the report page's Send posts to: the /exec address of the deployed Apps Script
// (tools/report-receiver). Empty it and the page offers GitHub only.
export const REPORT_ENDPOINT: string = 'https://script.google.com/macros/s/AKfycbxW3kROhw8aCp4MSVhXSeGpJUpk3qI1O7w6MvxE204LqVxNabEmujXYYB_pXM7tbGKeMQ/exec';

// Every other user-facing link lands in the repository.
export const HOMEPAGE_URL = REPO_URL;
export const ISSUES_URL = `${REPO_URL}/issues/`;
export const BLOG_URL = `${REPO_URL}/releases/`;
// Dormant: nothing calls Newsmaker.subscribe(), so the inherited news feed is never fetched,
// whatever `fetchNews` says (a Dark Reader export has it on). PRIVACY.md lists no such request.
export const NEWS_URL = `${REPO_URL}/raw/main/docs/news.json`;
export const DEVTOOLS_DOCS_URL = `${REPO_URL}/blob/main/CONTRIBUTE.md`;
export const DONATE_URL = REPO_URL;
export const GITHUB_URL = REPO_URL;
export const PRIVACY_URL = `${REPO_URL}/blob/main/PRIVACY.md`;
export const TWITTER_URL = REPO_URL;
export const UNINSTALL_URL = ISSUES_URL;
export const HELP_URL = `${REPO_URL}#readme`;

// Dark Reader's per-site fixes: the one deliberate dependency on upstream (see FORK.md).
export const CONFIG_URL_BASE = 'https://raw.githubusercontent.com/darkreader/darkreader/main/src/config';

export function getHelpURL(): string {
    return HELP_URL;
}

export function getBlogPostURL(postId: string): string {
    return `${BLOG_URL}${postId}/`;
}

/**
 * MyEyes! keeps every content script out of anti-bot challenge frames (adr/0020).
 *
 * Cloudflare's Turnstile widget is an iframe on `challenges.cloudflare.com` that follows the page's
 * `prefers-color-scheme` by itself, so theming it gains nothing, and anything the extension adds to or
 * changes in that frame is a signal for a test whose job is to spot a browser that is not an ordinary one.
 *
 * The manifests (`exclude_matches`, plain JSON) and the MV3 registration (`excludeMatches`, ContentScriptManager)
 * both carry this list; tests/unit/utils/challenge-frames.tests.ts keeps them equal to it.
 */
export const CHALLENGE_FRAME_PATTERNS: readonly string[] = ['*://challenges.cloudflare.com/*'];

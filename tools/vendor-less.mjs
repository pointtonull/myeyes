// @ts-check
/**
 * Builds src/vendor/less/less.min.js from the devDependency `less`
 * (node_modules/less/dist/less.min.js) with five small edits that take the
 * code paths MyEyes! never uses out of the file, so `web-ext lint` finds no
 * eval and no unsafe innerHTML in it (they draw Mozilla review):
 *
 *   node tools/vendor-less.mjs          rewrite src/vendor/less/less.min.js
 *   node tools/vendor-less.mjs --check  exit 1 if the vendored file differs
 *
 * Each edit must match exactly once, so a less.js upgrade that moves them
 * fails here instead of quietly shipping eval again. The edits and the two
 * hashes are listed in src/vendor/less/README.md.
 */
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const upstreamPath = join(root, 'node_modules/less/dist/less.min.js');
const vendoredPath = join(root, 'src/vendor/less/less.min.js');

/** @type {Array<{name: string; from: string; to: string}>} */
export const EDITS = [
    {
        // LessError: measures the line offset of eval'd code. Only inline
        // JavaScript and @plugin produce such stacks, and both are off.
        name: 'less-error line-offset probe',
        from: 'new Function("a","throw new Error()")',
        to: 'function(){}',
    },
    {
        // inline JavaScript (`@x: `1 + 1``), already refused unless
        // javascriptEnabled; with this it fails even if it were on.
        name: 'inline JavaScript evaluation',
        from: 'new Function(`return (${e})`)',
        to: 'function(){throw new Error("inline JavaScript is not supported in MyEyes!")}',
    },
    {
        // `@plugin "x.js"` runs the fetched file as code. The caller's try/catch
        // turns the throw into an ordinary LessError.
        name: '@plugin loader',
        from: 'new Function("module","require","registerPlugin","functions","tree","less","fileInfo",e)',
        to: 'function(){throw new Error("@plugin is not supported in MyEyes!")}',
    },
    {
        // the in-page error overlay of less.js's page processing (never started)
        name: 'error overlay innerHTML',
        from: 'a.innerHTML=u',
        to: 'a.textContent=u',
    },
    {
        // writes the result of <style type="text/less"> page processing (never started)
        name: '<style type="text/less"> result innerHTML',
        from: 'i.innerHTML=t.css',
        to: 'i.textContent=t.css',
    },
];

/** @param {string} text */
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/**
 * @param {string} source
 * @returns {string}
 */
export function patchLess(source) {
    let patched = source;
    for (const {name, from, to} of EDITS) {
        const count = patched.split(from).length - 1;
        if (count !== 1) {
            throw new Error(`vendor-less: "${name}" matched ${count} times (expected 1); the less.js build changed, update EDITS`);
        }
        patched = patched.replace(from, () => to);
    }
    return patched;
}

function main() {
    const upstream = readFileSync(upstreamPath, 'utf8');
    const patched = patchLess(upstream);
    const version = JSON.parse(readFileSync(join(root, 'node_modules/less/package.json'), 'utf8')).version;
    if (process.argv.includes('--check')) {
        if (readFileSync(vendoredPath, 'utf8') !== patched) {
            console.error(`${vendoredPath} is not what less ${version} + EDITS produce: run node tools/vendor-less.mjs`);
            process.exit(1);
        }
        console.log(`ok: vendored less.min.js = less ${version} + ${EDITS.length} edits`);
        return;
    }
    writeFileSync(vendoredPath, patched);
    console.log(`less ${version}: upstream sha256 ${sha256(upstream)}`);
    console.log(`patched (${EDITS.length} edits) sha256 ${sha256(patched)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    main();
}

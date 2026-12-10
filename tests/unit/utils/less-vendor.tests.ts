import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import vm from 'node:vm';

// src/vendor/less/less.min.js is what the extension ships (and what web-ext lint reads):
// less.js 4.9.1's browser build with the edits listed in tools/vendor-less.mjs.
const root = join(__dirname, '../../..');
const vendoredPath = join(root, 'src/vendor/less/less.min.js');
const vendored = readFileSync(vendoredPath, 'utf8');

/** Runs the file the way background/less-compiler.ts does: a script that sets window.less. */
function loadVendoredLess(): {less: any; sandbox: any} {
    const noop = () => {};
    const sandbox: any = {
        navigator: {userAgent: 'test'},
        location: {href: 'moz-extension://x/background/index.html', protocol: 'moz-extension:', hostname: 'x', port: '', pathname: '/background/index.html'},
        document: {
            getElementsByTagName: () => [],
            querySelectorAll: () => [],
            createElement: () => ({appendChild: noop, setAttribute: noop, style: {}, childNodes: [], sheet: null}),
            createTextNode: () => ({}),
            head: {appendChild: noop},
            addEventListener: noop,
            readyState: 'complete',
        },
        XMLHttpRequest: function () {},
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    sandbox.less = {env: 'production', logLevel: 0, onReady: false, javascriptEnabled: false};
    vm.createContext(sandbox);
    vm.runInContext(vendored, sandbox, {filename: vendoredPath});
    return {less: sandbox.less, sandbox};
}

describe('vendored less.js', () => {
    it('is less.js plus the edits of tools/vendor-less.mjs (nothing else)', () => {
        const run = () => execFileSync(process.execPath, [join(root, 'tools/vendor-less.mjs'), '--check'], {encoding: 'utf8', stdio: 'pipe'});
        expect(run).not.toThrow();
    });

    it('has no Function constructor or innerHTML write (what web-ext lint flags in less.js)', () => {
        // (less.js names a tree-node method `eval(context)`, so "no eval" cannot be a text match: web-ext lint is that check)
        expect(vendored).not.toMatch(/new Function\(/);
        expect(vendored).not.toMatch(/\.innerHTML\s*=[^=]/);
    });

    it('still compiles LESS', async () => {
        const {less} = loadVendoredLess();
        const out = await less.render('@c: #112233; .a { .b { color: lighten(@c, 10%); width: (2px + 3px * 2); } }', {math: 'always', javascriptEnabled: false});
        expect(out.css).toBe('.a .b {\n  color: #1e3b59;\n  width: 8px;\n}\n');
    });

    it('refuses inline JavaScript, even with the option switched on', async () => {
        const {less} = loadVendoredLess();
        for (const javascriptEnabled of [false, true]) {
            await expect(less.render('@x: `1 + 1`; .a { w: @x; }', {javascriptEnabled})).rejects.toBeDefined();
        }
    });

    it('refuses @plugin without running the fetched file', async () => {
        const {less, sandbox} = loadVendoredLess();
        const fetched: string[] = [];
        class FileManager extends less.AbstractFileManager {
            supports() {
                return true;
            }

            supportsSync() {
                return false;
            }

            async loadFile(filename: string) {
                fetched.push(filename);
                return {contents: 'globalThis.RAN_PLUGIN = true; module.exports = {};', filename};
            }
        }
        const plugin = {install: (_less: any, pluginManager: any) => pluginManager.addFileManager(new FileManager())};
        await expect(less.render('@plugin "https://cdn.jsdelivr.net/x.js"; .a {b: c}', {plugins: [plugin]})).rejects.toMatchObject({message: expect.stringContaining('@plugin')});
        expect(sandbox.RAN_PLUGIN).toBeUndefined();
    });
});

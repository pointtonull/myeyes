// Builds measure.js (module + page code) and measure.html from MyEyes!'s own src/utils/image-triage.ts.
// Usage: node tools/triage_corpus/build_measure.cjs <myeyes repo dir> <tool dir>   (e.g. . tools/triage_corpus; its node_modules supply TypeScript)
const fs = require('fs');
const path = require('path');
const [repoArg, toolDir] = process.argv.slice(2);
const repo = path.resolve(repoArg);
const ts = require(path.join(repo, 'node_modules/typescript'));
let code = 'const mods = {};\nfunction def(name, fn) { const m = {exports: {}}; fn(m.exports, (p) => mods[p.replace("./", "")].exports); mods[name] = m; }\n';
let src = fs.readFileSync(path.join(repo, 'src/utils/image-triage.ts'), 'utf8');
// timing runs: ONLY=1 limits the sample sizes and repeats each call; NOSORT=1 drops the exact-colour work (A/B)
if (process.env.ONLY) { code += 'const ONLY_CFGS = ["side64", "side128"];\n'; }
if (process.env.NOSORT) {
    const before = src;
    src = src.replace('exact[opaque - 1] = (r << 16) | (g << 8) | b;', '').replace('exactTop64: opaque ? topShare(exact.subarray(0, opaque), 64) / opaque : 0,', 'exactTop64: 0,');
    if (src === before) { throw new Error('NOSORT patterns not found'); }
}
const js = ts.transpileModule(src, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020}}).outputText;
code += `def("image-triage", function (exports, require) {\n${js}\n});\n`;
code += fs.readFileSync(path.join(toolDir, 'measure.js'), 'utf8');
fs.writeFileSync(path.join(toolDir, 'measure.bundle.js'), code);
fs.writeFileSync(path.join(toolDir, 'measure.html'), '<!doctype html><meta charset=utf-8><title>measure</title><pre id=out>starting</pre><script src="measure.bundle.js"></script>\n');
console.log('built', code.length, 'bytes');

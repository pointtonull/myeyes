// Builds bench.js (browser + node) from MyEyes!'s own pure TS modules plus harness.js, and bench.html.
// Usage: node make_bench.js <myeyes repo dir> <out dir>
const fs = require('fs');
const path = require('path');
const [repo, outDir] = process.argv.slice(2);
const ts = require(path.join(repo, 'node_modules/typescript'));
const modules = ['glare-metric', 'image-triage', 'brightness-effect'];
let code = 'const mods = {};\nfunction def(name, fn) { const m = {exports: {}}; fn(m.exports, (p) => mods[p.replace("./", "")].exports); mods[name] = m; }\n';
for (const name of modules) {
    const src = fs.readFileSync(path.join(repo, 'src/utils', name + '.ts'), 'utf8');
    const js = ts.transpileModule(src, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020}}).outputText;
    code += `def(${JSON.stringify(name)}, function (exports, require) {\n${js}\n});\n`;
}
code += fs.readFileSync(path.join(outDir, 'harness.js'), 'utf8');
fs.writeFileSync(path.join(outDir, 'bench.js'), code);
fs.writeFileSync(path.join(outDir, 'bench.html'), '<!doctype html><meta charset=utf-8><title>bench</title><pre id=out>running</pre><script src="bench.js"></script>\n');
console.log('wrote', path.join(outDir, 'bench.js'), code.length, 'bytes');

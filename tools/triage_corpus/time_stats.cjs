// Node timing of imageStats on the corpus samples: the real module vs the same module without the exact-colour sort.
// Usage: node tools/triage_corpus/time_stats.cjs <myeyes repo dir> <RUN.json>
const fs = require('fs');
const path = require('path');
const [repoArg, runFile] = process.argv.slice(2);
const repo = path.resolve(repoArg);
const ts = require(path.join(repo, 'node_modules/typescript'));
const load = (src) => {
    const js = ts.transpileModule(src, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020}}).outputText;
    const m = {exports: {}};
    new Function('exports', 'module', 'require', js)(m.exports, m, require);
    return m.exports;
};
const src = fs.readFileSync(path.join(repo, 'src/utils/image-triage.ts'), 'utf8');
const without = src
    .replace('exact[opaque - 1] = (r << 16) | (g << 8) | b;', '')
    .replace('exactTop64: opaque ? topShare(exact.subarray(0, opaque), 64) / opaque : 0,', 'exactTop64: 0,');
if (without === src) { throw new Error('patterns not found'); }
const withSort = load(src).imageStats;
const noSort = load(without).imageStats;
const run = JSON.parse(fs.readFileSync(runFile, 'utf8'));
for (const cfg of ['side64', 'side128']) {
    const samples = run.rows.filter((r) => r.cfg === cfg).map((r) => ({data: new Uint8ClampedArray(Buffer.from(r.raw, 'base64')), cw: r.cw}));
    const time = (fn) => {
        const per = [];
        for (const s of samples) {
            for (let i = 0; i < 20; i++) { fn(s.data, s.cw); }
            const t0 = process.hrtime.bigint();
            const reps = 200;
            for (let i = 0; i < reps; i++) { fn(s.data, s.cw); }
            per.push(Number(process.hrtime.bigint() - t0) / reps / 1000);
        }
        per.sort((a, b) => a - b);
        return {median: per[per.length >> 1], p90: per[Math.floor(per.length * 0.9)], max: per[per.length - 1]};
    };
    const a = time(noSort), b = time(withSort);
    const f = (x) => `median ${x.median.toFixed(0)} us, p90 ${x.p90.toFixed(0)} us, max ${x.max.toFixed(0)} us`;
    console.log(`${cfg} (${samples.length} images): without the exact sort: ${f(a)} | with: ${f(b)}`);
}

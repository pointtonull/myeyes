// Browser + Node micro-benchmark: how much of MyEyes!'s hot paths is pure compute
// (what WebAssembly could speed up) versus browser API work (what it cannot)?
// The module code below the marker is MyEyes!'s own src/utils/*.ts, transpiled.
(function () {
    const out = {};
    const isBrowser = typeof document !== 'undefined';
    out.engine = isBrowser ? navigator.userAgent : 'node ' + process.version;
    const now = () => performance.now();
    let sink = 0;
    const timeUs = (fn, n) => {
        for (let i = 0; i < Math.min(100, n); i++) { fn(); }
        const t = now();
        for (let i = 0; i < n; i++) { fn(); }
        return (now() - t) / n * 1000;
    };
    const round = (x) => Math.round(x * 100) / 100;
    const {imageStats} = mods['image-triage'].exports;
    const {compositeLayers, meanLuminance} = mods['brightness-effect'].exports;

    // ---- the dynamic-theme per-image loop, copied from src/inject/dynamic-theme/image.ts analyzeImage
    function analyzeLoop(d, width, height) {
        let transparent = 0, dark = 0, light = 0, minL = 1, maxL = 0, sumR = 0, sumG = 0, sumB = 0, sumA = 0;
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const i = 4 * (y * width + x);
                const r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
                sumR += r; sumG += g; sumB += b; sumA += a;
                if (a / 255 < 0.05) { transparent++; } else {
                    const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
                    if (l < 0.4) { dark++; }
                    if (l > 0.7) { light++; }
                    if (l < minL) { minL = l; }
                    if (l > maxL) { maxL = l; }
                }
            }
        }
        return transparent + dark + light + minL + maxL + sumR + sumG + sumB + sumA;
    }

    // ---- the same statistics without the per-pixel Map update and the per-pixel array literal (plain JS, no WebAssembly)
    const LIN = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const c = i / 255; LIN[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
    const bucketCount = new Uint32Array(4096);
    const touched = new Int32Array(4096);
    function imageStatsFast(data, width) {
        const total = data.length / 4;
        const rowBytes = width * 4;
        let pairs = 0, same = 0, opaque = 0, transparent = 0, sumY = 0, nearWhite = 0, dark = 0, nTouched = 0;
        for (let p = 0, col = 0; p < data.length; p += 4, col = col + 1 === width ? 0 : col + 1) {
            const a = data[p + 3];
            if (a < 26) { transparent++; }
            if (a < 128) { continue; }
            opaque++;
            const r = data[p], g = data[p + 1], b = data[p + 2];
            const y = 0.2126 * LIN[r] + 0.7152 * LIN[g] + 0.0722 * LIN[b];
            sumY += y;
            if (y > 0.8) { nearWhite++; } else if (y < 0.11) { dark++; }
            const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
            if (bucketCount[key]++ === 0) { touched[nTouched++] = key; }
            if (width > 0 && col + 1 !== width) {
                const q = p + 4;
                if (data[q + 3] >= 128) { pairs++; if (data[q] === r && data[q + 1] === g && data[q + 2] === b) { same++; } }
            }
            if (width > 0) {
                const q = p + rowBytes;
                if (q < data.length && data[q + 3] >= 128) { pairs++; if (data[q] === r && data[q + 1] === g && data[q + 2] === b) { same++; } }
            }
        }
        const counts = new Int32Array(nTouched);
        for (let i = 0; i < nTouched; i++) { counts[i] = bucketCount[touched[i]]; bucketCount[touched[i]] = 0; }
        counts.sort();
        let top8 = 0;
        for (let i = Math.max(0, nTouched - 8); i < nTouched; i++) { top8 += counts[i]; }
        return {
            opaque: total ? opaque / total : 0, transparent: total ? transparent / total : 0,
            meanY: opaque ? sumY / opaque : 0, nearWhite: opaque ? nearWhite / opaque : 0, dark: opaque ? dark / opaque : 0,
            paletteTop8: opaque ? top8 / opaque : 0, flatness: pairs ? same / pairs : 0,
        };
    }

    function syntheticData(side, kind) {
        const d = new Uint8ClampedArray(side * side * 4);
        let s = 12345;
        for (let i = 0; i < side * side; i++) {
            s = (s * 1103515245 + 12345) & 0x7fffffff;
            const nz = (s >> 16) & 31;
            const flat = kind === 'flat';
            const v = flat ? ((i % side) < side / 2 ? 255 : 30) : (((i % side) * 255 / side) + nz) & 255;
            d[i * 4] = v; d[i * 4 + 1] = flat ? v : (v * 0.8) & 255; d[i * 4 + 2] = flat ? v : (255 - v); d[i * 4 + 3] = 255;
        }
        return d;
    }

    // ---- 1. image triage: browser work (draw + getImageData) vs pure compute (loop + imageStats)
    out.image = {};
    for (const side of [32, 64]) {
        const kinds = {};
        for (const kind of ['photo', 'flat']) {
            const r = {};
            let data = syntheticData(side, kind);
            if (isBrowser) {
                const src = document.createElement('canvas');
                src.width = src.height = 256;
                const g = src.getContext('2d');
                const full = syntheticData(256, kind);
                g.putImageData(new ImageData(full, 256, 256), 0, 0);
                const c = document.createElement('canvas');
                c.width = c.height = side;
                const ctx = c.getContext('2d', {willReadFrequently: true});
                ctx.imageSmoothingEnabled = false;
                r.draw_us = round(timeUs(() => { ctx.clearRect(0, 0, side, side); ctx.drawImage(src, 0, 0, 256, 256, 0, 0, side, side); }, 3000));
                r.getImageData_us = round(timeUs(() => { sink += ctx.getImageData(0, 0, side, side).data[0]; }, 3000));
                data = ctx.getImageData(0, 0, side, side).data;
            }
            r.imageStats_us = round(timeUs(() => { sink += imageStats(data, side).meanY; }, 3000));
            r.imageStatsFastJS_us = round(timeUs(() => { sink += imageStatsFast(data, side).meanY; }, 3000));
            r.sameResult = JSON.stringify(imageStats(data, side)) === JSON.stringify(imageStatsFast(data, side));
            r.analyzeLoop_us = round(timeUs(() => { sink += analyzeLoop(data, side, side); }, 3000));
            kinds[kind] = r;
        }
        out.image[side + 'x' + side] = kinds;
    }

    // ---- 2. brightness probe: DOM reads vs compositing + luminance
    const COLS = 16, ROWS = 10;
    function parseRGB(s) {
        const m = /rgba?\(([^)]+)\)/.exec(s);
        if (!m) { return null; }
        const p = m[1].split(',').map(parseFloat);
        return {r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1};
    }
    // compute-only stand-in for what is left once the layers are known
    const fakeLayers = [];
    for (let i = 0; i < COLS * ROWS; i++) {
        fakeLayers.push([{r: 250, g: 250, b: 250, a: 1}, {r: 0, g: 0, b: 0, a: 0.04}, {r: 255, g: 255, b: 255, a: 0.5}].slice(0, 1 + (i % 3)));
    }
    const computeOnly = () => {
        const data = new Uint8ClampedArray(COLS * ROWS * 4);
        for (let i = 0; i < COLS * ROWS; i++) {
            const {r, g, b} = compositeLayers(fakeLayers[i], {r: 255, g: 255, b: 255});
            data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b; data[i * 4 + 3] = 255;
        }
        return meanLuminance({width: COLS, height: ROWS, data});
    };
    out.probe = {composite_plus_luminance_us: round(timeUs(() => { sink += computeOnly(); }, 3000))};

    if (isBrowser) {
        const wrap = document.createElement('div');
        wrap.style.cssText = 'position:fixed;inset:0;background:rgb(250,250,250);z-index:2147483000';
        const colors = ['rgb(255,255,255)', 'rgb(245,245,245)', 'rgba(0,0,0,0.04)', 'transparent', 'rgba(20,20,20,0.9)'];
        for (let i = 0; i < COLS * ROWS; i++) {
            const cell = document.createElement('div');
            cell.style.cssText = `position:absolute;left:${(i % COLS) * 100 / COLS}%;top:${Math.floor(i / COLS) * 100 / ROWS}%;width:${100 / COLS}%;height:${100 / ROWS}%;background:${colors[i % colors.length]}`;
            const inner = document.createElement('div');
            inner.style.cssText = 'position:absolute;inset:4px;background:transparent';
            const text = document.createElement('span');
            text.textContent = 'x';
            inner.appendChild(text);
            cell.appendChild(inner);
            wrap.appendChild(cell);
        }
        function probe(parse) {
            const width = innerWidth, height = innerHeight;
            const styles = new Map();
            const styleOf = (el) => { let s = styles.get(el); if (!s) { s = getComputedStyle(el); styles.set(el, s); } return s; };
            const data = new Uint8ClampedArray(COLS * ROWS * 4);
            for (let row = 0; row < ROWS; row++) {
                for (let col = 0; col < COLS; col++) {
                    const x = Math.min(width - 1, Math.floor((col + 0.5) * width / COLS));
                    const y = Math.min(height - 1, Math.floor((row + 0.5) * height / ROWS));
                    const layers = [];
                    let covered = 0;
                    for (const el of document.elementsFromPoint(x, y)) {
                        const style = styleOf(el);
                        const bc = style.backgroundColor;
                        const op = style.opacity;
                        const bi = style.backgroundImage;
                        if (parse) {
                            const color = parseRGB(bc);
                            if (!color) { break; }
                            const alpha = color.a * (parseFloat(op) || 0);
                            if (alpha > 0) { layers.push({r: color.r, g: color.g, b: color.b, a: alpha}); covered += (1 - covered) * alpha; }
                            if (covered >= 0.99 || bi !== 'none') { break; }
                        } else {
                            sink += bc.length + op.length + bi.length;
                            if (bc.startsWith('rgb(')) { break; }
                        }
                    }
                    if (parse) {
                        const {r, g, b} = compositeLayers(layers, {r: 255, g: 255, b: 255});
                        const p = (row * COLS + col) * 4;
                        data[p] = r; data[p + 1] = g; data[p + 2] = b; data[p + 3] = 255;
                    }
                }
            }
            return parse ? meanLuminance({width: COLS, height: ROWS, data}) : 0;
        }
        document.body.appendChild(wrap);
        const t0 = now();
        sink += probe(true); // cold: forces style + layout for the new subtree
        out.probe.cold_full_ms = round(now() - t0);
        out.probe.warm_full_us = round(timeUs(() => { sink += probe(true); }, 300));
        out.probe.warm_dom_reads_only_us = round(timeUs(() => { sink += probe(false); }, 300));
        out.probe.elementsFromPoint_x160_us = round(timeUs(() => {
            for (let i = 0; i < COLS * ROWS; i++) { sink += document.elementsFromPoint((i % COLS) * 60 + 5, Math.floor(i / COLS) * 60 + 5).length; }
        }, 300));
        wrap.remove();
    }
    out.sink = sink > 0;
    const text = JSON.stringify(out, null, 1);
    if (isBrowser) {
        document.getElementById('out').textContent = text;
        document.title = 'DONE';
        fetch('/result', {method: 'POST', body: text});
    } else {
        console.log(text);
    }
})();

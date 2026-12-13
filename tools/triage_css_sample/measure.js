// Page code (built with src/utils/image-triage.ts by build_measure.js): draws every corpus image the way
// src/inject/dynamic-theme/image.ts analyzeImage does (canvas drawImage, smoothing off, k = sqrt(area/pixels),
// ceil sizes) at the shipped 32x32 = 1024 px budget and at neighbouring budgets (the "jitter"), runs the real
// imageStats on each sample and posts stats + raw pixels back.
(async function () {
    const {imageStats} = mods['image-triage'].exports;
    const status = (t) => { document.title = t; document.getElementById('out').textContent = t; };
    const manifest = await (await fetch('/data/manifest.json')).json();
    const CONFIGS = [
        {name: 'css784', area: 784}, {name: 'css900', area: 900}, {name: 'css1024', area: 1024},
        {name: 'css1156', area: 1156}, {name: 'css1296', area: 1296}, {name: 'css1600', area: 1600}, {name: 'css2304', area: 2304},
        // a site serving the same picture at most 512x512 (so it is not 'large' and reaches the gate): resized first, smoothing on
        {name: 'pre_css900', area: 900, pre: true}, {name: 'pre_css1024', area: 1024, pre: true}, {name: 'pre_css1296', area: 1296, pre: true},
    ];
    const b64 = (u8) => {
        let s = '';
        for (let i = 0; i < u8.length; i += 0x8000) { s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); }
        return btoa(s);
    };
    const rows = [];
    const keys = Object.keys(manifest);
    for (let n = 0; n < keys.length; n++) {
        const key = keys[n];
        status(`measuring ${n + 1}/${keys.length} ${key}`);
        const img = new Image();
        img.src = '/data/' + key;
        try { await img.decode(); } catch (e) { rows.push({key, error: String(e)}); continue; }
        const sw0 = img.naturalWidth, sh0 = img.naturalHeight;
        for (const cfg of CONFIGS) {
            let src = img, sw = sw0, sh = sh0;
            if (cfg.pre) {
                if (sw0 * sh0 <= 512 * 512) { continue; }
                const f = Math.sqrt(512 * 512 / (sw0 * sh0));
                sw = Math.floor(sw0 * f); sh = Math.floor(sh0 * f);
                src = document.createElement('canvas'); src.width = sw; src.height = sh;
                src.getContext('2d').drawImage(img, 0, 0, sw, sh);
            }
            // exactly image.ts analyzeImage
            const k = Math.min(1, Math.sqrt(cfg.area / (sw * sh)));
            const cw = Math.ceil(sw * k), ch = Math.ceil(sh * k);
            const canvas = document.createElement('canvas');
            canvas.width = cw; canvas.height = ch;
            const ctx = canvas.getContext('2d', {willReadFrequently: true});
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(src, 0, 0, sw, sh, 0, 0, cw, ch);
            const data = ctx.getImageData(0, 0, cw, ch).data;
            const stats = imageStats(data, cw);
            rows.push({key, cls: manifest[key].class, cfg: cfg.name, w: sw, h: sh, cw, ch, stats, raw: b64(data)});
        }
    }
    status('posting');
    await fetch('/result', {method: 'POST', body: JSON.stringify({engine: navigator.userAgent, rows})});
    status('DONE');
})();

// Page code (built together with src/utils/image-triage.ts by build_measure.cjs): draws every corpus image
// the way src/inject/image-triage.ts samples it (canvas drawImage, smoothing off) at several sample sizes
// (and, for the CSS background path, the way src/inject/dynamic-theme/image.ts does), runs the real
// imageStats on each sample and posts stats + raw pixels back to the server.
(async function () {
    const {imageStats, triageImage, isPhotoFormat, isFlatBackgroundGraphic} = mods['image-triage'].exports;
    const status = (t) => { document.title = t; document.getElementById('out').textContent = t; };
    const manifest = await (await fetch('/data/manifest.json')).json();
    // longest-side caps (what ships: 64) and pixel-area caps (a sample of about `area` pixels, whatever the shape)
    const CONFIGS = [
        {name: 'side48', side: 48}, {name: 'side56', side: 56}, {name: 'side72', side: 72}, {name: 'side80', side: 80},
        {name: 'side64', side: 64}, {name: 'side96', side: 96}, {name: 'side128', side: 128}, {name: 'side192', side: 192},
        {name: 'area4096', area: 4096}, {name: 'area8192', area: 8192}, {name: 'area16384', area: 16384},
        // the CSS background path (adr/0003, "The CSS background path"): drawn as analyzeImage in
        // src/inject/dynamic-theme/image.ts draws it, see cssSample. 1024 = MAX_ANALYSIS_PIXELS_COUNT (32 x 32), the
        // budgets around it are the jitter a different shape or a changed budget would give. Change the 1024 here
        // when that constant changes.
        {name: 'css784', css: 784}, {name: 'css900', css: 900}, {name: 'css1024', css: 1024}, {name: 'css1156', css: 1156},
        {name: 'css1296', css: 1296}, {name: 'css1600', css: 1600}, {name: 'css2304', css: 2304},
        // a site serving the same picture at most 512 x 512 (so it is not 'large' and reaches the gate): resized first, smoothing on
        {name: 'pre_css900', css: 900, pre: true}, {name: 'pre_css1024', css: 1024, pre: true}, {name: 'pre_css1296', css: 1296, pre: true},
    ];
    if (typeof ONLY_CFGS !== 'undefined') { CONFIGS.splice(0, CONFIGS.length, ...CONFIGS.filter((c) => ONLY_CFGS.includes(c.name))); }
    const REPS = typeof ONLY_CFGS !== 'undefined' ? 30 : 1; // timing runs: mean over REPS calls after one warm-up
    const b64 = (u8) => {
        let s = '';
        for (let i = 0; i < u8.length; i += 0x8000) { s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); }
        return btoa(s);
    };
    // One CSS-path sample: exactly image.ts analyzeImage (k = sqrt(budget / pixels), ceil sizes, smoothing off,
    // source-rect drawImage), plus the flags getBgImageValue (modify-css.ts) reads before it asks the gate. The
    // flags are a PORT of analyzeImage (not exported, so not bundled); `bg.flat` and `bg.photo` are the real module's.
    // An image already at most 512 x 512 is not resized first for the `pre` configs: no row.
    const cssSample = (img, key, cfg, cls) => {
        let src = img, sw = img.naturalWidth, sh = img.naturalHeight;
        if (cfg.pre) {
            if (sw * sh <= 512 * 512) { return null; }
            const f = Math.sqrt(512 * 512 / (sw * sh));
            sw = Math.floor(sw * f); sh = Math.floor(sh * f);
            src = document.createElement('canvas'); src.width = sw; src.height = sh;
            src.getContext('2d').drawImage(img, 0, 0, sw, sh);
        }
        const k = Math.min(1, Math.sqrt(cfg.css / (sw * sh)));
        const cw = Math.ceil(sw * k), ch = Math.ceil(sh * k);
        const canvas = document.createElement('canvas');
        canvas.width = cw; canvas.height = ch;
        const ctx = canvas.getContext('2d', {willReadFrequently: true});
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(src, 0, 0, sw, sh, 0, 0, cw, ch);
        const data = ctx.getImageData(0, 0, cw, ch).data;
        const stats = imageStats(data, cw);
        let transparentPx = 0, lightPx = 0, sumA = 0, minL = 1, maxL = 0;
        for (let i = 0; i < data.length; i += 4) {
            sumA += data[i + 3];
            if (data[i + 3] / 255 < 0.05) { transparentPx++; continue; }
            const l = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
            if (l > 0.7) { lightPx++; }
            minL = Math.min(minL, l); maxL = Math.max(maxL, l);
        }
        const total = cw * ch, opaquePx = total - transparentPx;
        const bg = {
            light: lightPx / opaquePx >= 0.7, transparent: transparentPx / total >= 0.1,
            solid: sumA === total * 255 && (maxL - minL) < 0.1, large: sw * sh > 512 * 512,
            photo: isPhotoFormat(key), flat: isFlatBackgroundGraphic(stats),
        };
        return {key, cls, cfg: cfg.name, w: sw, h: sh, cw, ch, stats, bg, raw: b64(data)};
    };
    const rows = [];
    const keys = Object.keys(manifest);
    for (let n = 0; n < keys.length; n++) {
        const key = keys[n];
        status(`measuring ${n + 1}/${keys.length} ${key}`);
        const img = new Image();
        img.src = '/data/' + key;
        try { await img.decode(); } catch (e) { rows.push({key, error: String(e)}); continue; }
        const w = img.naturalWidth, h = img.naturalHeight;
        for (const cfg of CONFIGS) {
            if (cfg.css) {
                const row = cssSample(img, key, cfg, manifest[key].class);
                if (row) { rows.push(row); }
                continue;
            }
            const k =Math.min(1, cfg.side ? cfg.side / Math.max(w, h) : Math.sqrt(cfg.area / (w * h)));
            const cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
            const canvas = document.createElement('canvas');
            canvas.width = cw; canvas.height = ch;
            const ctx = canvas.getContext('2d', {willReadFrequently: true});
            ctx.imageSmoothingEnabled = false;
            const t0 = performance.now();
            ctx.drawImage(img, 0, 0, cw, ch);
            const data = ctx.getImageData(0, 0, cw, ch).data;
            const t1 = performance.now();
            const stats = imageStats(data, cw);
            const t2 = performance.now();
            for (let i = 1; i < REPS; i++) { imageStats(data, cw); }
            const t3 = performance.now();
            const ms_stats = REPS > 1 ? (t3 - t2) / (REPS - 1) : t2 - t1;
            // the real module's verdict for an image rendered big (200 px: every >= 48 px rule applies); verdicts.py checks its port against it
            const t = triageImage(stats, {width: 200, height: 200}, {photoFormat: isPhotoFormat(key)});
            rows.push({key, cls: manifest[key].class, cfg: cfg.name, w, h, cw, ch, stats, triage: `${t.treatment}/${t.reason}`, ms_draw: t1 - t0, ms_stats, raw: REPS > 1 ? '' : b64(data)});
        }
    }
    status('posting');
    await fetch('/result', {method: 'POST', body: JSON.stringify({engine: navigator.userAgent, rows})});
    status('DONE');
})();

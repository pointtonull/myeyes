// Page code (built together with src/utils/image-triage.ts by build_measure.js): draws every corpus image
// the way src/inject/image-triage.ts samples it (canvas drawImage, smoothing off) at several sample sizes,
// runs the real imageStats on each sample and posts stats + raw pixels back to the server.
(async function () {
    const {imageStats, triageImage, isPhotoFormat} = mods['image-triage'].exports;
    const status = (t) => { document.title = t; document.getElementById('out').textContent = t; };
    const manifest = await (await fetch('/data/manifest.json')).json();
    // longest-side caps (what ships: 64) and pixel-area caps (a sample of about `area` pixels, whatever the shape)
    const CONFIGS = [
        {name: 'side48', side: 48}, {name: 'side56', side: 56}, {name: 'side72', side: 72}, {name: 'side80', side: 80},
        {name: 'side64', side: 64}, {name: 'side96', side: 96}, {name: 'side128', side: 128}, {name: 'side192', side: 192},
        {name: 'area4096', area: 4096}, {name: 'area8192', area: 8192}, {name: 'area16384', area: 16384},
    ];
    if (typeof ONLY_CFGS !== 'undefined') { CONFIGS.splice(0, CONFIGS.length, ...CONFIGS.filter((c) => ONLY_CFGS.includes(c.name))); }
    const REPS = typeof ONLY_CFGS !== 'undefined' ? 30 : 1; // timing runs: mean over REPS calls after one warm-up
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
        const w = img.naturalWidth, h = img.naturalHeight;
        for (const cfg of CONFIGS) {
            const k = Math.min(1, cfg.side ? cfg.side / Math.max(w, h) : Math.sqrt(cfg.area / (w * h)));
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

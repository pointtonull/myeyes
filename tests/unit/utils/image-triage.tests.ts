import {
    IMAGE_ATTR,
    OVERLAY_SHADOW,
    REVEAL_ATTR,
    elementSelector,
    imageStats,
    isFlatGraphic,
    isPhotoFormat,
    overlayCSS,
    revealSelector,
    shouldDimWhilePending,
    triageCSS,
    triageImage,
} from '../../../src/utils/image-triage';
import type {ImageStats} from '../../../src/utils/image-triage';

const N = 64;
type Px = [number, number, number, number];

/** A 64×64 RGBA sample from a per-pixel function. */
function sample(fn: (x: number, y: number) => Px): Uint8ClampedArray {
    const data = new Uint8ClampedArray(N * N * 4);
    for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
            data.set(fn(x, y), (y * N + x) * 4);
        }
    }
    return data;
}

const stats = (data: Uint8ClampedArray) => imageStats(data, N);

// deterministic pseudo-random noise
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const noise = (amount: number) => Math.round((rand() * 2 - 1) * amount);
const clamp = (v: number) => Math.max(0, Math.min(255, v));

const BIG = {width: 300, height: 200};
const ICON = {width: 20, height: 20};
/** Gmail's header logo as rendered. */
const GMAIL_LOGO = {width: 109, height: 40};

const diagram = sample((x, y) => (x % 16 === 0 || y === 40 ? [20, 20, 20, 255] : y > 50 && x < 30 ? [70, 130, 200, 255] : [255, 255, 255, 255]));
// the same with a ramp of greys along the edges, as antialiasing leaves them
const antialiasedDiagram = sample((x, y) => {
    if (x % 16 === 0 || y === 40) {
        return [20, 20, 20, 255];
    }
    if (x % 16 === 1 || x % 16 === 15 || y === 39 || y === 41) {
        return [140, 140, 140, 255];
    }
    return y > 50 && x < 30 ? [70, 130, 200, 255] : [255, 255, 255, 255];
});
const photo = sample(() => [Math.floor(rand() * 255), Math.floor(rand() * 255), Math.floor(rand() * 255), 255]);
const brightPhoto = sample(() => [180 + Math.floor(rand() * 75), 170 + Math.floor(rand() * 85), 160 + Math.floor(rand() * 95), 255]);
// a product shot: a shaded red object on a near-white background with the noise of a lossy encoder
const productOnWhite = sample((x, y) => {
    const r2 = ((x - 32) / 24) ** 2 + ((y - 32) / 22) ** 2;
    if (r2 < 1) {
        const light = 1 - 0.55 * r2 + 0.15 * ((x - 32) / 24);
        return [clamp(Math.round(210 * light) + noise(6)), clamp(Math.round(70 * light) + noise(6)), clamp(Math.round(60 * light) + noise(6)), 255];
    }
    return [clamp(255 - Math.abs(noise(2))), clamp(255 - Math.abs(noise(2))), clamp(255 - Math.abs(noise(2))), 255];
});
// white mugs on a white background: a smooth gradient of near-whites, a few colours only
const whiteOnWhite = sample((x, y) => {
    const v = 236 + Math.round(((x + y) / (2 * N)) * 19) + (rand() < 0.3 ? -1 : 0);
    return [v, v, v, 255];
});
const yellowBanner = sample((x, y) => (y < 8 ? [255, 200, 0, 255] : x < 40 && y > 50 ? [40, 40, 40, 255] : [255, 210, 20, 255]));
const blackLogo = sample((x, y) => ((x - 32) ** 2 + (y - 32) ** 2 < 100 ? [10, 10, 10, 255] : [0, 0, 0, 0]));
// a shaded dark product cut out on a transparent background: dark, but not line art
const darkCutout = sample((x, y) => {
    const r2 = ((x - 32) / 26) ** 2 + ((y - 32) / 18) ** 2;
    if (r2 >= 1) {
        return [0, 0, 0, 0];
    }
    const v = clamp(Math.round(8 + 60 * (1 - r2)) + noise(3));
    return [v, v, v + 3, 255];
});
const darkPhoto = sample(() => [Math.floor(rand() * 60), Math.floor(rand() * 60), Math.floor(rand() * 60), 255]);
const empty = sample(() => [0, 0, 0, 0]);
// a lockup on transparency: a red mark beside dark lettering (about half of the opaque pixels), like Gmail's header logo
const lockup = sample((x, y) => {
    if ((x - 14) ** 2 + (y - 32) ** 2 < 100) {
        return [252, 65, 61, 255];
    }
    return x >= 34 && x < 60 && y >= 16 && y < 48 && y % 8 < 3 ? [31, 31, 31, 255] : [0, 0, 0, 0];
});
// a dark ring round a red centre with a white stripe across it (about half dark, as a lockup is): inverting would hide the white
const badge = sample((x, y) => {
    const r2 = (x - 32) ** 2 + (y - 32) ** 2;
    if (r2 >= 28 ** 2) {
        return [0, 0, 0, 0];
    }
    if (x >= 20 && x < 44 && y >= 28 && y < 36) {
        return [255, 255, 255, 255];
    }
    return r2 < 20 ** 2 ? [252, 65, 61, 255] : [31, 31, 31, 255];
});

describe('image stats', () => {
    it('a diagram is mostly near-white with a flat palette', () => {
        const s = stats(diagram);
        expect(s.opaque).toBe(1);
        expect(s.nearWhite).toBeGreaterThan(0.6);
        expect(s.paletteTop8).toBe(1);
    });

    it('a photo spreads over many colours', () => {
        expect(stats(photo).paletteTop8).toBeLessThan(0.1);
    });

    it('transparency and dark strokes are measured on their own', () => {
        const s = stats(blackLogo);
        expect(s.transparent).toBeGreaterThan(0.9);
        expect(s.dark).toBe(1);
    });

    it('flatness: graphics are flat pixel by pixel, photos (white background or not) are not', () => {
        expect(stats(diagram).flatness).toBeGreaterThan(0.9);
        expect(stats(antialiasedDiagram).flatness).toBeGreaterThan(0.8);
        expect(stats(photo).flatness).toBeLessThan(0.1);
        expect(stats(productOnWhite).flatness).toBeLessThan(0.5);
        // a quantised gradient is the flattest a photo gets: still under the 0.6 graphic threshold
        expect(stats(whiteOnWhite).flatness).toBeLessThan(0.6);
    });

    it('flatness pairs neighbours inside a row and a column, never across the edge', () => {
        // 2×2: top row equal, bottom row different: pairs are (0,1) (0,2) (1,3) (2,3)
        const data = new Uint8ClampedArray([
            9, 9, 9, 255, 9, 9, 9, 255,
            1, 2, 3, 255, 4, 5, 6, 255,
        ]);
        expect(imageStats(data, 2).flatness).toBe(1 / 4);
    });

    it('flatness ignores transparent neighbours and is 0 for an empty sample', () => {
        expect(stats(blackLogo).flatness).toBe(1);
        expect(stats(empty).flatness).toBe(0);
    });
});

describe('flat graphic test', () => {
    it('needs few colours and exactly-flat runs of them', () => {
        expect(isFlatGraphic(stats(diagram))).toBe(true);
        expect(isFlatGraphic(stats(antialiasedDiagram))).toBe(true);
        expect(isFlatGraphic(stats(photo))).toBe(false);
        expect(isFlatGraphic(stats(productOnWhite))).toBe(false);
        // a few colours, but smooth: a gradient is not a graphic
        expect(isFlatGraphic(stats(whiteOnWhite))).toBe(false);
    });
});

describe('triage', () => {
    it('inverts flat graphics (diagrams, charts, documents)', () => {
        expect(triageImage(stats(diagram), BIG)).toEqual({treatment: 'invert', reason: 'diagram'});
        expect(triageImage(stats(antialiasedDiagram), BIG)).toEqual({treatment: 'invert', reason: 'diagram'});
    });

    it('never inverts a photo: a product shot on a white background is dimmed hard', () => {
        expect(triageImage(stats(productOnWhite), BIG)).toEqual({treatment: 'glare', reason: 'mostly-white'});
        expect(triageImage(stats(whiteOnWhite), BIG)).toEqual({treatment: 'glare', reason: 'mostly-white'});
    });

    it('never inverts a JPEG, however flat it looks', () => {
        expect(triageImage(stats(diagram), BIG, {photoFormat: true})).toEqual({treatment: 'glare', reason: 'mostly-white'});
    });

    it('dims bright photos and never inverts them', () => {
        expect(triageImage(stats(brightPhoto), BIG)).toEqual({treatment: 'dim', reason: 'bright'});
    });

    it('dims a bright flat image that is not near-white (a banner) instead of leaving it', () => {
        expect(triageImage(stats(yellowBanner), BIG).treatment).toBe('dim');
    });

    it('leaves ordinary and dark photos alone', () => {
        expect(triageImage(stats(photo), BIG).treatment).toBe('none');
        expect(triageImage(stats(darkPhoto), BIG).treatment).toBe('none');
    });

    it('inverts flat dark line art on transparency, even icon-sized, so it does not vanish', () => {
        expect(triageImage(stats(blackLogo), BIG)).toEqual({treatment: 'invert', reason: 'dark-on-transparent'});
        expect(triageImage(stats(blackLogo), ICON)).toEqual({treatment: 'invert', reason: 'dark-on-transparent'});
        expect(triageImage(stats(blackLogo), {width: 8, height: 8}).treatment).toBe('none');
    });

    it('leaves a shaded dark product cut-out alone: it is a photo, and dark on dark is no glare', () => {
        expect(triageImage(stats(darkCutout), BIG)).toEqual({treatment: 'none', reason: 'ok'});
    });

    it('inverts a lockup (dark lettering beside a coloured mark on transparency), whose lettering would vanish', () => {
        const s = stats(lockup);
        expect(s.dark).toBeGreaterThan(0.35);
        expect(s.dark).toBeLessThan(0.7); // the monochrome rule alone does not catch it
        expect(triageImage(s, GMAIL_LOGO)).toEqual({treatment: 'invert', reason: 'dark-on-transparent'});
        expect(triageImage(s, ICON)).toEqual({treatment: 'invert', reason: 'dark-on-transparent'});
        expect(triageImage(s, BIG)).toEqual({treatment: 'invert', reason: 'dark-on-transparent'}); // flat, so even large
    });

    it('does not invert what has white in it on transparency: that would hide the white', () => {
        const s = stats(badge);
        expect(s.nearWhite).toBeGreaterThan(0.05);
        expect(s.dark).toBeGreaterThan(0.35);
        expect(s.dark).toBeLessThan(0.7); // so only the white keeps the lockup rule off
        expect(triageImage(s, GMAIL_LOGO).treatment).toBe('none');
        expect(triageImage(s, ICON).treatment).toBe('none');
    });

    it('skips small images and empty ones', () => {
        expect(triageImage(stats(diagram), ICON)).toEqual({treatment: 'none', reason: 'too-small'});
        expect(triageImage(stats(empty), BIG)).toEqual({treatment: 'none', reason: 'empty'});
    });

    it('dims only large images while they are being analysed', () => {
        expect(shouldDimWhilePending(BIG)).toBe(true);
        expect(shouldDimWhilePending({width: 100, height: 100})).toBe(false);
    });
});

/**
 * Stats measured on real images (sampled 64 px, nearest neighbour, as inject/image-triage
 * does), so the thresholds are held to reality and not only to the synthetic samples above.
 */
describe('triage of real images', () => {
    const real = (opaque: number, transparent: number, meanY: number, nearWhite: number, dark: number, paletteTop8: number, flatness: number): ImageStats =>
        ({opaque, transparent, meanY, nearWhite, dark, paletteTop8, flatness});

    const cases: Array<[string, ImageStats, boolean, string]> = [
        // [name, stats, stored as JPEG, expected treatment]
        ['Amazon white mugs on white (JPEG): looks flat in a palette count, is not', real(1, 0, 0.87, 0.65, 0, 1.0, 0.37), true, 'glare'],
        ['Amazon product shot on white (JPEG)', real(1, 0, 0.71, 0.61, 0.17, 0.8, 0.37), true, 'glare'],
        ['Amazon product shot on white (JPEG), mostly flat palette', real(1, 0, 0.86, 0.81, 0.04, 0.88, 0.44), true, 'glare'],
        ['eBay sneaker, half white (WebP)', real(1, 0, 0.41, 0.4, 0.58, 0.99, 0.4), false, 'glare'],
        ['eBay product, bright (WebP)', real(1, 0, 0.75, 0.42, 0, 0.92, 0.34), false, 'glare'],
        ['eBay product, mid-bright (WebP)', real(1, 0, 0.58, 0.35, 0.09, 0.46, 0.23), false, 'glare'],
        ['cat photo', real(1, 0, 0.4, 0.04, 0.2, 0.36, 0.03), true, 'none'],
        ['GitHub mark: black logo on transparency', real(0.43, 0.56, 0.01, 0, 1, 1, 0.99), false, 'invert'],
        ['Nike swoosh: black logo on transparency', real(0.26, 0.74, 0, 0, 1, 1, 1), false, 'invert'],
        ['bar chart on white', real(1, 0, 0.8, 0.73, 0, 0.96, 0.88), false, 'invert'],
        ['document screenshot', real(1, 0, 0.93, 0.91, 0.02, 0.98, 0.69), false, 'invert'],
        ['table on white', real(1, 0, 0.92, 0.9, 0.02, 0.98, 0.73), false, 'invert'],
        ['logo on white', real(1, 0, 0.88, 0.87, 0.11, 0.98, 0.91), false, 'invert'],
        ['shaded dark product cut-out on transparency', real(0.49, 0.5, 0.03, 0, 1, 0.88, 0.05), false, 'none'],
    ];

    it.each(cases)('%s', (_name, s, photoFormat, treatment) => {
        expect(triageImage(s, BIG, {photoFormat}).treatment).toBe(treatment);
    });

    // ssl.gstatic.com/ui/v1/icons/mail/rfr/logo_gmail_lockup_default_2x_r7.png (a PNG <img>, not an SVG nor a
    // CSS background): #1f1f1f lettering beside a coloured M, 82% transparent. Not flat in a 64 px sample
    // (antialiased strokes), so it is inverted for being icon-sized only, and a large rendering is not.
    const gmailLogo = real(0.17, 0.82, 0.18, 0, 0.45, 0.78, 0.56);

    it('Gmail header logo: dark lettering beside a coloured mark on transparency', () => {
        expect(triageImage(gmailLogo, GMAIL_LOGO)).toEqual({treatment: 'invert', reason: 'dark-on-transparent'});
    });

    it('a large lockup that is not flat is left alone, like a dark product cut-out', () => {
        expect(triageImage(gmailLogo, BIG)).toEqual({treatment: 'none', reason: 'ok'});
    });
});

describe('photo formats', () => {
    it('trusts the MIME type when it is known', () => {
        expect(isPhotoFormat('https://cdn.example/a', 'image/jpeg')).toBe(true);
        expect(isPhotoFormat('https://cdn.example/a', 'image/pjpeg')).toBe(true);
        expect(isPhotoFormat('https://cdn.example/a.jpg', 'image/png')).toBe(false);
        expect(isPhotoFormat('https://cdn.example/a.jpg', 'image/webp')).toBe(false);
    });

    it('else reads a data: header or the file extension, ignoring the query', () => {
        expect(isPhotoFormat('data:image/jpeg;base64,/9j/4AAQ')).toBe(true);
        expect(isPhotoFormat('data:image/png;base64,iVBOR')).toBe(false);
        expect(isPhotoFormat('https://m.media-amazon.com/images/I/515C28C5kIL._AC_UL640_QL65_.jpg')).toBe(true);
        expect(isPhotoFormat('https://cdn.example/photo.JPEG?w=300')).toBe(true);
        expect(isPhotoFormat('https://cdn.example/logo.png?format=jpg')).toBe(false);
        expect(isPhotoFormat('https://cdn.example/photo')).toBe(false);
        expect(isPhotoFormat('')).toBe(false);
    });
});

describe('large light background images: overlay + reveal', () => {
    it('reveal and element selectors keep pseudo-elements in the right place', () => {
        expect(revealSelector('.hero')).toBe(`.hero[${REVEAL_ATTR}]`);
        expect(revealSelector(' .hero::before ')).toBe(`.hero[${REVEAL_ATTR}]::before`);
        expect(revealSelector('.card:after')).toBe(`.card[${REVEAL_ATTR}]:after`);
        expect(elementSelector('.hero::before')).toBe('.hero');
        expect(elementSelector('.album .tile')).toBe('.album .tile');
    });

    it('overlays with an inset shadow (text stays crisp), lifts it while revealed, no motion when reduced', () => {
        const css = overlayCSS(['.hero', '.tile::before']);
        expect(css).toContain('.hero, .tile::before {');
        expect(css).toContain(`box-shadow: ${OVERLAY_SHADOW} !important;`);
        expect(css).toContain(`.hero[${REVEAL_ATTR}], .tile[${REVEAL_ATTR}]::before {`);
        expect(css).toContain('@media (prefers-reduced-motion: reduce)');
        expect(overlayCSS([])).toBe('');
    });

    it('dimmed images (both strengths) are revealed, inverted diagrams are not', () => {
        const css = triageCSS('dynamic');
        expect(css).toContain(`img[${IMAGE_ATTR}="dim"][${REVEAL_ATTR}], img[${IMAGE_ATTR}="glare"][${REVEAL_ATTR}] { filter: none !important; }`);
        expect(css).not.toContain(`img[${IMAGE_ATTR}="invert"][${REVEAL_ATTR}]`);
    });
});

describe('stylesheets per engine', () => {
    it('dynamic: filters on the image itself, glare dimmed harder than dim, motion only when allowed', () => {
        const css = triageCSS('dynamic');
        expect(css).toContain(`img[${IMAGE_ATTR}="invert"] { filter: invert(90%) hue-rotate(180deg) !important; }`);
        expect(css).toContain(`img[${IMAGE_ATTR}="dim"] { filter: brightness(75%) !important; }`);
        expect(css).toContain(`img[${IMAGE_ATTR}="glare"] { filter: brightness(60%) !important; }`);
        expect(css).toContain(`img[${IMAGE_ATTR}="pending"]`);
        expect(css).toContain('prefers-reduced-motion: no-preference');
    });

    it('filter engines: inverting means skipping the engine\'s re-inversion', () => {
        expect(triageCSS('filter')).toBe(`img[${IMAGE_ATTR}="invert"] { filter: none !important; }\n`);
    });
});

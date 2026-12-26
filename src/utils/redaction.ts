/**
 * MyEyes!: the report screenshot with nothing readable in it (adr/0012). The page
 * says where its text and pictures are (inject/redaction-map.ts), and this paints
 * a copy of the screenshot: text is wiped and random words are written in its
 * place, in the colours the pixels had, and every picture becomes a few blocks of
 * its colours. No page text is ever part of the input.
 */

export interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface TextBox extends Box {
    fontSize: number;
    /** A form field: it crops its own text, so it is wiped without the margin that would take its border. */
    field?: boolean;
}

/** Boxes are in CSS pixels of the visible viewport. */
export interface RedactionMap {
    /** The viewport with its scrollbars, and without them. */
    width: number;
    height: number;
    clientWidth: number;
    clientHeight: number;
    /** Screenshot pixels to a CSS pixel. */
    scale: number;
    texts: TextBox[];
    pictures: Box[];
}

export type RGB = [number, number, number];

/** A picture keeps at most this many blocks a side: enough for "it went dark", no face or word. */
const MAX_BLOCKS = 8;
const MIN_BLOCK = 16;
/** Glyphs overhang their line box a little. */
const BLEED = 2;

export function intersect(a: Box, b: Box): Box | null {
    const x = Math.max(a.x, b.x);
    const y = Math.max(a.y, b.y);
    const width = Math.min(a.x + a.width, b.x + b.width) - x;
    const height = Math.min(a.y + a.height, b.y + b.height) - y;
    return width > 0 && height > 0 ? {x, y, width, height} : null;
}

/** Both samples of a page: what moved while the screenshot was taken is covered in both places. */
export function mergeMaps(before: RedactionMap, after: RedactionMap): RedactionMap {
    if (before.width !== after.width || before.height !== after.height || before.scale !== after.scale) {
        throw new Error('the window changed during the screenshot');
    }
    const union = <T extends Box>(a: T[], b: T[]) => {
        const seen = new Set(a.map((box) => `${box.x},${box.y},${box.width},${box.height}`));
        return a.concat(b.filter((box) => !seen.has(`${box.x},${box.y},${box.width},${box.height}`)));
    };
    return {
        ...before,
        texts: union(before.texts, after.texts),
        pictures: union(before.pictures, after.pictures),
    };
}

/**
 * Whether a screenshot of this size is of the mapped viewport, with or without
 * its scrollbars: boxes laid over anything else would miss their text.
 */
export function fitsViewport(map: RedactionMap, imageWidth: number, imageHeight: number): boolean {
    const fits = (image: number, ...sizes: number[]) => sizes.some((size) => Math.abs(size * map.scale - image) <= 2);
    return fits(imageWidth, map.width, map.clientWidth) && fits(imageHeight, map.height, map.clientHeight);
}

/** CSS box to whole screenshot pixels, rounded outwards, grown by `bleed` CSS px. */
export function toPixels(box: Box, scale: number, imageWidth: number, imageHeight: number, bleed = 0): Box | null {
    const x = Math.floor((box.x - bleed) * scale);
    const y = Math.floor((box.y - bleed) * scale);
    const width = Math.ceil((box.x + box.width + bleed) * scale) - x;
    const height = Math.ceil((box.y + box.height + bleed) * scale) - y;
    return intersect({x, y, width, height}, {x: 0, y: 0, width: imageWidth, height: imageHeight});
}

/**
 * The background (the commonest colour) and the ink (the colours farthest from
 * it) of an RGBA block, so dark-on-dark text stays as hard to see as it was.
 */
export function sampleColors(data: Uint8ClampedArray): {background: RGB; ink: RGB} {
    const buckets = new Map<number, {count: number; sum: RGB}>();
    for (let i = 0; i < data.length; i += 4) {
        const key = (data[i] >> 4) << 8 | (data[i + 1] >> 4) << 4 | data[i + 2] >> 4;
        let bucket = buckets.get(key);
        if (!bucket) {
            buckets.set(key, bucket = {count: 0, sum: [0, 0, 0]});
        }
        bucket.count++;
        bucket.sum[0] += data[i];
        bucket.sum[1] += data[i + 1];
        bucket.sum[2] += data[i + 2];
    }
    const colors = Array.from(buckets.values(), ({count, sum}) => ({count, rgb: sum.map((v) => Math.round(v / count)) as RGB}));
    colors.sort((a, b) => b.count - a.count);
    const background = colors[0]?.rgb || [0, 0, 0];
    const distance = (c: RGB) => Math.abs(c[0] - background[0]) + Math.abs(c[1] - background[1]) + Math.abs(c[2] - background[2]);
    // the farthest tenth of the pixels that are not background: the core of the
    // glyphs, not their antialiased edges, and not one stray pixel
    const others = colors.slice(1).sort((a, b) => distance(b.rgb) - distance(a.rgb));
    const wanted = Math.max(1, Math.ceil(others.reduce((n, c) => n + c.count, 0) / 10));
    let taken = 0;
    const ink: RGB = [0, 0, 0];
    for (const color of others) {
        const n = Math.min(color.count, wanted - taken);
        color.rgb.forEach((v, i) => ink[i] += v * n);
        taken += n;
        if (taken >= wanted) {
            break;
        }
    }
    return {background, ink: taken ? ink.map((v) => Math.round(v / taken)) as RGB : background};
}

/** Made-up words, at least `length` characters of them. */
export function randomWords(length: number, random: () => number = Math.random): string {
    const letters = 'etaoinshrdlucmfwypvbgk';
    let text = '';
    while (text.length < length) {
        const size = 2 + Math.floor(random() * 6);
        let word = '';
        for (let i = 0; i < size; i++) {
            word += letters[Math.floor(random() * letters.length)];
        }
        text += `${text ? ' ' : ''}${word}`;
    }
    return text;
}

/** The size a picture is shrunk to before it is blown back up, `cell` pixels to a CSS pixel. */
export function blockGrid(width: number, height: number, cell = 1): {columns: number; rows: number} {
    const side = Math.max(MIN_BLOCK * cell, Math.max(width, height) / MAX_BLOCKS);
    return {columns: Math.max(1, Math.round(width / side)), rows: Math.max(1, Math.round(height / side))};
}

const css = ([r, g, b]: RGB) => `rgb(${r}, ${g}, ${b})`;

type Context = Pick<CanvasRenderingContext2D, 'canvas' | 'drawImage' | 'getImageData' | 'fillRect' | 'fillText' | 'save' | 'restore' | 'beginPath' | 'rect' | 'clip'
    | 'fillStyle' | 'font' | 'textBaseline' | 'imageSmoothingEnabled'>;

/**
 * Paints over a canvas that already holds the screenshot. `scratch` is a second
 * canvas context, at least as large as any block grid.
 */
export function redact(ctx: Context, scratch: Context, map: RedactionMap, random: () => number = Math.random): void {
    const {width, height} = ctx.canvas;
    if (!fitsViewport(map, width, height)) {
        throw new Error('the screenshot is not of the mapped viewport');
    }
    const {scale} = map;

    // every colour is read from the untouched screenshot: boxes overlap pictures
    // and each other, and a wiped box has no ink left
    const texts = map.texts.flatMap((text) => {
        const box = toPixels(text, scale, width, height, text.field ? 0 : BLEED);
        return box ? [{box, text, colors: sampleColors(ctx.getImageData(box.x, box.y, box.width, box.height).data)}] : [];
    });

    const wipe = () => {
        for (const {box, colors} of texts) {
            ctx.fillStyle = css(colors.background);
            ctx.fillRect(box.x, box.y, box.width, box.height);
        }
    };

    // text goes first, so that no block of a photo behind it is averaged from it
    wipe();
    for (const picture of map.pictures) {
        const box = toPixels(picture, scale, width, height);
        if (!box) {
            continue;
        }
        const {columns, rows} = blockGrid(box.width, box.height, scale);
        scratch.drawImage(ctx.canvas, box.x, box.y, box.width, box.height, 0, 0, columns, rows);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(scratch.canvas, 0, 0, columns, rows, box.x, box.y, box.width, box.height);
    }
    // and again, for the words to sit on their own background
    wipe();

    for (const {box, text, colors} of texts) {
        const size = Math.max(1, Math.min(text.fontSize, text.height) * scale);
        ctx.save();
        ctx.beginPath();
        ctx.rect(box.x, box.y, box.width, box.height);
        ctx.clip();
        ctx.fillStyle = css(colors.ink);
        ctx.font = `${size}px sans-serif`;
        ctx.textBaseline = 'middle';
        // a sans glyph is about half its size wide; the clip takes the surplus
        ctx.fillText(randomWords(Math.ceil(text.width * scale / (size * 0.5)), random), Math.floor(text.x * scale), Math.floor((text.y + text.height / 2) * scale));
        ctx.restore();
    }
}

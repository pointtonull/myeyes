import {
    blockGrid, fitsViewport, intersect, mergeMaps, randomWords, redact, sampleColors, toPixels,
} from '../../../src/utils/redaction';
import type {RedactionMap} from '../../../src/utils/redaction';

function makeMap(over: Partial<RedactionMap> = {}): RedactionMap {
    return {width: 800, height: 600, clientWidth: 785, clientHeight: 600, scale: 2, texts: [], pictures: [], ...over};
}

type Call = [string, ...unknown[]];

/** A canvas context that records what was done to it. */
function makeContext(width: number, height: number, calls: Call[] = []) {
    const record = (name: string) => (...args: unknown[]) => calls.push([name, ...args]);
    const context = {
        canvas: {width, height},
        fillStyle: '',
        font: '',
        textBaseline: '',
        imageSmoothingEnabled: true,
        getImageData: (x: number, y: number, w: number, h: number) => {
            calls.push(['getImageData', x, y, w, h]);
            return {data: new Uint8ClampedArray([255, 255, 255, 255, 255, 255, 255, 255, 0, 0, 0, 255])};
        },
        drawImage: record('drawImage'),
        fillRect: (...args: number[]) => calls.push(['fillRect', ...args, context.fillStyle]),
        fillText: (...args: unknown[]) => calls.push(['fillText', ...args, context.fillStyle]),
        save: record('save'),
        restore: record('restore'),
        beginPath: record('beginPath'),
        rect: record('rect'),
        clip: record('clip'),
    };
    const named = (name: string) => calls.filter((call) => call[0] === name).map((call) => call.slice(1));
    return {context: context as any, calls, named};
}

describe('boxes', () => {
    test('intersect keeps the shared part only', () => {
        expect(intersect({x: 0, y: 0, width: 10, height: 10}, {x: 5, y: 8, width: 10, height: 10}))
            .toEqual({x: 5, y: 8, width: 5, height: 2});
        expect(intersect({x: 0, y: 0, width: 10, height: 10}, {x: 10, y: 0, width: 5, height: 5})).toBeNull();
    });

    test('screenshot pixels are rounded outwards and stay inside the picture', () => {
        expect(toPixels({x: 10.4, y: 3.6, width: 5.2, height: 2}, 1.5, 100, 100))
            .toEqual({x: 15, y: 5, width: 9, height: 4});
        expect(toPixels({x: 0, y: 0, width: 50, height: 10}, 2, 100, 100, 2))
            .toEqual({x: 0, y: 0, width: 100, height: 24});
        expect(toPixels({x: 200, y: 0, width: 5, height: 5}, 1, 100, 100)).toBeNull();
    });
});

describe('the screenshot must be of the mapped viewport', () => {
    test('with the scrollbar in it or not', () => {
        expect(fitsViewport(makeMap(), 1600, 1200)).toBe(true);
        expect(fitsViewport(makeMap(), 1570, 1200)).toBe(true);
    });

    test('rounding at a fractional scale is allowed', () => {
        expect(fitsViewport(makeMap({width: 1001, clientWidth: 1001, scale: 1.5}), 1500, 900)).toBe(true);
    });

    test('any other size is refused, so boxes are never laid askew', () => {
        expect(fitsViewport(makeMap(), 800, 600)).toBe(false);
        expect(fitsViewport(makeMap(), 1600, 1100)).toBe(false);
        expect(() => redact(makeContext(800, 600).context, makeContext(8, 8).context, makeMap())).toThrow();
    });
});

describe('the two maps of a page', () => {
    const box = {x: 1, y: 2, width: 3, height: 4};

    test('are both covered', () => {
        const moved = {...box, y: 20};
        const merged = mergeMaps(makeMap({texts: [{...box, fontSize: 12}], pictures: [box]}), makeMap({texts: [{...moved, fontSize: 12}], pictures: [box]}));
        expect(merged.texts.map((t) => t.y)).toEqual([2, 20]);
        expect(merged.pictures).toEqual([box]);
    });

    test('are refused when the window changed between them', () => {
        expect(() => mergeMaps(makeMap(), makeMap({width: 700}))).toThrow();
        expect(() => mergeMaps(makeMap(), makeMap({scale: 1}))).toThrow();
    });
});

describe('colours and words', () => {
    test('the commonest colour is the background, the farthest one the ink', () => {
        const white = [250, 250, 250, 255];
        const grey = [180, 180, 180, 255];
        const black = [10, 10, 10, 255];
        const data = new Uint8ClampedArray([white, white, white, white, white, white, grey, black].flat());
        expect(sampleColors(data)).toEqual({background: [250, 250, 250], ink: [10, 10, 10]});
    });

    test('a single colour is both', () => {
        const data = new Uint8ClampedArray([1, 2, 3, 255, 1, 2, 3, 255]);
        expect(sampleColors(data)).toEqual({background: [1, 2, 3], ink: [1, 2, 3]});
    });

    test('words are made up to the length asked for', () => {
        let n = 0;
        const text = randomWords(40, () => (n++ % 17) / 17);
        expect(text.length).toBeGreaterThanOrEqual(40);
        expect(text).toMatch(/^[a-z]+( [a-z]+)*$/);
    });

    test('a picture keeps a handful of blocks', () => {
        expect(blockGrid(1600, 800)).toEqual({columns: 8, rows: 4});
        expect(blockGrid(100, 40)).toEqual({columns: 6, rows: 3});
        expect(blockGrid(10, 10, 2)).toEqual({columns: 1, rows: 1});
    });
});

describe('painting over the screenshot', () => {
    const text = {x: 10, y: 20, width: 100, height: 16, fontSize: 14};
    const picture = {x: 200, y: 100, width: 320, height: 160};
    const run = () => {
        const page = makeContext(1600, 1200);
        const scratch = makeContext(32, 32);
        redact(page.context, scratch.context, makeMap({texts: [text], pictures: [picture]}), () => 0.5);
        return {page, scratch};
    };

    test('every text box is wiped whole, with a margin, before anything is written', () => {
        const {page} = run();
        const wipe = [16, 36, 208, 40, 'rgb(255, 255, 255)'];
        expect(page.named('fillRect')).toEqual([wipe, wipe]);
        const order = page.calls.map((call) => call[0]);
        expect(order.lastIndexOf('fillRect')).toBeLessThan(order.indexOf('fillText'));
    });

    test('a form field is wiped without the margin, so its border stays', () => {
        const page = makeContext(1600, 1200);
        redact(page.context, makeContext(32, 32).context, makeMap({texts: [{...text, field: true}]}));
        expect(page.named('fillRect')[0]).toEqual([20, 40, 200, 32, 'rgb(255, 255, 255)']);
    });

    test('text is wiped before a picture is shrunk, and again over the blocks', () => {
        const calls: Call[] = [];
        const page = makeContext(1600, 1200, calls);
        const scratch = makeContext(32, 32, calls);
        redact(page.context, scratch.context, makeMap({texts: [text], pictures: [picture]}));
        const order = calls.map((call) => call[0]).filter((name) => name === 'fillRect' || name === 'drawImage');
        // wipe, shrink, blow up, wipe
        expect(order).toEqual(['fillRect', 'drawImage', 'drawImage', 'fillRect']);
    });

    test('the words written are made up, in the ink colour, kept to the box', () => {
        const {page} = run();
        const [[words, x, y, ink]] = page.named('fillText') as Array<[string, number, number, string]>;
        expect(words).toMatch(/^[a-z]+( [a-z]+)*$/);
        expect([x, y, ink]).toEqual([20, 56, 'rgb(0, 0, 0)']);
        expect(page.named('rect')).toEqual([[16, 36, 208, 40]]);
        expect(page.named('clip')).toHaveLength(1);
    });

    test('colours are read before anything is painted', () => {
        const order = run().page.calls.map((call) => call[0]);
        expect(order[0]).toBe('getImageData');
    });

    test('a picture is shrunk to a few blocks and blown back up unsmoothed', () => {
        const {page, scratch} = run();
        expect(scratch.named('drawImage')).toEqual([[page.context.canvas, 400, 200, 640, 320, 0, 0, 8, 4]]);
        expect(page.named('drawImage')).toEqual([[scratch.context.canvas, 0, 0, 8, 4, 400, 200, 640, 320]]);
        expect(page.context.imageSmoothingEnabled).toBe(false);
    });
});

import {parse} from '../../../src/utils/color';

type Pixel = [number, number, number, number];

// What the parse canvas can read. It reads `currentColor` as black, being detached.
const readable: Record<string, Pixel> = {
    '#000': [0, 0, 0, 1],
    '#fff': [255, 255, 255, 1],
    'oklab(0.9 0 0)': [222, 222, 222, 1],
    'oklab(0.6 0 0 / 0.4)': [128, 128, 128, 0.4],
    'color-mix(in srgb, red 60%, transparent)': [255, 0, 0, 0.6],
    'color-mix(in oklab, currentcolor 60%, transparent)': [0, 0, 0, 0.6],
    'rgb(from currentcolor r g b / 50%)': [0, 0, 0, 0.5],
};

/** A canvas as the parser uses it: an unreadable `fillStyle` is ignored, `fillRect` paints over the pixel. */
function fakeContext() {
    let style = '#000';
    let pixel: Pixel = [0, 0, 0, 0];
    return {
        get fillStyle() {
            return style;
        },
        set fillStyle(value: string) {
            if (value in readable) {
                style = value;
            }
        },
        clearRect() {
            pixel = [0, 0, 0, 0];
        },
        fillRect() {
            const [r, g, b, a] = readable[style];
            const below = pixel[3] * (1 - a);
            const alpha = a + below;
            pixel = [(r * a + pixel[0] * below) / alpha, (g * a + pixel[1] * below) / alpha, (b * a + pixel[2] * below) / alpha, alpha];
        },
        getImageData() {
            return {data: [...pixel.slice(0, 3).map(Math.round), Math.round(pixel[3] * 255)]};
        },
    };
}

beforeAll(() => {
    (globalThis as any).document = {createElement: () => ({getContext: fakeContext})};
});

afterAll(() => {
    delete (globalThis as any).document;
});

test('A see-through colour is not painted over the one parsed before it', () => {
    expect(parse('oklab(0.9 0 0)')).toEqual({r: 222, g: 222, b: 222, a: 1});
    expect(parse('oklab(0.6 0 0 / 0.4)')).toEqual({r: 128, g: 128, b: 128, a: 0.4});
    expect(parse('color-mix(in srgb, red 60%, transparent)')).toEqual({r: 255, g: 0, b: 0, a: 0.6});
});

test('A colour the canvas cannot read is not the one parsed before it', () => {
    expect(parse('oklab(0.9 0 0)')).not.toBeNull();
    expect(parse('color-mix(in oklab, var(--brand) 50%, white)')).toBeNull();
});

test('A colour made of currentColor is unknown, not black', () => {
    expect(parse('color-mix(in oklab, currentColor 60%, transparent)')).toBeNull();
    expect(parse('rgb(from currentColor r g b / 50%)')).toBeNull();
});

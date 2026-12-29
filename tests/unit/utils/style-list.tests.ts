import {contrast, selectorPart, styleList} from '../../../src/utils/style-list';
import type {Colors, Sample} from '../../../src/utils/style-list';

const DARK: Colors = {background: 'rgb(24, 26, 27)', image: 'none', text: 'rgb(232, 230, 227)', backdrop: 'rgb(24, 26, 27)'};
const PAGE: Colors = {background: 'rgb(255, 255, 255)', image: 'none', text: 'rgb(34, 34, 34)', backdrop: 'rgb(255, 255, 255)'};

function sample(themed: Partial<Colors> = {}, over: Partial<Sample> = {}): Sample {
    return {selector: 'div.menu', hasText: true, width: 200, height: 100, themed: {...DARK, ...themed}, page: PAGE, ...over};
}

describe('the style list', () => {
    test('says nothing about a page the theme got right', () => {
        expect(styleList([sample(), sample({background: 'rgba(0, 0, 0, 0)'})])).toBeNull();
    });

    test('lists a surface still light, with both colors', () => {
        const list = styleList([sample({background: 'rgb(255, 255, 255)', backdrop: 'rgb(255, 255, 255)', text: 'rgb(0, 0, 0)'})]);
        expect(list).toBe('Still light:\n  div.menu: background #ffffff, without MyEyes! #ffffff');
    });

    test('lists a light gradient, never the address of a picture', () => {
        const image = 'linear-gradient(rgb(250, 250, 250), rgb(10, 10, 10)), url("https://private.example/jane.png")';
        const list = styleList([sample({image})])!;
        expect(list).toContain('div.menu: background #181a1b, without MyEyes! #ffffff, has a background image');
        expect(list).not.toContain('private.example');
    });

    test('small or see-through light things are not surfaces', () => {
        const light = 'rgb(255, 255, 255)';
        expect(styleList([
            sample({background: light}, {width: 10, hasText: false}),
            sample({background: 'rgba(255, 255, 255, 0.2)'}),
        ])).toBeNull();
    });

    test('lists text the theme made hard to read', () => {
        const list = styleList([sample({text: 'rgb(60, 60, 60)'}, {selector: 'p'})])!;
        expect(list).toMatch(/^Hard to read:\n {2}p: contrast 1\.\d \(without MyEyes! 15\.9\), text #3c3c3c on #181a1b, without MyEyes! #222222 on #ffffff$/);
    });

    test('leaves out text the page itself made faint, and elements with none', () => {
        const faint = {text: 'rgb(60, 60, 60)'};
        expect(styleList([
            sample(faint, {page: {...PAGE, text: 'rgb(230, 230, 230)'}}),
            sample(faint, {hasText: false}),
            sample({...faint, backdrop: null}),
        ])).toBeNull();
    });

    test('groups what is alike and keeps the worst twenty', () => {
        const white = {background: 'rgb(255, 255, 255)'};
        const many = Array.from({length: 30}, (_, i) => sample(white, {selector: `li.row-${i}`, width: 100 + i, hasText: false}));
        const list = styleList([...many, sample(white, {selector: 'li.row-29', hasText: false})])!.split('\n');
        expect(list).toHaveLength(22);
        expect(list[1]).toBe('  li.row-29: background #ffffff, without MyEyes! #ffffff (×2)');
        expect(list[21]).toBe('  and 10 more');
    });

    test('keeps class names, not ids in disguise', () => {
        expect(selectorPart('a', ['nav-link', 'user-839201', 'jane@example.com', 'active', 'third'])).toBe('a.nav-link.active');
    });

    test('measures contrast as WCAG does', () => {
        expect(contrast({r: 0, g: 0, b: 0}, {r: 255, g: 255, b: 255})).toBeCloseTo(21);
    });
});

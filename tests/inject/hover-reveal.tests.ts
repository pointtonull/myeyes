import {ARMED_MS, armLookAtPhoto, runHoverReveal, stopHoverReveal} from '../../src/inject/hover-reveal';
import {IMAGE_ATTR, REVEAL_ATTR} from '../../src/utils/image-triage';

// adr/0019: the armed look-at-a-photo mode, in a real browser (a `click` is what a tap ends in)

let container: HTMLElement;
let reached: Element[];
const pageHandler = (e: Event) => reached.push(e.target as Element);

const photo = (verdict = 'dim', style = 'display: block; width: 60px; height: 40px;') =>
    `<img ${IMAGE_ATTR}="${verdict}" style="${style}" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">`;

function tap(target: Element, at: Element = target): MouseEvent {
    const r = at.getBoundingClientRect();
    const e = new MouseEvent('click', {bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2});
    target.dispatchEvent(e);
    return e;
}

const shown = (el: Element) => el.hasAttribute(REVEAL_ATTR);

beforeEach(() => {
    container = document.body;
    container.innerHTML = '';
    // what the page would do with a tap: a link opening, a handler running
    reached = [];
    container.addEventListener('click', pageHandler);
    runHoverReveal();
});

afterEach(() => {
    container.removeEventListener('click', pageHandler);
    stopHoverReveal();
    jasmine.clock().uninstall();
    container.innerHTML = '';
});

describe('MyEyes! look at a photo', () => {
    it('does not arm where MyEyes! is not running', () => {
        stopHoverReveal();
        expect(armLookAtPhoto()).toBe(false);
    });

    it('reveals the next tapped photo and keeps the tap from the page', () => {
        container.innerHTML = `<a href="#opened">${photo()}</a><p>text</p>`;
        const img = container.querySelector('img')!;
        expect(armLookAtPhoto()).toBe(true);
        const e = tap(img);
        expect(shown(img)).toBe(true);
        expect(e.defaultPrevented).toBe(true);
        expect(reached).toEqual([]);
    });

    it('reveals one photo only, the innermost one tapped', () => {
        container.innerHTML = `${photo()}${photo()}`;
        const [first, second] = Array.from(container.querySelectorAll('img'));
        armLookAtPhoto();
        tap(second);
        expect(shown(first)).toBe(false);
        expect(shown(second)).toBe(true);
    });

    it('takes a photo that is still pending, and a glaring one', () => {
        container.innerHTML = `${photo('pending')}${photo('glare')}`;
        for (const img of Array.from(container.querySelectorAll('img'))) {
            armLookAtPhoto();
            tap(img);
            expect(shown(img)).toBe(true);
        }
    });

    it('leaves an inverted diagram alone', () => {
        container.innerHTML = `<a href="#opened">${photo('invert')}</a>`;
        const img = container.querySelector('img')!;
        armLookAtPhoto();
        const e = tap(img);
        expect(shown(img)).toBe(false);
        expect(e.defaultPrevented).toBe(false);
        expect(reached).toEqual([img]);
    });

    it('finds a photo the finger cannot hit, from where the tap is', () => {
        // a lazy loader's tile: pointer-events none inside a link, so the tap lands on the link
        container.innerHTML = `<a href="#opened" style="display: block; width: 60px; height: 40px;">${photo('dim', 'display: block; width: 60px; height: 40px; pointer-events: none;')}</a>`;
        const link = container.querySelector('a')!;
        const img = container.querySelector('img')!;
        armLookAtPhoto();
        const e = tap(link, img);
        expect(shown(img)).toBe(true);
        expect(e.defaultPrevented).toBe(true);
    });

    it('finds a photo under a layer of its own card: a stretched link, a caption box', () => {
        container.innerHTML = '<div style="position: relative; width: 60px; height: 40px;">' +
            `${photo()}<a href="#opened" style="position: absolute; top: 0; left: 0; right: 0; bottom: 0;"></a></div>`;
        const link = container.querySelector('a')!;
        const img = container.querySelector('img')!;
        armLookAtPhoto();
        const e = tap(link, img);
        expect(shown(img)).toBe(true);
        expect(e.defaultPrevented).toBe(true);
        expect(reached).toEqual([]);
    });

    it('leaves a control over a photo its tap: a wishlist button is not "look at it"', () => {
        container.innerHTML = '<div style="position: relative; width: 60px; height: 40px;">' +
            `${photo()}<button style="position: absolute; top: 0; left: 0; width: 20px; height: 20px;"><span>♥</span></button></div>`;
        const heart = container.querySelector('span')!;
        const img = container.querySelector('img')!;
        armLookAtPhoto();
        const e = tap(heart, heart);
        expect(shown(img)).toBe(false);
        expect(e.defaultPrevented).toBe(false);
        expect(reached).toEqual([heart]);
    });

    it('does not look through a layer that is not of the photo\'s card: a dialog over the page', () => {
        container.innerHTML = `${photo()}<div style="position: fixed; top: 0; left: 0; right: 0; bottom: 0;"><p>dialog</p></div>`;
        const dialog = container.querySelector('p')!;
        const img = container.querySelector('img')!;
        armLookAtPhoto();
        const e = tap(dialog.parentElement!, img);
        expect(shown(img)).toBe(false);
        expect(e.defaultPrevented).toBe(false);
    });

    it('does not reveal a photo that covers most of the page', () => {
        container.innerHTML = `<a href="#opened">${photo('dim', 'display: block; width: 100vw; height: 100vh;')}</a>`;
        const img = container.querySelector('img')!;
        armLookAtPhoto();
        const e = tap(img);
        expect(shown(img)).toBe(false);
        expect(e.defaultPrevented).toBe(false);
    });

    it('shows the photo dimmed again at the next tap, which goes on to the page', () => {
        container.innerHTML = `${photo()}<p>text</p>`;
        const img = container.querySelector('img')!;
        const p = container.querySelector('p')!;
        armLookAtPhoto();
        tap(img);
        const e = tap(p);
        expect(shown(img)).toBe(false);
        expect(e.defaultPrevented).toBe(false);
        expect(reached).toEqual([p]);
    });

    it('is one-shot: the photo is not revealed by the tap that hides it, nor by a later one', () => {
        container.innerHTML = `<a href="#opened">${photo()}</a>`;
        const img = container.querySelector('img')!;
        armLookAtPhoto();
        tap(img);
        tap(img); // hides it, and goes on
        expect(shown(img)).toBe(false);
        const later = tap(img);
        expect(shown(img)).toBe(false);
        expect(later.defaultPrevented).toBe(false);
    });

    it('shows the photo dimmed again when anything scrolls', () => {
        container.innerHTML = `${photo()}<div style="overflow: auto; height: 10px;"><p>text</p></div>`;
        const img = container.querySelector('img')!;
        for (const scrolled of [document, container.querySelector('div')!] as EventTarget[]) {
            armLookAtPhoto();
            tap(img);
            expect(shown(img)).toBe(true);
            scrolled.dispatchEvent(new Event('scroll'));
            expect(shown(img)).toBe(false);
        }
    });

    it('does not disarm on a scroll: the photo may be further down', () => {
        container.innerHTML = photo();
        const img = container.querySelector('img')!;
        armLookAtPhoto();
        document.dispatchEvent(new Event('scroll'));
        tap(img);
        expect(shown(img)).toBe(true);
    });

    it('disarms on a tap on anything else, which goes on as normal', () => {
        container.innerHTML = `<p>text</p><a href="#opened">${photo()}</a>`;
        const p = container.querySelector('p')!;
        const img = container.querySelector('img')!;
        armLookAtPhoto();
        const elsewhere = tap(p);
        expect(elsewhere.defaultPrevented).toBe(false);
        const later = tap(img);
        expect(shown(img)).toBe(false);
        expect(later.defaultPrevented).toBe(false);
        expect(reached).toEqual([p, img]);
    });

    it('reveals nothing on a tap when it was not armed', () => {
        container.innerHTML = `<a href="#opened">${photo()}</a>`;
        const img = container.querySelector('img')!;
        const e = tap(img);
        expect(shown(img)).toBe(false);
        expect(e.defaultPrevented).toBe(false);
        expect(reached).toEqual([img]);
    });

    it('lapses on its own, so a link does not stay stopped for ever', () => {
        jasmine.clock().install();
        container.innerHTML = `<a href="#opened">${photo()}</a>`;
        const img = container.querySelector('img')!;
        armLookAtPhoto();
        jasmine.clock().tick(ARMED_MS - 1);
        // still armed a moment before: arming again starts the wait over
        armLookAtPhoto();
        jasmine.clock().tick(ARMED_MS - 1);
        const early = tap(img);
        expect(early.defaultPrevented).toBe(true);
        tap(img); // hide it

        armLookAtPhoto();
        jasmine.clock().tick(ARMED_MS);
        const late = tap(img);
        expect(shown(img)).toBe(false);
        expect(late.defaultPrevented).toBe(false);
    });

    it('shows the photo dimmed again, and disarms, when the page goes to the background', () => {
        container.innerHTML = photo();
        const img = container.querySelector('img')!;
        const hide = () => {
            Object.defineProperty(document, 'visibilityState', {configurable: true, get: () => 'hidden'});
            document.dispatchEvent(new Event('visibilitychange'));
            delete (document as any).visibilityState;
        };
        armLookAtPhoto();
        tap(img);
        hide();
        expect(shown(img)).toBe(false);

        armLookAtPhoto();
        hide();
        tap(img);
        expect(shown(img)).toBe(false);
    });

    it('is gone when MyEyes! stops', () => {
        container.innerHTML = photo();
        const img = container.querySelector('img')!;
        armLookAtPhoto();
        tap(img);
        stopHoverReveal();
        expect(shown(img)).toBe(false);

        runHoverReveal();
        armLookAtPhoto();
        stopHoverReveal();
        runHoverReveal();
        const e = tap(img);
        expect(shown(img)).toBe(false);
        expect(e.defaultPrevented).toBe(false);
    });

    it('keeps its photo when the finger that lifted ends a hover on it', () => {
        jasmine.clock().install();
        container.innerHTML = photo();
        const img = container.querySelector('img')!;
        // a finger held on the photo reveals it by hover, as on a desktop pointer...
        img.dispatchEvent(new PointerEvent('pointerover', {bubbles: true, pointerType: 'touch'}));
        jasmine.clock().tick(400);
        expect(shown(img)).toBe(true);
        // ...and a look-at-a-photo tap is the same photo: lifting ends the hover, not the look
        armLookAtPhoto();
        tap(img);
        img.dispatchEvent(new PointerEvent('pointerout', {bubbles: true, pointerType: 'touch', relatedTarget: null}));
        expect(shown(img)).toBe(true);
    });
});

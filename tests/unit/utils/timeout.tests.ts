import {afterEach, beforeEach, describe, expect, jest, test} from '@jest/globals';

import {withTimeout} from '../../../src/utils/timeout';

describe('withTimeout', () => {
    beforeEach(() => {
        jest.useFakeTimers();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    test('resolves with the value when the promise is quicker, and leaves no timer behind', async () => {
        const result = withTimeout(Promise.resolve('ok'), 1000, 'too slow');
        await expect(result).resolves.toBe('ok');
        expect(jest.getTimerCount()).toBe(0);
    });

    test('passes the promise\'s own rejection through, and leaves no timer behind', async () => {
        const result = withTimeout(Promise.reject(new Error('boom')), 1000, 'too slow');
        await expect(result).rejects.toThrow('boom');
        expect(jest.getTimerCount()).toBe(0);
    });

    test('rejects with the message when the promise never settles', async () => {
        const result = withTimeout(new Promise<string>(() => undefined), 1000, 'too slow');
        const caught = expect(result).rejects.toThrow('too slow');
        jest.advanceTimersByTime(999);
        expect(jest.getTimerCount()).toBe(1);
        jest.advanceTimersByTime(1);
        await caught;
        expect(jest.getTimerCount()).toBe(0);
    });

    test('a promise that settles after the timeout changes nothing', async () => {
        let resolveLate: (value: string) => void = () => undefined;
        const late = new Promise<string>((resolve) => resolveLate = resolve);
        const result = withTimeout(late, 1000, 'too slow');
        const caught = expect(result).rejects.toThrow('too slow');
        jest.advanceTimersByTime(1000);
        await caught;
        resolveLate('late');
        await Promise.resolve();
        await expect(result).rejects.toThrow('too slow');
    });
});

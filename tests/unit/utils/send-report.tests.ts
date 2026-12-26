import type {ReportPayload} from '../../../src/utils/report-issue';
import {sendReport, submitReport} from '../../../src/utils/send-report';

const PAYLOAD: ReportPayload = {version: 1, site: 'https://broken.example/', note: '', details: [], styles: null, screenshot: null};

function answering(body: unknown, ok = true) {
    const fetch = jest.fn().mockResolvedValue({ok, status: ok ? 200 : 500, json: async () => body});
    (global as any).fetch = fetch;
    return fetch;
}

describe('sending a report', () => {
    test('posts it as plain text, with no cookies or referrer', async () => {
        const fetch = answering({ok: true});
        await sendReport('https://receiver.example/exec', PAYLOAD);
        const [url, init] = fetch.mock.calls[0];
        expect(url).toBe('https://receiver.example/exec');
        expect(init).toMatchObject({method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer'});
        expect(init.headers).toEqual({'Content-Type': 'text/plain;charset=utf-8'});
        expect(JSON.parse(init.body)).toEqual(PAYLOAD);
    });

    test('counts as sent only when the receiver says so', async () => {
        answering({ok: false, error: 'too many reports today'});
        await expect(sendReport('https://receiver.example/exec', PAYLOAD)).rejects.toThrow('too many reports today');
        answering({ok: true}, false);
        await expect(sendReport('https://receiver.example/exec', PAYLOAD)).rejects.toThrow('HTTP 500');
        answering('<html>sign in</html>');
        await expect(sendReport('https://receiver.example/exec', PAYLOAD)).rejects.toThrow();
    });
});

describe('the consent gate', () => {
    test('a no posts nothing', async () => {
        const fetch = answering({ok: true});
        const onSending = jest.fn();
        expect(await submitReport(Promise.resolve(false), 'https://receiver.example/exec', PAYLOAD, onSending)).toBe('refused');
        expect(fetch).not.toHaveBeenCalled();
        expect(onSending).not.toHaveBeenCalled();
    });

    test('nothing is posted before the answer', async () => {
        const fetch = answering({ok: true});
        let answer!: (yes: boolean) => void;
        const allowed = new Promise<boolean>((resolve) => answer = resolve);
        const outcome = submitReport(allowed, 'https://receiver.example/exec', PAYLOAD, () => {});
        await Promise.resolve();
        expect(fetch).not.toHaveBeenCalled();
        answer(true);
        expect(await outcome).toBe('sent');
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    test('says when the receiver did not take it', async () => {
        answering({ok: false});
        expect(await submitReport(Promise.resolve(true), 'https://receiver.example/exec', PAYLOAD, () => {})).toBe('failed');
    });
});

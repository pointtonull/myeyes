/**
 * `promise`, or a rejection with `message` once `ms` have passed without it settling.
 * The timer is cleared as soon as the promise settles. The promise itself is not
 * cancelled: if it settles later, nobody listens (no unhandled rejection either).
 */
export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(message)), ms);
        promise.then(
            (value) => {
                clearTimeout(timer);
                resolve(value);
            },
            (reason) => {
                clearTimeout(timer);
                reject(reason);
            },
        );
    });
}

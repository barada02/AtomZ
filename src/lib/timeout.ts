/** Chrome's availability() can stay pending (seen in headless Chrome), so never await it unbounded. */
export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} gave no answer within ${ms / 1000} s`)), ms);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

export const AVAILABILITY_TIMEOUT_MS = 10_000;

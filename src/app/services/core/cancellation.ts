import { Observable, firstValueFrom, takeUntil } from 'rxjs';

export class OperationCancelledError extends Error {
  constructor() {
    super('Stopped.');
    this.name = 'OperationCancelledError';
  }
}

export function throwIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new OperationCancelledError();
}

/** Unsubscribing also aborts the underlying Angular HTTP request. */
export function receiveCancellable<T>(source: Observable<T>, signal?: AbortSignal): Promise<T> {
  const cancelled = new Observable<never>((subscriber) => {
    const stop = () => subscriber.error(new OperationCancelledError());
    if (signal?.aborted) {
      stop();
      return;
    }
    signal?.addEventListener('abort', stop, { once: true });
    return () => signal?.removeEventListener('abort', stop);
  });
  return firstValueFrom(source.pipe(takeUntil(cancelled)));
}

/** Ignore late results from work that cannot itself be interrupted, such as compilation. */
export function waitCancellable<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const stop = () => { cleanup(); reject(new OperationCancelledError()); };
    const cleanup = () => signal?.removeEventListener('abort', stop);
    signal?.addEventListener('abort', stop, { once: true });
    work.then((value) => {
      cleanup();
      signal?.aborted ? stop() : resolve(value);
    }, (error: unknown) => {
      cleanup();
      reject(signal?.aborted ? new OperationCancelledError() : error);
    });
    if (signal?.aborted) { cleanup(); stop(); }
  });
}

import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { OperationCancelledError, receiveCancellable } from './cancellation';

describe('request cancellation', () => {
  it('aborts the HTTP request when Stop is requested', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const controller = new AbortController();
    const http = TestBed.inject(HttpTestingController);
    const work = receiveCancellable(TestBed.inject(HttpClient).get('/test-generation'), controller.signal);
    const stopped = expect(work).rejects.toBeInstanceOf(OperationCancelledError);
    const request = http.expectOne('/test-generation');

    controller.abort();
    await stopped;

    expect(request.cancelled).toBe(true);
    http.verify();
  });
});

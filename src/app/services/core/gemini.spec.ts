import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { GeminiService } from './gemini';
import { environment } from '../../../environments/environment';

describe('Gemini response usage', () => {
  const original = { ...environment.gemini };
  beforeEach(() => {
    environment.gemini.apiKey = 'test-key';
    environment.gemini.apiBaseUrl = 'https://model.test/v1beta';
    environment.gemini.models = { builder: 'builder', chat: 'chat' };
  });
  afterEach(() => { Object.assign(environment.gemini, original); vi.unstubAllGlobals(); });
  it('sends rendered PNGs as inline image parts alongside the request', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const service = TestBed.inject(GeminiService), http = TestBed.inject(HttpTestingController);
    const response = firstValueFrom(service.generateText({ mode: 'builder', prompt: 'Compare the two views',
      images: [{ mimeType: 'image/png', data: 'first-image' }, { mimeType: 'image/png', data: 'second-image' }] }));
    const request = http.expectOne('https://model.test/v1beta/models/builder:generateContent?key=test-key');
    expect(request.request.body.contents[0].parts).toEqual([
      { inlineData: { mimeType: 'image/png', data: 'first-image' } },
      { inlineData: { mimeType: 'image/png', data: 'second-image' } }, { text: 'Compare the two views' },
    ]);
    request.flush({ candidates: [{ content: { parts: [{ text: 'Pass' }] } }] });
    expect(await response).toBe('Pass'); http.verify();
  });
  it('delivers usage and finish reason to the right request when responses arrive out of order', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const service = TestBed.inject(GeminiService);
    const http = TestBed.inject(HttpTestingController);
    const buildMetadata = vi.fn();
    const chatMetadata = vi.fn();
    const build = firstValueFrom(service.generateText({ mode: 'builder', prompt: 'Build', onResponse: buildMetadata,
      thinkingLevel: 'LOW', maxOutputTokens: 8192 }));
    const chat = firstValueFrom(service.generateText({ mode: 'chat', prompt: 'Chat', onResponse: chatMetadata }));
    const buildRequest = http.expectOne('https://model.test/v1beta/models/builder:generateContent?key=test-key');
    const chatRequest = http.expectOne('https://model.test/v1beta/models/chat:generateContent?key=test-key');
    expect(buildRequest.request.body.onResponse).toBeUndefined();
    expect(buildRequest.request.body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'LOW' });
    expect(buildRequest.request.body.generationConfig.maxOutputTokens).toBe(8192);
    expect(chatRequest.request.body.generationConfig.thinkingConfig).toBeUndefined();
    const usage = { promptTokenCount: 100, candidatesTokenCount: 20, thoughtsTokenCount: 7, cachedContentTokenCount: 40 };
    chatRequest.flush({ candidates: [{ content: { parts: [{ text: 'Hello' }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 1 } });
    buildRequest.flush({ candidates: [{ content: { parts: [{ text: 'Reasoning summary', thought: true }, { text: 'Partial code' }] }, finishReason: 'MAX_TOKENS' }], usageMetadata: usage });

    expect(await chat).toBe('Hello');
    expect(await build).toBe('Partial code');
    expect(buildMetadata).toHaveBeenCalledExactlyOnceWith({ usage, finishReason: 'MAX_TOKENS' });
    expect(chatMetadata).toHaveBeenCalledExactlyOnceWith({ usage: { promptTokenCount: 5, candidatesTokenCount: 1 }, finishReason: 'STOP' });
    http.verify();
  });
  it('streams visible text early, excludes thoughts and records the final cumulative usage once', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const packets = [
      { candidates:[{content:{parts:[{text:'hidden',thought:true},{text:'Layout'}]}}] },
      { candidates:[{content:{parts:[{text:' and code'}]},finishReason:'STOP'}], usageMetadata:{promptTokenCount:10,candidatesTokenCount:5} },
    ].map(value => new TextEncoder().encode('data: '+JSON.stringify(value)+'\r\n\r\n'));
    const fetcher = vi.fn().mockResolvedValue({ ok:true,status:200,headers:{get:()=> 'text/event-stream'},body:{getReader:()=>({ read:async()=> packets.length ? { done:false,value:packets.shift() } : { done:true } })} });
    vi.stubGlobal('fetch',fetcher);
    const service=TestBed.inject(GeminiService), progress=vi.fn(), metadata=vi.fn();
    const text=await firstValueFrom(service.generateText({mode:'builder',prompt:'Build',onText:progress,onResponse:metadata}));
    expect(text).toBe('Layout and code'); expect(progress.mock.calls[0][0]).toBe('Layout');
    expect(metadata).toHaveBeenCalledExactlyOnceWith({usage:{promptTokenCount:10,candidatesTokenCount:5},finishReason:'STOP'});
    expect(fetcher.mock.calls[0][0]).toContain(':streamGenerateContent?alt=sse&key=test-key');
  });
  it('aborts the stream when the builder unsubscribes without delivering late text', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    let signal!: AbortSignal;
    vi.stubGlobal('fetch',vi.fn().mockImplementation((_url,init) => {
      signal=init.signal;
      return Promise.resolve({ok:true,status:200,headers:{get:()=> 'text/event-stream'},body:{getReader:()=>({ read:()=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('Stopped','AbortError')))) })}});
    }));
    const progress=vi.fn(), error=vi.fn();
    const subscription=TestBed.inject(GeminiService).generateText({prompt:'Build',onText:progress}).subscribe({error});
    await Promise.resolve(); subscription.unsubscribe(); await Promise.resolve();
    expect(signal.aborted).toBe(true); expect(progress).not.toHaveBeenCalled(); expect(error).not.toHaveBeenCalled();
  });
  it('awaits a layout fallback then uses the buffered endpoint if streaming is unsupported', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue({status:404,ok:false}));
    const plan=vi.fn().mockResolvedValue(undefined), progress=vi.fn(), service=TestBed.inject(GeminiService), http=TestBed.inject(HttpTestingController);
    const work=firstValueFrom(service.generateText({mode:'builder',prompt:'Build',onText:progress,onStreamUnavailable:plan}));
    let request!: ReturnType<HttpTestingController['expectOne']>;
    await vi.waitFor(()=>{request=http.expectOne('https://model.test/v1beta/models/builder:generateContent?key=test-key');});
    expect(plan).toHaveBeenCalledOnce();
    request.flush({candidates:[{content:{parts:[{text:'Complete app'}]},finishReason:'STOP'}]});
    expect(await work).toBe('Complete app'); expect(progress).toHaveBeenLastCalledWith('Complete app'); http.verify();
  });
});

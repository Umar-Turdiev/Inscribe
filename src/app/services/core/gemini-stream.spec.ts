import { GeminiStreamDecoder } from './gemini-stream';

describe('Gemini SSE events', () => {
  it('handles split CRLF delimiters, metadata-only events, comments and a final event without a delimiter', () => {
    const decoder = new GeminiStreamDecoder();
    expect(decoder.push(':keepalive\r\ndata: {"candidates":[{"content":{"parts":[{"text":"layout"}]}}]}\r')).toEqual([]);
    expect(decoder.push('\n\r\ndata: {"usageMetadata":{"promptTokenCount":12}}\n\n')).toHaveLength(2);
    expect(decoder.push('data: [DONE]\n\ndata: {"end":true}',true)).toEqual([{ end:true }]);
  });
});

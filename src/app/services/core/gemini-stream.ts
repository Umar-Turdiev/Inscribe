/** Incremental SSE decoder. Handles UTF-8 decoding upstream and split CRLF/event boundaries. */
export class GeminiStreamDecoder {
  private buffer = '';
  push(chunk: string, final = false): unknown[] {
    this.buffer = (this.buffer + chunk).replace(/\r\n/g,'\n');
    const events: unknown[] = [];
    let at: number;
    const parse = (event: string) => {
      const data = event.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n').trim();
      if (data && data !== '[DONE]') events.push(JSON.parse(data));
    };
    while ((at = this.buffer.indexOf('\n\n')) >= 0) { parse(this.buffer.slice(0,at)); this.buffer = this.buffer.slice(at+2); }
    if (final && this.buffer.trim()) { parse(this.buffer); this.buffer = ''; }
    return events;
  }
}

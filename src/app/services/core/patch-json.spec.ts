import { parsePatchJson } from './patch-json';

describe('code patch JSON', () => {
  it('preserves literal code newlines, tabs, CRLF, quotes and backslashes without another model request', () => {
    const find = 'function Widget() {\r\n\treturn "quoted";\n}', replace = 'line 1\nline 2\\n';
    const raw = JSON.stringify({source:[{find,replace}],css:[]}).replace(/\\r/g,'\r').replace(/\\t/g,'\t').replace(/(?<!\\)\\n/g,'\n');
    expect(parsePatchJson(raw)).toEqual({value:{source:[{find,replace}],css:[]},normalized:true});
  });
  it('keeps valid JSON unchanged and rejects truncated or ambiguous syntax', () => {
    expect(parsePatchJson('```json\n{"source":[],"css":[]}\n```')).toEqual({value:{source:[],css:[]},normalized:false});
    expect(()=>parsePatchJson('{"source":[{"find":"line\n')).toThrow();
    expect(()=>parsePatchJson('{"source":[],"css":[],oops}')).toThrow();
    expect(()=>parsePatchJson('{"find":"bad\\\nline"}')).toThrow();
  });
});

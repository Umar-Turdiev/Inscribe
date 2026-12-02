import { F1CalendarService, flightObjects, parseRace, raceLinks, calendarDates } from './f1-calendar';
function page(value: unknown) { return `<script>self.__next_f.push(${JSON.stringify([1,'5:'+JSON.stringify(value)+'\n'])})</script>`; }
function race(year=2026, start: string | null = `${year}-12-06T17:00:00`) { return page({race:{meetingName:'Abu Dhabi Grand Prix',meetingNumber:'23',meetingEndDate:`${year}-12-06T23:59:59Z`,meetingCountryName:'Abu Dhabi',circuitShortName:'Yas Marina Circuit',meetingTimezone:'Asia/Dubai',meetingSessions:[{session:'r',startTime:start,endTime:start?`${year}-12-06T19:00:00`:null,gmtOffset:'+04:00'}]}}); }
it('decodes transport JSON safely and converts the official track offset into an absolute instant',()=>{
  expect(flightObjects('<script>alert(1)</script>')).toEqual([]);
  const parsed=parseRace(race(),'https://www.formula1.com/en/racing/2026/united-arab-emirates',2026)!;
  expect(parsed.startsAt).toBe(Date.parse('2026-12-06T13:00:00Z'));expect(parsed.timeZone).toBe('Asia/Dubai');expect(parsed.location).toBe('Abu Dhabi');
  expect(parseRace(race(2027,null),'https://www.formula1.com/en/racing/2027/bahrain',2027)?.startsAt).toBeNull();
});
it('accepts only official year-specific race paths and excludes testing and duplicate cards',()=>{
  expect(raceLinks('<a href="/en/racing/2026/japan"></a><a href="https://evil.test"></a><a href="/en/racing/2026/japan"></a><a href="/en/racing/2026/pre-season-testing-1"></a>',2026)).toEqual(['https://www.formula1.com/en/racing/2026/japan']);
});
it('loads both seasons, coalesces requests, caches six hours and preserves last good data on failure',async()=>{
  let now=Date.parse('2026-12-02T00:00:00Z');const request=vi.fn(async(input: string|URL|Request)=>{
    const url=String(input), year=url.includes('2027')?2027:2026;
    return new Response(/\/\d{4}$/.test(url)?`<a href="/en/racing/${year}/united-arab-emirates">Race</a>`:race(year));
  });
  const service=new F1CalendarService(request as typeof fetch,()=>now);
  const [a,b]=await Promise.all([service.get(),service.get()]);expect(a).toBe(b);expect(a.races.map(row=>row.season)).toEqual([2026,2027]);expect(request).toHaveBeenCalledTimes(4);
  await service.get();expect(request).toHaveBeenCalledTimes(4);
  now+=7*3600000;request.mockRejectedValue(new Error('offline'));const stale=await service.get();expect(stale.stale).toBe(true);expect(stale.races).toEqual(a.races);expect(stale.fetchedAt).toBe(a.fetchedAt);
});
it('advances requested season at the year boundary and reports a first-load outage honestly',async()=>{
  const request=vi.fn().mockRejectedValue(new Error('offline'));const service=new F1CalendarService(request,()=>Date.parse('2027-01-01T00:00:00Z'));
  await expect(service.get()).rejects.toThrow('could not be loaded');expect(request.mock.calls.map(call=>call[0])).toEqual(['https://www.formula1.com/en/racing/2027','https://www.formula1.com/en/racing/2028']);
});

it('ignores placeholder times marked TBC and retains official calendar dates before race hubs exist',()=>{
  const html=page(['$','a',null,{href:'/en/racing/2027/portugal',children:[['$','span',null,{children:'ROUND 9'}],['$','span',null,{children:'Portugal'}],['$','span',null,{children:'18 - 20 JUN'}]]}]);
  const row=calendarDates(html,2027).get('https://www.formula1.com/en/racing/2027/portugal');expect(row?.raceDate).toBe('2027-06-20');expect(row?.startsAt).toBeNull();expect(row?.round).toBe(9);
  const tbc=page({race:{meetingName:'Race',meetingEndDate:'2027-03-14T23:59:59Z',meetingSessions:[{session:'r',sessionStatus:'TBC',startTime:'2027-03-14T15:00:00',gmtOffset:'+04:00'}]}});expect(parseRace(tbc,'https://www.formula1.com/en/racing/2027/bahrain',2027)?.startsAt).toBeNull();
});

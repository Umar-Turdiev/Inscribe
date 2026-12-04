import { compatibleParkingRequest, parkingMinutes, preparedBuildDelay, preparedStepPreview, PreparedAppsService, PARKING_DEMO_PROMPT } from './prepared-apps';
import { OperationCancelledError } from './cancellation';
import { REFERENCE_MANIFEST } from '../../testing/reference-code-app';
afterEach(()=>{localStorage.removeItem('inscribe.prepared-build-rehearsal.v1');vi.unstubAllGlobals();vi.useRealTimers();});
it('matches natural parking requests, including duration, without swallowing unsupported requirements',()=>{
  expect(compatibleParkingRequest(PARKING_DEMO_PROMPT)).toBe(true);expect(parkingMinutes(PARKING_DEMO_PROMPT)).toBe(60);
  expect(parkingMinutes('Build a parking timer for 2 hours, plus an add 15 minute button')).toBe(120);
  expect(parkingMinutes('Make a parking timer for 90 minutes')).toBe(90);
  expect(parkingMinutes('Add a parking timer for 2 hours')).toBe(120);
  expect(parkingMinutes('A parking timer for three hours')).toBe(180);
  expect(parkingMinutes('A parking timer for five hours')).toBeNull();
  for(const request of ['Build a focus timer','A parking timer with GPS','Parking payments and a countdown','A purple parking timer','A parking timer with +30 minutes','A parking timer for 300 minutes'])expect(compatibleParkingRequest(request)).toBe(false);
});
it('keeps prepared selection opt-in, scoped to the actual request, and away from file-based builds',()=>{
  const service=new PreparedAppsService();expect(service.select(PARKING_DEMO_PROMPT,'Build a parking countdown')).toBe('parking-timer');
  expect(service.select('Build a parking timer with multiple vehicles','Parking timer')).toBeNull();
  expect(service.select('Build a budget app','Build a parking app','parking-timer')).toBeNull();expect(service.select(PARKING_DEMO_PROMPT,'Build a parking app','unknown')).toBeNull();expect(service.select(PARKING_DEMO_PROMPT,'Build a parking app','parking-timer',true)).toBeNull();
  service.setEnabled(false);expect(service.routingInstructions()).toBe('');expect(service.select(PARKING_DEMO_PROMPT,'Build a parking app')).toBeNull();
});
it('rejects missing or malformed prepared packages instead of invoking generation',async()=>{
  const service=new PreparedAppsService();vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>[]}));await expect(service.load('parking-timer')).rejects.toThrow('incomplete');await expect(service.load('other')).rejects.toThrow('Unknown');
});
it('keeps progressive previews separate from the final artifact and cancels timing immediately',async()=>{
  const artifact={appId:'app',versionId:'v1',createdAt:0,manifest:REFERENCE_MANIFEST,source:'original',css:'.parking-app{color:white}',javascript:'code',digest:'hash',diagnostics:[]};
  const first=preparedStepPreview(artifact,1),second=preparedStepPreview(artifact,2);expect(first.source).toBe(artifact.source);expect(first.css).toContain('controls');expect(second.css).not.toContain('controls');expect(artifact.css).not.toContain('visibility:hidden');
  vi.useFakeTimers();const controller=new AbortController();const result=preparedBuildDelay(2200,controller.signal);const checked=expect(result).rejects.toBeInstanceOf(OperationCancelledError);controller.abort();await checked;expect(vi.getTimerCount()).toBe(0);
});

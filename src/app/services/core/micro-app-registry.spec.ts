import { MicroAppRegistryService } from './micro-app-registry';
const KEY='inscribe.micro-apps.index';
let registry: MicroAppRegistryService;
afterEach(()=>{registry?.ngOnDestroy();localStorage.removeItem(KEY);});
it('updates already-open instances when another tab changes the saved order',()=>{
  const a={id:'a',title:'A',createdAt:1}, b={id:'b',title:'B',createdAt:2};
  localStorage.setItem(KEY,JSON.stringify([a,b]));registry=new MicroAppRegistryService({} as any,{} as any);
  localStorage.setItem(KEY,JSON.stringify([b,a]));window.dispatchEvent(new StorageEvent('storage',{key:KEY,storageArea:localStorage}));
  expect(registry.apps().map(app=>app.id)).toEqual(['b','a']);expect(registry.revision()).toBe(1);
  window.dispatchEvent(new StorageEvent('storage',{key:'unrelated'}));expect(registry.revision()).toBe(1);
});
it('reorders without dropping unnamed apps or duplicating an ID',()=>{
  localStorage.setItem(KEY,JSON.stringify(['a','b','c'].map(id=>({id,title:id,createdAt:1}))));registry=new MicroAppRegistryService({} as any,{} as any);
  registry.reorderApps(['c','c','missing']);expect(registry.apps().map(app=>app.id)).toEqual(['c','a','b']);
  expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(registry.apps());
});

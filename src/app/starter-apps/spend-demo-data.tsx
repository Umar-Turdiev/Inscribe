// Fictional visual-demo data. Both designs use these exact entries and calculations.
const SPEND_DEMO = {
  month: 'November', budget: 200000,
  categories: [
    {id:'groceries',label:'Groceries',icon:'bag'},
    {id:'food',label:'Food & coffee',icon:'cup'},
    {id:'shopping',label:'Shopping',icon:'parcel'},
    {id:'transport',label:'Transport',icon:'train'},
    {id:'bills',label:'Bills',icon:'bolt'},
  ],
  entries: [
    {name:'Nijiya Market',category:'groceries',cents:8640,date:'Nov 30'},
    {name:'Kumo Sushi',category:'food',cents:4860,date:'Nov 29'},
    {name:'Everyday Supply',category:'shopping',cents:12500,date:'Nov 28'},
    {name:'Clipper',category:'transport',cents:2450,date:'Nov 27'},
    {name:'Internet',category:'bills',cents:6000,date:'Nov 26'},
    {name:'Weekly groceries',category:'groceries',cents:30000,date:'Nov 20'},
    {name:'Meals & coffee',category:'food',cents:20000,date:'Nov 18'},
    {name:'Running shoes',category:'shopping',cents:20000,date:'Nov 14'},
    {name:'Monthly transit',category:'transport',cents:10000,date:'Nov 5'},
    {name:'Phone & utilities',category:'bills',cents:14000,date:'Nov 2'},
  ],
};
const DEMO_SPENT = SPEND_DEMO.entries.reduce((sum,item)=>sum+item.cents,0);
const DEMO_LEFT = SPEND_DEMO.budget - DEMO_SPENT;
const DEMO_PERCENT = DEMO_SPENT / SPEND_DEMO.budget * 100;
const DEMO_CATEGORIES = SPEND_DEMO.categories.map(category=>({...category,cents:SPEND_DEMO.entries.filter(item=>item.category===category.id).reduce((sum,item)=>sum+item.cents,0)}));
function demoDollars(cents:number){return (cents/100).toLocaleString('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:2});}
function SpendGlyph({kind}:{kind:string}){
  const paths:Record<string,string>={bag:'M6 8h12l1 12H5L6 8ZM9 8V6a3 3 0 0 1 6 0v2',cup:'M5 8h11v7a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V8ZM16 9h2a2 2 0 0 1 0 4h-2M8 3v2M12 3v2',parcel:'m4 7 8-4 8 4v10l-8 4-8-4V7Zm0 0 8 4 8-4M12 11v10M8 5l8 4',train:'M7 4h10a2 2 0 0 1 2 2v11H5V6a2 2 0 0 1 2-2ZM5 11h14M9 17l-2 4M15 17l2 4M8 14h.01M16 14h.01',bolt:'m13 3-8 11h6l-1 7 9-12h-6l1-6Z'};
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[kind]||paths.bag}/></svg>;
}

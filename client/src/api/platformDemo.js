const demoPlans=[{id:'pilot',name:'Free pilot',conversations:500},{id:'starter',name:'Starter',conversations:300},{id:'growth',name:'Growth',conversations:null}];
const accounts=[
  {id:'sample-1',name:'Surya Urja Solutions',plan:'pilot',requested:'growth',request_id:'request-1',requested_at:new Date().toISOString(),conversations:184,calls:612,priced:600,usd:2.49,received:0},
  {id:'sample-2',name:'Marigold Interiors',plan:'starter',conversations:245,calls:540,priced:540,usd:3.1,received:799900},
  {id:'sample-3',name:'Lakeview Properties',plan:'growth',conversations:890,calls:1350,priced:0,usd:null,received:1499900}
];
const historyById=Object.fromEntries(accounts.map(a=>[a.id,{decisions:[],receipts:a.received?[{reference:'DEMO-'+a.id,amount_paise:a.received,recorded_at:new Date().toISOString()}]:[]}]));
export const platformDemo={
  async platform({q,filter}){
    const items=accounts.filter(a=>(a.name+' '+a.id).toLowerCase().includes(q.trim().toLowerCase())&&
      (filter==='all'||(filter==='pending'?a.requested:a.plan===filter)));
    const summary={businesses:accounts.length,pending:accounts.filter(a=>a.requested).length};
    for(const k of ['conversations','calls','priced','usd','received'])summary[k]=accounts.reduce((n,a)=>n+(a[k]||0),0);
    return structuredClone({items,total:items.length,plans:demoPlans,summary});
  },
  async platformHistory(id){return structuredClone(historyById[id])},
  async decidePlan(id,{approve}){
    const a=accounts.find(item=>item.id===id);
    historyById[id].decisions.unshift({approved:approve,requested_plan:a.requested,decided_at:new Date().toISOString()});
    if(approve)a.plan=a.requested;
    a.requested=null;
  },
  async recordReceipt(id,{amountPaise,reference}){
    if(Object.values(historyById).some(h=>h.receipts.some(r=>r.reference.toLowerCase()===reference.toLowerCase())))throw Error('Reference already recorded.');
    historyById[id].receipts.unshift({amount_paise:amountPaise,reference,recorded_at:new Date().toISOString()});
    accounts.find(a=>a.id===id).received+=amountPaise;
  }
};

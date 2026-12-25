const date=v=>new Date(+new Date(v)+19800000).toISOString().slice(0,10);
export function salesDemo(records,signals){
  const meetings=[], costs=new Map(),changes=new Map();
  const campaign=c=>c.adSource?.campaign||c.adSource?.headline||'Unattributed';
  function lead(c){
    const state=changes.get(c.id)||{};
    const last=Math.max(state.handled||0,...c.messages.filter(m=>m.sender==='owner').map(m=>Date.parse(m.at)));
    const inbound=c.messages.find(m=>m.sender==='customer'&&Date.parse(m.at)>last);
    const reasons={
      Qualification:({hot:30,warm:18,new:8})[c.tag]||0,Phone:/\d/.test(c.phone)?10:0,
      'Budget or bill':c.lead?.budget||c.lead?.bill?15:0,Timeline:c.lead?.timeline?10:0,
      Intent:Math.round(Math.max(0,...signals().filter(s=>s.conversation_id===c.id&&s.status!=='not_interested').map(s=>Number(s.confidence)||0))/5),
      Meeting:meetings.some(m=>m.lead===c.id&&m.status==='scheduled'&&Date.parse(m.start)>Date.now())?15:0
    };
    return {id:c.id,name:c.name,channel:c.channel,phone:c.phone,campaign:campaign(c),steps:[],...state,
      waiting:!state.sold&&Date.parse(inbound?.at)<=Date.now()-1800000?inbound.at:null,closed:!!state.sold,
      score:Object.values(reasons).reduce((a,b)=>a+b,0),reasons};
  }
  return {
    async sales(path,{view,search,month,offset}){
      if(path==='calendar')return meetings.filter(m=>date(m.start).startsWith(month)).sort((a,b)=>a.start.localeCompare(b.start));
      if(path==='revenue'){
        const rows=new Map();
        function row(key){
          if(!rows.has(key))rows.set(key,{campaign:key,leads:0,sales:0,converted:0,revenue:0,spend:null});
          return rows.get(key);
        }
        for(const c of records()){
          const v=lead(c);
          if(date(c.messages[0]?.at||c.lastAt).startsWith(month)){
            row(v.campaign).leads++;
            if(v.sold)row(v.campaign).converted++;
          }
          if(v.sold?.startsWith(month)){
            row(v.campaign).sales++;
            row(v.campaign).revenue+=v.amount;
          }
        }
        for(const item of costs.values())if(item.month===month)row(item.campaign).spend=item.amount;
        return [...rows.values()];
      }
      const rows=records().map(lead).filter(l=>(view==='waiting'?l.waiting:view==='sequences'?l.steps.length:true)
        &&[l.name,l.phone,l.campaign].join(' ').toLowerCase().includes(search.toLowerCase()))
        .sort((a,b)=>Number(a.closed)-Number(b.closed)||b.score-a.score);
      return {rows:rows.slice(offset,offset+25),total:rows.length};
    },
    async spend(body){costs.set(body.month+body.campaign,body)},
    async salesAction(id,v){
      const c=records().find(x=>x.id===id);
      const state=changes.get(id)||{};
      if(v.action==='book'){
        const start=Date.parse(v.start);
        if(start<=Date.now())throw Error('Choose a future appointment.');
        if(meetings.some(m=>m.id!==v.meeting&&m.status==='scheduled'&&Date.parse(m.start)<start+v.minutes*60000&&
          Date.parse(m.start)+m.minutes*60000>start))throw Error('Meeting times overlap.');
        const item={...v,lead:id,name:c.name,id:v.meeting||String(meetings.length+1),host:'Demo owner',status:'scheduled'};
        if(v.meeting)Object.assign(meetings.find(m=>m.id===v.meeting),item);
        else meetings.push(item);
      }
      if(v.action==='meeting')meetings.find(m=>m.id===v.meeting).status=v.status;
      if(v.action==='attended')state.handled=Date.now();
      if(v.action==='sequence')state.steps=({fast:[1,24,72],steady:[24,72,168],stop:[]})[v.plan].map(h=>new Date(Date.now()+h*36e5).toISOString());
      if(v.action==='sale')Object.assign(state,{amount:v.amount,sold:v.date,steps:[]});
      if(v.action==='void')Object.assign(state,{amount:null,sold:null});
      changes.set(id,state);
    }
  };
}

import {csvCell} from './csv.js';

export const statuses={new:'New',warm:'Warm',hot:'Hot',cold:'Junk'};
export const periods={all:'All dates',today:'Today',yesterday:'Yesterday',week:'Last 7 days',month:'Last 30 days',current:'This month',custom:'Custom range'};
export const sorts={priority:'Priority',newest:'Newest first',earliest:'Oldest first',recent:'Recent activity',oldest:'Oldest activity'};
export const defaults={tag:'all',q:'',channel:'',owner:'',period:'all',from:'',to:'',sort:'priority',fields:{}};
const standard=['looking_for','budget','preferred_area'];
export const imported=[['looking_for','Looking for'],['budget','Budget'],['preferred_area','Preferred area']];
export const fieldValue=(row,key)=>row.lead?.[key]??(['config','need'].includes(key)?row.lead?.looking_for:['city','location'].includes(key)?row.lead?.preferred_area:undefined);
export const locationOf=({lead={}})=>[...new Set([lead.city,lead.area,lead.location,lead.preferred_area].filter(Boolean))];
export const displayPhone=phone=>phone&&phone!=='—'?phone:'Not shared';

export function boundaries({period,from,to},now=new Date()){
  if(period==='all')return {since:'',until:''};
  const start=new Date(now),end=new Date(now);
  start.setHours(0,0,0,0);
  end.setHours(0,0,0,0);
  if(period==='custom'){
    if(!from&&!to||from&&to&&from>to)throw Error('Choose a valid date range.');
    if(from)start.setTime(Date.parse(from+'T00:00'));
    if(to)end.setTime(Date.parse(to+'T00:00'));
  }
  if(period==='current')start.setDate(1);
  if(period==='week'||period==='month')start.setDate(start.getDate()-(period==='week'?6:29));
  if(period==='yesterday'){start.setDate(start.getDate()-1);end.setDate(end.getDate()-1)}
  end.setDate(end.getDate()+1);
  return {since:period==='custom'&&!from?'':start.toISOString(),until:period==='custom'&&!to?'':end.toISOString()};
}

export function matches(row,{owner,fields}){
  if(owner==='assigned'&&!row.assignedTo)return false;
  if(owner==='unassigned'&&row.assignedTo)return false;
  if(owner&&!['assigned','unassigned'].includes(owner)&&row.assignedTo!==owner)return false;
  return Object.entries(fields).every(([key,text])=>{
    const value=key==='@location'?locationOf(row).join(' '):fieldValue(row,key);
    return String(value??'').toLowerCase().includes(text.trim().toLowerCase());
  });
}

export async function collect(fetchPage,params,cancel=()=>false){
  const records=new Map();
  let cursor;
  do{
    const result=await fetchPage({...params,limit:500,cursor});
    if(cancel())return [];
    for(const item of result.items)records.set(item.id,item);
    cursor=result.nextCursor;
  }while(cursor);
  return Array.from(records.values());
}

export function leadCsv(rows,fields,visible){
  const columns=visible||[...new Set(['name','phone','status','channel',...standard,'notes',...fields.map(([key])=>key)])];
  return [columns,...rows.map(row=>{
    const record={...row.lead,name:row.name,phone:row.phone==='—'?'':row.phone,status:row.tag,channel:row.channel,
      notes:row.lead?.notes||row.summary,assigned_to:row.assignedName,ai_summary:row.summary,last_activity:row.lastAt,
      display_location:locationOf(row).join(', ')};
    return columns.map(key=>record[key]);
  })].map(row=>row.map(csvCell).join(',')).join('\r\n');
}

export function downloadLeads(rows,fields,scope,visible){
  const href=URL.createObjectURL(new Blob(['\uFEFF'+leadCsv(rows,fields,visible)],{type:'text/csv;charset=utf-8'}));
  Object.assign(document.createElement('a'),{href,download:scope+'-leads.csv'}).click();
  setTimeout(()=>URL.revokeObjectURL(href),2000);
}

import {useEffect,useState,useCallback,useRef} from 'react';
import {api} from '../api/index.js';
import {boundaries,collect,matches,statuses} from '../lib/leads.js';

const tags=Object.keys(statuses);
function countsOf(rows){
  const counts={all:rows.length,hot:0,warm:0,new:0,cold:0};
  for(const row of rows)counts[row.tag]++;
  return counts;
}

export function useLeadResults(filters,board,size,restricted){
  const [page,move]=useState(0);
  const [version,bump]=useState(0);
  const [result,setResult]=useState(null);
  const [pending,loading]=useState(true);
  const [error,fail]=useState('');
  const cursors=useRef([null]);
  const cache=useRef(null);
  const reset=useCallback(()=>{cursors.current=[null];move(0)},[]);
  const refresh=useCallback(()=>{reset();bump(n=>n+1)},[reset]);
  useEffect(()=>{
    const off=api.on('conversation',refresh);
    const timer=restricted&&api.mode==='real'?setInterval(()=>bump(n=>n+1),15000):null;
    return ()=>{off();clearInterval(timer)};
  },[restricted,refresh]);

  useEffect(()=>{
    let live=true;
    const {tag,channel,q,sort,owner,fields}=filters;
    const byCreation=sort==='newest'||sort==='earliest';
    const local=owner||Object.keys(fields).length||byCreation;
    async function load(){
      const query={q,channel,...boundaries(filters),sort:byCreation?'priority':sort};
      const filtered=q||channel||query.since||query.until;
      const include=key=>tag==='all'||tag===key;
      const keys=tags.filter(include);
      if(local){
        // The API cannot filter by assignee or individual industry fields.
        const cacheKey=JSON.stringify([query,version]);
        if(cache.current?.key!==cacheKey){
          const rows=await collect(api.leadPage,query,()=>!live);
          if(!live)return;
          cache.current={key:cacheKey,rows};
        }
        const rows=cache.current.rows.filter(row=>matches(row,filters));
        if(byCreation)rows.sort((a,b)=>(sort==='newest'?-1:1)*(Date.parse(a.createdAt)-Date.parse(b.createdAt)));
        const all=rows.filter(row=>include(row.tag));
        return {counts:countsOf(rows),all,total:all.length,items:all.slice(page*size,(page+1)*size),
          lanes:board?keys.map(key=>({key,items:all.filter(row=>row.tag===key)})):[]};
      }
      if(board){
        const lanes=await Promise.all((filtered?tags:keys).map(async key=>{
          const data=await api.leadPage({...query,tag:key,limit:include(key)?size:1});
          return {...data,key};
        }));
        const counts=filtered?totals(lanes):lanes[0].counts;
        return {query,counts,total:counts[tag],lanes:lanes.filter(l=>include(l.key)),items:[]};
      }
      const data=await api.leadPage({...query,tag,limit:size,cursor:cursors.current[page]});
      if(!live)return;
      cursors.current[page+1]=data.nextCursor;
      // The grouped counts supplied by the API are workspace-wide.
      const counts=!filtered?data.counts:data.total===data.items.length&&tag==='all'?countsOf(data.items):
        totals(await Promise.all(tags.map(async key=>({key,total:key===tag?data.total:
          (await api.leadPage({...query,tag:key,limit:1})).total}))));
      return {...data,counts,query:{...query,tag}};
    }
    loading(true);fail('');
    load().then(data=>{
      if(!live)return;
      if(!board&&page&&!data.items.length){reset();return}
      setResult(data);
    }).catch(e=>{if(live)fail(e.message)}).finally(()=>{if(live)loading(false)});
    return ()=>{live=false};
  },[filters,size,board,page,version,reset]);
  return {result,pending,error,page,move,reset,refresh};
}

function totals(lanes){
  return Object.fromEntries([['all',lanes.reduce((sum,l)=>sum+l.total,0)],...lanes.map(l=>[l.key,l.total])]);
}

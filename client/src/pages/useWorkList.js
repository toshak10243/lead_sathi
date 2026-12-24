import {useEffect,useState,useCallback} from 'react';
import {api} from '../api/index.js';

export function useWorkList(view,{q='',filter='all',channel='',unread=false,sort='',limit=25},pollMs=0){
  const key=JSON.stringify({view,q:q.trim(),filter,channel,unread,sort,limit});
  const [position,move]=useState({key,page:1});
  const page=position.key===key?position.page:1;
  const [result,setResult]=useState(null);
  const [revision,bump]=useState(0);
  const refresh=useCallback(()=>bump(n=>n+1),[]);
  useEffect(()=>{
    let active=true,seq=0,timer;
    const load=async()=>{
      const id=++seq;
      try{
        const data=await api.workList({...JSON.parse(key),page});
        if(!active || id!==seq)return;
        const last=Math.max(1,Math.ceil(data.total/limit));
        if(page>last){move({key,page:last});return}
        setResult({...data,key,page});
      }catch(e){
        if(active&&id===seq)setResult({key,page,error:e.message||'Could not load results.'});
      }
    };
    const schedule=()=>{
      clearTimeout(timer);
      timer=setTimeout(load,180);
    };
    if(JSON.parse(key).q)schedule();else load();
    const off=api.on('conversation',schedule);
    const offMessage=api.on('message',schedule);
    const poll=pollMs?setInterval(load,pollMs):null;
    return ()=>{active=false;clearTimeout(timer);clearInterval(poll);off();offMessage()};
  },[key,page,limit,revision,pollMs]);
  useEffect(()=>{move({key,page:1})},[key]);
  const current=result?.key===key&&result.page===page?result:null;
  return {items:current?.items||[],total:current?.total||0,unreadCount:current?.unread||0,
    loading:!current,error:current?.error,refresh,page,pages:Math.ceil((current?.total||0)/limit),
    setPage:next=>move({key,page:next})};
}

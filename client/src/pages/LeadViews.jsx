import React,{useState} from 'react';
import {api} from '../api/index.js';
import {Avatar,Icon,Tag} from '../components/ui.jsx';
import {CallButton} from '../components/CallControls.jsx';
import {Assignment,Source} from './LeadDetails.jsx';
import {displayPhone,locationOf,fieldValue} from '../lib/leads.js';

function Activity({at}){
  if(!at)return '—';
  const minutes=Math.floor((Date.now()-Date.parse(at))/60000);
  const [n,unit]=minutes<60?[minutes,'min']:minutes<1440?[Math.floor(minutes/60),'hour']:[Math.floor(minutes/1440),'day'];
  return <time title={new Date(at).toLocaleString()} dateTime={at}>{n<1?'Just now':n+' '+unit+(n>1&&unit!=='min'?'s':'')+' ago'}</time>;
}

function Identity({row,open,phone}){
  return <button className="ld-person" onClick={()=>open(row)} title={row.name}>
    <Avatar name={row.name}/><span><strong>{row.name}</strong>{phone&&<small>{displayPhone(row.phone)}</small>}</span>
  </button>;
}
function Actions({row,go,say,open}){
  return <div className="ld-actions">
    <CallButton compact conversationId={row.id} phone={row.phone} name={row.name} say={say}/>
    <button className="iconbtn" title="Open conversation" aria-label={'Open conversation with '+row.name} onClick={()=>go('inbox',row.id)}><Icon name="inbox"/></button>
    <button className="iconbtn" title="Lead details and more actions" aria-label={'More actions for '+row.name} onClick={()=>open(row)}>•••</button>
  </div>;
}
function Summary({text}){
  return <span className="ld-summary" title={text}>{text||'—'}</span>;
}
function LeadCard({row,ctx,checkbox,drag}){
  const {visible,assign,open,columns}=ctx;
  const show=key=>drag||visible(key);
  return <article className={'ld-item'+(checkbox?.props.checked?' chosen':'')} draggable={!!drag} onDragStart={drag}
    onClick={e=>{if(!e.target.closest('input,button'))open(row)}}>
    <div>{checkbox}<Identity row={row} open={open} phone={show('phone')}/>{!drag&&show('status')&&<Tag tag={row.tag}/>}</div>
    <div>{show('channel')&&<Source id={row.channel}/>} {show('display_location')&&<span>{locationOf(row).join(', ')}</span>}</div>
    {show('ai_summary')&&row.summary&&<Summary text={row.summary}/>}
    {!drag&&columns.filter(([key])=>key.startsWith('field:')).map(([key,label])=><span key={key}>{label} · {fieldValue(row,key.slice(6))??'—'}</span>)}
    <div>{assign&&show('assigned_to')&&<Assignment row={row} assign={assign}/>}{show('last_activity')&&<Activity at={row.lastAt}/>}</div>
    <Actions row={row} {...ctx}/>
  </article>;
}

function cell(row,key,ctx){
  switch(key){
    case 'name':return <Identity row={row} open={ctx.open} phone={ctx.visible('phone')}/>;
    case 'channel':return <Source id={row.channel}/>;
    case 'status':return <Tag tag={row.tag}/>;
    case 'assigned_to':return <Assignment row={row} assign={ctx.assign}/>;
    case 'display_location':{
      const [city,...areas]=locationOf(row);
      return <span className="ld-value" title={[city,...areas].join(', ')}>{city||'—'}<small>{areas.join(', ')}</small></span>;
    }
    case 'ai_summary':return <Summary text={row.summary}/>;
    case 'last_activity':return <Activity at={row.lastAt}/>;
    default:{
      const value=fieldValue(row,key.slice(6))??'—';
      return <span title={value} className="ld-summary">{value}</span>;
    }
  }
}

export function LeadTable({rows,ctx,selected,pick}){
  const columns=ctx.columns.filter(([key])=>key!=='phone');
  const all=selected.length===rows.length;
  const selectAll=()=> <input type="checkbox" aria-label="Select current page" checked={all}
    ref={el=>{if(el)el.indeterminate=!all&&selected.length>0}} onChange={()=>pick(all?[]:rows.map(r=>r.id))}/>;
  const box=row=>ctx.assign&&<input type="checkbox" aria-label={'Select '+row.name} checked={selected.includes(row.id)}
    onChange={e=>pick(e.target.checked?[...selected,row.id]:selected.filter(id=>id!==row.id))}/>;
  return <>
    <div className="ld-scroll"><table className="ld-table">
      <thead><tr>{ctx.assign&&<th>{selectAll()}</th>}{columns.map(([key,label])=><th key={key} className={'ld-c-'+key}>{label}</th>)}<th>Actions</th></tr></thead>
      <tbody>{rows.map(row=><tr key={row.id} className={selected.includes(row.id)?'chosen':''}
        onClick={e=>{if(!e.target.closest('button,input'))ctx.open(row)}}>
        {ctx.assign&&<td>{box(row)}</td>}
        {columns.map(([key])=><td key={key} className={'ld-c-'+key}>{cell(row,key,ctx)}</td>)}
        <td><Actions row={row} {...ctx}/></td>
      </tr>)}</tbody>
    </table></div>
    <div className="ld-mobile">{ctx.assign&&<label>{selectAll()} Select current page</label>}
      {rows.map(row=><LeadCard key={row.id} row={row} ctx={ctx} checkbox={box(row)}/>)}</div>
  </>;
}

function Lane({lane,result,ctx,size,drag,drop}){
  const [rows,append]=useState(lane.items.slice(0,size));
  const [cursor,next]=useState(lane.nextCursor);
  const [busy,wait]=useState(false);
  async function more(){
    if(result.all){append(lane.items.slice(0,rows.length+size));return}
    wait(true);
    try{
      const data=await api.leadPage({...result.query,tag:lane.key,cursor,limit:size});
      append([...rows,...data.items]);next(data.nextCursor);
    }catch(e){ctx.say(e.message)}finally{wait(false)}
  }
  return <section onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();drop(lane.key)}}>
    <h3><Tag tag={lane.key}/>{result.counts[lane.key]}</h3>
    {rows.map(row=><LeadCard key={row.id} ctx={ctx} row={row} drag={e=>{drag(row);e.dataTransfer.setData('text/plain',row.id)}}/>)}
    {!rows.length&&<p>No leads</p>}
    {(cursor||rows.length<lane.items.length)&&<button className="btn" disabled={busy} onClick={more}>{busy?'Loading…':'Load more'}</button>}
  </section>;
}

export function LeadBoard({result,ctx,size,save}){
  const dragged=React.useRef(null);
  const drop=tag=>{
    const row=dragged.current;
    if(row&&row.tag!==tag)save([row],{tag}).catch(e=>ctx.say(e.message));
    dragged.current=null;
  };
  return <div className="ld-board" onDragEnd={()=>{dragged.current=null}}>
    {result.lanes?.map(lane=><Lane key={lane.key} {...{lane,result,ctx,size,drop}} drag={row=>{dragged.current=row}}/>)}
  </div>;
}

export function Pagination({page,result,size,resize,move}){
  const pages=Math.ceil(result.total/size);
  const end=result.all?Math.min(pages,page+3):page+(result.nextCursor?2:1);
  return <footer className="ld-foot">
    <span>Showing {page*size+1}–{page*size+result.items.length} of {result.total} leads</span>
    <label>Rows per page <select value={size} onChange={e=>resize(+e.target.value)}>{[25,50,100].map(n=><option key={n}>{n}</option>)}</select></label>
    {pages>1&&<div className="tools">
      <button disabled={!page} onClick={()=>move(page-1)}>Previous</button>
      {Array.from({length:Math.min(5,end)},(_,i)=>Math.max(0,end-5)+i).map(n=>
        <button key={n} aria-current={page===n?'page':undefined} onClick={()=>move(n)}>{n+1}</button>)}
      <button disabled={page+1>=end} onClick={()=>move(page+1)}>Next</button>
    </div>}
  </footer>;
}

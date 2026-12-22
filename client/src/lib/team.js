export const roles = {owner:'Owner', manager:'Manager', sales_executive:'Sales Executive', support:'Support'};
export const payFields = {monthly_salary:'Base salary', monthly_incentive:'Incentives', monthly_deductions:'Deductions'};
export const modes = {bank_transfer:'Bank transfer', upi:'UPI', cash:'Cash', cheque:'Cheque', other:'Other'};
const currency = new Intl.NumberFormat('en-IN', {style:'currency',currency:'INR',minimumFractionDigits:0,maximumFractionDigits:2});
export const money = value => currency.format(Number(value || 0));
export const monthName = month => new Date(month+'-01T12:00').toLocaleDateString('en-IN',{month:'long',year:'numeric'});
export const joined = date => date ? new Date(date+'T12:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}) : '—';
export const cost = m => Number(m.monthly_salary||0)+Number(m.monthly_incentive||0)-Number(m.monthly_deductions||0);
export const rate = m => m.leads_assigned ? 100*(m.leads_converted||0)/m.leads_assigned : null;
export const percent = m => rate(m)==null?'—':Number(rate(m).toFixed(1))+'%';
export const payrollAllowed = (role, members) => role==='owner' || (role==='manager' && members.length>0 && members.every(m=>Object.hasOwn(m,'monthly_salary')));

export function summarizeTeam(members, payroll){
  const active=members.filter(m=>m.account_status==='active');
  const sum=(rows,key)=>rows.reduce((n,m)=>n+Number(m[key]||0),0);
  const summary={total:members.length,active:active.length};
  for(const key of ['leads_assigned','calls_made','leads_converted'])summary[key]=sum(members,key);
  if(payroll){
    for(const key of Object.keys(payFields))summary[key]=sum(active,key);
    summary.net=active.reduce((n,m)=>n+cost(m),0);
    summary.paid=active.reduce((n,m)=>m.payment_status==='paid'?n+cost(m):n,0);
    summary.pending=Math.max(0,summary.net-summary.paid);
  }
  return summary;
}

export function visibleMembers(members,{q,role,status,sort,desc}){
  const term=q.trim().toLowerCase();
  const rows=members.filter(m=>(!role||m.role===role)&&(!status||m.account_status===status)&&
    [m.name,m.email,m.phone].some(value=>String(value||'').toLowerCase().includes(term)));
  if(!sort)return rows;
  const value=m=>sort==='net'?cost(m):sort==='rate'?rate(m)??-1:
    ['monthly_salary','monthly_incentive','monthly_deductions','calls_made','leads_assigned','leads_converted'].includes(sort)?Number(m[sort]||0):m[sort]||'';
  return rows.sort((a,b)=>{
    const x=value(a),y=value(b);
    return (desc?-1:1)*(typeof x==='number'?x-y:x.localeCompare(y,'en-IN',{numeric:true}));
  });
}

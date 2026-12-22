import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cost,money,percent,payrollAllowed,summarizeTeam,visibleMembers} from './team.js';

const employee={role:'support',account_status:'active',monthly_salary:'25000.50',monthly_incentive:'5000',monthly_deductions:'1000.50',payment_status:'paid',leads_assigned:10,leads_converted:2,calls_made:11};
const pending={...employee,account_status:'pending',payment_status:'pending'};
test('payroll uses active members and includes incentives and deductions once',()=>{
  const result=summarizeTeam([employee,pending,{...employee,payment_status:'pending'},{...employee,account_status:'inactive'}],true);
  assert.equal(cost(employee),29000);
  assert.equal(result.total,4);
  assert.equal(result.active,2);
  assert.deepEqual([result.net,result.paid,result.pending],[58000,29000,29000]);
  assert.equal(money(125000),'₹1,25,000');
  assert.equal(money(0),'₹0');
});
test('performance uses assigned leads and tolerates missing denominators',()=>{
  assert.equal(percent(summarizeTeam([employee,employee],false)),'20%');
  assert.equal(percent({leads_assigned:0}),'—');
  assert.equal(summarizeTeam([],true).pending,0);
});
test('restricted team summaries omit payroll',()=>{
  assert.equal(payrollAllowed('manager',[{role:'owner'}]),false);
  assert.equal(payrollAllowed('manager',[employee]),true);
  assert.equal(payrollAllowed('sales_executive',[employee]),false);
  assert.equal('net' in summarizeTeam([employee],false),false);
});
test('role, status and text filters combine without mutating the team order',()=>{
  const rows=[{...employee,name:'Z',email:'hello@example.test'},{...pending,name:'C'},{...employee,name:'A',phone:'12345'}];
  const opts={role:'support',status:'active',sort:'name',q:''};
  assert.deepEqual(visibleMembers(rows,opts).map(m=>m.name),['A','Z']);
  assert.equal(visibleMembers(rows,{...opts,q:'HELLO'})[0],rows[0]);
  assert.equal(visibleMembers(rows,{...opts,q:'234'})[0],rows[2]);
});

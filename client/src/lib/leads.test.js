import test from 'node:test';
import assert from 'node:assert/strict';
import {boundaries,collect,defaults,leadCsv,matches} from './leads.js';

test('date presets and custom ranges use local days with exclusive upper bounds',()=>{
  const now=new Date(2026,0,2,12);
  assert.deepEqual(boundaries({period:'week'},now),{
    since:new Date(2025,11,27).toISOString(),until:new Date(2026,0,3).toISOString()
  });
  assert.deepEqual(boundaries({period:'custom',to:'2026-01-02'},now),{
    since:'',until:new Date(2026,0,3).toISOString()
  });
  assert.throws(()=>boundaries({period:'custom',from:'2026-12-30',to:'2026-01-02'}));
});

test('assignee and dynamic field filters combine without dropping zero values',()=>{
  const row={assignedTo:'a',lead:{city:'Delhi',quantity:0,need:'Workshop'}};
  assert.ok(matches(row,{owner:'a',fields:{'@location':'del',quantity:'0',need:'SHOP'}}));
  assert.ok(!matches(row,{...defaults,owner:'unassigned'}));
  assert.ok(!matches(row,{...defaults,owner:'b'}));
});

test('collect follows opaque cursors, preserves query and removes duplicate ids',async()=>{
  const rows=await collect(async({cursor,q})=>{
    assert.equal(q,'sample');
    return cursor?{items:[{id:1},{id:2}]}:{items:[{id:1}],nextCursor:'more'};
  },{q:'sample'});
  assert.deepEqual(rows,[{id:1},{id:2}]);
});

test('CSV supports custom fields, visible columns and safe cell values',()=>{
  const rows=[{name:'=test',phone:'—',tag:'warm',lead:{need:'a,b',notes:'internal'}}];
  const csv=leadCsv(rows,[['need','Requirement']]);
  assert.ok(csv.includes('"preferred_area","notes","need"'));
  assert.ok(csv.includes('"internal","a,b"'));
  assert.equal(leadCsv(rows,[],['name','phone']),'"name","phone"\r\n"\'=test",""');
});

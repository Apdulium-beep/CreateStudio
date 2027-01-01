import test from 'node:test';
import assert from 'node:assert/strict';
import {ProductionPlanner} from '../src/planning/planner.js';
import {tutorial} from '../src/project/starter.js';
import {operationCount,demandRows,goalOf,roleOf} from '../src/planning/batch-data.js';
import {estimate,prettyTime} from '../src/planning/duration.js';
import {newNode,emptyFlow,connect,readFlows,issues,diagramSVG} from '../src/planning/flows.js';
import {editChance,recalculate} from '../src/planning/recalculate.js';
import {optimize,achievable,searchRecipes} from '../src/planning/optimizer.js';
import {newProject} from '../src/project/projects.js';
import '../src/ui/batch-ui.js';

const gold='minecraft:gold_ingot',raw='minecraft:raw_gold',cobble='minecraft:cobblestone',quartz='minecraft:quartz',iron='minecraft:iron_ingot';
const planner=new ProductionPlanner(tutorial);
const goldSheet=(amount=1)=>planner.plan({target:gold,amount}).flow;
const clean=d=>assert.deepEqual(issues(readFlows([d])[0],new Set()),[]);
const sink=(n,item)=>n.type==='sink'&&n.inputs.some(p=>p.item===item);
test('a change in the final warehouse updates the entire gold route in place including average drops',()=>{
  const base=goldSheet(),mill=base.nodes.find(n=>n.recipe==='example:milling');
  mill.x=-818;mill.y=114;mill.title='Левые жернова';mill.notes+=' Мой комментарий.';mill.timing={rpm:81,machines:5};
  base.view={x:54,y:34,zoom:.8};base.edges[0].via='Мой шлюз';base.nodes[1].blockId=9;
  const snapshot=structuredClone(base);
  const five=recalculate(base,5);
  assert.deepEqual(snapshot,base);
  assert.equal(five.id,base.id);assert.equal(five.plan.amount,5);assert.equal(goalOf(five).port.amount,5);
  assert.equal(demandRows(five)[0].amount,2250);
  assert.equal(five.nodes.find(n=>sink(n,quartz)).inputs[0].amount,1125);
  assert.deepEqual(five.view,base.view);
  assert.equal(five.edges[0].via,'Мой шлюз');
  const next=five.nodes.find(n=>n.id===mill.id);
  assert.deepEqual([next.x,next.y,next.title,next.blockId],[-818,114,'Левые жернова',9]);
  assert.match(next.notes,/Мой комментарий/);assert.equal(next.cycle.runs,2250);
  assert.deepEqual(issues(five,new Set([9])),[]);
  const [restored]=readFlows([JSON.parse(JSON.stringify(five))]);
  assert.deepEqual(restored.nodes.find(n=>n.id===mill.id).timing,{rpm:81,machines:5});
  const one=recalculate(restored,1);assert.equal(demandRows(one)[0].amount,450);
  assert.equal(one.nodes.find(n=>n.id===mill.id).cycle.runs,450);
});
test('editing the shipped plan chance changes upstream consumption and downstream probability',()=>{
  const d=goldSheet(),wash=d.nodes.find(n=>n.recipe==='example:wash_gold');
  const next=editChance(d,wash.id,wash.outputs[0].id,.04);
  assert.equal(demandRows(next)[0].amount,225);assert.equal(goalOf(next).port.amount,1);
  assert.equal(next.nodes.find(n=>n.id===wash.id).outputs[0].amount,9);
  const side=editChance(next,wash.id,wash.outputs[1].id,.25);
  assert.equal(side.nodes.find(n=>sink(n,quartz)).inputs[0].amount,225);
  clean(side);
  assert.throws(()=>editChance(d,wash.id,wash.outputs[0].id,0));
});
test('changing a final transport or process output has the same effect as editing the linked warehouse',()=>{
  const d=goldSheet();
  for(const n of d.nodes.filter(n=>n.outputs[0]?.item===gold)){
    const next=globalThis.StudioBatch.editAmount(d,n,n.outputs[0],'outputs',9);
    assert.equal(demandRows(next)[0].amount,4050);
    assert.equal(next.plan.amount,9);clean(next);
  }
  d.batch={auto:false};
  const goal=goalOf(d);globalThis.StudioBatch.editAmount(d,goal.node,goal.port,'inputs',4);
  assert.equal(demandRows(d)[0].amount,450);
  assert.equal(goal.port.amount,4);
});
test('whole operations add/remove surplus, tools are reused and another sheet is not required',()=>{
  const p=new ProductionPlanner({recipes:[{id:'m:craft',owner:'m',type:'create:deploying',inputs:[
    {items:['m:blank'],amount:2},{items:['m:stamp'],amount:1,tool:true}],outputs:[{item:'m:part',amount:3,chance:1}]}]});
  const base=p.plan({target:'m:part',amount:3}).flow;
  const five=recalculate(base,5);
  assert.deepEqual(demandRows(five).map(v=>v.amount),[4,1]);
  assert.equal(five.nodes.find(n=>roleOf(n)==='extra').inputs[0].amount,1);
  clean(five);
  const six=recalculate(five,6);assert.ok(!six.nodes.some(n=>roleOf(n)==='extra'));clean(six);
  const one=recalculate(six,1);
  assert.equal(one.nodes.find(n=>roleOf(n)==='extra').inputs[0].amount,2);
  assert.equal(estimate(one).rows.find(r=>r.type==='process').runs,1);
  clean(one);
});
test('old 0.10.0 recipe sheets retain integer operation counts offline',()=>{
  const d=goldSheet(4);
  for(const n of d.nodes){delete n.cycle;delete n.role;}
  const [legacy]=readFlows([d]);
  const next=recalculate(legacy,11);clean(next);
  assert.equal(demandRows(next)[0].amount,4950);
  assert.equal(operationCount(next.nodes.find(n=>n.recipe==='example:milling')),4950);
});
test('manual branches share demand by proportion and feedback errors leave the drawing untouched',()=>{
  const d=emptyFlow('Ручной лист');
  const a=newNode(d,'source',0,0,{outputs:[{item:gold,amount:2}]}),b=newNode(d,'source',0,130,{outputs:[{item:gold,amount:6}]});
  const c=newNode(d,'process',220,0,{inputs:[{item:gold,amount:8}],outputs:[{item:iron,amount:4}]});
  const f=newNode(d,'sink',480,0,{inputs:[{item:iron,amount:4}]});
  for(const v of [a,b])connect(d,v.id,'p1',c.id,'p1');
  connect(d,c.id,'p1',f.id,'p1');
  const ten=recalculate(d,10);clean(ten);
  assert.deepEqual(ten.nodes.slice(0,2).map(n=>n.outputs[0].amount),[5,15]);
  a.inputs.push({id:'i',item:iron,amount:1});connect(d,c.id,'p1',a.id,'i');
  const raw=JSON.stringify(d);
  assert.throws(()=>recalculate(d,12),/Петля/);assert.equal(JSON.stringify(d),raw);
  assert.match(estimate(d).error,/Петля/);
});
test('machine count and speed shorten the actual bottleneck and persist with one flow document',()=>{
  const flow=goldSheet(3),base=estimate(flow);
  assert.equal(base.bottleneck.title,'Жернова');
  assert.equal(base.rows.find(s=>s.title==='Жернова').seconds,6.25);
  const mill=flow.nodes.find(n=>n.title==='Жернова');mill.timing={machines:4};
  const faster=estimate(flow);assert.ok(faster.total<base.total);
  assert.notEqual(faster.bottleneck.id,mill.id);
  flow.batch={rpm:128,feed:750,length:12,stock:{[cobble]:1350},strict:true};
  const [restored]=readFlows([flow]);assert.deepEqual(restored.batch,flow.batch);
  assert.ok(estimate(restored).total<faster.total);
  assert.match(diagramSVG(flow,id=>id,'≈ 3 мин'),/≈ 3 мин/);
  assert.equal(prettyTime(3740),'1 ч 02 мин');
  assert.throws(()=>readFlows([{...flow,batch:{stock:{[cobble]:-1}}}]));
  assert.throws(()=>readFlows([{...flow,batch:{rpm:0}}]));
});
test('independent feeders overlap and linked drive pauses the plan unless overridden',()=>{
  const d=emptyFlow('Два входа');
  const a=newNode(d,'source',0,0,{outputs:[{item:gold}]}),b=newNode(d,'source',0,110,{outputs:[{item:cobble}]});
  const c=newNode(d,'process',320,0,{blockId:7,inputs:[{item:gold},{item:cobble}],outputs:[{item:iron}],cycle:{runs:1,kind:'create:pressing'}});
  const f=newNode(d,'sink',610,0,{inputs:[{item:iron}]});
  a.timing={seconds:4};b.timing={seconds:6};
  connect(d,a.id,'p1',c.id,'p1');connect(d,b.id,'p1',c.id,'p2');connect(d,c.id,'p1',f.id,'p1');
  const network={blocks:new Map([[7,{rpm:0}]])};
  assert.equal(estimate(d).total,7);
  assert.equal(estimate(d,network).total,null);
  c.timing={seconds:3};assert.equal(estimate(d,network).total,9);
});
test('insufficient stock cannot be silently replaced by absent material, and five raw gold change the route',()=>{
  const d=goldSheet(5);d.batch={stock:{[cobble]:900}};
  assert.equal(achievable(d),2);assert.equal(demandRows(d)[0].missing,1350);
  assert.equal(optimize(d,planner).best,null);
  d.batch.stock[raw]=5;
  const snapshot=JSON.stringify(d),result=optimize(d,planner);
  assert.equal(JSON.stringify(d),snapshot);
  assert.ok(result.best);assert.equal(result.best.missing.length,0);
  assert.equal(result.best.rows[0].item,raw);assert.equal(result.best.rows[0].amount,5);
  assert.ok(result.best.time.total<result.original.time.total);
  const alternative=readFlows([result.best.flow])[0];clean(alternative);
  assert.equal(achievable(alternative),5);assert.equal(recalculate(alternative,3).plan.amount,3);
  assert.equal(demandRows(recalculate(alternative,3))[0].amount,3);
  assert.equal(optimize(alternative,planner).best,null);
});
test('quantity edits from a real workshop template count saw batches, not slabs',()=>{
  const [d]=newProject('Распил',{},'cutting').flows;
  const resized=recalculate(d,7);
  assert.equal(demandRows(resized)[0].amount,4);
  assert.equal(resized.nodes.find(n=>roleOf(n)==='extra').inputs[0].amount,1);
});
test('optimizer can select an alternative ingredient and honours disabled addon recipes',()=>{
  const index={recipes:[{type:'create:pressing',owner:'create',id:'create:press',inputs:[{items:['a:plate','b:plate'],amount:1}],outputs:[{item:'a:part',amount:1,chance:1}]}],
    namespaces:['a','b','create']};
  const p=new ProductionPlanner(index),d=p.plan({target:'a:part',amount:5}).flow;
  d.batch={stock:{'a:plate':4,'b:plate':5},strict:true};
  const alt=optimize(d,p).best;
  assert.equal(alt.rows[0].item,'b:plate');assert.equal(alt.rows[0].amount,5);
  const without=new ProductionPlanner(index,['create','a']);
  assert.equal(optimize(d,without).best,null);
  assert.ok(searchRecipes(d,p,{limit:1}).next().done);
});
test('3D import sums physical storage, not grouped or in-process stacks',()=>{
  const t={inventories:new Map([[1,new Map([[iron,8]])],[2,new Map([[iron,16]])],[3,new Map([[iron,1]])]]),
    blocks:new Map([[1,{key:'chest'}],[2,{key:'chest'}],[3,{key:'create:mechanical_saw'}]]),definitions:{}};
  assert.deepEqual(globalThis.StudioBatch.warehouse(t),{[iron]:24});
});

test('two recipes share one order, keep integer line quotas and restore a standby route',()=>{
  const d=goldSheet(5);d.batch={strict:true,stock:{[cobble]:900,[raw]:3}};
  const mixed=optimize(d,planner).best.flow;
  clean(mixed);
  const amounts=flow=>Object.fromEntries(demandRows(flow).map(r=>[r.item,r.amount]));
  assert.deepEqual(amounts(mixed),{[raw]:3,[cobble]:900});
  const one=readFlows([recalculate(mixed,1)])[0];
  assert.deepEqual(amounts(one),{[raw]:1});
  assert.equal(estimate(one).total,17);
  const again=recalculate(one,5);clean(again);
  assert.deepEqual(amounts(again),amounts(mixed));
  const join=again.nodes.find(n=>n.mix);
  const edited=globalThis.StudioBatch.editAmount(again,join,join.inputs[1],'inputs',1);
  assert.deepEqual(amounts(edited),{[raw]:4,[cobble]:450});
  assert.equal(achievable(edited),4);
  assert.deepEqual(amounts(recalculate(edited,10)),{[raw]:8,[cobble]:900});
  assert.throws(()=>globalThis.StudioBatch.editAmount(again,join,join.inputs[0],'inputs',5));
  d.batch.stock[raw]=2;
  assert.equal(optimize(d,planner).best,null);
});

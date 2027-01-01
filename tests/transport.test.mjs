import test from 'node:test';
import assert from 'node:assert/strict';
import {TransportPreview,beltVelocity} from '../src/simulation/transport.js';
const definitions={belt:{id:'create:belt',defaultState:{facing:'west',slope:'horizontal'}},chest:{id:'minecraft:chest'},funnel:{id:'create:brass_belt_funnel'}};
function fixture({rpm=24,shape='pulling',filter=null,length=5}={}){const blocks=Array.from({length},(_,i)=>({id:i+1,key:'belt',x:-i,y:1,z:0,properties:{facing:'west',slope:'horizontal'},settings:{belt:{chain:'a',index:i,length,axis:'z'}}}));const funnel={id:100,key:'funnel',x:-2,y:2,z:0,properties:{facing:'north',shape},settings:{filter}},chest={id:101,key:'chest',x:-2,y:2,z:1};blocks.push(funnel,chest);const network={blocks:new Map([[1,{status:rpm?'powered':'idle',rpm}]])},preview=new TransportPreview();preview.sync(blocks,definitions,network);return{preview,blocks,network,funnel,chest};}
function run(p,seconds){for(let i=0;i<Math.round(seconds/.05);i++)p.advance(.05);}
function conserved(p){const t=p.totals();assert.equal(t.onBelts+t.stored+t.recovered,t.added);}
test('a saved wildcard exact count is honored by a brass funnel without an item selection',()=>{const {preview:p}=fixture({shape:'pushing',filter:{item:null,mode:'exactly',count:16}});p.add(101,'minecraft:iron_ingot',32);p.advance(.05);assert.equal(p.packets[0].count,16);assert.equal(p.stock(101)[0].count,16);conserved(p);});
test('unfiltered brass funnels extract one item while andesite funnels can extract a stack',()=>{const {preview:p,blocks,network}=fixture({shape:'pushing'});p.add(101,'minecraft:iron_ingot',32);p.advance(.05);assert.equal(p.packets[0].count,1);p.reset();const defs={...definitions,funnel:{id:'create:andesite_belt_funnel'}};p.sync(blocks,defs,network);p.add(101,'minecraft:iron_ingot',32);p.advance(.05);assert.equal(p.packets[0].count,32);conserved(p);});
test('clearing preview keeps storage and funnel connections reusable without a scene refresh',()=>{const {preview:p}=fixture({shape:'pushing'});p.add(101,'minecraft:iron_ingot',16);run(p,1);p.reset();assert.equal(p.target(101).kind,'inventory');p.add(101,'minecraft:gold_ingot',8);run(p,1);assert.equal(p.packets[0].item,'minecraft:gold_ingot');assert.equal(p.totals().added,8);conserved(p);});
test('invalid chain metadata cannot transport items across a removed segment',()=>{const {preview:p,blocks,network}=fixture();p.sync(blocks.filter(b=>b.id!==3),definitions,network);assert.throws(()=>p.add(1,'minecraft:iron_ingot',1),/натяни/);assert.equal(p.totals().added,0);});
test('belt speed follows Create RPM / 480 per tick and horizontal axis signs',()=>{for(const [facing,expected]of [['east',-2],['west',2],['north',-2],['south',2]])assert.equal(beltVelocity({properties:{facing}},{},48),expected);});
test('fixed steps move stacks smoothly and pause or reverse without duplicating inventory',()=>{const {preview:p,network}=fixture();p.add(1,'minecraft:iron_ingot',8);p.advance(.1);assert.ok(Math.abs(p.packets[0].position-.1)<1e-8);const before=p.packets[0].position;network.blocks.get(1).status='idle';p.advance(.2);assert.equal(p.packets[0].position,before);network.blocks.set(1,{status:'powered',rpm:-24});p.advance(.1);assert.ok(Math.abs(p.packets[0].position)<1e-8);conserved(p);});
test('pulling funnels take matching items and let rejected items pass',()=>{const {preview:p}=fixture({filter:{item:'minecraft:iron_ingot',mode:'any'}});p.add(1,'minecraft:iron_ingot',16);p.add(2,'minecraft:gold_ingot',4);run(p,4);assert.deepEqual(p.stock(101),[{item:'minecraft:iron_ingot',count:16}]);assert.equal(p.packets[0].item,'minecraft:gold_ingot');assert.ok(p.packets[0].position>2);conserved(p);});
test('full receiving inventory creates a queue with a stable minimum gap',()=>{const {preview:p}=fixture();for(let i=0;i<27;i++)p.add(101,`test:slot_${i}`,64);p.add(3,'minecraft:iron_ingot',64);p.add(1,'minecraft:iron_ingot',64);run(p,5);const sorted=p.packets.sort((a,b)=>a.position-b.position);assert.equal(sorted.length,2);assert.ok(sorted[1].position-sorted[0].position>=.449);assert.equal(sorted[1].position,2);conserved(p);});
function pressLine(length=40){
  const {preview:p,blocks,network}=fixture({rpm:24,shape:'pushing',filter:{item:null,mode:'exactly',count:10},length});
  const press={id:102,key:'press',x:-5,y:3,z:0},defs={...definitions,press:{id:'create:mechanical_press'}};
  blocks.push(press);network.blocks.set(102,{status:'powered',rpm:4});
  const recipes=[{id:'pressing/iron',type:'pressing',input:['minecraft:iron_ingot'],result:{item:'create:iron_sheet',count:1}}];
  p.sync(blocks,defs,network,recipes);p.add(101,'minecraft:iron_ingot',30);
  return{preview:p,network,press};
}
function ironStacks(p){return p.packets.filter(x=>x.item==='minecraft:iron_ingot').sort((a,b)=>b.position-a.position);}
function assertThreeEvenBatches(p){
  const s=ironStacks(p);assert.deepEqual(s.map(x=>x.count),[10,10,10]);
  for(let i=1;i<s.length;i++){const gap=s[i-1].position-s[i].position;assert.ok(gap>=.45-1e-8,`gap ${gap} is too small`);if(i>1)assert.ok(Math.abs(gap-(s[i-2].position-s[i-1].position))<1e-7,'stack spacing is uneven');}
}
test('three separate brass-funnel batches queue at the press and move both ways without loss',()=>{
  const {preview:p,network}=pressLine();run(p,2.55);assertThreeEvenBatches(p);
  const stacks=ironStacks(p);assert.ok(Math.abs(stacks[0].position-5)<=.55,'leading batch should wait at the press');assert.ok(stacks[1].position<stacks[0].position&&stacks[2].position<stacks[1].position,'the other batches should wait behind it');
  const positions=new Map(stacks.map(x=>[x.id,x.position]));network.blocks.set(1,{status:'idle',rpm:0});network.blocks.set(102,{status:'idle',rpm:0});run(p,.5);
  assert.deepEqual(ironStacks(p).map(x=>[x.id,x.position]),[...positions.entries()].sort((a,b)=>b[1]-a[1]));assertThreeEvenBatches(p);conserved(p);
  network.blocks.set(1,{status:'powered',rpm:-24});run(p,.25);assertThreeEvenBatches(p);
  const reversed=new Map(ironStacks(p).map(x=>[x.id,x.position]));for(const [id,position]of reversed)assert.ok(position<positions.get(id),`stack ${id} did not move in reverse`);
  network.blocks.set(1,{status:'powered',rpm:24});run(p,.1);for(const stack of ironStacks(p))assert.ok(stack.position>reversed.get(stack.id),`stack ${stack.id} did not resume forward`);assertThreeEvenBatches(p);conserved(p);
});
test('a slow press processes all 30 items arriving as exact-count brass-funnel batches',()=>{
  const {preview:p,network}=pressLine();network.blocks.set(102,{status:'powered',rpm:8});run(p,130);
  const totals=p.totals(),sheets=p.packets.filter(x=>x.item==='create:iron_sheet').reduce((n,x)=>n+x.count,0)+p.stock(101).filter(x=>x.item==='create:iron_sheet').reduce((n,x)=>n+x.count,0);
  assert.equal(p.processing.completed,30);assert.equal(ironStacks(p).reduce((n,x)=>n+x.count,0),0);assert.equal(sheets,30);assert.equal(totals.added,30);conserved(p);
});
test('exact-count filters wait, merge incoming stacks, and transfer only the configured batch',()=>{const {preview:p}=fixture({filter:{item:'minecraft:iron_ingot',mode:'exactly',count:16}});p.add(3,'minecraft:iron_ingot',8);run(p,.1);assert.equal(p.stock(101).length,0);p.add(1,'minecraft:iron_ingot',8);run(p,4);assert.deepEqual(p.stock(101),[{item:'minecraft:iron_ingot',count:16}]);assert.equal(p.packets.length,0);conserved(p);});
test('pushing funnels extract filtered batches from storage only with a moving belt',()=>{const {preview:p,network}=fixture({rpm:0,shape:'pushing',filter:{item:'minecraft:iron_ingot',mode:'exactly',count:16}});p.add(101,'minecraft:iron_ingot',32);p.add(101,'minecraft:gold_ingot',8);run(p,1);assert.equal(p.packets.length,0);network.blocks.set(1,{status:'powered',rpm:24});run(p,2);assert.equal(p.stock(101).find(s=>s.item==='minecraft:iron_ingot'),undefined);assert.equal(p.stock(101)[0].count,8);assert.equal(p.totals().onBelts,32);conserved(p);});
test('powered funnels pause and a missing receiving inventory stops accepted items',()=>{const {preview:p,funnel,blocks,network}=fixture();funnel.properties.powered='true';p.sync(blocks,definitions,network);p.add(1,'minecraft:iron_ingot',1);run(p,3);assert.equal(p.stock(101).length,0);assert.ok(p.packets[0].position>2);p.reset();funnel.properties.powered='false';p.sync(blocks.filter(b=>b.id!==101),definitions,network);p.add(1,'minecraft:iron_ingot',1);run(p,3);assert.equal(p.packets[0].position,2);assert.equal(p.packets[0].status,'no-storage');conserved(p);});
test('editing away a chain accounts for removed samples and reset clears only preview data',()=>{const {preview:p,blocks,network}=fixture();p.add(1,'minecraft:iron_ingot',7);p.add(101,'minecraft:gold_ingot',4);p.sync(blocks.filter(b=>b.id!==1),definitions,network);assert.equal(p.totals().recovered,7);assert.equal(p.totals().stored,4);conserved(p);p.reset();assert.equal(p.totals().added,0);assert.equal(blocks.length,7);});
test('vertical and sideways belts reject item samples; injection into an occupied point is atomic',()=>{const {preview:p,blocks,network}=fixture();p.add(1,'minecraft:iron_ingot',1);assert.throws(()=>p.add(1,'minecraft:iron_ingot',64),/уже лежит/);assert.equal(p.totals().added,1);blocks[0].properties.slope='vertical';p.sync(blocks,definitions,network);assert.throws(()=>p.add(1,'minecraft:iron_ingot',1),/транспортирующий/);conserved(p);});

import {starterCatalog,sampleProcessing,sampleItems,drawSampleItem} from '../src/project/starter.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {TransportPreview} from '../src/simulation/transport.js';
import {newProject} from '../src/project/projects.js';
import {solveKinetics} from '../src/simulation/kinetics.js';
import {reconcileBlocks} from '../src/simulation/behavior.js';
import {LEGACY_IDS} from '../resources/library.mjs';
import {setFilter} from '../src/simulation/block-controls.js';

const iron='minecraft:iron_ingot',gold='minecraft:gold_ingot',sheet='create:iron_sheet',oak='minecraft:oak_log';
const block=(id,key,x,y=1,z=0,properties={})=>({id,key,x,y,z,properties});
const count=(t,id,item)=>t.stock(id).find(row=>row.item===item)?.count||0;
const run=(t,s)=>{for(let i=0;i<Math.round(s*20);i++)t.advance(.05);};
function preview(blocks,recipes=[]){
  const defs=Object.fromEntries([...Object.entries(LEGACY_IDS),...['create:andesite_belt_funnel','create:brass_belt_funnel',...blocks.filter(b=>b.key.includes(':')).map(b=>b.key)].map(k=>[k,k])].map(([key,id])=>[key,{key,id}]));
  const t=new TransportPreview();
  const sync=()=>{reconcileBlocks(blocks,defs);t.sync(blocks,defs,solveKinetics(blocks,defs),recipes);};sync();
  return {t,sync,defs};
}
function conserved(t){
  const v=t.totals();assert.equal(v.stored+v.onBelts+v.recovered+v.removed,v.added+v.craftedDelta);
}
const press={id:'pressing/iron',type:'pressing',input:[iron],held:[],result:{item:sheet,count:1}};
test('working template uses one drive, presses a stack and delivers to the opposite chest',()=>{
  const {blocks}=newProject('line',{},'demo'),{t}=preview(blocks,[press]);
  const [a,b]=blocks.filter(b=>b.key==='chest');
  assert.equal(t.network.powered,12);assert.equal(t.network.conflicts,0);
  assert.equal(blocks.filter(b=>b.key==='motor').length,1);
  t.add(a.id,iron,8);run(t,6);
  assert.ok(t.inspect(b.id).total>0&&t.inspect(b.id).total<8);
  run(t,15);
  assert.deepEqual(t.stock(b.id),[{item:sheet,count:8}]);
  assert.equal(t.inspect(a.id).sent,8);assert.equal(t.inspect(b.id).received,8);
  assert.equal(t.inspect(a.id).received,0);assert.equal(t.inspect(a.id).placed,8);conserved(t);
  assert.equal(t.withdraw(b.id,sheet,1,'taken'),1);assert.equal(t.inspect(b.id).total,7);
  assert.equal(t.withdraw(b.id,sheet,64,'taken'),7);conserved(t);
  t.reset();assert.equal(t.inspect(a.id).sent,0);assert.equal(t.inspect(b.id).total,0);
});
test('a double chest and vault expose all physical slots without ever duplicating stored items',()=>{
  const blocks=[block(1,'chest',0),block(2,'chest',1)];
  const {t,sync}=preview(blocks);
  t.add(2,iron,64);t.add(1,iron,4);
  assert.equal(t.inspect(2).capacity,54);assert.equal(t.inspect(1).slots.length,2);
  assert.equal(t.inspect(2).total,68);assert.equal(t.totals().stored,68);
  blocks[1].x=4;sync();assert.equal(t.inspect(1).capacity,27);conserved(t);
  blocks[1].x=1;sync();assert.equal(t.inspect(2).total,68);conserved(t);
  const vault=[];for(let x=0;x<5;x++)for(let y=0;y<2;y++)for(let z=0;z<2;z++)vault.push(block(vault.length+1,'create:item_vault',x,y,z,{axis:'x'}));
  const {t:v,sync:join}=preview(vault);
  assert.equal(v.inspect(12).members,20);assert.equal(v.inspect(1).capacity,400);
  v.add(20,gold,20);assert.equal(count(v,1,gold),20);
  vault[19].z=8;join();conserved(v);assert.equal(v.inspect(20).members,1);assert.equal(v.inspect(20).total,0);
});

test('unpowered gravity feeds only complete matching batches and lets a blocked stack resume',()=>{
  const chute=block(2,'create:smart_chute',0,2),blocks=[block(1,'chest',0,3),chute,block(3,'depot',0,1)];
  setFilter(chute,{items:[iron,gold],mode:'exactly',count:8,policy:'allow'});
  const {t,sync}=preview(blocks);
  t.add(1,oak,12);t.add(1,iron,7);t.add(3,gold,64);
  run(t,1);assert.equal(count(t,1,iron),7);
  t.add(1,iron,3);run(t,1);assert.equal(count(t,2,iron),8);assert.equal(count(t,1,iron),2);
  assert.throws(()=>t.add(2,oak,1),/Фильтр/);
  chute.properties.powered='true';sync();t.withdraw(3,gold,64,'taken');run(t,1);
  assert.equal(t.inspect(3).total,0);
  chute.properties.powered='false';sync();run(t,2);
  assert.equal(count(t,1,oak),12);assert.equal(count(t,3,iron),8);assert.equal(t.inspect(3).received,8);
  assert.equal(t.inspect(2).total,0);conserved(t);
});
test('a denied item stays above the chute and an observer counts only matching items',()=>{
  const chute=block(2,'create:smart_chute',0,2),observer=block(4,'create:content_observer',1,1,0,{facing:'west',target:'wall'});
  setFilter(chute,{items:[iron],policy:'deny'});setFilter(observer,{item:gold});
  const {t,sync}=preview([block(1,'chest',0,3),chute,block(3,'minecraft:barrel',0),observer]);
  t.add(1,iron,4);t.add(1,gold,9);run(t,2);assert.equal(t.detect(4).count,9);
  assert.equal(count(t,1,iron),4);
  setFilter(chute,{item:iron});sync();run(t,2);
  assert.equal(t.inspect(3).total,13);assert.equal(t.detect(4).count,9);conserved(t);
});
test('the upward saw selects by output, handles a changed filter in flight and never recuts its product',()=>{
  const saw=block(1,'create:mechanical_saw',0,1,0,{facing:'up',axis_along_first:'false'});
  const plank='minecraft:oak_planks',stripped='minecraft:stripped_oak_log';
  const cut=(input,item,count)=>({id:'cut/'+item,type:'cutting',input:[input],held:[],result:{item,count},time:20});
  const recipes=[cut(oak,plank,4),cut(oak,stripped,1),cut(stripped,plank,6)];
  saw.kinetics={externalDrive:true,rpm:32};setFilter(saw,{item:plank});
  const blocks=[saw],{t,sync}=preview(blocks,recipes);t.add(1,oak,4);run(t,.2);
  setFilter(saw,{item:stripped});sync();run(t,3);
  assert.equal(count(t,1,stripped),4);assert.equal(t.totals().crafted,4);conserved(t);
  blocks.push(block(2,'chest',1));sync();run(t,1);assert.equal(count(t,2,stripped),4);
  setFilter(saw,{item:sheet});sync();t.add(1,oak,3);run(t,1);assert.equal(count(t,1,oak),3);
  setFilter(saw,{item:plank});sync();run(t,3);assert.equal(count(t,2,plank),12);conserved(t);
});
test('belt end delivers to powered saw and waits if its output is blocked',()=>{
  const saw=block(3,'create:mechanical_saw',2,1,0,{facing:'up',axis_along_first:'false'});
  const belts=[0,1].map((x,i)=>({...block(i+1,'belt',x,1,0,{facing:'east',slope:'horizontal',part:i?'end':'start'}),settings:{belt:{index:i,length:2,axis:'z',chain:'saw'}}}));
  belts[0].kinetics={externalDrive:true,rpm:-24};saw.kinetics={externalDrive:true,rpm:32};
  const {t}=preview([...belts,saw,block(4,'depot',3)],[{id:'cut',type:'cutting',input:[oak],held:[],result:{item:'minecraft:oak_planks',count:6},time:10}]);
  t.add(4,gold,64);t.add(1,oak,12);run(t,7);
  assert.ok(t.inspect(3).total>0);assert.equal(count(t,4,gold),64);conserved(t);
  t.withdraw(4,gold,64,'taken');run(t,5);assert.equal(count(t,4,'minecraft:oak_planks'),64);
  t.withdraw(4,'minecraft:oak_planks',64,'taken');run(t,3);assert.equal(count(t,4,'minecraft:oak_planks'),8);conserved(t);
});
test('brass tunnel uses independent side rules, pauses mismatches, routes matches to a side inventory',()=>{
  const blocks=[0,1,2].map((x,i)=>({...block(i+1,'belt',x,1,0,{facing:'east',slope:'horizontal',part:i===0?'start':i===2?'end':'middle'}),settings:{belt:{index:i,length:3,axis:'z',chain:'route'}}}));
  blocks[0].kinetics={externalDrive:true,rpm:-24};
  const tunnel=block(4,'create:brass_tunnel',1,2,0,{axis:'x',shape:'cross'});setFilter(tunnel,{item:gold},'east');setFilter(tunnel,{item:iron},'north');
  blocks.push(tunnel,block(5,'chest',1,2,-1));
  const {t,sync}=preview(blocks);
  t.add(1,iron,16);run(t,3);assert.equal(count(t,5,iron),16);
  t.add(1,oak,2);run(t,3);assert.equal(t.packets[0].position,1);assert.equal(t.packets[0].status,'filtered');
  setFilter(tunnel,{item:oak},'east');sync();run(t,2);assert.ok(t.packets[0].position>2);conserved(t);
});

test('the offline exercises use both startup inventory routes without any archives',()=>{
  const base=Object.entries(LEGACY_IDS).map(([key,id])=>({key,id}));
  const defs=Object.fromEntries(starterCatalog(base).map(b=>[b.key,b]));
  for(const [kind,item,amount,result]of [
    ['demo',iron,8,sheet],['cutting','minecraft:andesite',4,'minecraft:andesite_slab']
  ]){
    const {blocks}=newProject('line',{},kind);reconcileBlocks(blocks,defs);
    const t=new TransportPreview();t.sync(blocks,defs,solveKinetics(blocks,defs),sampleProcessing);
    const [a,b]=blocks.filter(b=>b.key==='chest');
    t.add(a.id,item,amount);run(t,30);
    assert.deepEqual(t.stock(b.id),[{item:result,count:8}]);conserved(t);
  }
});

test('all workshop item icons fit a 32px item slot and unknown IDs keep their fallback',()=>{
  let polygons=0;
  const canvas={
    beginPath(){},closePath(){},fill(){polygons++;},
    lineTo(x,y){assert.ok(x>=0&&x<=32&&y>=0&&y<=32);}
  };
  for(const id of Object.keys(sampleItems)){
    const before=polygons;
    assert.equal(drawSampleItem(canvas,id),true);
    assert.ok(polygons>before);
  }
  assert.equal(drawSampleItem(canvas,'unlisted:material'),false);
});

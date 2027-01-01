import test from 'node:test';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {structureData,exportSchematic,encodeStructure} from '../src/project/schematic.js';
import {importSchematic} from '../src/project/schematic-import.js';
import {newProject} from '../src/project/projects.js';
import {LEGACY_IDS} from '../resources/library.mjs';
import {reconcileBlocks} from '../src/simulation/behavior.js';
import {modelFlow,kineticFlow} from '../src/planning/model-flow.js';
import {TransportPreview} from '../src/simulation/transport.js';
import {solveKinetics} from '../src/simulation/kinetics.js';
import {migrateLegacyBelts} from '../src/simulation/belts.js';
import {issues} from '../src/planning/flows.js';
// Independent reader for the NBT types used by structure templates.
function readNBT(bytes){const b=Buffer.from(bytes);let at=0;const byte=()=>b[at++],int=()=>{const n=b.readInt32BE(at);at+=4;return n;},text=()=>{const n=b.readUInt16BE(at);at+=2;const s=b.toString('utf8',at,at+n);at+=n;return s;};const payload=t=>{if(t===1)return byte();if(t===3)return int();if(t===8)return text();if(t===9){const kind=byte(),n=int();return Array.from({length:n},()=>payload(kind));}if(t===10){const o={};for(let kind;(kind=byte())!==0;){const name=text();o[name]=payload(kind);}return o;}throw Error('Unexpected type '+t);};assert.equal(byte(),10);assert.equal(text(),'');const result=payload(10);assert.equal(at,b.length);return result;}
test('gzip NBT preserves every block, mod ID, state and relative coordinate independently of model support',async()=>{const blocks=[{id:1,key:'createcasing:glass_shaft',x:-4,y:3,z:-2,axis:'x',properties:{axis:'x'}},{id:2,key:'unknown:runtime_only',x:2,y:4,z:5,properties:{facing:'south'}},{id:3,key:'minecraft:stone',x:0,y:0,z:0}];const result=await exportSchematic(blocks,{},'1.20.1'),data=readNBT(gunzipSync(result.bytes));assert.equal(data.DataVersion,3465);assert.deepEqual(data.size,[7,5,8]);assert.equal(data.blocks.length,3);assert.equal(data.palette.length,3);assert.deepEqual(data.blocks[0].pos,[0,3,0]);assert.equal(data.palette[1].Name,'unknown:runtime_only');assert.deepEqual(data.palette[1].Properties,{facing:'south'});assert.deepEqual(data.entities,[]);});
test('palette deduplicates equal states and keeps distinct connection states',async()=>{const def={'fence':{id:'minecraft:oak_fence',defaultState:{north:'false',east:'false'}}},blocks=[{key:'fence',x:0,y:0,z:0,properties:{east:'true'}},{key:'fence',x:1,y:0,z:0,properties:{east:'false'}},{key:'fence',x:2,y:0,z:0,properties:{east:'true'}}];const result=await exportSchematic(blocks,def,'1.21.1'),data=readNBT(gunzipSync(result.bytes));assert.equal(data.DataVersion,3955);assert.equal(data.palette.length,2);assert.deepEqual(data.blocks.map(b=>b.state),[0,1,0]);});
test('invalid exports fail explicitly instead of dropping blocks',()=>{assert.throws(()=>structureData([],{},'1.20.1'),/нет блоков/);assert.throws(()=>structureData([{key:'legacy_missing',x:0,y:0,z:0}],{},'1.20.1'),/ID/);assert.throws(()=>structureData([{key:'minecraft:stone',x:.5,y:0,z:0}],{},'1.20.1'),/целыми/);assert.throws(()=>structureData([{key:'minecraft:stone',x:0,y:0,z:0},{key:'minecraft:dirt',x:0,y:0,z:0}],{},'1.20.1'),/ячейку/);});

test('export preserves motor settings, simple filters and relative belt controllers',async()=>{const blocks=[{key:'create:creative_motor',x:-5,y:2,z:-3,kinetics:{rpm:-128}},{key:'create:brass_funnel',x:-4,y:2,z:-3,settings:{filter:{item:'minecraft:iron_ingot',count:16,mode:'exactly'}}},{key:'create:belt',x:-3,y:2,z:-3,settings:{belt:{controller:{x:-3,y:2,z:-3},index:0,length:5}}},{key:'create:belt',x:1,y:2,z:-3,settings:{belt:{controller:{x:-3,y:2,z:-3},index:4,length:5}}}];for(const version of ['1.20.1','1.21.1']){const result=await exportSchematic(blocks,{},version),data=readNBT(gunzipSync(result.bytes)),[motor,funnel,start,end]=data.blocks.map(b=>b.nbt);assert.equal(data.blocks.length,4);assert.deepEqual(motor,{id:'create:motor',ScrollValue:-128});assert.equal(funnel.Filter.id,'minecraft:iron_ingot');assert.equal(funnel.Filter[version==='1.21.1'?'count':'Count'],1);assert.equal(funnel.FilterAmount,16);assert.equal(funnel.UpTo,0);assert.deepEqual(start.Controller,{X:2,Y:0,Z:0});assert.deepEqual(start.Controller,end.Controller);assert.equal(start.IsController,1);assert.equal(end.IsController,0);assert.equal(end.Index,4);assert.equal(end.Length,5);}});

const defaults=Object.fromEntries(Object.entries(LEGACY_IDS).map(([key,id])=>[key,{key,id}]));
const definitions={...defaults};
for(const id of ['create:andesite_belt_funnel','create:brass_belt_funnel','create:smart_chute','create:mechanical_saw'])
  definitions[id]={id,key:id};
test('import a compressed factory to a separate project, then trace its belt, press and power',async()=>{
  const ingot='minecraft:iron_ingot',sheet='create:iron_sheet',old=newProject('Заготовка',{},'demo');
  reconcileBlocks(old.blocks,definitions);
  const bytes=(await exportSchematic(old.blocks,definitions,'1.20.1')).bytes;
  const {project,belts,motors}=await importSchematic(bytes,{name:'Станок',defaults,profile:{minecraft:'1.21.1'}});
  assert.equal(project.profile.minecraft,'1.20.1');assert.notEqual(project.projectId,old.projectId);
  assert.equal(project.blocks.length,old.blocks.length);assert.equal(belts,1);assert.equal(motors,1);
  assert.equal(project.blocks.find(b=>b.key==='motor').kinetics.rpm,-32);
  const t=new TransportPreview(),blocks=project.blocks;
  reconcileBlocks(blocks,definitions);
  t.sync(blocks,definitions,solveKinetics(blocks,definitions),[{id:'test:press',input:[ingot],type:'pressing',held:[],result:{item:sheet,count:1}}]);
  const feed={id:blocks.find(b=>b.key==='chest'&&b.x<0).id,item:ingot,count:8};
  const items=modelFlow(t,{feed}),spin=kineticFlow(t);
  assert.equal(items.notices.length,0);assert.equal(spin.notices.length,0);
  assert.deepEqual(issues(items.flow,new Set(blocks.map(b=>b.id))),[]);
  assert.equal(items.flow.nodes.find(n=>n.type==='sink').inputs[0].item,sheet);
  assert.ok(spin.flow.edges.length);
});
test('both filter formats including sided lists survive export and reimport',async()=>{
  const filters={north:{items:['minecraft:iron_ingot','minecraft:flint'],policy:'deny',count:0,mode:'any'},east:{item:'minecraft:gravel',count:0,mode:'any'}};
  const filter={item:'minecraft:andesite',count:4,mode:'exactly'};
  const blocks=[{key:'create:brass_tunnel',x:0,y:0,z:0,settings:{filters}},
    {key:'create:smart_chute',x:0,y:1,z:0,settings:{filter}},
    {key:'addon:gear',x:0,y:0,z:1,properties:{axis:'z',part:'test'}},
    {key:'minecraft:air',x:11,y:0,z:0}];
  for(const version of ['1.20.1','1.21.1']){
    const bytes=encodeStructure(structureData(blocks,{},version)),result=await importSchematic(bytes);
    assert.equal(result.project.profile.minecraft,version);
    assert.equal(result.filters,2);assert.equal(result.project.blocks.length,3);
    const [a,b,c]=result.project.blocks;
    assert.deepEqual(a.settings.filters.north,{...filters.north,item:null});
    assert.deepEqual(a.settings.filters.east,filters.east);
    assert.deepEqual(b.settings.filter,filter);
    assert.deepEqual(c.properties,blocks[2].properties);assert.equal(c.key,blocks[2].key);assert.equal(c.axis,'z');
    assert.deepEqual(result.size,[1,2,2]);
  }
});
test('NBT import preserves descending vertical belts and cannot invent links for incomplete ones',async()=>{
  const rows=['start','pulley','end'].map((part,i)=>({key:'create:belt',x:0,y:2-i,z:0,properties:{part,facing:'east',slope:'vertical'}}));
  const read=async list=>importSchematic(encodeStructure(structureData(list,{},'1.20.1')),{defaults});
  const all=await read(rows);
  assert.equal(all.belts,1);assert.equal(all.project.blocks[1].settings.belt.pulley,true);
  assert.equal(all.project.blocks[2].settings.belt.controller.y,2);
  const broken=await read(rows.slice(1).map((b,i)=>({...b,x:i,y:0,properties:{...b.properties,slope:'horizontal'}})));
  migrateLegacyBelts(broken.project.blocks,definitions);
  assert.equal(broken.belts,0);assert.ok(broken.warnings.length);assert.ok(broken.project.blocks.every(b=>!b.settings.belt));
});
test('incomplete files, invalid coordinates, palette references and huge lists are rejected',async()=>{
  const base=structureData([{key:'minecraft:stone',x:0,y:0,z:0}],{},'1.20.1');
  for(const bytes of [Uint8Array.of(31,139,8),encodeStructure(base).slice(0,-1),
    Uint8Array.of(10,0,0,9,0,1,65,10,127,255,255,255,0,0)])await assert.rejects(importSchematic(bytes),/NBT/);
  const invalid=async data=>importSchematic(encodeStructure({...base,...data}));
  await assert.rejects(invalid({blocks:[{pos:[-1,0,0],state:0}]}));
  await assert.rejects(invalid({blocks:[{pos:[0,0,0],state:9}]}));
  await assert.rejects(invalid({blocks:[...base.blocks,...base.blocks]}),/одной ячейке/);
  await assert.rejects(invalid({size:[66,1,1],blocks:[...base.blocks,{pos:[65,0,0],state:0}]}),/не помещаются/);
});

test('motor direction survives both Create formats and every facing',async()=>{
  for(const version of ['1.20.1','1.21.1']){
    const blocks=['north','south','east','west','up','down'].flatMap((facing,x)=>
      [-32,0,96,null].map((rpm,y)=>({key:'motor',x,y,z:0,properties:{facing},...(rpm==null?{}:{kinetics:{rpm}})})));
    const {bytes}=await exportSchematic(blocks,definitions,version);
    const data=readNBT(gunzipSync(bytes));
    for(const entry of data.blocks){
      const [x,y]=entry.pos;
      const target=[-32,0,96,32][y];
      const expected=[-1,1,1,-1,1,-1][x]*target||0;
      assert.equal(entry.nbt.ScrollValue,expected);
    }
    const {project}=await importSchematic(bytes,{name:'Двигатели',defaults,profile:{minecraft:version}});
    assert.deepEqual(project.blocks.map(b=>b.kinetics.rpm),blocks.map(b=>b.kinetics?.rpm??32));
  }
});

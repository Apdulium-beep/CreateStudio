import test from 'node:test';
import assert from 'node:assert/strict';
import {solveKinetics,kineticInfo,KineticClock,modelMotion} from '../src/simulation/kinetics.js';
import {stressRules,parseStressConfig,reviewModel} from '../src/simulation/stress.js';
import {newProject,readProject} from '../src/project/projects.js';
import {starterCatalog} from '../src/project/starter.js';
import {workshopModel} from '../src/scene/workshop-models.js';
import {createParts} from '../resources/adapters.mjs';

const defs=Object.fromEntries(starterCatalog(['stone','casing','press','shaft','gear','largegear'].map(key=>({key,mod:key==='stone'?'minecraft':'create'}))).map(d=>[d.key,d]));
const bench=()=>newProject('Два колеса',{},'power');
const wheel=(type='water_wheel',direction=1,sails)=>({id:1,key:'create:'+type,x:0,y:0,z:0,properties:{facing:'north'},kinetics:{direction,sails}});
const press={id:2,key:'press',x:0,y:0,z:1,properties:{facing:'north'}};

test('a pair of wheels powers three faster presses, a single wheel stalls the whole gear train',()=>{
  const proj=bench(),w=proj.blocks.find(b=>b.id===proj.selectedId);
  let result=solveKinetics(proj.blocks,defs);
  assert.equal(result.networks.length,1);
  const net=result.networks[0],clock=new KineticClock();
  assert.equal(net.capacity,512);assert.equal(net.impact,384);assert.equal(net.reserve,128);
  assert.equal(net.status,'powered');assert.equal(net.sources.length,2);
  assert.equal(result.blocks.get(net.heaviestBlock).rpm,-16);
  clock.advance(1,result);
  const angle=clock.phases.get(net.heaviestBlock);
  w.kinetics.direction=0;
  result=solveKinetics(proj.blocks,defs);
  const stalled=result.networks[0];
  assert.equal(stalled.status,'overloaded');assert.equal(stalled.capacity,256);
  assert.equal(stalled.reserve,-128);assert.equal(result.conflicts,1);assert.equal(result.powered,0);
  assert.match(stalled.reason,/128 SU/);
  assert.ok([...result.blocks.values()].every(row=>row.rpm===0));
  assert.equal(result.blocks.get(stalled.heaviestBlock).calculatedRpm,-16);
  clock.advance(1,result);assert.equal(clock.phases.get(stalled.heaviestBlock),angle);
  w.kinetics.direction=-1;
  assert.equal(solveKinetics(proj.blocks,defs).networks[0].status,'conflict');
  w.kinetics.direction=1;
  assert.equal(solveKinetics(proj.blocks,defs).networks[0].status,'powered');
});

test('direction is opt-in, wind power uses complete groups of eight sails and crank has only a back port',()=>{
  for(const [type,rpm,capacity]of [['water_wheel',8,256],['large_water_wheel',4,512],['hand_crank',32,256],['windmill_bearing',1,512]]){
    const block=wheel(type,-1);
    const info=solveKinetics([block]).blocks.get(1);
    assert.equal(info.rpm,-rpm);assert.equal(info.capacity,capacity);
    assert.equal(kineticInfo({...block,kinetics:{}}).rpm,0);
  }
  for(const [sails,rpm]of [[0,0],[7,0],[8,1],[9,1],[64,8],[128,16]])assert.equal(kineticInfo(wheel('windmill_bearing',1,sails)).rpm,rpm);
  assert.equal(solveKinetics([wheel('hand_crank'),press]).blocks.get(2).rpm,32);
  assert.equal(solveKinetics([wheel('hand_crank'),{...press,z:-1}]).blocks.get(2).rpm,0);
});

test('custom stress coefficients affect the correct blocks and survive a project roundtrip',()=>{
  const rules=parseStressConfig(`[kinetics]
    disableStress = false
    [kinetics.stressValues.v2.impact]
    mechanical_press = 16.0 # doubled
    [kinetics.stressValues.v2.capacity]
    "water_wheel" = 8.0
    [private]
    address = "skip"
  `);
  assert.deepEqual(rules,{impact:{mechanical_press:16},capacity:{water_wheel:8},disabled:false});
  const blocks=[wheel(),press],net=solveKinetics(blocks,{},rules).networks[0];
  assert.equal(net.impact,128);assert.equal(net.capacity,64);assert.equal(net.status,'overloaded');
  const disabled={...rules,disabled:true};
  assert.equal(solveKinetics(blocks,{},disabled).networks[0].status,'powered');
  const p=bench();p.profile.stress=rules;
  const parsed=readProject(JSON.parse(JSON.stringify(p)),defs);
  assert.deepEqual(parsed.profile.stress,rules);
  assert.equal(parsed.blocks.find(b=>b.id===p.selectedId).kinetics.direction,1);
  assert.equal(solveKinetics(parsed.blocks,defs,parsed.profile.stress).networks[0].status,'overloaded');
});

test('malformed stress settings and invalid wind or direction values are rejected',()=>{
  for(const text of ['[unknown]\nx = true','[kinetics]\ndisableStress = 0','[kinetics.stressValues.impact]\nfoo = -1','[kinetics.stressValues.v2.capacity]\n__proto__=4','[kinetics.stressValues.impact]\na=1\na=2'])assert.throws(()=>parseStressConfig(text));
  for(const r of [{disabled:'false'},{capacity:{a:Infinity}},{impact:[]},{impact:{a:-1}}])assert.throws(()=>stressRules(r));
  for(const kinetics of [{direction:5},{sails:-1},{sails:129},{sails:5.5}]){
    const proj=bench();proj.blocks.find(b=>b.id===proj.selectedId).kinetics=kinetics;
    assert.throws(()=>readProject(proj,defs));
  }
});

test('export review separates missing resources, disabled mods, idle consumers and simulated drives',()=>{
  const blocks=[wheel('water_wheel',0),press,{...press,id:3,x:1,kinetics:{externalDrive:true,rpm:24}},{id:4,key:'addon:shell',x:1,y:1,z:0},{id:5,key:'absent:gear',x:2,y:1,z:0}];
  const r=reviewModel(blocks,{...defs,'addon:shell':{mod:'addon'}},{enabledMods:['create']},solveKinetics(blocks,defs));
  assert.deepEqual(r,{missing:[5],disabled:[4],external:[3],virtual:[],idle:[1],problems:[]});
  const p=bench();p.blocks.find(b=>b.id===p.selectedId).kinetics.direction=0;
  const overloaded=reviewModel(p.blocks,defs,p.profile,solveKinetics(p.blocks,defs));
  assert.deepEqual(overloaded.problems,[1]);assert.equal(overloaded.virtual.length,1);
});

test('workshop and JAR wheel parts have rotation without moving the stationary housings',()=>{
  const w=workshopModel('create:water_wheel',{facing:'north'});
  assert.equal(w.children.length,1);assert.equal(w.children[0].userData.motion[0].axis,'z');
  for(const [type,axis]of [['water_wheel','y'],['hand_crank','z'],['millstone','y'],['mechanical_pump','z']]){
    assert.equal(modelMotion(createParts[type][0].model)[0].axis,axis);
    assert.deepEqual(modelMotion('create:block/'+type+'/block'),[]);
  }
  for(const type of ['large_water_wheel','flywheel','crushing_wheel'])assert.equal(modelMotion('create:block/'+type+'/block')[0].axis,'y');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {arrange,emptyFlow,newNode,connect,pruneEdges,readFlows,issues,routeWaves,nodeHeight,WIDTH,diagramSVG,quantity} from '../src/planning/flows.js';
import {ProductionPlanner,processingForProfile} from '../src/planning/planner.js';
import {recipeIndex} from '../resources/recipe-index.mjs';
import {newProject} from '../src/project/projects.js';
import {modelFlow,kineticFlow} from '../src/planning/model-flow.js';
import {TransportPreview} from '../src/simulation/transport.js';
import {solveKinetics} from '../src/simulation/kinetics.js';
import {LEGACY_IDS} from '../resources/library.mjs';
import {reconcileBlocks} from '../src/simulation/behavior.js';

const ore='minecraft:iron_ore',iron='minecraft:iron_ingot',flint='minecraft:flint',nugget='minecraft:iron_nugget';
const cobble='minecraft:cobblestone',gravel='minecraft:gravel',sheet='create:iron_sheet',ids=new Set();
function indexOf(data){
  const archive={file:'test.jar',json:key=>data[key]};
  const library={index:new Map(Object.keys(data).map(key=>[key,archive])),json:archive.json,archives:[archive],
    mods:new Map(['create','minecraft','addon'].map(id=>[id,{id}])),byId:new Map()};
  return recipeIndex(library);
}
const recipes={
 'data/create/recipes/milling/cobblestone.json':{type:'create:milling',ingredients:[{item:cobble}],results:[{item:gravel}]},
 'data/create/recipe/splashing/gravel.json':{type:'create:splashing',ingredients:[{item:gravel}],results:[{id:flint,chance:.25},{id:nugget,chance:.125}]},
 'data/minecraft/recipe/iron_ingot.json':{type:'minecraft:crafting_shaped',key:{'#':{item:nugget}},pattern:['###','###','###'],result:{id:iron}},
 'data/minecraft/recipe/nuggets.json':{type:'minecraft:crafting_shapeless',ingredients:[{item:iron}],result:{id:nugget,count:9}},
 'data/minecraft/recipe/smelt.json':{type:'minecraft:smelting',ingredient:ore,result:iron},
 'data/addon/recipes/wall.json':{type:'addon:cutting',ingredients:[{item:'addon:polished'}],results:[{item:cobble}]},
 'data/addon/recipes/polish.json':{type:'addon:rolling',ingredients:[{item:cobble}],results:[{item:'addon:polished'}]},
 'data/create/recipes/press.json':{type:'create:pressing',ingredients:[{item:iron}],results:[{item:sheet}]}
};
test('iron line starts with a generator even when the modpack has alternative cobblestone recipes',()=>{
  const p=new ProductionPlanner(indexOf(recipes)),r=p.plan({target:iron});
  assert.deepEqual(r.sources,[{item:cobble,amount:72}]);
  assert.deepEqual(r.flow.nodes.map(n=>n.title),['Добыча булыжника','Жернова','Промывка водой','Побочный продукт','Пресс и чаша','Транспортировка','Склад']);
  const wash=r.flow.nodes[2];assert.equal(wash.outputs[0].item,nugget);assert.equal(wash.outputs[0].amount,9);
  assert.equal(quantity(wash.outputs[0]),'≈9');assert.equal(wash.outputs[1].item,flint);assert.equal(wash.outputs[1].amount,18);
  assert.ok(r.stochastic);assert.equal(r.flow.edges.length,6);assert.deepEqual(issues(r.flow,ids),[]);
  assert.deepEqual(readFlows([r.flow])[0].plan,r.flow.plan);
  const diagram=diagramSVG(r.flow,id=>id===nugget?'Кусочек железа':id);
  assert.match(diagram,/12,5%/);assert.match(diagram,/>Кусочек железа<\/text>/);
  assert.match(diagram,/ожидаемый выход/);
  const x=p.plan({target:sheet,amount:2,byproducts:false,transport:false});
  assert.equal(x.sources[0].amount,144);assert.deepEqual(issues(x.flow,ids),[]);
  assert.equal(x.flow.nodes.filter(n=>n.type==='sink').length,1);
});
test('supplied materials, alternative methods and disabled namespaces affect the entire path',()=>{
  const index=indexOf(recipes),p=new ProductionPlanner(index);
  const supplied=p.plan({target:iron,amount:3,bases:[ore]});
  assert.deepEqual(supplied.sources,[{item:ore,amount:3}]);
  const forced=p.plan({target:iron,overrides:{[iron]:'minecraft:smelt'}});
  assert.equal(forced.stages[0].choice,'minecraft:smelt');assert.equal(forced.sources[0].item,ore);
  const cut=p.plan({target:iron,overrides:{[gravel]:'@source'}});
  assert.deepEqual(cut.sources,[{item:gravel,amount:72}]);
  const baseOnly=new ProductionPlanner(index,['minecraft']);
  assert.ok(!baseOnly.options.has(sheet));assert.equal(baseOnly.ids.get('minecraft:iron_ingot').compactable,false);
  assert.throws(()=>p.plan({target:'addon:no'}));assert.throws(()=>p.plan({target:iron,amount:0}));
});
test('addon ingredients support tags, alternatives, fluids, nested conditions and surplus',()=>{
  const index=indexOf({
    'data/forge/tags/items/copper.json':{values:['#addon:metals','addon:copper']},
    'data/addon/tags/item/metals.json':{values:['minecraft:copper_ingot']},
    'data/c/tags/fluids/water.json':{values:['minecraft:water']},
    'data/addon/recipe/ignored.json':{type:'addon:mixing',conditions:[{type:'forge:mod_loaded',modid:'unknown'}],ingredients:[ore],result:'addon:none'},
    'data/addon/recipes/plate.json':{type:'forge:conditional',recipes:[{conditions:[{type:'forge:and',values:[{type:'forge:mod_loaded',modid:'create'}]}],
       recipe:{type:'addon:rolling',ingredients:[{tag:'forge:copper',count:2},{fluidTag:'c:water',amount:250}],results:[{id:'addon:plate',count:3}]}}]}
  });
  assert.equal(index.disabled,1);assert.equal(index.recipes.length,1);
  const p=new ProductionPlanner(index);
  const plan=p.plan({target:'addon:plate',amount:5,bases:['addon:copper','minecraft:water']});
  assert.deepEqual(plan.sources,[{item:'addon:copper',amount:4},{item:'minecraft:water',amount:500,fluid:true}]);
  assert.equal(plan.flow.nodes.find(n=>n.title==='Избыток партии').inputs[0].amount,1);
  assert.deepEqual(issues(plan.flow,ids),[]);
  assert.equal(plan.flow.nodes.find(n=>n.type==='process').inputs[1].fluid,true);
  const changed=p.plan({target:'addon:plate',ingredients:{'addon:plate|0':'minecraft:copper_ingot'}});
  assert.equal(changed.sources[0].item,'minecraft:copper_ingot');
  assert.equal(readFlows([changed.flow])[0].plan.ingredients['addon:plate|0'],'minecraft:copper_ingot');
});
test('sequenced assembly shows the order, accounts for all loops and normalizes weighted returns',()=>{
  const temp={id:'addon:wip'};
  const index=indexOf({'data/addon/recipe/pump.json':{type:'create:sequenced_assembly',ingredient:{item:sheet},transitional_item:temp,loops:5,
    sequence:[{type:'create:deploying',ingredients:[temp,{item:'create:cogwheel'}]},{type:'create:pressing',ingredients:[temp]},
      {type:'create:deploying',ingredients:[temp,{item:nugget}]}],results:[{id:'addon:pump',chance:4},{id:sheet,chance:1}]}});
  const p=new ProductionPlanner(index),r=p.plan({target:'addon:pump',amount:8});
  assert.deepEqual(r.sources,[{item:sheet,amount:10},{item:'create:cogwheel',amount:50},{item:nugget,amount:50}]);
  assert.equal(r.flow.nodes.filter(n=>n.type==='process').length,3);
  assert.equal(r.flow.nodes.find(n=>n.title==='Побочный продукт').inputs[0].amount,2);
  assert.deepEqual(issues(r.flow,ids),[]);
  assert.equal(p.plan({target:'addon:pump',expandAssembly:false}).flow.nodes.filter(n=>n.type==='process').length,1);
});
test('basic mob drops use uniform ranges and reject pools requiring a runtime predicate',()=>{
  const pool=(name,min,max)=>({rolls:1,entries:[{type:'minecraft:item',name,functions:[{function:'minecraft:set_count',count:{type:'minecraft:uniform',min,max}}]}]});
  const p=new ProductionPlanner(indexOf({...recipes,'data/minecraft/loot_table/entities/iron_golem.json':{type:'minecraft:entity',pools:[
    pool(iron,3,5),pool('minecraft:poppy',0,2),{...pool('addon:conditional',5,5),conditions:[{condition:'mod:in_dimension'}]}]}}));
  assert.equal(p.options.has('addon:conditional'),false);
  assert.equal(p.plan({target:iron}).sources[0].item,cobble);
  const r=p.plan({target:iron,amount:20,overrides:{[iron]:'minecraft:loot/entities/iron_golem'}});
  assert.equal(r.entities[0].count,5);const [d]=readFlows([r.flow]);
  assert.equal(d.nodes[0].entity.id,'minecraft:iron_golem');assert.equal(d.nodes[0].outputs[1].amount,5);
  assert.equal(quantity(d.nodes[0].outputs[0]),'≈20');assert.ok(r.stochastic);
});
test('round trips and validation handle editable, branched and cyclic graphs',()=>{
  const d=emptyFlow('Линия'),a=newNode(d,'process',0,0,{outputs:[{item:iron,amount:4}]}),b=newNode(d,'process',0,0);
  connect(d,a.id,a.outputs[0].id,b.id,b.inputs[0].id,'Лента');assert.equal(b.inputs[0].item,iron);
  assert.throws(()=>connect(d,a.id,'p1',b.id,'p1'));assert.throws(()=>connect(d,a.id,'p1',a.id,'p1'));
  connect(d,b.id,'p1',a.id,'p1');arrange(d);
  assert.ok(Math.abs(a.x-b.x)>WIDTH||Math.abs(a.y-b.y)>nodeHeight(a));
  assert.equal(readFlows([d])[0].edges.length,2);
  assert.throws(()=>readFlows([d,{...d,id:d.id.toUpperCase()}]));
  b.inputs[0].item=flint;assert.ok(issues(d,ids).some(v=>v.message.includes('Не совпадают')));
  b.inputs=[];assert.throws(()=>readFlows([d]));pruneEdges(d);assert.equal(d.edges.length,1);
  assert.throws(()=>readFlows([{...d,plan:{target:'x'}}]));
});

function preview(type){
  const blocks=newProject('Линия',{},type).blocks,defs=Object.fromEntries(Object.entries(LEGACY_IDS).map(([key,id])=>[key,{key,id}]));
  for(const key of ['create:andesite_belt_funnel','create:brass_belt_funnel','create:smart_chute','create:mechanical_saw'])defs[key]={key,id:key};
  const t=new TransportPreview(),recipes=[{type:'pressing',input:[iron],held:[],id:'create:press',result:{item:sheet,count:1}},
    {type:'cutting',input:['minecraft:andesite'],held:[],id:'minecraft:slab',result:{item:'minecraft:andesite_slab',count:2}}];
  reconcileBlocks(blocks,defs);t.sync(blocks,defs,solveKinetics(blocks,defs),recipes);
  return t;
}
test('trace real belt / press connections, leaving a separate chute unconnected',()=>{
  const t=preview('demo'),[a,b]=[...t.blocks.values()].filter(b=>b.key==='chest');
  t.add(a.id,iron,8);
  const {flow,notices}=modelFlow(t);
  assert.deepEqual(notices,[]);assert.equal(flow.nodes.length,5);assert.equal(flow.edges.length,4);
  assert.equal(flow.nodes.find(n=>n.blockId===b.id).inputs[0].item,sheet);
  assert.equal(flow.nodes.find(n=>n.recipe).inputs[0].amount,8);
  assert.deepEqual(issues(readFlows([flow])[0],new Set(t.blocks.keys())),[]);
  assert.equal(t.inspect(a.id).total,8);assert.equal(t.inspect(b.id).total,0);
  const k=kineticFlow(t);assert.equal(k.flow.nodes.length,t.network.blocks.size);
  assert.equal(k.flow.edges.length,t.network.connections);assert.equal(k.flow.kinetic,true);
  const extra={id:1000,key:'create:smart_chute',x:10,y:2,z:5};
  t.sync([...t.blocks.values(),extra],t.definitions,t.network,t.processing.recipes);
  const snapshot=modelFlow(t);assert.equal(snapshot.flow.edges.length,4);
  assert.ok(snapshot.flow.nodes.some(n=>n.blockId===extra.id&&n.warning));
});
test('a stopped belt never fabricates a direction or a moving stream',()=>{
  const t=preview('demo');for(const state of t.network.blocks.values())state.rpm=0;
  const r=modelFlow(t);assert.ok(r.notices.some(s=>s.includes('направление')));
  assert.equal(r.flow.edges.length,0);
});
test('a smart chute specifies the four input blocks for the saw without sample stock',()=>{
  const t=preview('cutting'),{flow,notices}=modelFlow(t);
  const saw=flow.nodes.find(n=>n.recipe==='minecraft:slab');
  assert.equal(notices.length,0);assert.equal(saw.inputs[0].amount,4);assert.equal(saw.outputs[0].amount,8);
  assert.equal(flow.nodes.find(n=>n.type==='sink').inputs[0].item,'minecraft:andesite_slab');
  assert.deepEqual(issues(flow,new Set(t.blocks.keys())),[]);
});

test('the starter required to copy a template is never conjured from its own result',()=>{
  const item='addon:template';
  const p=new ProductionPlanner(indexOf({'data/addon/recipe/copy.json':{type:'minecraft:crafting_shapeless',ingredients:[item,cobble],result:{id:item,count:2}}}));
  const r=p.plan({target:item,amount:4});
  assert.equal(r.sources.find(v=>v.item===item).amount,2);
  assert.ok(r.warnings.some(w=>w.includes('образец')));
  assert.deepEqual(issues(r.flow,ids),[]);
});
test('repeated outputs share a single recipe choice and combine guaranteed and random quantities',()=>{
  const p=new ProductionPlanner(indexOf({'data/addon/recipe/reclaim.json':{type:'create:crushing',ingredients:[ore],
    results:[{item:iron,count:2},{item:iron,chance:.5}]}}));
  const r=p.plan({target:iron,amount:5});
  assert.equal(r.stages[0].candidates.length,1);assert.deepEqual(r.sources,[{item:ore,amount:2}]);assert.ok(r.stochastic);
  assert.equal(quantity(r.flow.nodes[1].outputs[0]),'≈5');
});
test('the same ingredient as blank and supplement is charged once per actual use',()=>{
  const half='test:half',finished='test:whole',wip={id:'test:wip'};
  const index=indexOf({'data/addon/recipe/whole.json':{type:'create:sequenced_assembly',ingredient:half,transitional_item:wip,loops:1,
    sequence:[{type:'create:filling',ingredients:[wip,{fluid:'minecraft:water',amount:20}]},
      {type:'create:deploying',ingredients:[wip,{item:half}]}],results:[{id:finished}]},
    'data/addon/recipe/water.json':{type:'create:emptying',ingredients:[{item:'test:glass'}],results:[{amount:200,id:'minecraft:water'}]}});
  const p=new ProductionPlanner(index),r=p.plan({target:finished,amount:4,overrides:{'minecraft:water':'addon:water'}});
  assert.equal(r.sources.find(v=>v.item===half).amount,8);
  assert.ok(r.flow.nodes.some(n=>n.outputs.some(p=>p.fluid&&p.item==='minecraft:water'&&p.amount===200)));
  assert.deepEqual(issues(r.flow,ids),[]);
  const waves=routeWaves(r.flow);
  assert.equal(waves.flatMap(w=>w.nodes).length,r.flow.nodes.length);
  assert.equal(waves.flatMap(w=>w.edges).length,r.flow.edges.length);
  for(const e of r.flow.edges)assert.ok(waves.findIndex(w=>w.nodes.includes(e.from))<waves.findIndex(w=>w.nodes.includes(e.to)));
});
test('resets and returned workpieces do not supply their own ingredients',()=>{
  const item='addon:scroll',part='addon:part';
  const p=new ProductionPlanner(indexOf({
    'data/addon/recipe/reset.json':{type:'minecraft:crafting_shapeless',ingredients:[item],result:{id:item}},
    'data/addon/recipe/clean.json':{type:'create:crushing',ingredients:[sheet],results:[{item:sheet,chance:.5},{item:part}]}
  }));
  assert.equal(p.options.has(item),false);
  assert.equal(p.options.has(sheet),false);
  const plan=p.plan({target:part});
  assert.deepEqual(plan.sources,[{item:sheet,amount:1}]);
  assert.ok(plan.flow.nodes.some(n=>n.title==='Побочный продукт'&&n.inputs[0].item===sheet));
});

test('disabled add-ons disappear from planned and simulated recipes without deleting project blocks',()=>{
  const alloy='parts:alloy',ironRule={id:'create:press',type:'pressing',input:[alloy,iron],held:[],result:{item:sheet,count:1}};
  const production=indexOf({
    'data/create/recipe/press.json':{type:'create:pressing',ingredients:[[{item:alloy},{item:iron}]],results:[{item:sheet}]},
    'data/addon/recipes/bar.json':{type:'create:pressing',ingredients:[{item:iron}],results:[{item:'addon:bar'}]}
  });
  production.namespaces=['minecraft','create','addon','parts'];
  const lib={production,processingRecipes:[ironRule,{...ironRule,id:'addon:bar',input:[iron],result:{item:'addon:bar',count:1}}]};
  const base=['minecraft','create'];
  const filtered=processingForProfile(lib,base);
  assert.equal(filtered.length,1);assert.deepEqual(filtered[0].input,[iron]);
  assert.equal(filtered,processingForProfile(lib,[...base]));
  const p=new ProductionPlanner(production,base);assert.equal(p.options.has('addon:bar'),false);
  assert.deepEqual(p.ids.get('create:press').inputs[0].items,[iron]);
  assert.equal(processingForProfile(lib,['minecraft']).length,0);
  assert.equal(processingForProfile(lib,undefined).length,2);
  assert.deepEqual(ironRule.input,[alloy,iron]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {deflateRawSync} from 'node:zlib';
import {ResourceArchive} from '../resources/archive.mjs';
import {BlockLibrary} from '../resources/library.mjs';
import {matches,defaultState,selectParts,stateProperties} from '../resources/blockstates.mjs';
import {parseOBJ} from '../resources/obj.mjs';

const directory=fs.mkdtempSync(path.join(os.tmpdir(),'create-resources-test-'));
test.after(()=>{if(path.dirname(directory)!==os.tmpdir())throw Error('Unsafe test cleanup');fs.rmSync(directory,{recursive:true,force:true});});
function zip(name,entries){const local=[],central=[];let offset=0;for(const [filename,value]of Object.entries(entries)){const n=Buffer.from(filename),data=Buffer.isBuffer(value)?value:Buffer.from(typeof value==='string'?value:JSON.stringify(value)),compressed=deflateRawSync(data),header=Buffer.alloc(30);header.writeUInt32LE(0x04034b50);header.writeUInt16LE(20,4);header.writeUInt16LE(8,8);header.writeUInt32LE(compressed.length,18);header.writeUInt32LE(data.length,22);header.writeUInt16LE(n.length,26);local.push(header,n,compressed);const c=Buffer.alloc(46);c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(8,10);c.writeUInt32LE(compressed.length,20);c.writeUInt32LE(data.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(offset,42);central.push(c,n);offset+=header.length+n.length+compressed.length;}const centralBuffer=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(central.length/2,8);end.writeUInt16LE(central.length/2,10);end.writeUInt32LE(centralBuffer.length,12);end.writeUInt32LE(offset,16);const file=path.join(directory,name);fs.writeFileSync(file,Buffer.concat([...local,centralBuffer,end]));return file;}
const png=fs.readFileSync(new URL('../assets/app-icon.png',import.meta.url));
const cube={textures:{all:'base:block/steel'},elements:[{from:[0,0,0],to:[16,16,16],faces:Object.fromEntries(['north','south','east','west','up','down'].map(f=>[f,{texture:'#all'}]))}]};
const base=zip('base.jar',{'assets/base/models/block/cube.json':cube,'assets/base/textures/block/steel.png':png,'assets/base/textures/block/copper.png':png,'assets/base/lang/en_us.json':{'block.base.box':'Box'},'assets/base/lang/ru_ru.json':{'block.base.box':'Ящик'},'assets/base/blockstates/box.json':{variants:{'':{model:'base:block/cube'}}},'fabric.mod.json':{id:'base',name:'Base',version:'1.0'}});
const addon=zip('addon.jar',{'assets/addon/models/block/box.json':{parent:'base:block/cube',textures:{all:'base:block/copper'}},'assets/addon/blockstates/box.json':{variants:{'facing=north':{model:'addon:block/box'},'facing=east':{model:'addon:block/box',y:90,uvlock:true}}},'assets/addon/blockstates/multipart.json':{multipart:[{apply:{model:'base:block/cube'}},{when:{OR:[{north:'true'},{south:'true'}]},apply:{model:'addon:block/box'}}]},'assets/addon/models/block/custom.json':{loader:'addon:java_renderer'},'assets/addon/blockstates/custom.json':{variants:{'':{model:'addon:block/custom'}}},'assets/addon/models/block/cycle_a.json':{parent:'addon:block/cycle_b'},'assets/addon/models/block/cycle_b.json':{parent:'addon:block/cycle_a'},'assets/addon/blockstates/cycle.json':{variants:{'':{model:'addon:block/cycle_a'}}},'fabric.mod.json':{id:'addon',name:'Addon',version:'2.0'}});
const library=new BlockLibrary({id:'fixture',version:'1.20.1',files:[base,addon]});
test('processing recipes resolve loader item tags, alternatives, conditions and guaranteed outputs',()=>{const file=zip('processing.jar',{'data/forge/tags/items/ingots/iron.json':{values:['minecraft:iron_ingot']},'data/create/recipes/pressing/iron.json':{type:'create:pressing',ingredients:[{tag:'forge:ingots/iron'}],results:[{item:'create:iron_sheet'}]},'data/create/recipes/deploying/shaft.json':{type:'create:deploying',ingredients:[{item:'create:shaft'},[{item:'minecraft:oak_planks'},{item:'minecraft:birch_planks'}]],results:[{item:'create:cogwheel'}]},'data/create/recipes/pressing/missing_mod.json':{type:'create:pressing',conditions:[{type:'forge:mod_loaded',modid:'not_installed'}],ingredients:[{item:'minecraft:stone'}],results:[{item:'test:result'}]}}),lib=new BlockLibrary({id:'processing',version:'1.20.1',files:[base,file]}),recipes=lib.summary().processingRecipes;assert.equal(recipes.length,2);assert.deepEqual(recipes.find(r=>r.type==='pressing').input,['minecraft:iron_ingot']);assert.deepEqual(recipes.find(r=>r.type==='deploying').held,['minecraft:oak_planks','minecraft:birch_planks']);});
test('filter catalog includes translated non-block items and resolves inherited item textures',()=>{const file=zip('items.jar',{'assets/addon/lang/ru_ru.json':{'item.addon.ingot':'Слиток'},'assets/addon/models/item/ingot.json':{parent:'addon:item/base',textures:{layer0:'base:block/copper'}},'assets/addon/models/item/base.json':{parent:'builtin/generated'},'assets/addon/models/item/unused_internal.json':{parent:'builtin/generated'}}),lib=new BlockLibrary({id:'items',version:'1.20.1',files:[base,file]});assert.ok(lib.summary().items.some(i=>i.id==='addon:ingot'&&i.name==='Слиток'));assert.ok(!lib.summary().items.some(i=>i.id==='addon:unused_internal'));assert.match(lib.resolveItem('addon:ingot').texture.uri,/base%3Ablock%2Fcopper/);assert.equal(lib.resolveItem('addon:missing').texture,null);});
test('multipart true-only conditions also expose disconnected false states',()=>{const definition={multipart:[{apply:{model:'base:block/cube'}},{when:{north:'true'},apply:{model:'base:block/cube'}}]};assert.deepEqual(stateProperties(definition).north,['false','true']);assert.equal(defaultState(definition).north,'false');assert.equal(selectParts(definition,{north:'false'}).parts.length,1);assert.equal(selectParts(definition,{north:'true'}).parts.length,2);});
test('Create Encased adds its material shaft inside the casing on every axis',()=>{
  const file=zip('create-encased.jar',{'assets/createcasing/blockstates/andesite_encased_glass_shaft.json':{variants:{'axis=x':{model:'createcasing:block/case',x:90,y:90},'axis=y':{model:'createcasing:block/case'},'axis=z':{model:'createcasing:block/case',x:90,y:180}}},'assets/createcasing/models/block/case.json':{parent:'base:block/cube'},'assets/createcasing/models/block/shaft/glass.json':{parent:'base:block/cube',elements:[{...cube.elements[0],from:[6,0,6],to:[10,16,10]}]}}),lib=new BlockLibrary({id:'encased',version:'1.20.1',files:[base,file]});
  for(const axis of ['x','y','z']){const result=lib.resolveBlock('createcasing:andesite_encased_glass_shaft',{axis});assert.equal(result.status,'ready');assert.equal(result.parts.length,2);const shaft=result.parts.find(p=>p.model==='createcasing:block/shaft/glass');assert.ok(shaft);assert.equal(shaft.x,axis==='y'?0:90);assert.equal(shaft.y,axis==='x'?90:axis==='z'?180:0);}
});
test('block tags are resolved across JARs and full faces are identified for connections',()=>{const file=zip('tags.jar',{'data/minecraft/tags/blocks/wooden_fences.json':{values:['#addon:fences']},'data/addon/tags/blocks/fences.json':{values:['addon:box']}}),lib=new BlockLibrary({id:'tags',version:'1.20.1',files:[base,addon,file]});assert.equal(lib.byId.get('addon:box').behavior.woodenFence,true);assert.equal(lib.byId.get('base:box').behavior.solidFaces.length,6);});
test('JAR resource directory is indexed without unpacking Java classes or unsafe paths',()=>{
  const file=zip('untrusted.jar',{'../outside.json':'bad','assets/demo/models/ok.json':{},'Main.class':'not executable'});const archive=new ResourceArchive(file);assert.equal(archive.entries.has('../outside.json'),false);assert.equal(archive.read('absent'),null);assert.deepEqual(archive.json('assets/demo/models/ok.json'),{});assert.throws(()=>archive.read('Main.class',2),/размер/);
});
test('addon models inherit geometry across namespaces and override parent textures',()=>{
  const recipe=library.resolveBlock('addon:box');assert.equal(recipe.status,'ready');assert.equal(recipe.models['addon:block/box'].elements.length,1);assert.equal(recipe.models['addon:block/box'].elements[0].faces.north.texture,'base:block/copper');assert.equal(library.catalog.find(b=>b.id==='base:box').name,'Ящик');assert.equal(recipe.textures['base:block/copper'].width,256);
});
test('blockstate changes select rotated variants and preserve UV locking',()=>{
  const recipe=library.resolveBlock('addon:box',{facing:'east'});assert.equal(recipe.parts[0].y,90);assert.equal(recipe.parts[0].uvlock,true);assert.equal(recipe.state.facing,'east');
});
test('multipart handles OR, AND, alternatives and weighted models deterministically',()=>{
  assert.equal(matches({AND:[{facing:'north|east'},{powered:'true'}]},{facing:'east',powered:'true'}),true);
  assert.equal(library.resolveBlock('addon:multipart',{north:'true',south:'false'}).parts.length,2);
  assert.equal(library.resolveBlock('addon:multipart',{north:'false',south:'false'}).parts.length,1);
  assert.equal(selectParts({variants:{'':[{model:'base:block/cube',weight:2},{model:'addon:block/box'}]}}).parts[0].model,'base:block/cube');
});
test('unknown runtime loaders and inheritance cycles are reported instead of invisible ready models',()=>{
  assert.equal(library.resolveBlock('addon:custom').status,'unsupported');assert.match(library.resolveBlock('addon:custom').warnings.join(' '),/java_renderer/);assert.equal(library.resolveBlock('addon:cycle').status,'unsupported');assert.match(library.resolveBlock('addon:cycle').warnings.join(' '),/Цикл/);
});
test('resource priority follows selected JAR order',()=>{
  const override=zip('override.jar',{'assets/base/blockstates/box.json':{variants:{'':{model:'addon:block/box'}}}});const merged=new BlockLibrary({id:'overlay',version:'1.20.1',files:[base,addon,override]});assert.equal(merged.resolveBlock('base:box').parts[0].model,'addon:block/box');
});
test('default state falls back to a real variant rather than an impossible property combination',()=>{
  const definition={variants:{'facing=north,powered=true':{model:'base:block/cube'},'facing=east,powered=false':{model:'addon:block/box'}}};const selected=selectParts(definition,defaultState(definition));assert.equal(selected.parts.length,1);
});
test('OBJ triangles and quads, negative indices and UV coordinates are extracted',()=>{
  const mesh=parseOBJ('v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\nusemtl metal\nf -4/1 -3/2 -2/3 -1/4',{metal:'base:block/steel'},null,true)[0];assert.equal(mesh.positions.length,18);assert.equal(mesh.uvs.length,12);assert.equal(mesh.uvs[1],1);assert.ok(mesh.positions.every(Number.isFinite));
});
test('composite loaders inherit shared texture variables into their children',()=>{
  const composite=zip('composite.jar',{'assets/addon/models/block/composite.json':{loader:'forge:composite',textures:{all:'base:block/copper'},children:{a:{parent:'base:block/cube'},b:{parent:'base:block/cube'}},visibility:{b:false}},'assets/addon/blockstates/composite.json':{variants:{'':{model:'addon:block/composite'}}}});const merged=new BlockLibrary({id:'composite',version:'1.20.1',files:[base,addon,composite]});const result=merged.resolveBlock('addon:composite');assert.equal(result.status,'ready');assert.equal(result.models['addon:block/composite'].elements.length,1);assert.equal(result.models['addon:block/composite'].elements[0].faces.up.texture,'base:block/copper');
});

test('recipe-only add-on appears in the profile, with cross-archive tags and mod conditions',()=>{
  const file=zip('recipes-only.jar',{
    'fabric.mod.json':{id:'factory',name:'Factory',version:'1.0'},
    'data/factory/tags/item/input.json':{values:['base:box']},
    'data/factory/recipe/accept.json':{type:'create:pressing',ingredients:[{tag:'factory:input'}],results:[{id:'factory:plate'}],
      'neoforge:conditions':[{type:'neoforge:mod_loaded',modid:'base'}]},
    'data/factory/recipe/skip.json':{type:'minecraft:smelting',ingredient:'base:box',result:{id:'factory:other'},
      conditions:[{type:'forge:mod_loaded',modid:'unknown'}]},
    'data/factory/loot_table/entities/bot.json':{type:'minecraft:entity',pools:[{rolls:1,entries:[{type:'minecraft:item',name:'factory:bolt'}]}]},
    'data/factory/recipe/bad.json':'{',
    'Factory.class':'ignored'
  });
  const result=new BlockLibrary({id:'supply',version:'1.21.1',files:[base,file]}).summary();
  const mod=result.mods.find(m=>m.id==='factory');
  assert.equal(mod.count,0);assert.equal(mod.recipes,2);
  assert.equal(result.production.skipped,1);assert.equal(result.production.disabled,1);
  assert.deepEqual(result.production.recipes.find(r=>r.id==='factory:accept').inputs[0].items,['base:box']);
  assert.ok(result.production.recipes.some(r=>r.entity==='factory:bot'));
});

test('loader tags can use an existing vanilla item, but never override an explicitly empty tag',()=>{
  for(const [ns,version]of [['forge','1.20.1'],['c','1.21.1']]){
    const files={
      'assets/minecraft/models/item/iron_ingot.json':{},
      'data/create/recipe/iron.json':{type:'create:pressing',ingredients:[{tag:ns+':ingots/iron'}],results:[{item:'create:iron_sheet'}]},
      'data/create/recipe/gold.json':{type:'create:pressing',ingredients:[{tag:ns+':ingots/gold'}],results:[{item:'create:golden_sheet'}]}
    };
    const load=(label,extra)=>new BlockLibrary({id:ns+label,version,files:[base,zip(ns+label+'.jar',{...files,...extra})]}).summary();
    const basic=load('missing',{});
    assert.deepEqual(basic.production.inferredTags,[ns+':ingots/iron']);
    assert.deepEqual(basic.processingRecipes.map(r=>r.input),[['minecraft:iron_ingot']]);
    assert.deepEqual(basic.production.recipes.find(r=>r.id==='create:iron').inputs[0].items,['minecraft:iron_ingot']);
    const empty=load('empty',{['data/'+ns+'/tags/items/ingots/iron.json']:{replace:true,values:[]}});
    assert.deepEqual(empty.production.inferredTags,[]);
    assert.equal(empty.processingRecipes.length,0);
  }
});

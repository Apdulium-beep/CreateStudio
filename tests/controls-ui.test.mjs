import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as starter from '../src/project/starter.js';
import * as controls from '../src/simulation/block-controls.js';
import * as boardAPI from '../src/simulation/value-board.js';

// Run the actual editor callbacks, with only DOM/rendering replaced by small stand-ins.
function fixture(filter,library){
  const boards=[],saved=[],callbacks=new Map();let snapshots=0;
  class Element{constructor(){this.style={setProperty(){}};this.nodes=new Map();this.offsetWidth=490;this.offsetHeight=300;}querySelector(id){if(!this.nodes.has(id))this.nodes.set(id,new Element());return this.nodes.get(id);}setAttribute(){}append(){}remove(){}focus(){}replaceChildren(){}}
  class Board{constructor(host,options){boards.push(options);this.tracks=[{track:new Element()},{track:new Element()}];}set(){}}
  const block={id:1,key:'funnel',settings:filter?{filter}:{}},definition={key:'funnel',id:'create:brass_belt_funnel'};
  const context={window:{StudioStarter:starter,StudioLibraryUI:{summary:()=>library},StudioBlockControls:controls,StudioValueBoard:{...boardAPI,ValueBoard:Board}},document:{body:new Element(),createElement:()=>new Element(),addEventListener:(type,callback)=>callbacks.set(type,callback)},innerWidth:1552,innerHeight:1000,AbortController,performance:{now:()=>1000},blocks:[block],byKey:{funnel:definition},catalog:[definition],profile:{minecraft:'1.20.1'},history:[],snapshot(){snapshots++;context.history.push('snapshot');},refresh(){saved.push(JSON.parse(JSON.stringify(block)));},invalidate(){},setTool(){},selectBlock(){},setSimulationRunning(){},requestAnimationFrame:()=>{},$(){throw Error('Unexpected modal access');},scene:{getBoundingClientRect:()=>({left:0,top:0})},renderer3d:{},showControlHint(){}};
  vm.runInNewContext(fs.readFileSync(new URL('../src/ui/controls-ui.js',import.meta.url),'utf8'),context);
  return{items:context.window.StudioItems,api:context.window.StudioControlUI,block,definition,boards,saved,snapshots:()=>snapshots};
}
test('dragging a funnel count persists with an empty item slot and restores on reopening',()=>{const f=fixture();f.api.open({id:1,kind:'filter'},{x:500,y:400});const board=f.boards.at(-1);board.onChange({row:1,value:16});board.onCommit();assert.deepEqual(JSON.parse(JSON.stringify(f.block.settings.filter)),{item:null,count:16,mode:'exactly'});assert.equal(f.snapshots(),1);assert.deepEqual(f.saved.at(-1).settings.filter,{item:null,count:16,mode:'exactly'});f.api.open({id:1,kind:'filter'},{x:500,y:400});assert.deepEqual(JSON.parse(JSON.stringify(f.boards.at(-1).setting)),{row:1,value:16});});
test('editing the count of an assigned filter keeps the item and persists the new mode',()=>{const f=fixture({item:'minecraft:iron_ingot',count:16,mode:'exactly'});f.api.open({id:1,kind:'filter'},{x:500,y:400});f.boards.at(-1).onChange({row:0,value:8});f.boards.at(-1).onCommit();assert.deepEqual(JSON.parse(JSON.stringify(f.block.settings.filter)),{item:'minecraft:iron_ingot',count:8,mode:'up_to'});f.api.open({id:1,kind:'filter'},{x:500,y:400});assert.deepEqual(JSON.parse(JSON.stringify(f.boards.at(-1).setting)),{row:0,value:8});});
test('scrolling an empty item slot saves its wildcard count instead of ignoring the change',()=>{const f=fixture();assert.equal(f.api.scroll({id:1,kind:'filter'},{deltaY:-120,shiftKey:false}),true);assert.deepEqual(JSON.parse(JSON.stringify(f.block.settings.filter)),{item:null,count:1,mode:'up_to'});assert.equal(f.saved.length,1);const nbt=controls.settingsNBT(f.block,f.definition,'1.20.1');assert.equal(nbt.FilterAmount.value,1);assert.equal(nbt.UpTo.value,1);assert.deepEqual(nbt.Filter.value,{});});

test('item names use Russian workshop labels when the client has only English, retaining local translations and search',()=>{
  const ingot='minecraft:iron_ingot',slab='minecraft:andesite_slab';
  const {items}=fixture(null,{items:[{id:ingot,name:'Iron Ingot'},{id:slab,name:'Плита из андезита'}]});
  assert.equal(items.itemName(ingot),'Железный слиток');
  assert.match(items.items()[0].query,/iron ingot/);
  assert.equal(items.itemName(slab),'Плита из андезита');
});

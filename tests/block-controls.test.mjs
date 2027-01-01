import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {controlSlots,readFilter,setFilter,filterSpec,normalizeFilter,filterAccepts,settingsNBT,orientPlacement} from '../src/simulation/block-controls.js';
import {ControlWidgets} from '../src/scene/control-widgets.js';
const motor={key:'motor',id:'create:creative_motor',defaultState:{facing:'north'},properties:{facing:['north','east','south','west','up','down']}};
test('motor controls sit on the side squares and top, excluding shaft faces and bottom',()=>{const slots=controlSlots({id:1,key:'motor'},motor);assert.deepEqual(slots.map(s=>s.side).sort(),['east','up','west']);assert.equal(slots.find(s=>s.side==='east').center[0],.28125);assert.equal(slots[0].center[2],.0625);assert.equal(controlSlots({id:2,key:'motor',properties:{facing:'up'}},motor).length,4);});
test('control picking hits the square, rejects its surroundings and respects occluding blocks',()=>{const widgets=new ControlWidgets(new THREE.Scene());widgets.sync([{id:1,key:'motor',x:4,y:2,z:-1}],{motor},new Set(),1);const ray=new THREE.Ray(new THREE.Vector3(8,2.5,-.9375),new THREE.Vector3(-1,0,0));assert.equal(widgets.pick(ray)?.side,'east');assert.equal(widgets.pick(new THREE.Ray(new THREE.Vector3(8,2.9,-.9375),new THREE.Vector3(-1,0,0))),null);assert.equal(widgets.pick(ray,{id:99,distance:1}),null);assert.equal(widgets.pick(ray,{id:1,distance:3.68})?.side,'east');assert.equal(widgets.pick(ray,{id:1,distance:2}),null);});
test('smart chutes and smart observers expose their filter slots in the relevant orientations',()=>{const chute=controlSlots({id:1,key:'create:smart_chute'},{});assert.equal(chute.length,4);assert.equal(chute[0].center[1],11/16);const observer=controlSlots({id:2,key:'create:content_observer',properties:{facing:'north',target:'wall'}},{});assert.deepEqual(observer.map(s=>s.side).sort(),['south','up']);assert.equal(controlSlots({id:3,key:'minecraft:stone'}).length,0);});
test('normal and belt funnel filters use the slanted panel while extended funnels expose the top',()=>{const normal=controlSlots({id:1,key:'create:brass_funnel',properties:{facing:'west'}},{});assert.equal(normal.length,1);assert.equal(normal[0].side,'west');assert.ok(normal[0].normal[1]>0);const belt=controlSlots({id:2,key:'create:brass_belt_funnel',properties:{facing:'east',shape:'extended'}},{});assert.equal(belt[0].side,'up');assert.equal(belt[0].center[1],15.5/16);});
test('simple filters validate item IDs and counts, preserving any versus exact semantics',()=>{const filter=normalizeFilter({item:'minecraft:iron_ingot',count:4,mode:'exactly'});assert.equal(filterAccepts(filter,'minecraft:iron_ingot'),true);assert.equal(filterAccepts(filter,'minecraft:gold_ingot'),false);assert.equal(filterAccepts(null,'minecraft:gold_ingot'),true);assert.equal(normalizeFilter({item:null,count:24,mode:'any'}).count,0);assert.throws(()=>normalizeFilter({item:'../bad',mode:'any'}),/ID/);assert.throws(()=>normalizeFilter({item:null,count:0,mode:'exactly'}),/Количество/);});
test('Create settings write the actual behaviour keys with version-specific item stack counts',()=>{const block={key:'motor',kinetics:{rpm:-128}};assert.equal(settingsNBT(block,motor,'1.20.1').ScrollValue.value,128);assert.equal(settingsNBT(block,motor,'1.20.1').id.value,'create:motor');const filter={key:'create:smart_chute',settings:{filter:{item:'minecraft:iron_ingot',count:4,mode:'exactly'}}},old=settingsNBT(filter,{},'1.20.1'),modern=settingsNBT(filter,{},'1.21.1');assert.equal(old.Filter.value.Count.type,1);assert.equal(modern.Filter.value.count.type,3);assert.equal(old.FilterAmount.value,4);assert.equal(old.UpTo.value,0);assert.equal(settingsNBT({key:'minecraft:stone',kinetics:{rpm:32}},{},'1.20.1'),null);});
test('motor output faces the clicked shaft; funnels point out from their supporting face, unless overridden',()=>{const normal={x:1,y:0,z:0};assert.equal(orientPlacement(motor,normal,{}).facing,'west');const funnel={id:'create:brass_funnel',properties:motor.properties};assert.equal(orientPlacement(funnel,normal,{}).facing,'east');assert.equal(orientPlacement(funnel,normal,{facing:'north'},['facing']).facing,'north');});

test('brass tunnel stores independent filters per side and the list in both NBT dialects',()=>{
  const block={id:1,key:'create:brass_tunnel'},iron='minecraft:iron_ingot',gold='minecraft:gold_ingot';
  setFilter(block,{items:[iron,gold,iron],policy:'deny'},'north');
  setFilter(block,{item:iron},'east');
  assert.equal(filterSpec(block.key).sided,true);
  assert.throws(()=>setFilter(block,{item:iron},'up'));
  assert.equal(filterAccepts(readFilter(block,'north'),iron),false);
  assert.equal(filterAccepts(readFilter(block,'east'),iron),true);
  assert.equal(filterAccepts(readFilter(block,'east'),gold),false);
  assert.equal(filterAccepts(readFilter(block,'west'),gold),true);
  for(const version of ['1.20.1','1.21.1']){
    const saved=settingsNBT(block,null,version);
    assert.equal(saved.id.value,block.key);
    assert.deepEqual(saved.Filters.value.map(s=>s.Side),[{type:3,value:2},{type:3,value:5}]);
    const [n,e]=saved.Filters.value;
    assert.equal(e.Filter.value.id.value,iron);
    const list=n.Filter.value;
    assert.equal(list.id.value,'create:filter');
    if(version==='1.20.1'){
      assert.equal(list.tag.value.Blacklist.value,1);
      assert.deepEqual(list.tag.value.Items.value.Items.value.map(x=>x.id.value),[iron,gold]);
    }else{
      const data=list.components.value;
      assert.equal(data['create:filter_items_blacklist'].value,1);
      assert.deepEqual(data['create:filter_items'].value.map(x=>x.item.value.id.value),[iron,gold]);
    }
  }
});
test('reject overlong filter lists, distinguish input and output and preserve exact batch',()=>{
  const chute={key:'create:smart_chute'};
  assert.throws(()=>setFilter(chute,{items:Array.from({length:19},(_,i)=>'mod:item'+i)}));
  setFilter(chute,{items:['minecraft:stone','minecraft:andesite'],mode:'exactly',count:16});
  const settings=settingsNBT(chute,undefined,'1.21.1');
  assert.equal(settings.FilterAmount.value,16);assert.equal(settings.UpTo.value,0);
  assert.match(filterSpec('create:mechanical_saw').label,/Результат/);
  assert.equal(filterSpec('create:smart_chute').count,true);
  assert.equal(filterSpec('create:blue_table_cloth').entity,'create:table_cloth');
  assert.equal(filterSpec('unrelated:smart_chute'),null);
});

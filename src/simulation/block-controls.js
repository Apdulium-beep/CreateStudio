import {blockState} from './behavior.js';
const directions={north:[0,0,-1],south:[0,0,1],east:[1,0,0],west:[-1,0,0],up:[0,1,0],down:[0,-1,0]},opposite={north:'south',south:'north',east:'west',west:'east',up:'down',down:'up'};
export const validItemId=id=>typeof id==='string'&&/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)&&!id.includes('..')&&id.length<=200;
const horizontal=['north','east','south','west'];
const detectorIds=['create:content_observer','create:stockpile_switch'];
const specs={
  brass_funnel:['Предмет шлюза','funnel',true],
  brass_belt_funnel:['Предмет шлюза','funnel',true],
  smart_chute:['Предмет жёлоба','smart_chute',true],
  content_observer:['Отслеживаемый предмет'],
  stockpile_switch:['Учитываемый предмет'],
  mechanical_saw:['Результат распила','saw'],
  deployer:['Предмет в руке активатора'],
  basin:['Результат рецепта'],
  brass_tunnel:['Фильтр стороны тоннеля'],
  smart_fluid_pipe:['Жидкость из ёмкости'],
  item_hatch:['Предмет загрузочного люка'],
  creative_crate:['Выдаваемый предмет'],
  mechanical_roller:['Материал для укладки'],
  track_observer:['Груз поезда'],
  contraption_controls:['Управляемый блок'],
  table_cloth:['Оплата за товар']
};
export function filterSpec(id){
  if(typeof id!=='string'||!id.startsWith('create:'))return null;
  let key=id.slice(7);if(key.endsWith('_table_cloth'))key='table_cloth';
  if(!Object.hasOwn(specs,key))return null;
  const [label,entity=key,count=false]=specs[key];
  return {label,entity:'create:'+entity,count,sided:key==='brass_tunnel',
    single:['creative_crate','mechanical_roller','contraption_controls','table_cloth'].includes(key)};
}
export function controlKind(id){return id==='create:creative_motor'?'speed':filterSpec(id)?'filter':null;}
export function readFilter(block,side){
  return normalizeFilter(side&&block.settings?.filters?.[side]||block.settings?.filter);
}
export function setFilter(block,filter,side){
  const value=normalizeFilter(filter);
  if(side){
    if(!horizontal.includes(side))throw Error('Выбери сторону тоннеля');
    block.settings={...block.settings,filters:{...block.settings?.filters,[side]:value}};
  }else block.settings={...block.settings,filter:value};
}
export function describeFilter(value){
  const filter=normalizeFilter(value);
  let title=filter.items?(filter.policy==='deny'?'Исключить ':'Разрешить ')+filter.items.length+' поз.':filter.item||'любой предмет';
  if(filter.mode!=='any')title+=' · '+(filter.mode==='exactly'?'ровно ':'до ')+filter.count;
  return title;
}
export function tunnelSides(state){
  const alongX=state.axis==='x',sides=alongX?['west','east']:['north','south'];
  if(state.shape==='cross'||state.shape==='t_left')sides.push(alongX?'north':'east');
  if(state.shape==='cross'||state.shape==='t_right')sides.push(alongX?'south':'west');
  return sides;
}
export function controlSlots(block,definition={}){
  const id=definition.id||(block.key==='motor'?'create:creative_motor':block.key),kind=controlKind(id);if(!kind)return [];const state=blockState(block,definition),facing=state.facing||state.horizontal_facing||'north',front=directions[facing]||directions.north,axis=front.findIndex(v=>v!==0),slots=[];
  const add=(side,center,normal=directions[side],size=.3)=>slots.push({id:block.id,kind,side,key:`${block.id}:${kind}:${side}`,center,normal,size});
  const sideCenter=(side,y=.5,distance=.46875)=>directions[side].map((v,i)=>(i===1?y:0)+v*distance);
  if(kind==='speed'){for(const[side,normal]of Object.entries(directions))if(normal[axis]===0&&!(axis!==1&&side==='down'))add(side,normal.map((n,i)=>(i===1?.5:0)+n*.28125-front[i]/16),normal,.32);}
  else if(id==='create:smart_chute'){for(const side of ['north','south','east','west'])add(side,sideCenter(side,11/16),directions[side],.28);}
  else if(id==='create:basin'){for(const side of ['north','south','east','west'])add(side,sideCenter(side,12.5/16),directions[side],.26);}
  else if(id==='create:mechanical_saw'){
    if(facing!=='up')return [];
    const first=(state.axis_along_first??state.axis_along_first_coordinate)==='true';
    const offset=(state.flipped==='true'?-3:3)/16;
    add('up',[first?offset:0,12.5/16,first?0:offset],directions.up,.29);
  }
  else if(id==='create:deployer'){
    const first=(state.axis_along_first??state.axis_along_first_coordinate)==='true';
    const drive=axis===0?(first?1:2):axis===1?(first?0:2):(first?0:1);
    for(const [side,normal]of Object.entries(directions)){
      if(normal[axis]||normal[drive])continue;
      add(side,sideCenter(side).map((v,i)=>v-front[i]/8),normal,.29);
    }
  }
  else if(id==='create:brass_tunnel'){
    for(const side of tunnelSides(state))add(side,sideCenter(side,13/16),directions[side],.28);
  }
  else if(id==='create:creative_crate')add('up',[0,13.5/16,0],directions.up,.42);
  else if(id==='create:track_observer')add('up',[0,15.5/16,0],directions.up,.36);
  else if(id==='create:item_hatch')add(facing,sideCenter(facing,5.15/16,1.5/16),front,.32);
  else if(id==='create:contraption_controls')add(facing,sideCenter(facing,14/16,-2.5/16),front,.25);
  else if(id==='create:mechanical_roller'){
    add('up',[(front[2]-front[0])*3/16,15.5/16,(-front[0]-front[2])*3/16],directions.up,.32);
  }
  else if(id==='create:smart_fluid_pipe'){
    const side=state.face==='wall'?facing:state.face==='ceiling'?'down':'up';
    add(side,sideCenter(facing,side==='up'?15.45/16:side==='down'?.55/16:11.4/16,(side===facing?3.4:-3.4)/16),directions[side],.27);
  }
  else if(id.endsWith('_table_cloth'))add('up',[0,.065,0],directions.up,.36);
  else if(detectorIds.includes(id)){
    const target=state.target==='floor'?'down':state.target==='ceiling'?'up':facing;
    const bottom=id==='create:stockpile_switch';
    for(const side of Object.keys(directions)){
      const active=side===opposite[target]||(target!=='up'&&target!=='down'?side==='up'||bottom&&side==='down':
        side===(target==='up'?opposite[facing]:facing)||bottom&&side===facing);
      if(active)add(side,sideCenter(side),directions[side],.28);
    }
  }else if(id==='create:brass_belt_funnel'&&state.shape==='extended'){add('up',[front[0]*.3125,15.5/16,front[2]*.3125],directions.up,.3);}
  else if(axis===1){for(const side of ['north','south','east','west'])add(side,sideCenter(side,facing==='down'?14/16:2/16),directions[side],.28);}
  else{const belt=id==='create:brass_belt_funnel',retracted=belt&&state.shape==='retracted',y=(retracted?13:belt?12:12.2)/16,z=(retracted?-.5:belt?.675:.55)/16;add(facing,[front[0]*z,y,front[2]*z],[front[0]*Math.cos(Math.PI/8),Math.sin(Math.PI/8),front[2]*Math.cos(Math.PI/8)],.3);}
  return slots;
}
export function normalizeFilter(value){
  if(value==null)return{item:null,count:0,mode:'any'};
  const item=value.item||null;if(item&&!validItemId(item))throw Error('Некорректный ID предмета');
  const mode=['any','up_to','exactly'].includes(value.mode)?value.mode:'any',count=mode==='any'?0:Number(value.count);
  if(!Number.isInteger(count)||count<0||count>64||mode!=='any'&&count===0)throw Error('Количество должно быть от 1 до 64');
  if(value.items!=null){
    if(!Array.isArray(value.items)||value.items.length>18||!value.items.every(validItemId))throw Error('В списке фильтра может быть до 18 корректных ID');
    const items=[...new Set(value.items)];
    if(items.length)return {item:null,items,policy:value.policy==='deny'?'deny':'allow',mode,count};
  }
  return{item,count,mode};
}
export function orientPlacement(definition,normal,properties={},manual=[]){const id=definition?.id,state={...properties},direction=Object.keys(directions).find(d=>directions[d].every((v,i)=>v===normal[['x','y','z'][i]]));if(!direction||manual.includes('facing'))return state;let facing;if(id==='create:creative_motor')facing=opposite[direction];else if(/^create:(andesite|brass)_(belt_)?funnel$/.test(id))facing=direction;if(facing&&definition.properties?.facing?.includes(facing))state.facing=facing;return state;}
export function filterAccepts(filter,itemId){
  if(filter?.items?.length)return filter.policy==='deny'?!filter.items.includes(itemId):filter.items.includes(itemId);
  return !filter?.item||filter.item===itemId;
}
const tag=(type,value)=>({type,value});
function filterTags(value,modern){
  const filter=normalizeFilter(value);
  const stack=id=>id?{id:tag(8,id),...(modern?{count:tag(3,1)}:{Count:tag(1,1)})}:{};
  const item=stack(filter.items?'create:filter':filter.item);
  if(filter.items){
    const deny=tag(1,filter.policy==='deny'?1:0);
    if(modern){
      const rows=filter.items.map((id,i)=>({slot:tag(3,i),item:tag(10,stack(id))}));
      item.components=tag(10,{'create:filter_items':tag(9,rows),'create:filter_items_blacklist':deny,'create:filter_items_respect_nbt':tag(1,0)});
    }else{
      const rows=filter.items.map((id,i)=>({Slot:tag(3,i),...stack(id)}));
      item.tag=tag(10,{Items:tag(10,{Size:tag(3,18),Items:tag(9,rows)}),Blacklist:deny,RespectNBT:tag(1,0)});
    }
  }
  return {Filter:tag(10,item),FilterAmount:tag(3,filter.count),UpTo:tag(1,filter.mode==='exactly'?0:1)};
}
// The studio stores signed angular speed on the world axis. Create stores
// the motor's scroll value along its facing. The conversion is its own inverse.
export function motorRpm(value,facing){
  const n=Math.max(-256,Math.min(256,Math.round(value)));
  return n&&['north','west','down'].includes(facing)?-n:n||0;
}
export function settingsNBT(block,definition,version,state){
  const id=definition?.id||(block.key==='motor'?'create:creative_motor':block.key);
  if(id==='create:creative_motor'){
    const rpm=Number.isFinite(block.kinetics?.rpm)?block.kinetics.rpm:32;
    return {id:tag(8,'create:motor'),ScrollValue:tag(3,motorRpm(rpm,(state??blockState(block,definition??{})).facing))};
  }
  const spec=filterSpec(id),settings=block.settings,modern=version==='1.21.1';
  if(!spec||!settings)return null;
  if(spec.sided&&settings.filters){
    const filters=horizontal.filter(side=>Object.hasOwn(settings.filters,side)).map(side=>({
      Side:tag(3,['down','up','north','south','west','east'].indexOf(side)),...filterTags(settings.filters[side],modern)
    }));
    return filters.length?{id:tag(8,spec.entity),Filters:tag(9,filters)}:null;
  }
  if(!Object.hasOwn(settings,'filter'))return null;
  return {id:tag(8,spec.entity),...filterTags(settings.filter,modern)};
}
globalThis.StudioBlockControls={motorRpm,controlKind,controlSlots,filterSpec,readFilter,setFilter,describeFilter,tunnelSides,normalizeFilter,filterAccepts,settingsNBT,validItemId,orientPlacement};

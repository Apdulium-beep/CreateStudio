import {blockState} from './behavior.js';
const directions={north:[0,0,-1],south:[0,0,1],east:[1,0,0],west:[-1,0,0],up:[0,1,0],down:[0,-1,0]},opposite={north:'south',south:'north',east:'west',west:'east',up:'down',down:'up'};
export const validItemId=id=>typeof id==='string'&&/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)&&!id.includes('..')&&id.length<=200;
export function controlKind(id){if(id==='create:creative_motor')return 'speed';if(['create:brass_funnel','create:brass_belt_funnel','create:smart_chute','create:content_observer','create:basin'].includes(id))return 'filter';return null;}
export function controlSlots(block,definition={}){
  const id=definition.id||(block.key==='motor'?'create:creative_motor':block.key),kind=controlKind(id);if(!kind)return [];const state=blockState(block,definition),facing=state.facing||state.horizontal_facing||'north',front=directions[facing]||directions.north,axis=front.findIndex(v=>v!==0),slots=[];
  const add=(side,center,normal=directions[side],size=.3)=>slots.push({id:block.id,kind,side,key:`${block.id}:${kind}:${side}`,center,normal,size});
  const sideCenter=(side,y=.5,distance=.46875)=>directions[side].map((v,i)=>(i===1?y:0)+v*distance);
  if(kind==='speed'){for(const[side,normal]of Object.entries(directions))if(normal[axis]===0&&!(axis!==1&&side==='down'))add(side,normal.map((n,i)=>(i===1?.5:0)+n*.28125-front[i]/16),normal,.32);}
  else if(id==='create:smart_chute'){for(const side of ['north','south','east','west'])add(side,sideCenter(side,11/16),directions[side],.28);}
  else if(id==='create:basin'){for(const side of ['north','south','east','west'])add(side,sideCenter(side,12.5/16),directions[side],.26);}
  else if(id==='create:content_observer'){
    const target=state.target==='floor'?'down':state.target==='ceiling'?'up':facing;
    for(const side of Object.keys(directions)){const active=side===opposite[target]||(target!=='up'&&target!=='down'?side==='up':side===(target==='up'?opposite[facing]:facing));if(active)add(side,sideCenter(side),directions[side],.28);}
  }else if(id==='create:brass_belt_funnel'&&state.shape==='extended'){add('up',[front[0]*.3125,15.5/16,front[2]*.3125],directions.up,.3);}
  else if(axis===1){for(const side of ['north','south','east','west'])add(side,sideCenter(side,facing==='down'?14/16:2/16),directions[side],.28);}
  else{const belt=id==='create:brass_belt_funnel',retracted=belt&&state.shape==='retracted',y=(retracted?13:belt?12:12.2)/16,z=(retracted?-.5:belt?.675:.55)/16;add(facing,[front[0]*z,y,front[2]*z],[front[0]*Math.cos(Math.PI/8),Math.sin(Math.PI/8),front[2]*Math.cos(Math.PI/8)],.3);}
  return slots;
}
export function normalizeFilter(value){if(value==null)return{item:null,count:0,mode:'any'};const item=value.item||null;if(item&&!validItemId(item))throw Error('Некорректный ID предмета');const mode=['any','up_to','exactly'].includes(value.mode)?value.mode:'any',count=mode==='any'?0:Number(value.count);if(!Number.isInteger(count)||count<0||count>64||mode!=='any'&&count===0)throw Error('Количество должно быть от 1 до 64');return{item,count,mode};}
export function orientPlacement(definition,normal,properties={},manual=[]){const id=definition?.id,state={...properties},direction=Object.keys(directions).find(d=>directions[d].every((v,i)=>v===normal[['x','y','z'][i]]));if(!direction||manual.includes('facing'))return state;let facing;if(id==='create:creative_motor')facing=opposite[direction];else if(/^create:(andesite|brass)_(belt_)?funnel$/.test(id))facing=direction;if(facing&&definition.properties?.facing?.includes(facing))state.facing=facing;return state;}
export function filterAccepts(filter,itemId){return !filter?.item||filter.item===itemId;}
const tag=(type,value)=>({type,value});
export function settingsNBT(block,definition,version){
  const id=definition?.id||(block.key==='motor'?'create:creative_motor':block.key),kind=controlKind(id);let values=null;
  if(kind==='speed'&&Number.isFinite(block.kinetics?.rpm))values={id:tag(8,'create:motor'),ScrollValue:tag(3,Math.max(-256,Math.min(256,Math.round(block.kinetics.rpm))))};
  if(kind==='filter'&&block.settings&&Object.hasOwn(block.settings,'filter')){const f=normalizeFilter(block.settings.filter),stack={};if(f.item){stack.id=tag(8,f.item);stack[version==='1.21.1'?'count':'Count']=tag(version==='1.21.1'?3:1,1);}const entityId=id.includes('funnel')?'create:funnel':id;values={id:tag(8,entityId),Filter:tag(10,stack),FilterAmount:tag(3,f.count),UpTo:tag(1,f.mode==='exactly'?0:1)};}
  return values;
}
globalThis.StudioBlockControls={controlKind,controlSlots,normalizeFilter,filterAccepts,settingsNBT,validItemId,orientPlacement};

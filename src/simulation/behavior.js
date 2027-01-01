import {axisOf,AXIAL_BLOCKS} from '../scene/interaction.js';

export const DIRECTIONS={north:[0,0,-1],east:[1,0,0],south:[0,0,1],west:[-1,0,0],up:[0,1,0],down:[0,-1,0]};
const horizontal=['north','east','south','west'],opposite={north:'south',south:'north',east:'west',west:'east',up:'down',down:'up'};
export const cellKey=b=>`${b.x},${b.y},${b.z}`;
export function kindOf(def){
  if(def?.behavior?.kind)return def.behavior.kind;const id=def?.id||'';
  if(/fence_gate$/.test(id))return 'gate';if(/_fence$/.test(id))return 'fence';
  if(/(_wall|:wall)$/.test(id))return 'wall';if(/pane|(?:^|_)bars(?:_overlay)?$/.test(id.split(':')[1]||''))return 'pane';
  if(/_stairs$/.test(id))return 'stairs';if(/^create:(?:encased_)?fluid_pipe$/.test(id))return 'pipe';
  return null;
}
export function blockState(block,def={}){
  const state={...def.defaultState,...block.properties};
  if(AXIAL_BLOCKS.has(block.key)||def.properties?.axis){const axis=block.axis||axisOf(block)||state.axis;if(axis)state.axis=axis;}
  const facing=def.properties?.facing?'facing':def.properties?.horizontal_facing?'horizontal_facing':null;
  if(facing&&!block.properties?.[facing]&&block.rotation)state[facing]=horizontal[((block.rotation%4)+4)%4];
  return state;
}
function solidFace(block,def,direction){
  if(!block)return false;const kind=kindOf(def),state=blockState(block,def),id=def?.id||block.key;
  if(kind)return false;if(/_slab$/.test(id))return state.type==='double';
  if(/leaves|barrier|shulker_box|trapdoor|door|torch|rail|flower|sapling|carpet|button|pressure_plate/.test(id))return false;
  return !!def?.behavior?.solidFaces?.includes(direction);
}
function wooden(def){return def?.behavior?.woodenFence??!/(nether_brick|iron|steel|brass|copper)/.test(def?.id||'');}
export function automaticKeys(def){const kind=kindOf(def),options=def?.properties||{};if(/^minecraft:(trapped_)?chest$/.test(def?.id)&&options.type)return ['type'];return kind==='stairs'?['shape'].filter(k=>options[k]):['fence','wall','pane','pipe'].includes(kind)?[...horizontal,...(kind==='wall'?['up']:kind==='pipe'?['up','down']:[])].filter(k=>options[k]):[];}
export function computedState(block,definitions,grid){
  const def=definitions[block.key]||{},state=blockState(block,def),kind=kindOf(def);
  if(block.autoConnect===false)return state;
  const manual=new Set(block.manualProperties||[]),at=direction=>{const d=DIRECTIONS[direction];return grid.get(`${block.x+d[0]},${block.y+d[1]},${block.z+d[2]}`);};
  const set=(key,value)=>{if(!manual.has(key)&&def.properties?.[key]?.includes(value))state[key]=value;};
  const connects=direction=>{
    const neighbor=at(direction);if(!neighbor)return false;const other=definitions[neighbor.key]||{},otherKind=kindOf(other),otherState=blockState(neighbor,other);
    if(kind==='fence')return otherKind==='fence'?wooden(def)===wooden(other):otherKind==='gate'?horizontal.indexOf(otherState.facing||'north')%2!==horizontal.indexOf(direction)%2:solidFace(neighbor,other,opposite[direction]);
    if(kind==='wall')return otherKind==='wall'||(otherKind==='gate'&&horizontal.indexOf(otherState.facing||'north')%2!==horizontal.indexOf(direction)%2)||solidFace(neighbor,other,opposite[direction]);
    if(kind==='pane')return otherKind==='pane'||solidFace(neighbor,other,opposite[direction]);
    if(kind==='pipe')return otherKind==='pipe'||other.id==='create:fluid_tank'||(other.id==='create:mechanical_pump'&&[otherState.facing,opposite[otherState.facing]].includes(direction));
    return false;
  };
  if(['fence','pane','wall','pipe'].includes(kind)){
    for(const direction of kind==='pipe'?Object.keys(DIRECTIONS):horizontal){const connected=connects(direction);set(direction,kind==='wall'?(connected?'low':'none'):String(connected));}
    if(kind==='pipe'){const connections=Object.keys(DIRECTIONS).filter(d=>connects(d));if(connections.length===0){set('north','true');set('south','true');}else if(connections.length===1)set(opposite[connections[0]],'true');}
    if(kind==='wall'){
      const above=at('up'),aboveDef=definitions[above?.key]||{},aboveState=above?blockState(above,aboveDef):{};
      if(solidFace(above,aboveDef,'down'))for(const d of horizontal)if(state[d]==='low')set(d,'tall');
      const ns=state.north!=='none'&&state.south!=='none'&&state.east==='none'&&state.west==='none',ew=state.east!=='none'&&state.west!=='none'&&state.north==='none'&&state.south==='none';
      set('up',String(!(ns||ew)||solidFace(above,aboveDef,'down')||kindOf(aboveDef)==='wall'&&aboveState.up!=='false'));
    }
  }
  if(kind==='stairs'){
    const facing=state.facing||'north',half=state.half||'bottom',idx=horizontal.indexOf(facing),left=horizontal[(idx+3)%4];
    const stairs=b=>b&&kindOf(definitions[b.key])==='stairs'&&blockState(b,definitions[b.key]).half===half;
    const different=d=>{const b=at(d),s=b?blockState(b,definitions[b.key]):{};return !stairs(b)||s.facing!==facing;};
    let shape='straight';const front=at(facing),back=at(opposite[facing]);
    if(stairs(front)){const f=blockState(front,definitions[front.key]).facing;if(horizontal.indexOf(f)%2!==idx%2&&different(opposite[f]))shape=f===left?'outer_left':'outer_right';}
    if(shape==='straight'&&stairs(back)){const f=blockState(back,definitions[back.key]).facing;if(horizontal.indexOf(f)%2!==idx%2&&different(f))shape=f===left?'inner_left':'inner_right';}
    set('shape',shape);
  }
  return state;
}
export function reconcileFunnelForms(blocks,definitions){const grid=new Map(blocks.map(b=>[cellKey(b),b])),byId=new Map(Object.values(definitions).map(d=>[d.id,d]));for(const b of blocks){const def=definitions[b.key],id=def?.id;if(!/^create:(andesite|brass)_(belt_)?funnel$/.test(id||'')||b.autoConnect===false)continue;const state=blockState(b,def),below=grid.get(`${b.x},${b.y-1},${b.z}`),belowId=definitions[below?.key]?.id,bs=below?blockState(below,definitions[below.key]):{},facing=state.facing||'north',horizontal=['north','south','east','west'].includes(facing),onBelt=horizontal&&(belowId==='create:depot'||belowId==='create:belt'&&(!bs.slope||bs.slope==='horizontal')),material=id.includes('brass')?'brass':'andesite',target=byId.get(`create:${material}_${onBelt?'belt_':''}funnel`);if(!target)continue;
    if(onBelt){const manualShape=(b.manualProperties||[]).includes('shape'),extracting=state.extracting??(manualShape&&['pulling','pushing'].includes(state.shape)?String(state.shape==='pushing'):b.settings?.funnel?.extracting)??'false',bf=bs.facing||'east',sameAxis=['east','west'].includes(bf)===['east','west'].includes(facing),shape=belowId==='create:belt'&&sameAxis?'retracted':extracting==='true'?'pushing':'pulling';b.settings={...b.settings,funnel:{...b.settings?.funnel,extracting}};b.key=target.key;b.properties={...target.defaultState,facing,powered:state.powered||'false',waterlogged:state.waterlogged||'false',shape:manualShape&&state.shape?state.shape:shape};}
    else if(id.includes('_belt_funnel')){b.key=target.key;b.properties={...target.defaultState,facing,extracting:b.settings?.funnel?.extracting||(state.shape==='pushing'?'true':'false'),powered:state.powered||'false',waterlogged:state.waterlogged||'false'};}
  }return blocks;}
function reconcileChests(blocks,definitions){
  const chests=blocks.filter(b=>/^minecraft:(trapped_)?chest$/.test(definitions[b.key]?.id)&&definitions[b.key]?.properties?.type);
  const grid=new Map(chests.map(b=>[cellKey(b),b])),paired=new Set();
  const automatic=b=>b.autoConnect!==false&&!b.manualProperties?.includes('type');
  for(const b of chests)if(automatic(b))b.properties={...b.properties,type:'single'};
  for(const b of chests.sort((a,b)=>a.x-b.x||a.z-b.z)){
    if(paired.has(b.id))continue;
    const def=definitions[b.key],facing=blockState(b,def).facing||'north';
    const axis=['north','south'].includes(facing)?'x':'z',other=grid.get(cellKey({...b,[axis]:b[axis]+1}));
    if(!other||paired.has(other.id)||other.key!==b.key||(blockState(other,def).facing||'north')!==facing)continue;
    const left=['north','east'].includes(facing),first=left?'left':'right',second=left?'right':'left';
    if(!automatic(b)&&b.properties?.type!==first||!automatic(other)&&other.properties?.type!==second)continue;
    b.properties={...b.properties,type:first};other.properties={...other.properties,type:second};
    paired.add(b.id);paired.add(other.id);
  }
}
export function reconcileBlocks(blocks,definitions){reconcileChests(blocks,definitions);reconcileFunnelForms(blocks,definitions);const grid=new Map(blocks.map(b=>[cellKey(b),b]));for(const b of [...blocks].sort((a,b)=>b.y-a.y)){const keys=automaticKeys(definitions[b.key]);if(!keys.length)continue;const state=computedState(b,definitions,grid);b.properties={...b.properties};for(const key of keys)if(state[key]!=null)b.properties[key]=state[key];}return blocks;}

function rotateDirection(direction,axis){const v=DIRECTIONS[direction];if(!v)return direction;const [x,y,z]=v,next=axis==='x'?[x,-z,y]:axis==='y'?[z,y,-x]:[-y,x,z];return Object.keys(DIRECTIONS).find(d=>DIRECTIONS[d].every((n,i)=>n===next[i]));}
export function rotatedBlock(block,def,axis,steps=1){
  const result=structuredClone(block),turns=((steps%4)+4)%4;if(!turns)return result;const state=blockState(block,def),options=def?.properties||{};let changed=false;
  if(options.axis||AXIAL_BLOCKS.has(block.key)){let a=block.axis||state.axis||axisOf(block)||'y';for(let i=0;i<turns;i++)if(a!==axis)a=['x','y','z'].find(v=>v!==axis&&v!==a);result.axis=a;if(options.axis)state.axis=a;changed=true;}
  for(const key of ['facing','horizontal_facing'])if(options[key]){let facing=state[key];for(let i=0;i<turns;i++)facing=rotateDirection(facing,axis);if(!options[key].includes(facing))return null;state[key]=facing;changed=true;}
  if(axis==='y'){
    const original={...state};for(const d of horizontal)if(options[d]){let next=d;for(let i=0;i<turns;i++)next=rotateDirection(next,axis);if(options[next]?.includes(original[d]))state[next]=original[d];}
    if(options.rotation){state.rotation=String((Number(state.rotation||0)+turns*12)%16);changed=true;}
    if(!changed&&!Object.keys(options).length){result.rotation=((result.rotation||0)-turns+4)%4;return result;}
  }
  if(!changed)return null;result.properties=state;result.rotation=0;return result;
}
globalThis.StudioBehavior={blockState,computedState,reconcileBlocks,reconcileFunnelForms,automaticKeys,rotatedBlock};

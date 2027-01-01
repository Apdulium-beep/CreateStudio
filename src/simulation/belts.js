import {axisOf} from '../scene/interaction.js';
import {blockState} from './behavior.js';
import {geometryCoordinate,geometryKernel,MIN_GEOMETRY_BLOCKS,MAX_GEOMETRY_BLOCKS,runGeometry} from './editor-geometry.js';
const axes=['x','y','z'],idOf=(b,defs)=>defs[b.key]?.id||(b.key==='shaft'?'create:shaft':b.key==='belt'?'create:belt':b.key),cell=b=>`${b.x},${b.y},${b.z}`;
export const isBelt=(b,defs={})=>!!b&&idOf(b,defs)==='create:belt';
export function beltAxis(block,defs={}){const s=blockState(block,defs[block.key]);return block.settings?.belt?.axis||(s.slope==='sideways'?'y':['east','west'].includes(s.facing)?'z':'x');}
export function isBeltAnchor(block,defs={}){if(!block)return false;const id=idOf(block,defs);return id==='create:shaft'||id.startsWith('createcasing:')&&id.endsWith('_shaft')&&!id.includes('encased')&&!id.includes('gantry');}
export function planBeltJs(start,end,blocks,defs={},maxLength=20){
  if(!isBeltAnchor(start,defs)||!isBeltAnchor(end,defs))throw Error('Ремень натягивается между двумя обычными валами');const axis=axisOf(start)||blockState(start,defs[start.key]).axis||'y',other=axisOf(end)||blockState(end,defs[end.key]).axis||'y';if(axis!==other)throw Error('Оси валов должны совпадать');
  const delta=Object.fromEntries(axes.map(a=>[a,end[a]-start[a]]));if(delta[axis])throw Error('Валы должны лежать в одной плоскости поперёк своей оси');const changed=axes.filter(a=>delta[a]);if(!changed.length)throw Error('Выбери второй вал');if(changed.length===2&&Math.abs(delta[changed[0]])!==Math.abs(delta[changed[1]]))throw Error('Конвейер идёт по прямой или под углом 45°');if(axis==='y'&&changed.length!==1)throw Error('Между вертикальными валами нужен прямой боковой ремень');
  const steps=Math.max(...axes.map(a=>Math.abs(delta[a]))),length=steps+1;if(length>maxLength)throw Error(`Максимальная длина ремня — ${maxLength} блоков`);const step=Object.fromEntries(axes.map(a=>[a,Math.sign(delta[a])])),horizontal=delta.x?'x':delta.z?'z':axis==='x'?'z':'x',facing=horizontal==='x'?(delta.x<0?'west':'east'):(delta.z<0?'north':'south'),slope=axis==='y'?'sideways':!delta.y?'horizontal':!delta.x&&!delta.z?'vertical':delta.y>0?'upward':'downward',grid=new Map(blocks.map(b=>[cell(b),b]));
  const cells=Array.from({length},(_,index)=>{const p=Object.fromEntries(axes.map(a=>[a,start[a]+step[a]*index])),old=grid.get(cell(p));if(old&&(!isBeltAnchor(old,defs)||(axisOf(old)||blockState(old,defs[old.key]).axis)!==axis))throw Error(`На пути ремня занят блок ${p.x}, ${p.y}, ${p.z}`);if(Math.abs(p.x)>32||Math.abs(p.z)>32||p.y<0||p.y>32)throw Error('Ремень выходит за рабочую область');return{...p,index,old,part:index===0?'start':index===steps?'end':old?'pulley':'middle'};});
  return{axis,facing,slope,length,cells,controller:{x:start.x,y:start.y,z:start.z}};
}

const beltFacings=['north','east','south','west'],beltSlopes=['horizontal','upward','downward','vertical','sideways'];
const beltErrors=[
  '',
  'Валы должны лежать в одной плоскости поперёк своей оси',
  'Выбери второй вал',
  'Конвейер идёт по прямой или под углом 45°',
  'Между вертикальными валами нужен прямой боковой ремень'
];

function rustBeltPlan(start,end,blocks,defs,maxLength){
  if(!Array.isArray(blocks)||blocks.length<MIN_GEOMETRY_BLOCKS||blocks.length>MAX_GEOMETRY_BLOCKS||!geometryKernel('editor_belt_plan')||
    !isBeltAnchor(start,defs)||!isBeltAnchor(end,defs)||!Number.isInteger(maxLength)||Math.abs(maxLength)>2147483647)return null;
  const axis=axisOf(start)||blockState(start,defs[start.key]).axis||'y';
  const other=axisOf(end)||blockState(end,defs[end.key]).axis||'y',axisIndex=axes.indexOf(axis);
  const endpoints=[start.x,start.y,start.z,end.x,end.y,end.z];
  if(axis!==other||axisIndex===-1||!endpoints.every(n=>geometryCoordinate(n)&&!Object.is(n,-0)))return null;
  const [sx,sy,sz,ex,ey,ez]=endpoints;
  const minX=Math.min(sx,ex),maxX=Math.max(sx,ex),minY=Math.min(sy,ey),maxY=Math.max(sy,ey);
  const minZ=Math.min(sz,ez),maxZ=Math.max(sz,ez);
  const rows=[],candidates=[],anchors=new Map();
  for(const b of blocks){
    const {x,y,z}=b;
    if(!geometryCoordinate(x)||!geometryCoordinate(y)||!geometryCoordinate(z))return null;
    if(x<minX||x>maxX||y<minY||y>maxY||z<minZ||z>maxZ)continue;
    if(typeof idOf(b,defs)!=='string')return null;
    if(!anchors.has(b.key))anchors.set(b.key,isBeltAnchor(b,defs));
    const anchor=anchors.get(b.key)?axes.indexOf(axisOf(b)||blockState(b,defs[b.key]).axis):-1;
    candidates.push(b);
    rows.push(x,y,z,anchor);
  }
  const result=runGeometry('editor_belt_plan',Int32Array.from(rows),4+65*4,candidates.length,...endpoints,axisIndex,maxLength);
  if(!result)return null;
  const [status,detailA,detailB,detailC]=result;
  if(status>0&&status<5)throw Error(beltErrors[status]);
  if(status===5)throw Error(`Максимальная длина ремня — ${maxLength} блоков`);
  if(status===6)throw Error(`На пути ремня занят блок ${detailA}, ${detailB}, ${detailC}`);
  if(status===7)throw Error('Ремень выходит за рабочую область');
  if(status!==0)return null;
  const length=detailC,cells=Array.from({length},(_,index)=>{
    const offset=4+index*4,x=result[offset],y=result[offset+1],z=result[offset+2],old=candidates[result[offset+3]];
    return{x,y,z,index,old,part:index===0?'start':index===length-1?'end':old?'pulley':'middle'};
  });
  return{axis,facing:beltFacings[detailA],slope:beltSlopes[detailB],length,cells,controller:{x:start.x,y:start.y,z:start.z}};
}

export function planBelt(start,end,blocks,defs={},maxLength=20){
  return rustBeltPlan(start,end,blocks,defs,maxLength)??planBeltJs(start,end,blocks,defs,maxLength);
}
export function applyBeltPlan(plan,blocks,nextId,defs={}){if(blocks.length+plan.cells.filter(p=>!p.old).length>15000)throw Error('Превышен размер проекта');const beltKey=Object.values(defs).find(d=>d.id==='create:belt')?.key||'belt',chain=`belt-${plan.cells[0].old.id}-${plan.cells.at(-1).old.id}-${nextId}`,occupied=new Set(plan.cells.map(cell)),created=plan.cells.map(p=>({...(p.old?structuredClone(p.old):{id:nextId++}),key:beltKey,x:p.x,y:p.y,z:p.z,rotation:0,properties:{facing:plan.facing,slope:plan.slope,part:p.part,casing:'false',waterlogged:'false'},settings:{...p.old?.settings,belt:{chain,axis:plan.axis,index:p.index,length:plan.length,controller:plan.controller,pulley:p.part!=='middle',anchorKey:p.old?.key||null}},manualProperties:[],autoConnect:true}));return{blocks:[...blocks.filter(b=>!occupied.has(cell(b))),...created],nextId,chain};}
export function installPulley(block,defs={}){if(!isBelt(block,defs))throw Error('Выбери сегмент конвейера');const copy=structuredClone(block);copy.properties={...copy.properties,part:['start','end'].includes(copy.properties?.part)?copy.properties.part:'pulley'};if(copy.settings?.belt)copy.settings.belt={...copy.settings.belt,pulley:true,anchorKey:copy.settings.belt.anchorKey||'shaft'};return copy;}
export function removeBeltChain(block,blocks,defs={}){const chain=block.settings?.belt?.chain;if(!chain)return blocks.filter(b=>b.id!==block.id);const remaining=blocks.filter(b=>b.settings?.belt?.chain!==chain);for(const b of blocks.filter(b=>b.settings?.belt?.chain===chain)){if(!b.settings.belt.pulley)continue;const settings={...b.settings};delete settings.belt;remaining.push({...b,key:b.settings.belt.anchorKey||'shaft',axis:b.settings.belt.axis,rotation:0,properties:{axis:b.settings.belt.axis},settings,manualProperties:[]});}return remaining;}
export function migrateLegacyBelts(blocks,defs={}){const pending=blocks.filter(b=>isBelt(b,defs)&&!b.settings?.belt&&!b.settings?.staticBelt),grid=new Map(pending.map(b=>[cell(b),b])),done=new Set();for(const b of pending){if(done.has(b.id))continue;const facing=b.properties?.facing||'east',axis=['east','west'].includes(facing)?'x':'z',members=[];let first=b;while(grid.has(cell({...first,[axis]:first[axis]-1})))first=grid.get(cell({...first,[axis]:first[axis]-1}));for(let current=first;current;current=grid.get(cell({...current,[axis]:current[axis]+1}))){members.push(current);done.add(current.id);}if(members.length<2)continue;const chain=`legacy-belt-${first.id}`;members.forEach((v,index)=>{const part=v.properties?.part==='pulley'?'pulley':index===0?'start':index===members.length-1?'end':'middle';v.properties={...v.properties,facing:axis==='x'?'east':'south',slope:v.properties?.slope||'horizontal',part};v.settings={...v.settings,belt:{chain,axis:axis==='x'?'z':'x',index,length:members.length,controller:{x:first.x,y:first.y,z:first.z},pulley:part!=='middle',anchorKey:part!=='middle'?'shaft':null}};});}return blocks;}
globalThis.StudioBelts={isBelt,beltAxis,isBeltAnchor,planBelt,applyBeltPlan,installPulley,removeBeltChain,migrateLegacyBelts};

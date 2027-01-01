import {stressAt,formatSU} from './stress.js';
import {blockState} from './behavior.js';
import {getRustCore} from './rust-core.js';
import {axisOf} from '../scene/interaction.js';

const axes=['x','y','z'],vectors={north:[0,0,-1],south:[0,0,1],east:[1,0,0],west:[-1,0,0],up:[0,1,0],down:[0,-1,0]};
const legacy={gear:'create:cogwheel',largegear:'create:large_cogwheel',shaft:'create:shaft',motor:'create:creative_motor',press:'create:mechanical_press',belt:'create:belt'};
export function kineticInfo(block,definition={}){
  const id=definition.id||legacy[block.key]||block.key,state=blockState(block,definition),name=id.split(':')[1]||'',namespace=id.split(':')[0];if(!['create','createcasing'].includes(namespace))return null;
  const facing=state.facing||['north','east','south','west'][block.rotation||0]||'north',face=vectors[facing]||vectors.north,faceAxis=axes[face.findIndex(n=>n!==0)];
  const sideAxis=axes.filter(a=>a!==faceAxis)[(state.axis_along_first_coordinate??state.axis_along_first)==='true'?0:1];
  let type,axis=state.axis||axisOf(block)||'y',size=0,source=false;
  if(/(?:^|_)creative_motor$/.test(name)){type='motor';axis=faceAxis;source=true;}
  else if(name==='water_wheel'){type='wheel';axis=faceAxis;source=true;}
  else if(name==='large_water_wheel'){type='largeWheel';source=true;}
  else if(name==='windmill_bearing'){type='windmill';axis=faceAxis;source=true;}
  else if(name==='hand_crank'){type='crank';axis=faceAxis;source=true;}
  else if(name==='millstone'){type='millstone';axis='y';size=1;}
  else if(name==='mechanical_pump'){type='pump';axis=faceAxis;size=1;}
  else if(name==='turntable'){type='turntable';axis='y';}
  else if(name==='flywheel'){type='flywheel';}
  else if(name==='crushing_wheel'){type='crusher';}
  else if(name==='mechanical_bearing'){type='bearing';axis=faceAxis;}
  else if(name==='clockwork_bearing'){type='clockwork';axis=faceAxis;}
  else if(name==='speedometer'||name==='stressometer'){type='gauge';axis=sideAxis;}
  else if(name==='mechanical_arm'){type='arm';axis='y';size=1;}
  else if(name==='mechanical_crafter'){type='crafter';axis=faceAxis;size=1;}
  else if(name==='mechanical_piston'||name==='sticky_mechanical_piston'){type='piston';axis=sideAxis;}
  else if(/(?:^|_)large_cogwheel$/.test(name)){type='gear';size=2;}
  else if(/(?:^|_)cogwheel$/.test(name)){type='gear';size=1;source=name==='creative_cogwheel';}
  else if(/(?:^|_)shaft$/.test(name)){type='shaft';}
  else if(/(?:^|_)(?:mechanical_press|press)$/.test(name)){type='press';axis=faceAxis;}
  else if(/(?:^|_)(?:mechanical_mixer|mixer)$/.test(name)){type='mixer';axis='y';size=1;}
  else if(/(?:^|_)encased_fan$/.test(name)){type='fan';axis=faceAxis;}
  else if(/(?:^|_)mechanical_drill$/.test(name)){type='drill';axis=faceAxis;}
  else if(name==='mechanical_saw'){type='saw';axis=faceAxis==='y'?((state.axis_along_first_coordinate??state.axis_along_first)==='true'?'x':'z'):faceAxis;}
  else if(/(?:^|_)deployer$/.test(name)){type='deployer';axis=sideAxis;}
  else if(/(?:^|_)gearbox$/.test(name)){type='gearbox';}
  else if(/(?:^|_)clutch$/.test(name)){type='clutch';}
  else if(/(?:^|_)gearshift$/.test(name)){type='gearshift';}
  else if(id==='create:belt'){type='belt';axis=block.settings?.belt?.axis||(state.slope==='sideways'?'y':['east','west'].includes(facing)?'z':'x');}
  else return null;
  const ports=[-1,1];if(type==='motor')ports.splice(0,2,face[axes.indexOf(axis)]);
  if(['mixer','pump','arm','crafter'].includes(type))ports.length=0;
  if(type==='millstone'||type==='turntable')ports.splice(0,2,-1);
  if(['fan','drill','crank','windmill','bearing','clockwork'].includes(type)||type==='saw'&&faceAxis!=='y')ports.splice(0,2,-face[axes.indexOf(axis)]);
  if(type==='belt'&&state.part==='middle')ports.length=0;
  if(type==='gear'&&name.includes('_encased_')){ports.length=0;if(state.bottom_shaft==='true')ports.push(-1);if(state.top_shaft==='true')ports.push(1);}
  const externalDrive=!source&&block.kinetics?.externalDrive===true;
  const generator=['wheel','largeWheel','crank','windmill'].includes(type)?type:null;
  let rpm=Number.isFinite(block.kinetics?.rpm)?Math.max(-256,Math.min(256,block.kinetics.rpm)):32;
  if(generator){
    const direction=Math.sign(block.kinetics?.direction||0);
    const sails=Math.min(128,block.kinetics?.sails??8);
    rpm=direction*({wheel:8,largeWheel:4,crank:32,windmill:Math.floor(sails/8)})[type];
  }
  const portFactors={};if(type==='gearbox'){const plane=axes.filter(a=>a!==axis);for(const[d,v]of Object.entries(vectors)){const a=axes[v.findIndex(n=>n)];if(plane.includes(a)&&state[d]!=='false')portFactors[d]=v[axes.indexOf(a)]*(a===plane[0]?1:-1);}}if(type==='clutch'&&state.powered==='true')ports.length=0;if(type==='gearshift'&&state.powered==='true'){for(const[d,v]of Object.entries(vectors))if(v[axes.indexOf(axis)])portFactors[d]=v[axes.indexOf(axis)];}
  return{id:block.id,block,type,axis,size,ports,portFactors,resource:id,intrinsic:source,generator,source:source||externalDrive,externalDrive,rpm,namespace};
}
export function transmission(a,b){
  const delta=axes.map(k=>b.block[k]-a.block[k]),ia=axes.indexOf(a.axis),ib=axes.indexOf(b.axis),abs=delta.map(Math.abs);
  if(a.type==='belt'&&b.type==='belt'&&a.block.settings?.belt?.chain&&a.block.settings.belt.chain===b.block.settings?.belt?.chain&&Math.abs(a.block.settings.belt.index-b.block.settings.belt.index)===1)return 1;
  if(abs.reduce((n,v)=>n+v,0)===1&&(a.type==='gearbox'||b.type==='gearbox'||a.type==='gearshift'||b.type==='gearshift')){const dir=Object.keys(vectors).find(d=>vectors[d].every((v,i)=>v===delta[i])),back=Object.keys(vectors).find(d=>vectors[d].every((v,i)=>v===-delta[i])),port=(info,d)=>Object.hasOwn(info.portFactors,d)?info.portFactors[d]:info.type==='gearbox'?null:info.ports.includes(vectors[d][axes.indexOf(info.axis)])&&vectors[d].filter((v,i)=>i!==axes.indexOf(info.axis)).every(v=>v===0)?1:null,fa=port(a,dir),fb=port(b,back);return fa!=null&&fb!=null?fa/fb:null;}
  if(ia===ib){
    if(abs[ia]===1&&abs.filter((_,i)=>i!==ia).every(n=>n===0)&&a.ports.includes(delta[ia])&&b.ports.includes(-delta[ia]))return 1;
    if(a.size&&b.size&&delta[ia]===0){const plane=abs.filter((_,i)=>i!==ia);if(a.size===1&&b.size===1&&plane[0]+plane[1]===1)return -1;if(a.size!==b.size&&plane.every(n=>n===1))return -a.size/b.size;}
  }else if(a.size===2&&b.size===2&&abs[ia]===1&&abs[ib]===1&&abs[3-ia-ib]===0)return delta[ia]*delta[ib];
  return null;
}
export function solveKineticsJs(blocks,definitions={},rules){
  const infos=new Map(),grid=new Map(),edges=new Map(),result=new Map(),networks=[];
  for(const block of blocks){const info=kineticInfo(block,definitions[block.key]);if(!info)continue;infos.set(block.id,info);grid.set(`${block.x},${block.y},${block.z}`,info);edges.set(block.id,[]);}
  let connections=0;
  for(const a of infos.values())for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
    const b=grid.get(`${a.block.x+x},${a.block.y+y},${a.block.z+z}`);if(!b||a.id>=b.id)continue;const ratio=transmission(a,b);if(ratio==null)continue;edges.get(a.id).push({id:b.id,ratio});edges.get(b.id).push({id:a.id,ratio:1/ratio});connections++;
  }
  const visited=new Set();
  for(const start of infos.values()){
    if(visited.has(start.id))continue;const weights=new Map([[start.id,1]]),queue=[start.id],members=[];let inconsistent=false;
    for(let i=0;i<queue.length;i++){const id=queue[i];if(visited.has(id))continue;visited.add(id);members.push(id);for(const edge of edges.get(id)){const value=weights.get(id)*edge.ratio;if(!Number.isFinite(value)||Math.abs(value)>1e12||Math.abs(value)<1e-12){inconsistent=true;continue;}if(weights.has(edge.id)){if(Math.abs(weights.get(edge.id)-value)>1e-7*Math.max(1,Math.abs(value)))inconsistent=true;}else{weights.set(edge.id,value);queue.push(edge.id);}}}
    const sources=members.map(id=>infos.get(id)).filter(info=>info.source&&info.rpm!==0),drives=sources.map(info=>info.rpm/weights.get(info.id));let base=drives.reduce((best,n)=>Math.abs(n)>Math.abs(best)?n:best,0),status='idle',reason='Нет привода';
    if(drives.length){if(inconsistent||drives.some(n=>Math.sign(n)!==Math.sign(base))){status='conflict';reason=inconsistent?'Несовместимые передаточные отношения в замкнутой цепи':'Приводы вращают сеть в разные стороны';base=0;}else if(members.some(id=>Math.abs(base*weights.get(id))>256.000001)){status='overspeed';reason='Передача превышает 256 RPM';base=0;}else{status='powered';reason='Вращение передаётся';}}
    const requestedBase=drives.reduce((best,n)=>Math.abs(n)>Math.abs(best)?n:best,0),peak=members.reduce((best,id)=>Math.abs(requestedBase*weights.get(id))>best.rpm?{id,rpm:Math.abs(requestedBase*weights.get(id))}:best,{id:start.id,rpm:0}),limitingInfo=infos.get(peak.id),limitingName=definitions[limitingInfo.block.key]?.name||legacy[limitingInfo.block.key]||limitingInfo.block.key;
    if(status==='overspeed')reason=`Остановлено: ${limitingName} получает ${Number(peak.rpm.toFixed(2))} RPM при лимите 256 RPM`;
    const loads=new Map();
    let impact=0,capacity=0,heaviestBlock=null;
    for(const id of members){
      const load=stressAt(infos.get(id),requestedBase*weights.get(id),rules);
      loads.set(id,load);impact+=load.impact;capacity+=load.capacity;
      if(load.impact>(loads.get(heaviestBlock)?.impact??0))heaviestBlock=id;
    }
    const reserve=capacity-impact;
    if(status==='powered'&&reserve< -1e-6&&!rules?.disabled){
      status='overloaded';base=0;
      reason='Перегрузка · не хватает '+formatSU(-reserve);
    }
    const network={id:networks.length+1,members,sources:sources.map(s=>s.id),status,reason,maximumRpm:peak.rpm,limitingBlock:peak.id,
      impact,capacity,reserve,heaviestBlock,stressDisabled:!!rules?.disabled};
    networks.push(network);
    for(const id of members){
      const info=infos.get(id);
      const safe=status==='overspeed'&&sources.length===1&&info.source&&!info.generator?Math.floor(Math.abs(info.rpm)*256/peak.rpm):0;
      const safeRpm=safe>0?Math.sign(info.rpm)*safe:null;
      result.set(id,{...info,...loads.get(id),rpm:base*weights.get(id)||0,calculatedRpm:requestedBase*weights.get(id)||0,
        driveRpm:info.source?info.rpm:0,safeRpm,maximumRpm:peak.rpm,limitingBlock:peak.id,network:network.id,status,reason,sourceCount:sources.length});
    }
  }
  return{blocks:result,networks,connections,edges,powered:[...result.values()].filter(r=>r.status==='powered').length,conflicts:networks.filter(n=>['conflict','overspeed','overloaded'].includes(n.status)).length};
}

const rustKinds={belt:1,gearbox:2,gearshift:3};
const rustDirections=Object.keys(vectors);
const floatBytes=Float64Array.BYTES_PER_ELEMENT;
const validRustRate=rate=>typeof rate==='number'&&rate>=0&&rate<=1e7&&!Object.is(rate,-0);
const validRustCoordinate=coordinate=>Number.isInteger(coordinate)&&coordinate>=-2147483648&&coordinate<=2147483647;

function kineticsInput(blocks,definitions,rules){
  if(!Array.isArray(blocks))return null;
  const stressDisabled=!!rules?.disabled,values=[Number(stressDisabled)],infos=[];
  const ids=new Set(),chains=new Map();
  for(const block of blocks){
    const info=kineticInfo(block,definitions[block.key]);
    if(!info)continue;
    const axis=axes.indexOf(info.axis),position=[block.x,block.y,block.z];
    if(!Number.isSafeInteger(info.id)||info.id<0||ids.has(info.id)||axis<0||
      !position.every(validRustCoordinate)||!Number.isFinite(info.rpm))return null;
    ids.add(info.id);
    const {impactRate,capacityRate}=stressAt(info,0,rules);
    if(!validRustRate(impactRate)||!validRustRate(capacityRate))return null;
    infos.push({...info,impactRate,capacityRate});

    let chain=0,beltIndex=0,positive=0,negative=0;
    const belt=info.type==='belt'?block.settings?.belt:null;
    if(belt?.chain){
      if(typeof belt.chain!=='string'||!Number.isSafeInteger(belt.index))return null;
      if(!chains.has(belt.chain))chains.set(belt.chain,chains.size+1);
      chain=chains.get(belt.chain);beltIndex=belt.index;
    }
    for(const [index,direction] of rustDirections.entries()){
      if(info.portFactors[direction]===1)positive|=1<<index;
      if(info.portFactors[direction]===-1)negative|=1<<index;
    }
    const ports=Number(info.ports.includes(-1))+2*Number(info.ports.includes(1));
    values.push(info.id,...position,axis,rustKinds[info.type]||0,info.size,ports,positive,negative,
      chain,beltIndex,info.source?info.rpm:0,Number(!!info.generator),impactRate,capacityRate);
  }
  return{values,infos,stressDisabled};
}

function rustDiagnostic(code,limitingInfo,definitions,maximumRpm,reserve){
  switch(code){
    case 0:return{status:'idle',reason:'Нет привода'};
    case 1:return{status:'conflict',reason:'Несовместимые передаточные отношения в замкнутой цепи'};
    case 2:return{status:'conflict',reason:'Приводы вращают сеть в разные стороны'};
    case 3:{
      const key=limitingInfo.block.key,name=definitions[key]?.name||legacy[key]||key;
      return{status:'overspeed',reason:`Остановлено: ${name} получает ${Number(maximumRpm.toFixed(2))} RPM при лимите 256 RPM`};
    }
    case 4:return{status:'powered',reason:'Вращение передаётся'};
    case 5:return{status:'overloaded',reason:'Перегрузка · не хватает '+formatSU(-reserve)};
    default:throw Error('Неизвестный статус расчёта кинетики');
  }
}

function readRustKinetics(view,infos,definitions,stressDisabled){
  let offset=0;
  function read(){
    const value=view.getFloat64(offset,true);
    offset+=floatBytes;
    return value;
  }
  const connections=read(),powered=read(),conflicts=read(),networkCount=read();
  const edges=new Map(),blocks=new Map(),networks=[];
  const loads=infos.map(info=>{
    const calculatedRpm=read()||0,rpm=read()||0,safeRpm=read()||null,impact=read(),capacity=read();
    const neighbors=[],count=read();
    for(let i=0;i<count;i++)neighbors.push({id:infos[read()].id,ratio:read()});
    edges.set(info.id,neighbors);
    return{calculatedRpm,rpm,safeRpm,impact,capacity};
  });
  for(let id=1;id<=networkCount;id++){
    const code=read(),maximumRpm=read(),limitingInfo=infos[read()],impact=read(),capacity=read(),reserve=read();
    const heaviestIndex=read(),memberCount=read(),sourceCount=read(),limitingBlock=limitingInfo.id;
    const heaviestBlock=heaviestIndex<0?null:infos[heaviestIndex].id;
    const {status,reason}=rustDiagnostic(code,limitingInfo,definitions,maximumRpm,reserve);
    const members=[],sources=[];
    for(let i=0;i<memberCount;i++){
      const index=read(),info=infos[index];
      const {impact,capacity,rpm,calculatedRpm,safeRpm}=loads[index];
      members.push(info.id);
      blocks.set(info.id,{...info,impact,capacity,rpm,calculatedRpm,driveRpm:info.source?info.rpm:0,safeRpm,maximumRpm,limitingBlock,
        network:id,status,reason,sourceCount});
    }
    for(let i=0;i<sourceCount;i++)sources.push(infos[read()].id);
    networks.push({id,members,sources,status,reason,maximumRpm,limitingBlock,
      impact,capacity,reserve,heaviestBlock,stressDisabled});
  }
  return{blocks,networks,connections,edges,powered,conflicts};
}

function solveKineticsRust(core,blocks,definitions,rules){
  const input=kineticsInput(blocks,definitions,rules);
  if(!input)return null;
  const byteLen=input.values.length*floatBytes,ptr=core.core_alloc(byteLen)>>>0;
  if(!ptr)return null;
  let outputPtr=0,outputBytes=0;
  try{
    const view=new DataView(core.memory.buffer,ptr,byteLen);
    input.values.forEach((value,i)=>view.setFloat64(i*floatBytes,value,true));
    // Rust returns a core_alloc buffer, packed as 32-bit byte length and 32-bit address.
    let output;
    try{
      output=core.kinetics_solve(ptr,byteLen);
    }catch(error){
      if(error instanceof WebAssembly.RuntimeError)return null;
      throw error;
    }
    if(!output)return null;
    outputPtr=Number(output&0xffffffffn);
    outputBytes=Number((output>>32n)&0xffffffffn);
    return readRustKinetics(new DataView(core.memory.buffer,outputPtr,outputBytes),input.infos,definitions,input.stressDisabled);
  }finally{
    if(outputPtr)core.core_dealloc(outputPtr,outputBytes);
    core.core_dealloc(ptr,byteLen);
  }
}

export function solveKinetics(blocks,definitions={},rules){
  const core=getRustCore();
  const result=typeof core?.kinetics_solve==='function'?solveKineticsRust(core,blocks,definitions,rules):null;
  return result??solveKineticsJs(blocks,definitions,rules);
}

export class KineticClock{
  constructor(){this.phases=new Map();this.elapsed=0;}
  advance(seconds,network){if(!Number.isFinite(seconds)||seconds<=0)return;this.elapsed+=seconds;for(const[id,info]of network.blocks)if(info.status==='powered')this.phases.set(id,(this.phases.get(id)||0)+info.rpm*Math.PI*2/60*seconds);}
  retain(blocks){const ids=new Set(blocks.map(b=>b.id));for(const id of this.phases.keys())if(!ids.has(id))this.phases.delete(id);}
  reset(){this.phases.clear();this.elapsed=0;}
}
export function modelMotion(id){
  if(!/^(?:create|createcasing|studio):/.test(id))return [];
  const path=id.split(':')[1];
  if(/^block\/(?:shaft|(?:large_)?cogwheel(?:_shaftless|_shaft)?)(?:\/[^/]+)?$/.test(path)||/^encased\/(?:top|bottom)_shaft$/.test(path))return[{kind:'spin',axis:'y'}];
  if(/^block\/(?:water_wheel\/wheel|large_water_wheel\/block(?:_extension)?|flywheel\/block|crushing_wheel\/block|millstone\/inner|turntable)$/.test(path))return[{kind:'spin',axis:'y'}];
  if(/^block\/(?:hand_crank\/handle|mechanical_pump\/cog)$/.test(path))return[{kind:'spin',axis:'z'}];
  if(path==='block/shaft_half')return[{kind:'spin',axis:'z'}];
  if(path==='block/belt_pulley')return[{kind:'spin',axis:'y'}];
  if(/^block\/deployer\/(?:pole|hand_\w+)$/.test(path))return[{kind:'deployer',axis:'z',distance:.75,direction:-1}];
  if(path.startsWith('block/belt/'))return[{kind:'scroll',axis:'y',factor:path.endsWith('_bottom')?-1:1}];
  if(/block\/(?:mechanical_press|press)\/(?:[^/]+\/)?head$/.test(path))return[{kind:'press',axis:'y',distance:.8}];
  if(/block\/(?:mechanical_mixer|mixer)\/(?:[^/]+\/)?head$/.test(path))return[{kind:'spin',axis:'y',factor:2},{kind:'cycle',axis:'y',distance:.45}];
  if(/block\/(?:mechanical_mixer|mixer)\/(?:[^/]+\/)?pole$/.test(path))return[{kind:'cycle',axis:'y',distance:.45}];
  if(/block\/encased_fan\/(?:[^/]+\/)?propeller$/.test(path))return[{kind:'spin',axis:'z'}];
  if(/block\/mechanical_drill\/(?:[^/]+\/)?head$/.test(path))return[{kind:'spin',axis:'z'}];
  return [];
}
globalThis.StudioKinetics={kineticInfo,solveKinetics,KineticClock,modelMotion};

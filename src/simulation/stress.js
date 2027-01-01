import {getRustCore} from './rust-core.js';

// Rates are in stress units per RPM. Supply is measured at each generator's
// own speed, consumption at the speed after that block's gearing.
const rates={
  press:8,drill:4,saw:4,deployer:4,mixer:4,fan:2,millstone:4,pump:4,
  crusher:8,bearing:4,clockwork:4,piston:4,turntable:4,arm:2,crafter:2,
  pulley:4,backtank:4,clock:1
};
const supply={motor:16384,wheel:32,largeWheel:128,windmill:512,crank:8};
const validRate=v=>Number.isFinite(v)&&v>=0&&v<=1e7;
const validKey=/^[a-z0-9_][a-z0-9_./-]{0,100}$/;
export function stressRules(raw){
  if(raw==null)return undefined;
  const error=()=>{throw Error('Повреждены параметры нагрузки в проекте.');};
  if(typeof raw!=='object'||Array.isArray(raw))error();
  const result={};
  if(raw.disabled!=null){
    if(typeof raw.disabled!=='boolean')error();
    result.disabled=raw.disabled;
  }
  for(const field of ['impact','capacity']){
    const entries=raw[field];if(entries==null)continue;
    if(typeof entries!=='object'||Array.isArray(entries)||Object.keys(entries).length>4096)error();
    const pairs=Object.entries(entries);
    for(const [key,value]of pairs)if(!validKey.test(key)||key.startsWith('__')||!validRate(value))error();
    if(pairs.length)result[field]=Object.fromEntries(pairs);
  }
  return Object.keys(result).length?result:undefined;
}

// Intentionally read only numeric tables from Create's server settings.
// Arbitrary TOML, world names and paths never enter the saved project.
export function parseStressConfig(text){
  if(typeof text!=='string'||text.length>2*1024*1024)throw Error('Ожидается create-server.toml до 2 МБ.');
  const core=getRustCore();
  if(text&&typeof core?.stress_parse==='function'){
    const result=parseStressRust(core,text);
    if(result)return result;
  }
  return parseStressJs(text);
}
function parseStressRust(core,text){
  const bytes=new TextEncoder().encode(text),input=core.core_alloc(bytes.length)>>>0;
  if(!input)return null;
  try{
    new Uint8Array(core.memory.buffer,input,bytes.length).set(bytes);
    const packed=core.stress_parse(input,bytes.length);
    if(!packed)return null;
    const output=Number(packed&0xFFFFFFFFn),length=Number(packed>>32n);
    try{
      const values=new Float64Array(core.memory.buffer,output,length/8);
      if(values[0]===1)throw Error('Повреждены параметры нагрузки в проекте.');
      if(values[0]===2)throw Error('В файле нет параметров нагрузки Create. Нужен create-server.toml.');
      if(values[0]>=3)throw Error('Проверь значение нагрузки в строке '+(values[0]-2)+'.');
      const result={impact:{},capacity:{}},decoder=new TextDecoder();
      if(values[1])result.disabled=values[1]===2;
      for(let i=2;i<values.length;i+=4){
        const key=decoder.decode(bytes.subarray(values[i+1],values[i+1]+values[i+2]));
        result[values[i]===0?'impact':'capacity'][key]=values[i+3];
      }
      return stressRules(result);
    }finally{
      core.core_dealloc(output,length);
    }
  }catch(error){
    if(error instanceof WebAssembly.RuntimeError)return null;
    throw error;
  }finally{
    core.core_dealloc(input,bytes.length);
  }
}
function parseStressJs(text){
  const result={impact:{},capacity:{}};
  let section='';
  for(const [index,line]of text.split(/\r?\n/).entries()){
    const s=line.split('#')[0].trim();
    if(!s)continue;
    if(s.startsWith('[')){
      section=s.match(/^\[kinetics\.stressValues(?:\.v2)?\.(capacity|impact)\]$/)?.[1]||(s==='[kinetics]'?'kinetics':'');
      continue;
    }
    const bad=()=>{throw Error('Проверь значение нагрузки в строке '+(index+1)+'.');};
    if(section==='kinetics'&&/^disableStress\s*=/.test(s)){
      const match=s.match(/^disableStress\s*=\s*(true|false)$/);
      if(!match)bad();
      result.disabled=match[1]==='true';
    }
    if(!['impact','capacity'].includes(section))continue;
    const match=s.match(/^(?:"([a-z0-9_./-]+)"|([a-z0-9_-]+))\s*=\s*(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)$/);
    if(!match)bad();
    const id=match[1]||match[2],value=Number(match[3]);
    if(!validRate(value)||!validKey.test(id)||id.startsWith('__')||Object.hasOwn(result[section],id))bad();
    result[section][id]=value;
  }
  const normalized=stressRules(result);
  if(!normalized)throw Error('В файле нет параметров нагрузки Create. Нужен create-server.toml.');
  return normalized;
}
export function stressAt(info,speed,rules){
  const key=info.resource.split(':').at(-1);
  const own=(group,fallback)=>info.namespace==='create'&&Object.hasOwn(rules?.[group]||{},key)
    ?rules[group][key]:fallback;
  const impactRate=own('impact',rates[info.type]??0);
  const capacityRate=info.externalDrive?16384:own('capacity',supply[info.type]??(info.source?16384:0));
  const impact=Math.abs(speed)*impactRate;
  const capacity=info.source?Math.abs(info.rpm)*capacityRate:0;
  return {impactRate,capacityRate,impact,capacity};
}
export function formatSU(value){
  return value.toLocaleString('ru',{maximumFractionDigits:2})+' SU';
}
// The report is advisory. Missing resources must never remove blocks from NBT.
export function reviewModel(blocks,definitions,profile,solution){
  const enabled=profile.enabledMods&&new Set(profile.enabledMods);
  const missing=[],disabled=[],external=[],virtual=[],idle=[],problems=[];
  for(const block of blocks){
    const def=definitions[block.key],info=solution.blocks.get(block.id);
    if(!def||def.status==='missing')missing.push(block.id);
    else if(enabled&&def.mod&&!enabled.has(def.mod))disabled.push(block.id);
    if(info?.externalDrive)external.push(block.id);
    if(info?.generator&&info.driveRpm)virtual.push(block.id);
  }
  for(const net of solution.networks){
    if(net.status==='idle'){
      if(net.members.some(id=>solution.blocks.get(id).impactRate>0))idle.push(net.id);
    }else if(net.status!=='powered')problems.push(net.id);
  }
  return {missing,disabled,external,virtual,idle,problems};
}
globalThis.StudioStress={stressRules,parseStressConfig,formatSU,reviewModel};

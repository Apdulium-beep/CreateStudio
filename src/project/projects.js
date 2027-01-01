import {stressRules} from '../simulation/stress.js';
import {axisOf, AXES} from '../scene/interaction.js';
import {applyBeltPlan, planBelt} from '../simulation/belts.js';
import {normalizeFilter,validItemId} from '../simulation/block-controls.js';
import {readFlows,templateFlow} from '../planning/flows.js';

export const MAX_BLOCKS=15000;
export const MAX_FILE_BYTES=32*1024*1024;
const projectKey='create-studio-project-v1', archiveKey='create-studio-archive';
const recoveryKey='create-studio-recovery';
const identifier=/^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
const projectIdPattern=/^[a-zA-Z0-9_-]{1,100}$/;
const record=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const validKey=(key,defaults)=>typeof key==='string'&&key.length<=512&&(Object.hasOwn(defaults,key)||identifier.test(key)&&!key.includes('..'));
const validPosition=p=>AXES.every(a=>Number.isInteger(p?.[a])&&p[a]>=(a==='y'?0:-32)&&p[a]<=32);
const cell=b=>[b.x,b.y,b.z].join(',');
export const newId=()=>globalThis.crypto.randomUUID();

export function projectProfile(value){
  const minecraft=value?.minecraft||'1.20.1';
  if(!['1.20.1','1.21.1'].includes(minecraft))throw Error('Эта версия Minecraft пока не поддерживается.');
  const mods=a=>Array.isArray(a)?[...new Set(a.filter(v=>typeof v==='string'&&/^[a-z0-9_.-]+$/.test(v)))]:undefined;
  const create=typeof value?.create==='string'&&/^[a-zA-Z0-9_.+-]{1,80}$/.test(value.create)?value.create:'';
  return {minecraft,loader:minecraft==='1.20.1'?'Forge':'NeoForge',create,addons:mods(value?.addons)||[],enabledMods:mods(value?.enabledMods),...(value?.stress?{stress:stressRules(value.stress)}:{})};
}

function checkBlock(block,defaults,index){
  const bad=message=>{throw Error('Блок №'+(index+1)+' — '+message+'.');};
  if(!record(block)||!validKey(block.key,defaults))bad('некорректный ID блока');
  if(!Number.isSafeInteger(block.id)||block.id<1||block.id>=Number.MAX_SAFE_INTEGER-MAX_BLOCKS)bad('некорректный номер');
  if(!validPosition(block))bad('нужны целые координаты в пределах рабочей области');
  if(block.axis!=null&&!AXES.includes(block.axis)||block.rotation!=null&&!Number.isSafeInteger(block.rotation))bad('некорректный поворот');
  for(const key of ['properties','kinetics','settings'])if(block[key]!=null&&!record(block[key]))bad('повреждены параметры');
  if(Object.entries(block.properties||{}).some(([k,v])=>!k||k==='__proto__'||!['string','number','boolean'].includes(typeof v)))bad('повреждены состояния');
  if(block.manualProperties!=null&&(!Array.isArray(block.manualProperties)||!block.manualProperties.every(v=>typeof v==='string')))bad('повреждены ручные настройки');
  if(block.kinetics?.rpm!=null&&(!Number.isFinite(block.kinetics.rpm)||Math.abs(block.kinetics.rpm)>256))bad('недопустимая скорость');
  if(block.kinetics?.direction!=null&&![-1,0,1].includes(block.kinetics.direction))bad('недопустимое направление привода');
  const sails=block.kinetics?.sails;
  if(sails!=null&&(!Number.isInteger(sails)||sails<0||sails>128))bad('проверь количество парусов');
  const {belt,processing,filter}=block.settings||{};
  if(filter!=null){if(!record(filter))bad('повреждён фильтр');normalizeFilter(filter);}
  if(block.settings?.filters!=null){
    const sides=block.settings.filters;
    if(!record(sides)||!Object.keys(sides).every(side=>['north','south','east','west'].includes(side)&&record(sides[side])))bad('повреждены фильтры сторон');
    for(const value of Object.values(sides))normalizeFilter(value);
  }
  if(processing!=null&&(!record(processing)||processing.heldItem&&!validItemId(processing.heldItem)||processing.heldCount!=null&&
    (!Number.isInteger(processing.heldCount)||processing.heldCount<1||processing.heldCount>64)))bad('повреждены параметры активатора');
  if(belt!=null&&(!record(belt)||!['belt','create:belt'].includes(block.key)||typeof belt.chain!=='string'||!belt.chain||
    !Number.isInteger(belt.index)||!Number.isInteger(belt.length)||belt.index<0||belt.index>=belt.length||belt.length<2||belt.length>65||
    !AXES.includes(belt.axis)||!validPosition(belt.controller)||belt.anchorKey!=null&&!validKey(belt.anchorKey,defaults)))bad('повреждены связи ремня');
}

function migrate(blocks,data){
  const occupied=new Set(blocks.map(cell)),belts=new Set(blocks.filter(b=>b.key==='belt').map(cell));
  for(const b of blocks){
    if(b.key==='funnel'&&belts.has(cell(b))&&b.y<32&&!occupied.has(cell({...b,y:b.y+1}))){
      b.y++;occupied.add(cell(b));
    }
  }
  if(data.sceneRevision===2||data.name!=='Линия обработки андезита')return;
  const at=(key,x,y,z)=>blocks.find(b=>b.key===key&&b.x===x&&b.y===y&&b.z===z);
  const big=at('largegear',2,2,1),small=at('gear',2,3,1),motor=at('motor',3,2,1);
  if(big&&small&&motor&&!occupied.has('3,3,1')&&!occupied.has('2,2,2')){
    small.x=3;motor.x=2;motor.z=2;big.axis=small.axis='z';
    const shaft=at('shaft',0,3,1);if(shaft)shaft.axis='z';
  }
}

// Decode into detached objects before changing the scene, history or resource profile.
export function readProject(data,defaults={},asCopy=false){
  if(data?.format!=='create-studio'||data.version!==1||!Array.isArray(data.blocks))throw Error('Выбери проект Create Studio версии 1.');
  if(data.blocks.length>MAX_BLOCKS)throw Error('Слишком много блоков. Лимит проекта — 15 000.');
  const ids=new Set(),positions=new Set(),chains=new Map();
  let nextId=1;
  const blocks=data.blocks.map((input,index)=>{
    checkBlock(input,defaults,index);
    if(ids.has(input.id))throw Error('Повторяющийся номер блока '+input.id+'.');
    ids.add(input.id);nextId=Math.max(nextId,input.id+1);
    const b=structuredClone(input);
    b.rotation=((b.rotation||0)%4+4)%4;
    if(['gear','largegear','shaft'].includes(b.key))b.axis=b.axis||b.properties?.axis||axisOf(b);
    return b;
  });
  migrate(blocks,data);
  for(const b of blocks){
    const position=cell(b);
    if(positions.has(position))throw Error('Два блока в одной ячейке ('+position+').');
    positions.add(position);
    const belt=b.settings?.belt;
    if(!belt)continue;
    const chain=chains.get(belt.chain)||new Array(belt.length).fill(null);
    if(chain.length!==belt.length||chain[belt.index])throw Error('Повторяющийся или несовместимый участок ремня.');
    chain[belt.index]=b;chains.set(belt.chain,chain);
  }
  for(const chain of chains.values()){
    if(chain.some(b=>!b||cell(b.settings.belt.controller)!==cell(chain[0])||b.settings.belt.axis!==chain[0].settings.belt.axis))throw Error('В проекте разорванный ремень.');
    const step=AXES.map(a=>chain[1][a]-chain[0][a]);
    if(step.some(n=>Math.abs(n)>1)||chain.some((b,i)=>AXES.some((a,j)=>b[a]!==chain[0][a]+step[j]*i)))throw Error('Неверные координаты ремня.');
  }
  const flows=readFlows(data.flows);
  const maxReference=Math.max(0,...flows.map(f=>Math.max(0,...f.nodes.map(n=>n.blockId||0))));
  if(maxReference>=Number.MAX_SAFE_INTEGER-MAX_BLOCKS)throw Error('Некорректная ссылка на модель.');
  nextId=Math.max(nextId,maxReference+1);
  if(Number.isSafeInteger(data.nextId)&&data.nextId<Number.MAX_SAFE_INTEGER-MAX_BLOCKS)nextId=Math.max(nextId,data.nextId);
  const f=data.folder;
  const folder=!asCopy&&record(f)&&typeof f.key==='string'&&/^[a-f0-9-]{36}$/.test(f.key)&&typeof f.revision==='string'&&/^[a-f0-9]{64}$/.test(f.revision)?
    {key:f.key,revision:f.revision,label:String(f.label||'').slice(0,120),dirty:!!f.dirty}:null;
  return {format:'create-studio',version:1,sceneRevision:2,flows,...folder?{folder}:{},
    projectId:!asCopy&&typeof data.projectId==='string'&&projectIdPattern.test(data.projectId)?data.projectId:newId(),
    name:typeof data.name==='string'&&data.name.trim()?data.name.trim().slice(0,100):'Новый проект',
    profile:projectProfile(data.profile),blocks,nextId,selectedId:ids.has(data.selectedId)?data.selectedId:null,
    view:record(data.view)?structuredClone(data.view):undefined};
}

export function newProject(name,profile,template='empty'){
  let blocks=[],nextId=1,selectedId=null;
  function add(key,x,y,z,extra={}){
    const b={id:nextId++,key,x,y,z,rotation:0,...extra};blocks.push(b);return b;
  }
  if(['platform','demo','cutting'].includes(template)){
    const width=template==='demo'?4:3;
    for(let x=-width;x<=width;x++)for(let z=-2;z<=2;z++)add('stone',x,0,z);
  }
  if(template==='power'){
    // 2 × (8 × 32) SU drive three presses at double speed, 3 × (16 × 8).
    for(let x=-3;x<=3;x++)for(let z=-3;z<=3;z++)add('stone',x,0,z);
    for(const z of [-3,-2])selectedId=add('create:water_wheel',-1,2,z,{properties:{facing:'north'},kinetics:{direction:1}}).id;
    add('shaft',-1,2,-1,{axis:'z'});
    add('largegear',-1,2,0,{axis:'z'});
    add('gear',0,3,0,{axis:'z'});
    for(const z of [1,2,3]){
      add('press',0,3,z,{properties:{facing:'north'}});
      add('casing',0,1,z);
    }
    add('casing',-1,1,-1);
  }
  if(template==='cutting'){
    add('chest',-2,3,0,{properties:{facing:'north'}});
    add('create:smart_chute',-2,2,0,{properties:{powered:'false'},settings:{filter:{item:'minecraft:andesite',mode:'exactly',count:4}}});
    add('create:mechanical_saw',-2,1,0,{
      properties:{facing:'up',axis_along_first:'false',flipped:'false'},
      settings:{filter:{item:'minecraft:andesite_slab',mode:'any',count:0}}
    });
    const [start,end]=[-1,1].map(x=>add('shaft',x,1,0,{axis:'z'}));
    ({blocks,nextId}=applyBeltPlan(planBelt(start,end,blocks),blocks,nextId));
    add('motor',-2,1,2,{properties:{facing:'north'},kinetics:{rpm:32}});
    for(const x of [-2,-1])add('gear',x,1,1,{axis:'z'});
    add('casing',2,1,0);
    add('chest',2,2,0,{properties:{facing:'north'}});
    add('create:brass_belt_funnel',1,2,0,{
      properties:{facing:'west',shape:'retracted',powered:'false'},
      settings:{filter:{item:'minecraft:andesite_slab',mode:'any',count:0}}
    });
  }
  if(template==='demo'){
    const [start,,end]=[-3,0,3].map(x=>add('shaft',x,1,0,{axis:'z'}));
    ({blocks,nextId}=applyBeltPlan(planBelt(start,end,blocks),blocks,nextId));
    for(const side of [-1,1]){
      add('casing',side*4,1,0);
      add('chest',side*4,2,0,{properties:{facing:'north'}});
      add('funnel',side*3,2,0,{properties:{facing:side===-1?'east':'west',extracting:side===-1?'true':'false'}});
      for(let y=1;y<=3;y++)add('casing',side,y,1);
    }
    for(let y=1;y<=3;y++)add('gear',0,y,1,{axis:'z'});
    add('motor',0,3,2,{properties:{facing:'north'},kinetics:{rpm:-32}});
    selectedId=add('press',0,3,0,{properties:{facing:'north'}}).id;
  }
  return {format:'create-studio',version:1,sceneRevision:2,projectId:newId(),name:name.trim().slice(0,100)||'Новый механизм',profile:projectProfile(profile),blocks,nextId,selectedId,flows:templateFlow(template,blocks)};
}

// Keep the original v1 keys. Save the outgoing scene before committing a switch.
// A failed write must never remove the incoming project or erase the open scene.
export class Workspace{
  constructor(storage,defaults){
    this.storage=storage;this.defaults=defaults;this.archive=null;this.blocked=false;this.recovered=false;
  }
  open(){
    this.blocked=true;
    const raw=this.storage.getItem(projectKey);
    if(raw!==null){
      try{
        const data=readProject(JSON.parse(raw),this.defaults);
        this.blocked=false;return data;
      }catch(error){
        if(this.storage.getItem(recoveryKey)===null)this.storage.setItem(recoveryKey,raw);
        if(this.storage.getItem(recoveryKey)===raw){
          this.blocked=false;this.recovered=true;
        }
        throw error;
      }
    }
    this.blocked=false;return null;
  }
  recovery(){return this.storage.getItem(recoveryKey);}
  save(data){
    if(this.blocked)throw Error('Не удалось создать резервную копию. Сохрани проект в файл.');
    this.storage.setItem(projectKey,JSON.stringify(data));
  }
  list(activeId){
    if(!this.archive){
      const rows=JSON.parse(this.storage.getItem(archiveKey)??'[]');
      if(!Array.isArray(rows)||!rows.every(record))throw Error('Архив проектов повреждён.');
      const seen=new Set();
      for(const row of rows){
        if(typeof row.projectId!=='string'||!projectIdPattern.test(row.projectId)||seen.has(row.projectId))row.projectId=newId();
        seen.add(row.projectId);
      }
      this.archive=rows;
    }
    return this.archive.filter(row=>row.projectId!==activeId);
  }
  storeArchive(rows){
    this.storage.setItem(archiveKey,JSON.stringify(rows));this.archive=rows;
  }
  switchTo(current,target){
    if(this.blocked)throw Error('Сначала сохрани проект в файл. Локальное хранилище недоступно.');
    if(current.projectId===target.projectId)throw Error('Этот проект уже открыт.');
    // Validate before writing either key. Imported files are assigned a fresh ID by the caller.
    const incoming=readProject(target,this.defaults);
    const previous=structuredClone(current),archive=[previous,...this.list(current.projectId)];
    this.storeArchive(archive);
    this.save(incoming);
    if(archive.some(p=>p.projectId===incoming.projectId)){
      try{this.storeArchive(this.list(incoming.projectId));}catch{/* Hidden duplicate is removed on the next switch. */}
    }
    return incoming;
  }
  remove(id,activeId){
    if(id===activeId)throw Error('Нельзя удалить открытый проект.');
    this.storeArchive(this.list(activeId).filter(row=>row.projectId!==id));
  }
}

export function materialsCSV(rows){
  const field=value=>{
    let text=String(value).replace(/[\r\n]+/g,' ');
    if(/^\s*[=+\-@]/.test(text))text="'"+text;
    return '"'+text.replaceAll('"','""')+'"';
  };
  return '\uFEFFБлок;ID;Количество\r\n'+rows.map(([name,id,n])=>[field(name),field(id),n].join(';')).join('\r\n');
}
globalThis.StudioProjects={materialsCSV,MAX_BLOCKS,MAX_FILE_BYTES,newId,newProject,projectProfile,readProject,Workspace};

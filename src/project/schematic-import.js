// Read only Java structure templates. Never execute commands or copy arbitrary
// block entity data (inventories, books, scripts, passengers) into the project.
import {newProject,readProject,MAX_BLOCKS,MAX_FILE_BYTES} from './projects.js';
import {validItemId,setFilter,filterSpec,motorRpm} from '../simulation/block-controls.js';
import {DIRECTIONS,cellKey} from '../simulation/behavior.js';
import {decodeRustNbt} from './schematic-nbt.js';

const tooBig=()=>Error('Распакованная схематика превышает 32 МБ.');
const corrupt=()=>Error('Повреждён файл NBT или используется другой формат схематики.');
const decoder=new TextDecoder('utf-8');
async function unpack(input){
  const bytes=input instanceof Uint8Array?input:new Uint8Array(input);
  if(bytes.length>MAX_FILE_BYTES)throw tooBig();
  if(bytes[0]!==31||bytes[1]!==139)return bytes;
  const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const parts=[];let total=0;
  try{
    while(true){
      let next;
      try{next=await reader.read();}catch{throw corrupt();}
      if(next.done)break;
      total+=next.value.byteLength;
      if(total>MAX_FILE_BYTES){await reader.cancel().catch(()=>{});throw tooBig();}
      parts.push(next.value);
    }
  }finally{reader.releaseLock();}
  const result=new Uint8Array(total);let at=0;
  for(const part of parts){result.set(part,at);at+=part.length;}
  return result;
}
function decodeJs(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let at=0,remaining=1400000;
  function take(n){
    if(n<0||at+n>bytes.byteLength)throw corrupt();
    at+=n;return at-n;
  }
  const u8=()=>view.getUint8(take(1));
  const int=()=>view.getInt32(take(4));
  const text=()=>{
    const len=view.getUint16(take(2)),start=take(len);
    return decoder.decode(bytes.subarray(start,at));
  };
  function read(type,depth){
    if(depth>48||--remaining<0)throw corrupt();
    switch(type){
      case 1:return view.getInt8(take(1));
      case 2:return view.getInt16(take(2));
      case 3:return int();
      case 4:take(8);return null;
      case 5:return view.getFloat32(take(4));
      case 6:return view.getFloat64(take(8));
      case 7:take(int());return null;
      case 8:return text();
      case 9:{
        const subtype=u8(),len=int();
        if(len<0||len>remaining||len>bytes.byteLength-at||subtype>12||!subtype&&len)throw corrupt();
        const list=[];
        for(let i=0;i<len;i++)list.push(read(subtype,depth+1));
        return list;
      }
      case 10:{
        const obj=Object.create(null);let child;
        while((child=u8())!==0){
          const key=text();
          if(Object.hasOwn(obj,key))throw corrupt();
          obj[key]=read(child,depth+1);
        }
        return obj;
      }
      case 11:{
        const n=int();
        if(n===3)return [int(),int(),int()];
        take(n*4);return null;
      }
      case 12:take(int()*8);return null;
      default:throw corrupt();
    }
  }
  if(u8()!==10)throw corrupt();
  text();
  const root=read(10,0);
  if(at!==bytes.byteLength)throw corrupt();
  return root;
}

const directions=['down','up','north','south','west','east'];
function loadFilter(b,data,side,warnings){
  if(!Object.hasOwn(data,'Filter')&&!Object.hasOwn(data,'FilterAmount'))return;
  const item=data.Filter?.id,count=Number(data.FilterAmount||0);
  const filter={item:item||null,count,mode:count>0?data.UpTo?'up_to':'exactly':'any'};
  if(item==='create:filter'){
    const tag=data.Filter.tag,components=data.Filter.components;
    const rows=tag?.Items?.Items||components?.['create:filter_items'];
    if(!Array.isArray(rows)||!rows.length){warnings.add('Не удалось восстановить пустой или нестандартный список фильтра.');return;}
    filter.items=rows.map(row=>row?.item?.id||row?.id);
    filter.policy=tag?.Blacklist||components?.['create:filter_items_blacklist']?'deny':'allow';
    if(tag?.RespectNBT||components?.['create:filter_items_respect_nbt'])warnings.add('Фильтры сравнивают ID предметов без проверки дополнительных данных.');
  }else if(item==='create:attribute_filter'||item==='create:package_filter'){
    warnings.add('Условия фильтров по свойствам и посылкам нужно задать вручную.');return;
  }else if(item&&(data.Filter.tag||data.Filter.components))warnings.add('В фильтрах сохранены только ID предметов.');
  try{setFilter(b,filter,side);}catch{warnings.add('Некоторые фильтры требуют ручной настройки.');}
}
function loadSettings(b,id,data,warnings){
  if(!data||typeof data!=='object')return;
  if(id==='create:creative_motor'&&Number.isFinite(data.ScrollValue)){
    b.kinetics={rpm:motorRpm(data.ScrollValue,b.properties?.facing)};
  }
  const spec=filterSpec(id);
  if(!spec)return;
  if(spec.sided&&Array.isArray(data.Filters)){
    for(const entry of data.Filters){
      const side=directions[entry?.Side];
      if(directions.slice(2).includes(side))loadFilter(b,entry,side,warnings);
    }
  }else loadFilter(b,data,undefined,warnings);
}

// Some structures strip the controller entity. Rebuild only complete and
// contiguous start → end chains. Preserve isolated pieces as static geometry.
function restoreBelts(rows,warnings){
  const grid=new Map(rows.map(row=>[cellKey(row.block),row]));
  for(const {block:start,data} of rows){
    const {part,facing,slope='horizontal'}=start.properties;
    if(part!=='start'||!directions.slice(2).includes(facing))continue;
    const [dx,,dz]=DIRECTIONS[facing],vertical=slope==='vertical';
    const axis=slope==='sideways'?'y':dx?'z':'x';
    const controller={x:start.x,y:start.y,z:start.z};
    const dy=slope==='upward'?1:slope==='downward'?-1:0;
    for(const y of vertical?[1,-1]:[dy]){
      const chain=[start];
      for(let i=1;i<65;i++){
        const pos={x:start.x+(vertical?0:dx*i),y:start.y+y*i,z:start.z+(vertical?0:dz*i)};
        const next=grid.get(cellKey(pos)),b=next?.block,props=b?.properties;
        if(!b||b.settings?.belt||props.facing!==facing||(props.slope||'horizontal')!==slope||
          !['middle','pulley','end'].includes(props.part))break;
        if(Number.isInteger(next.data?.Index)&&next.data.Index!==i)break;
        chain.push(b);if(props.part==='end')break;
      }
      if(chain.at(-1).properties.part!=='end'||data?.Length>0&&data.Length!==chain.length)continue;
      chain.forEach((b,index)=>{
        const pulley=b.properties.part!=='middle';
        b.settings={belt:{axis,chain:'import-'+start.id,controller,index,length:chain.length,pulley,anchorKey:pulley?'shaft':null}};
      });
      break;
    }
  }
  for(const {block}of rows)if(!block.settings?.belt){
    block.settings={staticBelt:true};
    warnings.add('Неполные ремни оставлены в виде отдельных сегментов без движения.');
  }
}

const builtinVersions=new Map([[3465,'1.20.1'],[3955,'1.21.1']]);
const triple=row=>Array.isArray(row)&&row.length===3&&row.every(Number.isSafeInteger);
const empty=new Set(['minecraft:air','minecraft:cave_air','minecraft:void_air','minecraft:structure_void']);
export async function importSchematic(bytes,{name='Схематика',defaults={},profile={}}={}){
  const unpacked=await unpack(bytes),decoded=decodeRustNbt(unpacked);
  if(decoded===null)throw corrupt();
  const root=decoded??decodeJs(unpacked),palette=root.palette||root.palettes?.[0];
  if(!Array.isArray(palette)||!palette.length||!Array.isArray(root.blocks)||!triple(root.size)||root.size.some(n=>n<1))
    throw Error('Выбери Java-схематику .nbt с палитрой и списком блоков.');
  const warnings=new Set(),version=builtinVersions.get(root.DataVersion);
  if(!version)warnings.add('Версия данных NBT не распознана. Проверь выбранный профиль Minecraft.');
  if(root.palettes?.length>1)warnings.add('Использована первая палитра структуры.');
  const project=newProject(name,version&&version!==profile.minecraft?{minecraft:version}:profile);
  const aliases=new Map(Object.entries(defaults).map(([k,b])=>[b.id,k]));
  const rows=[],min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  let withData=0;
  for(const entry of root.blocks){
    if(!Number.isInteger(entry?.state)||!triple(entry.pos)||entry.pos.some((v,i)=>v<0||v>=root.size[i]))throw corrupt();
    const state=palette[entry.state];
    if(!validItemId(state?.Name))throw corrupt();
    if(empty.has(state.Name))continue;
    if(rows.length>=MAX_BLOCKS)throw Error('Слишком много блоков. Лимит проекта — 15 000.');
    const properties=state.Properties||{};
    if(typeof properties!=='object'||Array.isArray(properties)||Object.entries(properties).some(([k,v])=>
        !/^[a-z0-9_]{1,80}$/.test(k)||typeof v!=='string'||v.length>80))throw corrupt();
    for(let i=0;i<3;i++){min[i]=Math.min(min[i],entry.pos[i]);max[i]=Math.max(max[i],entry.pos[i]);}
    if(entry.nbt)withData++;
    rows.push({entry,id:state.Name,properties});
  }
  if(!rows.length)throw Error('В схематике нет блоков для постройки.');
  const size=max.map((n,i)=>n-min[i]+1);
  if(size[0]>65||size[1]>33||size[2]>65)throw Error('Габариты '+size.join(' × ')+' не помещаются в рабочую область 65 × 33 × 65.');
  const [ox,oy,oz]=min.map((v,i)=>v+(i===1?0:Math.floor(size[i]/2)));
  const belts=[];
  for(const {entry,id,properties}of rows){
    const [x,y,z]=entry.pos;
    const block={id:project.nextId++,key:aliases.get(id)||id,x:x-ox,y:y-oy,z:z-oz,rotation:0,properties:{...properties}};
    if(['x','y','z'].includes(properties.axis))block.axis=properties.axis;
    if(id==='create:belt')belts.push({block,data:entry.nbt});
    if(id.endsWith('_belt_funnel')&&properties.shape)block.manualProperties=['shape'];
    if((id==='minecraft:chest'||id==='minecraft:trapped_chest')&&properties.type)block.manualProperties=['type'];
    loadSettings(block,id,entry.nbt,warnings);
    project.blocks.push(block);
  }
  restoreBelts(belts,warnings);
  if(withData||root.entities?.length)warnings.add('Содержимое хранилищ, сущности и произвольные данные модов не переносятся.');
  return {project:readProject(project,defaults),warnings:[...warnings],size,version,
    belts:belts.filter(b=>b.block.settings?.belt?.index===0).length,
    filters:project.blocks.filter(b=>b.settings?.filter||b.settings?.filters).length,
    motors:project.blocks.filter(b=>b.kinetics?.rpm!=null).length};
}
globalThis.StudioImport={importSchematic};

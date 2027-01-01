import {blockState} from '../simulation/behavior.js';
import {settingsNBT} from '../simulation/block-controls.js';
import {encodeRustNbt} from './schematic-nbt.js';
const encoder=new TextEncoder();
class NBTWriter{
  constructor(){this.bytes=[];}
  byte(n){this.bytes.push(n&255);}
  int(n){for(const shift of [24,16,8,0])this.byte(n>>shift);}
  text(value){const bytes=encoder.encode(value);if(bytes.length>65535)throw Error('Слишком длинная строка NBT');this.byte(bytes.length>>8);this.byte(bytes.length);for(const n of bytes)this.byte(n);}
  header(type,name){this.byte(type);this.text(name);}
  string(name,value){this.header(8,name);this.text(value);}
  integer(name,value){this.header(3,name);this.int(value);}
  fields(values){
    for(const [key,tag]of Object.entries(values)){
      if(tag.type===10)this.compound(key,tag.value);
      else if(tag.type===9)this.compounds(key,tag.value,row=>this.fields(row));
      else{
        this.header(tag.type,key);
        if(tag.type===1)this.byte(tag.value);
        else if(tag.type===3)this.int(tag.value);
        else if(tag.type===8)this.text(tag.value);
        else throw Error('Неподдерживаемый тип настройки NBT');
      }
    }
  }
  compound(name,values){this.header(10,name);this.fields(values);this.byte(0);}
  ints(name,values){this.header(9,name);this.byte(3);this.int(values.length);for(const v of values)this.int(v);}
  compounds(name,rows,write){this.header(9,name);this.byte(10);this.int(rows.length);for(const row of rows){write(row);this.byte(0);}}
}
export function structureData(blocks,definitions,version){
  if(!blocks.length)throw Error('В проекте нет блоков');if(blocks.length>15000)throw Error('Превышен размер проекта');
  const palette=[],seen=new Map(),occupied=new Set(),min=['x','y','z'].map(a=>Math.min(...blocks.map(b=>b[a]))),max=['x','y','z'].map(a=>Math.max(...blocks.map(b=>b[a])));
  const entries=blocks.map(b=>{
    if(![b.x,b.y,b.z].every(Number.isInteger))throw Error('Координаты блоков должны быть целыми');const pos=[b.x-min[0],b.y-min[1],b.z-min[2]],cell=pos.join(',');if(occupied.has(cell))throw Error('Два блока занимают одну ячейку: '+cell);occupied.add(cell);
    const def=definitions[b.key],id=def?.id||b.key;if(!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)||id.includes('..'))throw Error('Неизвестный ID блока: '+b.key);
    const properties=blockState(b,def),clean=Object.fromEntries(Object.entries(properties).sort().map(([k,v])=>{if(typeof v!=='string'||v.length>80||!k.length||k.length>80)throw Error('Некорректное состояние '+id);return[k,v];}));
    const key=JSON.stringify([id,clean]);if(!seen.has(key)){seen.set(key,palette.length);palette.push({Name:id,Properties:clean});}let nbt=settingsNBT(b,def,version,properties);if(id==='create:belt'&&b.settings?.belt){const belt=b.settings.belt,c=belt.controller;nbt={id:{type:8,value:'create:belt'},Controller:{type:10,value:{X:{type:3,value:c.x-min[0]},Y:{type:3,value:c.y-min[1]},Z:{type:3,value:c.z-min[2]}}},IsController:{type:1,value:belt.index===0?1:0},Length:{type:3,value:belt.length},Index:{type:3,value:belt.index}};}return{pos,state:seen.get(key),...(nbt?{nbt}:{})};
  });
  return{DataVersion:version==='1.21.1'?3955:3465,size:max.map((v,i)=>v-min[i]+1),palette,blocks:entries,entities:[]};
}
export function encodeStructure(data){
  return encodeRustNbt(data)??encodeStructureJs(data);
}
function encodeStructureJs(data){
  const w=new NBTWriter();w.header(10,'');w.integer('DataVersion',data.DataVersion);w.ints('size',data.size);
  w.compounds('palette',data.palette,row=>{w.string('Name',row.Name);if(Object.keys(row.Properties).length){w.header(10,'Properties');for(const[k,v]of Object.entries(row.Properties))w.string(k,v);w.byte(0);}});
  w.compounds('blocks',data.blocks,row=>{w.ints('pos',row.pos);w.integer('state',row.state);if(row.nbt)w.compound('nbt',row.nbt);});w.compounds('entities',[],()=>{});w.byte(0);return Uint8Array.from(w.bytes);
}
export async function exportSchematic(blocks,definitions,version){const data=structureData(blocks,definitions,version),bytes=encodeStructure(data),stream=new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));return{bytes:new Uint8Array(await new Response(stream).arrayBuffer()),count:data.blocks.length,palette:data.palette.length};}
globalThis.StudioSchematic={structureData,encodeStructure,exportSchematic};

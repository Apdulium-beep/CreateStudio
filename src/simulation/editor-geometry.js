import {getRustCore} from './rust-core.js';

const littleEndian=new Uint8Array(new Uint16Array([1]).buffer)[0]===1;
export const MIN_GEOMETRY_BLOCKS=64;
export const MAX_GEOMETRY_BLOCKS=15000;
export const geometryCoordinate=value=>Number.isInteger(value)&&Math.abs(value)<=1_000_000;

export function geometryKernel(name){
  return littleEndian&&typeof getRustCore()?.[name]==='function';
}

export function runGeometry(name,input,outputWords,...args){
  const core=getRustCore(),kernel=core?.[name];
  if(typeof kernel!=='function')return null;
  const bytes=(input.length+outputWords)*Int32Array.BYTES_PER_ELEMENT;
  const pointer=core.core_alloc(bytes)>>>0;
  if(!pointer)return null;
  try{
    new Int32Array(core.memory.buffer,pointer,input.length).set(input);
    let status;
    try{
      status=kernel(pointer,...args);
    }catch(error){
      if(error instanceof WebAssembly.RuntimeError)return null;
      throw error;
    }
    if(status!==1)return null;
    return new Int32Array(core.memory.buffer,pointer+input.byteLength,outputWords).slice();
  }finally{
    core.core_dealloc(pointer,bytes);
  }
}

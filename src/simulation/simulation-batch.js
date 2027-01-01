import {getRustCore} from './rust-core.js';

export function hasSimulationKernel(name){
  return typeof getRustCore()?.[name]==='function';
}

export function runSimulationBatch(name,input,outputLength,...args){
  const core=getRustCore(),kernel=core?.[name];
  if(typeof kernel!=='function')return null;
  const byteLength=(input.length+outputLength)*Float64Array.BYTES_PER_ELEMENT;
  if(!byteLength||byteLength>0x7FFFFFFF)return null;
  const pointer=core.core_alloc(byteLength)>>>0;
  if(!pointer)return null;
  try{
    new Float64Array(core.memory.buffer,pointer,input.length).set(input);
    if(kernel(pointer,input.length,outputLength,...args)!==1)return null;
    return new Float64Array(core.memory.buffer,pointer+input.byteLength,outputLength).slice();
  }catch(error){
    if(error instanceof WebAssembly.RuntimeError)return null;
    throw error;
  }finally{
    core.core_dealloc(pointer,byteLength);
  }
}

// Keep coordinate addition in the same range as Rust's signed grid keys.
export function integerGridPosition({x,y,z}){
  return [x,y,z].every(n=>Number.isInteger(n)&&n>=-2147483632&&n<=2147483631);
}

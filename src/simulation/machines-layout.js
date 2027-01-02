import {hasSimulationKernel,runSimulationBatch} from './simulation-batch.js';

export const MIN_MACHINES_FOR_WASM=12;

// Grid coordinates fit signed i32 with room for relative offsets and differences.
function gridCoordinate(value){
  return Number.isInteger(value)&&Math.abs(value)<=1_000_000_000;
}

export function compileMachinesLayout(transport,machines){
  const {saws,chains,grid,blocks}=transport??{};
  if(machines.size+(saws?.size??0)<MIN_MACHINES_FOR_WASM||!hasSimulationKernel('machines_layout')||
    !saws||!chains||!grid||!blocks||grid.size!==blocks.size)return null;
  const chainList=[...chains.values()],heads=[...machines.values()],sawList=[...saws.values()];
  const cells=[...grid.values()];
  let length=4+3*cells.length+3*heads.length+5*sawList.length;
  for(const chain of chainList)length+=1+chain.length*3;
  const input=new Float64Array(length);
  input.set([cells.length,heads.length,sawList.length,chainList.length]);
  let cursor=4;
  function position({x,y,z}){
    input[cursor++]=x;input[cursor++]=y;input[cursor++]=z;
  }
  for(const b of cells){
    if(blocks.get(b.id)!==b||!gridCoordinate(b.x)||!gridCoordinate(b.y)||!gridCoordinate(b.z))return null;
    position(b);
  }
  for(const {block} of heads)position(block);
  for(const {block,travel} of sawList){
    position(block);
    input[cursor++]=travel[0];input[cursor++]=travel[2];
  }
  for(const chain of chainList){
    input[cursor++]=chain.length;
    for(const belt of chain){
      if(blocks.get(belt.id)!==belt)return null;
      position(belt);
    }
  }
  const fixed=heads.length+2*(sawList.length+chainList.length);
  const result=runSimulationBatch('machines_layout',input,fixed+1+3*heads.length);
  if(!result)return null;
  const depots=new Map(),outputs=new Map(),inlets=new Map(),gates=new Map();
  cursor=0;
  for(const {block} of heads)depots.set(block.id,cells[result[cursor++]]);
  for(const {block} of sawList)outputs.set(block.id,[cells[result[cursor++]],cells[result[cursor++]]]);
  for(const chain of chainList){
    inlets.set(chain,[sawList[result[cursor++]],sawList[result[cursor++]]]);
    gates.set(chain,[]);
  }
  const hits=result[cursor++];
  for(let i=0;i<hits;i++){
    const chain=chainList[result[cursor++]],machine=heads[result[cursor++]],index=result[cursor++];
    gates.get(chain).push({machine,index});
  }
  return {depots,outputs,inlets,gates};
}

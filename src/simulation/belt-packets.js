import {getRustCore} from './rust-core.js';

export const BELT_PACKET_GAP=.45;
export const POSITION_EPSILON=1e-9;

const MAX_PACKETS=256;
const MAX_GATES=64;
const EMPTY_PACKET=2;
const HELD_PACKET=1;
// Keep these offsets in sync with BeltQueue in rust-core/src/transport.rs.
const ORDER_OFFSET=MAX_PACKETS*8;
const PACKET_OFFSET=ORDER_OFFSET+MAX_PACKETS*4;
const GATE_OFFSET=PACKET_OFFSET+MAX_PACKETS*4;
const QUEUE_BYTES=GATE_OFFSET+MAX_GATES*4;
let queueScratch;

function refreshQueueViews(scratch){
  const {core,ptr}=scratch,buffer=core.memory.buffer;
  if(scratch.buffer===buffer)return;
  scratch.buffer=buffer;
  scratch.positions=new Float64Array(buffer,ptr,MAX_PACKETS);
  scratch.order=new Uint32Array(buffer,ptr+ORDER_OFFSET,MAX_PACKETS);
  scratch.flags=new Uint32Array(buffer,ptr+PACKET_OFFSET,MAX_PACKETS);
  scratch.gates=new Uint32Array(buffer,ptr+GATE_OFFSET,MAX_GATES);
}

function borrowQueueScratch(core){
  if(queueScratch?.busy)return null;
  if(!queueScratch){
    // The core is shared for the lifetime of the renderer.
    let ptr;
    try{
      ptr=core.core_alloc(QUEUE_BYTES)>>>0;
    }catch(error){
      if(error instanceof WebAssembly.RuntimeError)return null;
      throw error;
    }
    if(!ptr)return null;
    queueScratch={core,ptr,busy:false};
  }
  refreshQueueViews(queueScratch);
  queueScratch.busy=true;
  return queueScratch;
}

export function moveUninterruptedBelt(packets,step,limit,sign){
  const count=packets.length;
  if(count<24||count>MAX_PACKETS||!Number.isFinite(step))return false;
  const core=getRustCore();
  const move=core?.transport_move_batch;
  if(typeof move!=='function')return false;
  const scratch=borrowQueueScratch(core);
  if(!scratch)return false;
  try{
    const {ptr,positions}=scratch;
    for(let i=0;i<count;i++){
      const packet=packets[i];
      if(!packet.count||!Number.isFinite(packet.position))return false;
      positions[i]=packet.position;
    }
    if(move(ptr,count,step,limit,sign)!==1)return false;
    refreshQueueViews(scratch);
    const next=scratch.positions;
    for(let i=0;i<count;i++){
      const packet=packets[i];
      packet.status=stationaryBeltPacket(packet.position,next[i])?'queued':'moving';
      packet.position=next[i];
    }
    return true;
  }catch(error){
    if(error instanceof WebAssembly.RuntimeError)return false;
    throw error;
  }finally{
    scratch.busy=false;
  }
}

export function moveGatedBelt(packets,devices,step,limit,sign,saw,interact){
  const count=packets.length,gates=devices.positions;
  // Dense groups of devices offer little room to batch between interactions.
  if(count<16||count>MAX_PACKETS||!gates||gates.length>MAX_GATES||
    gates.length*(1+Math.abs(step))>count/3||!Number.isFinite(step))return false;
  const core=getRustCore(),move=core?.transport_move_gated;
  if(typeof move!=='function')return false;
  const scratch=borrowQueueScratch(core);
  if(!scratch)return false;
  try{
    const {ptr}=scratch;
    scratch.gates.set(gates);
    const held=heldBeltPackets(devices.machines);
    for(let i=0;i<count;i++){
      const packet=packets[i];
      if(!Number.isFinite(packet.position))return false;
      scratch.positions[i]=packet.position;
      scratch.flags[i]=!packet.count?EMPTY_PACKET:held?.has(packet)?HELD_PACKET:0;
    }

    let sorted,cursor=0,ahead=NaN;
    while(cursor<count){
      let end;
      try{
        end=move(ptr,count,gates.length,cursor,step,limit,sign,+saw,ahead);
      }catch(error){
        if(!(error instanceof WebAssembly.RuntimeError))throw error;
        end=-1;
      }
      if(end<cursor||end>count){
        if(!cursor)return false;
        // Earlier device interactions have committed. Finish from their result.
        for(let i=cursor;i<count;i++){
          const packet=sorted[i];
          if(!packet.count)continue;
          interact(sorted,i,moveBeltPacket(packet.position,step,limit,sign,Number.isNaN(ahead)?undefined:ahead));
          if(packet.count)ahead=packet.position;
        }
        return true;
      }
      refreshQueueViews(scratch);
      const {positions,order}=scratch;
      for(;cursor<end;cursor++){
        const index=order[cursor],packet=packets[index];
        if(!packet.count)continue;
        const next=positions[index];
        packet.status=stationaryBeltPacket(packet.position,next)?'queued':'moving';
        packet.position=next;
        ahead=next;
      }
      if(cursor===count)return true;
      if(!sorted){
        sorted=new Array(count);
        for(let i=0;i<count;i++)sorted[i]=packets[order[i]];
      }
      const packet=sorted[cursor];
      interact(sorted,cursor,positions[order[cursor]]);
      if(packet.count)ahead=packet.position;
      // Exact intake can consume the current packet and consecutive followers.
      if(!packet.count){
        refreshQueueViews(scratch);
        const {flags,order}=scratch;
        flags[order[cursor]]=EMPTY_PACKET;
        for(let i=cursor+1;i<count&&!sorted[i].count;i++)flags[order[i]]=EMPTY_PACKET;
      }
      cursor++;
    }
    return true;
  }finally{
    scratch.busy=false;
  }
}

export function heldBeltPackets(machines){
  let held;
  for(const machine of machines){
    if(machine.job?.packet)(held??=new Set()).add(machine.job.packet);
  }
  return held;
}

export function beltTravelSpeed(rpm,facingSign){
  return rpm/24*facingSign;
}

export function beltTravelLimit(length,sign){
  return sign>0?length-.55:-BELT_PACKET_GAP;
}

export function moveBeltPacket(old,step,limit,sign,ahead){
  const desired=sign>0?Math.min(limit,old+step):Math.max(limit,old+step);
  if(ahead===undefined)return desired;
  return old+sign*Math.max(0,Math.min((desired-old)*sign,(ahead-old)*sign-BELT_PACKET_GAP));
}

export function reachesBeltPosition(index,old,next,sign){
  return (index-old)*sign>=-POSITION_EPSILON&&(index-next)*sign<=POSITION_EPSILON;
}

export function reachesAnyBeltPosition(indices,old,next,sign){
  const low=sign>0?old:next,high=sign>0?next:old;
  let first=0,last=indices.length;
  while(first<last){
    const middle=(first+last)>>>1;
    if(indices[middle]-low < -POSITION_EPSILON)first=middle+1;
    else last=middle;
  }
  return first<indices.length&&indices[first]-high<=POSITION_EPSILON;
}

export function touchingBeltPacket(front,position,sign){
  const gap=(front-position)*sign;
  return !(gap<=0||gap>BELT_PACKET_GAP+POSITION_EPSILON);
}

export function overlapsBeltPacket(position,previous,next){
  const gap=BELT_PACKET_GAP-POSITION_EPSILON;
  return position>Math.min(previous,next)-gap&&position<Math.max(previous,next)+gap;
}

export function stationaryBeltPacket(old,next){
  return Math.abs(next-old)<POSITION_EPSILON;
}

export function interpolateBeltPacket(previous,position,alpha){
  return previous+(position-previous)*alpha;
}

import {getRustCore} from './rust-core.js';

export const BELT_PACKET_GAP=.45;
export const POSITION_EPSILON=1e-9;

export function moveUninterruptedBelt(packets,step,limit,sign){
  if(packets.length<64||packets.length>256||!Number.isFinite(step))return false;
  const core=getRustCore();
  if(typeof core?.transport_move_batch!=='function')return false;
  const count=packets.length,bytes=count*Float64Array.BYTES_PER_ELEMENT,ptr=core.core_alloc(bytes)>>>0;
  if(!ptr)return false;
  try{
    const positions=new Float64Array(core.memory.buffer,ptr,count);
    for(let i=0;i<count;i++){
      const packet=packets[i];
      if(!packet.count||!Number.isFinite(packet.position))return false;
      positions[i]=packet.position;
    }
    if(core.transport_move_batch(ptr,count,step,limit,sign)!==1)return false;
    const next=new Float64Array(core.memory.buffer,ptr,count);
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
    core.core_dealloc(ptr,bytes);
  }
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

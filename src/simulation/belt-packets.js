export const BELT_PACKET_GAP=.45;
export const POSITION_EPSILON=1e-9;

export function reachesBeltPosition(index,old,next,sign){
  return (index-old)*sign>=-POSITION_EPSILON&&(index-next)*sign<=POSITION_EPSILON;
}

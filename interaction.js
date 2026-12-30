export const AXIAL_BLOCKS = new Set(['gear','largegear','shaft']);
export const AXES = ['x','y','z'];
export function axisOf(block){
  if(AXES.includes(block.axis))return block.axis;
  // Preserve the pose of projects saved before explicit rotation axes existed.
  if(block.key==='shaft')return (block.rotation||0)%2?'z':'x';
  if(block.key==='gear'||block.key==='largegear')return (block.rotation||0)%2?'x':'z';
  return null;
}
export function faceStep(normal){
  const axis=AXES.reduce((best,a)=>Math.abs(normal[a])>Math.abs(normal[best])?a:best,'x');
  return {x:0,y:0,z:0,[axis]:normal[axis]<0?-1:1};
}
export function adjacentCell(block,normal){const step=faceStep(normal);return {x:block.x+step.x,y:block.y+step.y,z:block.z+step.z};}
export function placementAxis(key,target,normal){
  if(!AXIAL_BLOCKS.has(key))return null;
  if(target&&AXIAL_BLOCKS.has(target.key))return axisOf(target);
  if(target&&(target.key==='press'||target.key==='motor'))return (target.rotation||0)%2?'x':'z';
  const step=faceStep(normal);return AXES.find(a=>step[a]!==0)||'y';
}
export function nextAxis(axis){return AXES[(AXES.indexOf(axis)+1)%AXES.length];}
export function pointerMode(button,hasHandle=false){return button===2?'orbit':button===1?'pan':button===0?(hasHandle?'transform':'click'):null;}
export function handleClickStep(handle,reverse=false){return (handle.mode==='move'?handle.sign||1:1)*(reverse?-1:1);}
export function panTarget(target,right,up,dx,dy,unitsPerPixel){
  return Object.fromEntries(AXES.map(a=>[a,target[a]-right[a]*dx*unitsPerPixel+up[a]*dy*unitsPerPixel]));
}
globalThis.StudioInteraction={AXIAL_BLOCKS,AXES,axisOf,faceStep,adjacentCell,placementAxis,nextAxis,pointerMode,handleClickStep,panTarget};

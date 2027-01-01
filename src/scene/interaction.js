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
  if(target&&(target.key==='press'||target.key==='motor')){
    const facing=target.properties?.facing||target.properties?.horizontal_facing;
    if(facing)return ['east','west'].includes(facing)?'x':['up','down'].includes(facing)?'y':'z';
    return (target.rotation||0)%2?'x':'z';
  }
  const step=faceStep(normal);return AXES.find(a=>step[a]!==0)||'y';
}
export function nextAxis(axis){return AXES[(AXES.indexOf(axis)+1)%AXES.length];}
export function pointerMode(button,hasHandle=false){return button===2?'orbit':button===1?'pan':button===0?(hasHandle?'transform':'click'):null;}
export function handleClickStep(handle,reverse=false){return (handle.mode==='move'?handle.sign||1:1)*(reverse?-1:1);}
export function panTarget(target,right,up,dx,dy,unitsPerPixel){
  return Object.fromEntries(AXES.map(a=>[a,target[a]-right[a]*dx*unitsPerPixel+up[a]*dy*unitsPerPixel]));
}
export const clampZoom=value=>Math.max(.06,Math.min(4,value));
export const halfViewHeight=aspect=>Math.max(4.4,6.1/aspect);
export function defaultCamera(){return {yaw:-.68,pitch:.53,zoom:1,target:{x:0,y:1.35,z:0}};}
export function readCamera(view){
  const c=view?.camera;
  if(!c||![c.yaw,c.pitch,c.zoom].every(Number.isFinite)||!AXES.every(a=>Number.isFinite(c.target?.[a])&&Math.abs(c.target[a])<=120))return null;
  return {yaw:c.yaw%(2*Math.PI),pitch:Math.max(.08,Math.min(Math.PI/2,c.pitch)),zoom:clampZoom(c.zoom),target:{x:c.target.x,y:c.target.y,z:c.target.z}};
}
export function cameraBasis({yaw,pitch}){
  const s=Math.sin(yaw),c=Math.cos(yaw),sp=Math.sin(pitch),cp=Math.cos(pitch);
  return {right:{x:-c,y:0,z:s},up:{x:s*sp,y:cp,z:c*sp}};
}
// Project occupied unit cells, not the entire axis-aligned bounding cuboid. This
// gives a tight fit even for long diagonal belts and ignores invisible layers.
export function fitCamera(blocks,hidden,view,width,height,definitions={}){
  if(!(width>0&&height>0))return null;
  const {right,up}=cameraBasis(view),box=[Infinity,-Infinity,Infinity,-Infinity];
  const center={x:0,y:0,z:0};let n=0;
  for(const block of blocks){
    if(hidden.has(block.y))continue;
    const {x,z}=block,y=block.y+.5;n++;center.x+=x;center.y+=y;center.z+=z;
    const radius=block.key==='largegear'||definitions[block.key]?.id?.includes('large_cogwheel')?1:.5;
    const u=x*right.x+z*right.z,v=x*up.x+y*up.y+z*up.z;
    const du=(Math.abs(right.x)+Math.abs(right.z))*radius,dv=(Math.abs(up.x)+Math.abs(up.y)+Math.abs(up.z))*radius;
    box[0]=Math.min(box[0],u-du);box[1]=Math.max(box[1],u+du);
    box[2]=Math.min(box[2],v-dv);box[3]=Math.max(box[3],v+dv);
  }
  if(!n)return null;
  for(const a of AXES)center[a]/=n;
  const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
  const dx=(box[0]+box[1])/2-dot(center,right),dy=(box[2]+box[3])/2-dot(center,up);
  const target=Object.fromEntries(AXES.map(a=>[a,center[a]+dx*right[a]+dy*up[a]]));
  const aspect=width/height,h=2*halfViewHeight(aspect);
  const usableX=1-2*Math.min(.12,Math.max(24,width*.06)/width);
  const usableY=1-2*Math.min(.22,Math.max(76,height*.09)/height);
  const zoom=clampZoom(Math.min(usableX*aspect*h/(box[1]-box[0]),usableY*h/(box[3]-box[2])));
  return {target,zoom,yaw:view.yaw,pitch:view.pitch};
}
export function zoomAt(view,value,x,y,width,height){
  const zoom=clampZoom(value);
  if(!(width>0&&height>0))return {...view,zoom};
  const {right,up}=cameraBasis(view);
  const change=2*halfViewHeight(width/height)*(1/view.zoom-1/zoom)/height;
  const target=panTarget(view.target,right,up,width/2-x,height/2-y,change);
  return {...view,target,zoom};
}
globalThis.StudioInteraction={AXIAL_BLOCKS,AXES,axisOf,faceStep,adjacentCell,placementAxis,nextAxis,pointerMode,handleClickStep,panTarget,defaultCamera,readCamera,fitCamera,zoomAt,clampZoom};

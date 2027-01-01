import test from 'node:test';
import assert from 'node:assert/strict';
import {pointerMode,handleClickStep,defaultCamera,fitCamera,zoomAt,cameraBasis,halfViewHeight,readCamera} from '../src/scene/interaction.js';

test('right mouse orbits, middle mouse pans, left mouse selects or manipulates',()=>{assert.equal(pointerMode(2),'orbit');assert.equal(pointerMode(2,true),'orbit');assert.equal(pointerMode(1),'pan');assert.equal(pointerMode(0),'click');assert.equal(pointerMode(0,true),'transform');assert.equal(pointerMode(3),null);});
test('clicking negative arrows moves negatively without needing a modifier',()=>{for(const axis of ['x','y','z'])for(const sign of [-1,1]){assert.equal(handleClickStep({mode:'move',axis,sign}),sign);assert.equal(handleClickStep({mode:'move',axis,sign},true),-sign);}assert.equal(handleClickStep({mode:'rotate',axis:'x'}),1);assert.equal(handleClickStep({mode:'rotate',axis:'x'},true),-1);});
import {axisOf,adjacentCell,placementAxis,nextAxis,faceStep} from '../src/scene/interaction.js';

test('placing on side faces preserves height without needing a supporting block',()=>{
  const target={key:'stone',x:-2,y:12,z:4};assert.deepEqual(adjacentCell(target,{x:1,y:0,z:0}),{x:-1,y:12,z:4});assert.deepEqual(adjacentCell(target,{x:0,y:0,z:-1}),{x:-2,y:12,z:3});assert.deepEqual(adjacentCell(target,{x:0,y:-1,z:0}),{x:-2,y:11,z:4});
});
test('new kinetic blocks align to a surface or to a neighbouring kinetic axis',()=>{
  assert.equal(placementAxis('gear',{key:'stone'},{x:1,y:0,z:0}),'x');assert.equal(placementAxis('gear',null,{x:0,y:1,z:0}),'y');assert.equal(placementAxis('largegear',{key:'gear',axis:'z'},{x:1,y:0,z:0}),'z');assert.equal(placementAxis('shaft',{key:'press',rotation:1},{x:0,y:1,z:0}),'x');assert.equal(placementAxis('stone',{key:'gear',axis:'x'},{x:1,y:0,z:0}),null);
});
test('old projects retain their shaft and gear poses, and R cycles all three axes',()=>{
  assert.equal(axisOf({key:'shaft',rotation:0}),'x');assert.equal(axisOf({key:'shaft',rotation:1}),'z');assert.equal(axisOf({key:'gear',rotation:0}),'z');assert.equal(axisOf({key:'gear',rotation:1}),'x');assert.equal(axisOf({key:'gear',axis:'y',rotation:1}),'y');assert.equal(nextAxis(nextAxis(nextAxis('x'))),'x');
});
test('slanted detail faces snap placement to a single adjacent grid cell',()=>{
  assert.deepEqual(faceStep({x:.71,y:.69,z:0}),{x:1,y:0,z:0});assert.deepEqual(faceStep({x:.2,y:-.9,z:.1}),{x:0,y:-1,z:0});
});

test('camera fit follows only visible blocks, including top view',()=>{
  const front={x:15,y:1,z:20},far={x:-25,y:2,z:-25},view=defaultCamera();
  assert.equal(fitCamera([front],new Set([1]),view,990,700),null);
  const a=fitCamera([front],new Set(),view,990,700);
  assert.deepEqual(fitCamera([front,far],new Set([2]),view,990,700),a);
  assert.ok(a.zoom>fitCamera([front,far],new Set(),view,990,700).zoom);
  const flat=fitCamera([front,far],new Set(),{...view,pitch:Math.PI/2,yaw:0},1200,650);
  assert.equal(flat.target.x,-5);assert.equal(flat.target.z,-2.5);
  assert.deepEqual(readCamera({camera:flat}),flat);
  assert.equal(readCamera({camera:{...a,target:{x:1,y:2,z:Infinity}}}),null);
});
test('orthographic zoom leaves the world point under the pointer in place up to the zoom limit',()=>{
  const view=defaultCamera(),{right,up}=cameraBasis(view),w=1175,h=644,x=901,y=503;
  const point=c=>['x','y','z'].map(a=>c.target[a]+
    ((x-w/2)*right[a]+(h/2-y)*up[a])*2*halfViewHeight(w/h)/(c.zoom*h));
  for(const z of [.01,.45,1.3,9]){
    const next=zoomAt(view,z,x,y,w,h);
    assert.ok(point(next).every((v,i)=>Math.abs(v-point(view)[i])<1e-10));
    assert.ok(next.zoom>=.06&&next.zoom<=4);
  }
});

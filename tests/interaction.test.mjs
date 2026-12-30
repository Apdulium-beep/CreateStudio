import test from 'node:test';
import assert from 'node:assert/strict';
import {pointerMode,handleClickStep} from '../interaction.js';

test('right mouse orbits, middle mouse pans, left mouse selects or manipulates',()=>{assert.equal(pointerMode(2),'orbit');assert.equal(pointerMode(2,true),'orbit');assert.equal(pointerMode(1),'pan');assert.equal(pointerMode(0),'click');assert.equal(pointerMode(0,true),'transform');assert.equal(pointerMode(3),null);});
test('clicking negative arrows moves negatively without needing a modifier',()=>{for(const axis of ['x','y','z'])for(const sign of [-1,1]){assert.equal(handleClickStep({mode:'move',axis,sign}),sign);assert.equal(handleClickStep({mode:'move',axis,sign},true),-sign);}assert.equal(handleClickStep({mode:'rotate',axis:'x'}),1);assert.equal(handleClickStep({mode:'rotate',axis:'x'},true),-1);});
import {axisOf,adjacentCell,placementAxis,nextAxis,faceStep} from '../interaction.js';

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

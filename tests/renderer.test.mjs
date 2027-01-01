import test from 'node:test';
import assert from 'node:assert/strict';
import {packs} from './fixtures/models.mjs';
import * as THREE from 'three';
import { Studio3D,blockMatrixFor,animatedPartMatrix } from '../src/scene/scene3d.js';
import { adjacentCell } from '../src/scene/interaction.js';
import {ModelOutline,visibleSurface} from '../src/scene/model-outline.js';

test('a press stroke also stops on depot and full block surfaces',()=>{for(const key of ['depot','stone']){const renderer=fixture(),press={id:1,key:'press',x:0,y:3,z:0};renderer.sync([press,{id:2,key,x:0,y:1,z:0}],new Set(),1);const ray=new THREE.Raycaster(new THREE.Vector3(0,2.1,0),new THREE.Vector3(0,-1,0)),support=ray.intersectObjects(renderer.instances,false).find(h=>h.object.userData.blockIds[h.instanceId]===2);assert.ok(support);renderer.animate(new Map(),{blocks:new Map()},new Map([[1,{stroke:1}]]));let bottom=Infinity;for(const batch of renderer.animationBatches.filter(b=>b.motions.some(m=>m.kind==='press'))){const matrix=new THREE.Matrix4();batch.mesh.getMatrixAt(0,matrix);bottom=Math.min(bottom,batch.mesh.geometry.boundingBox.clone().applyMatrix4(matrix).min.y);}assert.ok(Math.abs(bottom-support.point.y)<1e-5,key);}});
test('model outlines follow the shaft mesh and its live instance transform, leaving empty cell corners clear',()=>{const renderer=fixture(),block={id:1,key:'shaft',axis:'z',x:0,y:0,z:0};renderer.sync([block],new Set(),1);const outline=new ModelOutline(renderer.world);outline.update(renderer.instances,1);assert.ok(outline.lines.length);renderer.world.updateMatrixWorld(true);const box=new THREE.Box3().setFromObject(outline.root);assert.ok(box.max.x-box.min.x<.3);const ray=new THREE.Raycaster(new THREE.Vector3(.4,.9,-3),new THREE.Vector3(0,0,1));assert.equal(ray.intersectObjects(renderer.instances,false).length,0);const line=outline.lines[0],matrix=new THREE.Matrix4().makeTranslation(3,4,5);line.mesh.setMatrixAt(line.index,matrix);outline.update(renderer.instances,1);assert.ok(line.line.matrix.equals(matrix));outline.clear();assert.equal(outline.root.children.length,0);});
test('transparent texture pixels do not intercept a geometry hit',()=>{const texture=new THREE.DataTexture(new Uint8Array([255,255,255,0,255,255,255,255]),2,1),material=new THREE.MeshBasicMaterial({map:texture,alphaTest:.1}),object=new THREE.Mesh(new THREE.PlaneGeometry(),material);assert.equal(visibleSurface({object,uv:new THREE.Vector2(.25,.5)}),false);assert.equal(visibleSurface({object,uv:new THREE.Vector2(.75,.5)}),true);});
test('a powered idle press stays still and a full stroke ends exactly at the belt surface',()=>{const renderer=fixture(),press={id:1,key:'press',x:0,y:3,z:0};renderer.sync([press,{id:2,key:'belt',x:0,y:1,z:0}],new Set(),1);const batches=renderer.animationBatches.filter(b=>b.motions.some(m=>m.kind==='press')),before=batches.map(b=>Array.from(b.mesh.instanceMatrix.array));renderer.animate(new Map([[1,1000]]),{blocks:new Map([[1,{axis:'z'}]])});batches.forEach((b,i)=>assert.deepEqual(Array.from(b.mesh.instanceMatrix.array),before[i]));renderer.animate(new Map([[1,2000]]),{blocks:new Map([[1,{axis:'z'}]])},new Map([[1,{stroke:1}]]));let bottom=Infinity;for(const b of batches){b.mesh.geometry.computeBoundingBox();const matrix=new THREE.Matrix4();b.mesh.getMatrixAt(0,matrix);bottom=Math.min(bottom,b.mesh.geometry.boundingBox.clone().applyMatrix4(matrix).min.y);}assert.ok(Math.abs(bottom-1.8125)<1e-5);});
test('belt surfaces scroll independently per instance without moving their geometry or static casing',()=>{const renderer=fixture(),blocks=[{id:1,key:'belt',x:0,y:1,z:0},{id:2,key:'belt',x:1,y:1,z:0},{id:3,key:'casing',x:0,y:0,z:0}];renderer.sync(blocks,new Set(),1);const scrolling=renderer.instances.filter(m=>m.geometry.getAttribute('studioBeltOffset'));assert.ok(scrolling.length);const before=renderer.instances.map(m=>Array.from(m.instanceMatrix.array));renderer.animate(new Map([[1,Math.PI],[2,-Math.PI*2]]),{blocks:new Map([[1,{axis:'z'}],[2,{axis:'z'}]])});renderer.instances.forEach((m,i)=>{if(!renderer.animationBatches.some(b=>b.mesh===m&&b.motions.some(m=>m.kind==='spin')))assert.deepEqual(Array.from(m.instanceMatrix.array),before[i]);});for(const mesh of scrolling){const offset=mesh.geometry.getAttribute('studioBeltOffset');for(let i=0;i<mesh.count;i++)assert.equal(Math.abs(offset.getX(i)),mesh.userData.blockIds[i]===1?.25:.5);const shader={vertexShader:'#include <common>\n#include <uv_vertex>'};mesh.material.onBeforeCompile(shader);assert.match(shader.vertexShader,/attribute float studioBeltOffset/);assert.match(shader.vertexShader,/vMapUv.y \+= studioBeltOffset/);}renderer.clearInstances();assert.equal(renderer.instances.length,0);});
const keys=['press','gear','largegear','shaft','belt','belt:start','belt:end','casing','depot','funnel','motor','glass','stone','chest'];
function fixture(version='1.20.1'){
  const renderer=Object.create(Studio3D.prototype);
  Object.assign(renderer,{version,pack:structuredClone(packs[version]),templates:new Map(),materials:new Map(),textures:new Map(),instances:[],signature:'',world:new THREE.Scene(),modelRoot:new THREE.Group(),raycaster:new THREE.Raycaster(),pointer:new THREE.Vector2(),camera:new THREE.PerspectiveCamera(45,1,.1,100),width:500,height:500});
  renderer.world.add(renderer.modelRoot);return renderer;
}
for(const version of Object.keys(packs)){
  test(`${version}: synthetic fixture faces reference valid textures`,()=>{
    const pack=packs[version];assert.equal(Object.keys(pack.models).length,18);
    for(const model of Object.values(pack.models))for(const element of model.elements)for(const face of Object.values(element.faces)){
      assert.ok(pack.textures[face.texture],`Missing texture ${face.texture}`);assert.ok(!face.texture.startsWith('#'));
    }
    for(const texture of Object.values(pack.textures)){const png=Buffer.from(texture.uri.split(',')[1],'base64');assert.equal(png.toString('hex',0,8),'89504e470d0a1a0a');assert.ok(texture.frameHeight>0&&texture.frameHeight<=texture.height);}
  });
  test(`${version}: every model adapter has finite geometry, UVs and outward normals`,()=>{
    const renderer=fixture(version);
    for(const key of keys){let triangles=0;renderer.template(key).traverse(mesh=>{
      if(!mesh.isMesh)return;const geometry=mesh.geometry;const pos=geometry.getAttribute('position'),normal=geometry.getAttribute('normal'),uv=geometry.getAttribute('uv');
      assert.ok(pos.count>0,key);assert.ok([...pos.array,...normal.array,...uv.array].every(Number.isFinite),key);
      assert.equal(mesh.material.depthTest,true);assert.equal(mesh.material.depthWrite,true);assert.equal(mesh.material.transparent,false);
      for(let i=0;i<pos.count;i+=3){const a=new THREE.Vector3().fromBufferAttribute(pos,i),b=new THREE.Vector3().fromBufferAttribute(pos,i+1),c=new THREE.Vector3().fromBufferAttribute(pos,i+2),n=new THREE.Vector3().fromBufferAttribute(normal,i);const cross=b.sub(a).cross(c.sub(a));if(cross.length()>1e-8)assert.ok(cross.normalize().dot(n)>.999,`Incorrect winding in ${key}`);triangles++;}
    });assert.ok(triangles>=12,`${key}: incomplete mesh`);}
  });
}
test('stone cube bounds are exactly one Minecraft block, including its bottom face',()=>{
  const renderer=fixture(),model=renderer.template('stone'),box=new THREE.Box3().setFromObject(model);assert.deepEqual(box.min.toArray(),[-.5,0,-.5]);assert.deepEqual(box.max.toArray(),[.5,1,.5]);
  renderer.sync([{id:1,key:'stone',x:0,y:0,z:0}],new Set());renderer.camera.position.set(0,-5,0);renderer.camera.up.set(0,0,1);renderer.camera.lookAt(0,.5,0);renderer.camera.updateMatrixWorld();assert.equal(renderer.hit(250,250),1);
});
test('press includes a separate head below the gearbox; shafts follow their explicit axis',()=>{
  const renderer=fixture(),press=new THREE.Box3().setFromObject(renderer.template('press'));assert.ok(press.min.y<-.5);assert.ok(press.max.y>=1);
  for(const axis of ['x','y','z']){const shaft=new THREE.Box3().setFromObject(renderer.template('shaft')).applyMatrix4(blockMatrixFor({key:'shaft',axis,x:0,y:0,z:0}));const size=shaft.getSize(new THREE.Vector3());assert.ok(size[axis]>.99);for(const other of ['x','y','z'].filter(a=>a!==axis))assert.ok(size[other]<.3);}
});
test('picking remains correct around a full orbit and three elevations',()=>{
  const renderer=fixture();renderer.sync([{id:7,key:'stone',x:0,y:0,z:0,rotation:1}],new Set());
  for(const pitch of [.2,.6,1.2])for(let step=0;step<72;step++){
    const yaw=step*Math.PI/36;renderer.camera.position.set(Math.sin(yaw)*Math.cos(pitch)*6,.5+Math.sin(pitch)*6,Math.cos(yaw)*Math.cos(pitch)*6);renderer.camera.lookAt(0,.5,0);renderer.camera.updateMatrixWorld();assert.equal(renderer.hit(250,250),7,`yaw ${yaw}, pitch ${pitch}`);
  }
});
test('nearest geometry wins from either side and hidden layers do not intercept picks',()=>{
  const renderer=fixture();const blocks=[{id:1,key:'stone',x:0,y:0,z:0},{id:2,key:'stone',x:0,y:0,z:2}];renderer.sync(blocks,new Set());
  renderer.camera.position.set(0,.5,-5);renderer.camera.lookAt(0,.5,1);renderer.camera.updateMatrixWorld();assert.equal(renderer.hit(250,250),1);
  renderer.camera.position.set(0,.5,6);renderer.camera.lookAt(0,.5,1);renderer.camera.updateMatrixWorld();assert.equal(renderer.hit(250,250),2);
  renderer.sync(blocks,new Set([0]));assert.equal(renderer.instances.length,0);assert.equal(renderer.hit(250,250),null);
});
test('repeated blocks use instancing and cached geometry instead of individual draw meshes',()=>{
  const renderer=fixture(),blocks=[];for(let x=0;x<20;x++)for(let z=0;z<20;z++)blocks.push({id:x*20+z,key:'stone',x,y:0,z,rotation:0});renderer.sync(blocks,new Set());assert.equal(renderer.instances.length,1);assert.equal(renderer.instances[0].count,400);const instance=renderer.instances[0];renderer.sync(blocks,new Set());assert.equal(renderer.instances[0],instance);
});
test('picking returns all six world-space faces, including rotated blocks at height',()=>{
  const renderer=fixture(),block={id:9,key:'stone',x:2,y:5,z:-3,rotation:1};renderer.sync([block],new Set());const center=new THREE.Vector3(2,5.5,-3);
  for(const axis of ['x','y','z'])for(const sign of [-1,1]){
    const normal={x:0,y:0,z:0,[axis]:sign};renderer.camera.up.set(0,axis==='y'?0:1,axis==='y'?1:0);renderer.camera.position.copy(center).addScaledVector(new THREE.Vector3(normal.x,normal.y,normal.z),5);renderer.camera.lookAt(center);renderer.camera.updateMatrixWorld();
    const hit=renderer.pick(250,250);assert.equal(hit.id,9);assert.deepEqual(hit.normal,normal);const placement=adjacentCell(block,hit.normal);assert.equal(placement[axis],block[axis]+sign);if(axis!=='y')assert.equal(placement.y,5,'side placement must remain suspended at the same height');
  }
});
test('kinetic block axes preserve the block center and agree with the shaft direction',()=>{
  for(const key of ['gear','largegear','shaft'])for(const axis of ['x','y','z']){
    const matrix=blockMatrixFor({key,axis,x:4,y:3,z:-2,rotation:1});const direction=new THREE.Vector3(0,1,0).transformDirection(matrix);assert.ok(direction[axis]>.9999);const center=new THREE.Vector3(0,.5,0).applyMatrix4(matrix);assert.ok(center.distanceTo(new THREE.Vector3(4,3.5,-2))<1e-8);
  }
});
test('camera panning follows the mouse in screen space without changing its orientation',()=>{
  const renderer=fixture();renderer.camera=new THREE.OrthographicCamera(-5,5,5,-5,.1,100);const target=new THREE.Vector3(0,1,0);renderer.camera.position.set(6,5,-8);renderer.camera.lookAt(target);renderer.camera.updateMatrixWorld();const quaternion=renderer.camera.quaternion.clone();const point=new THREE.Vector3(2,2,1);const before=point.clone().project(renderer.camera);
  const next=renderer.panFrom({x:0,y:1,z:0},60,-35),offset=new THREE.Vector3(next.x,next.y,next.z).sub(target);renderer.camera.position.add(offset);renderer.camera.lookAt(new THREE.Vector3(next.x,next.y,next.z));renderer.camera.updateMatrixWorld();const after=point.clone().project(renderer.camera);
  assert.ok(Math.abs((after.x-before.x)*250-60)<1e-7);assert.ok(Math.abs(-(after.y-before.y)*250+35)<1e-7);assert.ok(1-Math.abs(quaternion.dot(renderer.camera.quaternion))<1e-10);
});

test('animation rotates a shaft around its own center while preserving translation and axis',()=>{
  const base=blockMatrixFor({key:'shaft',axis:'z',x:3,y:2,z:-1}),part=new THREE.Matrix4(),origin=new THREE.Vector3(0,.5,0),motion=[{kind:'spin',axis:new THREE.Vector3(0,1,0),origin}],matrix=animatedPartMatrix(base,part,motion,Math.PI/2,'z');
  assert.ok(origin.clone().applyMatrix4(matrix).distanceTo(new THREE.Vector3(3,2.5,-1))<1e-8);const axis=new THREE.Vector3(0,1,0).transformDirection(matrix);assert.ok(axis.z>.9999);assert.ok(!matrix.equals(base));
});
test('animated instancing moves the press head without rotating or translating its housing',()=>{
  const renderer=fixture(),block={id:1,key:'press',x:0,y:2,z:0};renderer.sync([block,{id:2,key:'stone',x:0,y:0,z:0}],new Set(),1);const dynamic=new Set(renderer.animationBatches.map(b=>b.mesh)),staticMeshes=renderer.instances.filter(m=>!dynamic.has(m)),before=staticMeshes.map(m=>Array.from(m.instanceMatrix.array)),head=renderer.animationBatches.find(b=>b.motions.some(m=>m.kind==='press'));
  assert.ok(head);const old=new THREE.Matrix4();head.mesh.getMatrixAt(0,old);renderer.animate(new Map([[1,Math.PI*2]]),{blocks:new Map([[1,{axis:'z'}]])},new Map([[1,{stroke:1}]]));const moved=new THREE.Matrix4();head.mesh.getMatrixAt(0,moved);assert.ok(Math.abs((moved.elements[13]-old.elements[13])+renderer.pressTravel(1))<1e-6);staticMeshes.forEach((m,i)=>assert.deepEqual(Array.from(m.instanceMatrix.array),before[i]));const mesh=renderer.instances[0];renderer.sync([block],new Set(),1);assert.equal(renderer.instances[0],mesh);
});
test('Create Encased animation leaves the case still and spins only its inserted shaft',()=>{
  const renderer=fixture(),definition={key:'encased',id:'create:andesite_encased_shaft',defaultState:{axis:'y'}},block={id:7,key:'encased',x:0,y:0,z:0,properties:{axis:'y'}};
  renderer.external={catalog:new Map([['encased',definition]])};renderer.externalRecipes=new Map([[renderer.recipeKey('encased',{axis:'y'}),{parts:[{model:'create:block/andesite_casing'},{model:'create:block/shaft'}],models:{},textures:{}}]]);renderer.sync([block],new Set());assert.ok(renderer.animationBatches.length>0);const dynamic=new Set(renderer.animationBatches.map(b=>b.mesh)),statics=renderer.instances.filter(m=>!dynamic.has(m)),before=statics.map(m=>Array.from(m.instanceMatrix.array)),old=renderer.animationBatches.map(b=>Array.from(b.mesh.instanceMatrix.array));renderer.animate(new Map([[7,Math.PI/4]]),{blocks:new Map([[7,{axis:'y'}]])});statics.forEach((m,i)=>assert.deepEqual(Array.from(m.instanceMatrix.array),before[i]));renderer.animationBatches.forEach((b,i)=>assert.notDeepEqual(Array.from(b.mesh.instanceMatrix.array),old[i]));
});

test('offline workshop renders solid, distinct mechanical parts with usable bounds',()=>{
  const renderer=fixture();renderer.pack={models:{},textures:{}};
  for(const key of ['gear','largegear','shaft','press','belt:start','chest','create:mechanical_saw','create:smart_chute','unknown:part']){
    const model=renderer.template(key);
    assert.ok(model.userData.workshop);
    model.traverse(part=>{
      if(!part.isMesh)return;
      assert.equal(part.material.wireframe,false);assert.equal(part.material.depthWrite,true);
      part.geometry.computeBoundingSphere();assert.ok(Number.isFinite(part.geometry.boundingSphere.radius));
    });
    const target=new THREE.Box3().setFromObject(model);
    assert.ok(!target.isEmpty());if(key==='shaft')assert.ok(target.max.x<.2);
  }
  const blocks=[{key:'press',id:1,x:0,y:3,z:0},{key:'belt',id:2,x:0,y:1,z:0,properties:{facing:'east',part:'pulley'}},
    {key:'chest',id:3,x:1,y:2,z:0,properties:{facing:'north'}},{key:'chest',id:4,x:-1,y:2,z:0,properties:{facing:'west'}}];
  renderer.sync(blocks,new Set(),1);
  assert.equal(renderer.animationBatches.filter(b=>b.motions.some(m=>m.kind==='lid')).length,2);
  assert.ok(renderer.pressTravel(1)>.45&&renderer.pressTravel(1)<.7);
  const phase=new Map([[2,1.3]]);
  renderer.animate(phase,{blocks:new Map()},new Map([[1,{stroke:1}]]),new Map([[3,1]]));
  const tread=renderer.instances.find(m=>m.userData.beltScroll);
  assert.ok(tread.geometry.attributes.studioBeltOffset.getX(0)>0);
  const vertical=renderer.template('belt:middle',{slope:'vertical',facing:'north'});
  const bounds=new THREE.Box3().setFromObject(vertical);
  assert.ok(Math.abs(bounds.getCenter(new THREE.Vector3()).y-.5)<.001);
  renderer.clearInstances();
});

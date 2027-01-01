import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AXIAL_BLOCKS,axisOf,faceStep,panTarget,halfViewHeight,cameraBasis } from './interaction.js';
import '../simulation/behavior.js';
import '../project/schematic.js';
import '../project/schematic-import.js';
import '../project/projects.js';
import {BlockGizmo} from './gizmo.js';
import {modelMotion} from '../simulation/kinetics.js';
import {initializeBundledRustCore} from '../simulation/rust-core.js';
import '../simulation/belts.js';
import '../simulation/transport.js';
import '../planning/planner.js';
import '../ui/batch-ui.js';
import '../planning/model-flow.js';
import '../simulation/value-board.js';
import {TransportView} from './transport-view.js';
import {ModelOutline,visibleSurface} from './model-outline.js';
import {ControlWidgets} from './control-widgets.js';
import {workshopModel} from './workshop-models.js';
import '../project/starter.js';

initializeBundledRustCore();

const FACE_NORMALS={east:[1,0,0],west:[-1,0,0],up:[0,1,0],down:[0,-1,0],north:[0,0,-1],south:[0,0,1]};
const MODEL_IDS={press:'mechanical_press/block',gear:'cogwheel',largegear:'large_cogwheel',shaft:'shaft',casing:'andesite_casing',depot:'depot/block',funnel:'andesite_funnel_horizontal_pull_unpowered',motor:'creative_motor/block',glass:'framed_glass'};

export function animatedPartMatrix(blockMatrix,partMatrix,motions,phase=0,networkAxis='y',target=new THREE.Matrix4(),pose=null){
  target.copy(partMatrix);for(const motion of motions){let transform;
    if(motion.kind==='scroll')continue;
    if(motion.kind==='lid'){
      const p=motion.origin;transform=new THREE.Matrix4().makeTranslation(p.x,p.y,p.z).multiply(new THREE.Matrix4().makeRotationAxis(motion.axis,(pose?.open??0)*Math.PI*.49)).multiply(new THREE.Matrix4().makeTranslation(-p.x,-p.y,-p.z));
    }else if(motion.kind==='spin'){const worldAxis=motion.axis.clone().transformDirection(blockMatrix),alignment=worldAxis[networkAxis],portAxis=['x','y','z'].reduce((a,b)=>Math.abs(worldAxis[a])>Math.abs(worldAxis[b])?a:b),direction=portAxis==='x'?(worldAxis.x>0?'east':'west'):portAxis==='y'?(worldAxis.y>0?'up':'down'):(worldAxis.z>0?'south':'north'),sign=pose?.portFactors?.[direction]!=null?pose.portFactors[direction]*Math.sign(worldAxis[portAxis]):Math.abs(alignment)>.5?Math.sign(alignment):1,angle=phase*(motion.factor||1)*sign;transform=new THREE.Matrix4().makeTranslation(...motion.origin.toArray()).multiply(new THREE.Matrix4().makeRotationAxis(motion.axis,angle)).multiply(new THREE.Matrix4().makeTranslation(...motion.origin.clone().negate().toArray()));}
    else{const cycle=(Math.abs(phase)/(Math.PI*4))%1,amount=['press','deployer'].includes(motion.kind)?(pose?.stroke||0)*(pose?.travel??motion.distance??.5):(.5-.5*Math.cos(cycle*Math.PI*2))*(motion.distance||.5);transform=new THREE.Matrix4().makeTranslation(...motion.axis.clone().multiplyScalar(-amount*(motion.direction||1)).toArray());}
    target.premultiply(transform);
  }return target.premultiply(blockMatrix);
}

export function blockMatrixFor(block,target=new THREE.Matrix4()){
  const rotation=new THREE.Matrix4();
  if(AXIAL_BLOCKS.has(block.key)){
    const axis=axisOf(block);if(axis==='x')rotation.makeRotationZ(-Math.PI/2);else if(axis==='z')rotation.makeRotationX(Math.PI/2);
  }else rotation.makeRotationY((block.rotation||0)*Math.PI/2);
  return target.makeTranslation(block.x,block.y+.5,block.z).multiply(rotation).multiply(new THREE.Matrix4().makeTranslation(0,-.5,0));
}

// Models are complete meshes. Visibility and occlusion are handled by WebGL's
// depth buffer; no screen-space face sorting or camera-dependent culling.
export class Studio3D {
  constructor(canvas,{invalidate=()=>{}}={}){
    this.invalidate=invalidate;this.canvas=canvas;this.version=null;this.signature='';this.templates=new Map();this.materials=new Map();this.textures=new Map();this.icons=new Map();this.instances=[];this.target=new THREE.Vector3(0,1.35,0);
    this.renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'high-performance'});
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));this.renderer.outputColorSpace=THREE.SRGBColorSpace;
    this.renderer.toneMapping=THREE.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1.28;
    this.renderer.shadowMap.enabled=true;this.renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    this.world=new THREE.Scene();this.world.add(new THREE.HemisphereLight(0xffefd7,0x48413d,2.4));
    this.key=new THREE.DirectionalLight(0xffdeb1,3.8);this.key.position.set(6,12,-7);this.key.castShadow=true;this.key.shadow.mapSize.set(2048,2048);Object.assign(this.key.shadow.camera,{left:-12,right:12,top:12,bottom:-12,near:1,far:40});this.key.shadow.normalBias=.035;this.key.shadow.bias=-.00015;this.key.shadow.radius=3;this.world.add(this.key);
    const rim=new THREE.DirectionalLight(0xb7d5da,1.8);rim.position.set(-7,6,8);this.world.add(rim);
    this.modelRoot=new THREE.Group();this.world.add(this.modelRoot);
    this.grid=new THREE.GridHelper(65,65,0xb38b5b,0x514b43);this.grid.position.set(0,-.025,0);this.grid.material.transparent=true;this.grid.material.opacity=.35;this.world.add(this.grid);
    const floorGeometry=new THREE.PlaneGeometry(200,200),floorMaterial=new THREE.ShadowMaterial({opacity:.34});this.floor=new THREE.Mesh(floorGeometry,floorMaterial);this.floor.rotation.x=-Math.PI/2;this.floor.position.y=-.035;this.floor.receiveShadow=true;this.world.add(this.floor);
    this.exactOutline=new ModelOutline(this.world);this.hoverOutline=new ModelOutline(this.world,0xcac9b9);
    this.selection=new THREE.Box3Helper(new THREE.Box3(),0xe9b567);this.selection.material.depthTest=true;this.selection.material.transparent=true;this.selection.material.opacity=.95;this.world.add(this.selection);
    this.ghost=new THREE.Box3Helper(new THREE.Box3(),0xe2bd85);this.ghost.material.depthTest=true;this.world.add(this.ghost);
    this.axisGuide=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0,-.3,0),new THREE.Vector3(0,1.3,0)]),new THREE.LineBasicMaterial({color:0xe6b471,depthTest:false,transparent:true,opacity:.8}));this.axisGuide.matrixAutoUpdate=false;this.axisGuide.renderOrder=10;this.world.add(this.axisGuide);
    this.camera=new THREE.OrthographicCamera(-7,7,5,-5,.1,350);this.raycaster=new THREE.Raycaster();this.pointer=new THREE.Vector2();this.ground=new THREE.Plane(new THREE.Vector3(0,1,0),0);
    this.gizmo=new BlockGizmo(this.world);
    this.controlDefinitions={motor:{id:'create:creative_motor'}};this.widgets=new ControlWidgets(this.world,{invalidate,loadItem:id=>window.studioDesktop?.resolveItem({libraryId:this.external?.summary.id,id})||Promise.resolve(null)});
    this.transportView=new TransportView(this.world,{invalidate,loadItem:id=>window.studioDesktop?.resolveItem({libraryId:this.external?.summary.id,id})||Promise.resolve(null)});
    this.beltGuide=new THREE.Line(new THREE.BufferGeometry(),new THREE.LineBasicMaterial({color:0xe3bd7e,depthTest:false,transparent:true,opacity:.9}));this.beltGuide.renderOrder=90;this.beltGuide.visible=false;this.world.add(this.beltGuide);
    this.iconRenderer=new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});this.iconRenderer.outputColorSpace=THREE.SRGBColorSpace;this.iconRenderer.toneMapping=THREE.ACESFilmicToneMapping;this.iconRenderer.toneMappingExposure=1.5;
    this.iconScene=new THREE.Scene();this.iconScene.add(new THREE.HemisphereLight(0xffefd9,0x71695f,2.8));const light=new THREE.DirectionalLight(0xffe6c6,3);light.position.set(3,5,4);this.iconScene.add(light);const fill=new THREE.DirectionalLight(0xc0e2e7,1.3);fill.position.set(-3,2,-2);this.iconScene.add(fill);
    this.iconCamera=new THREE.OrthographicCamera(-1.1,1.1,.85,-.85,.1,20);this.iconCamera.position.set(3,2.5,-4);this.iconCamera.lookAt(0,.5,0);
    this.external=null;this.externalRecipes=new Map();this.externalPending=new Map();this.pendingTextures=new Set();this.externalModels=new Map();this.externalGeneration=0;
    this.setPack('1.20.1');
    canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();this.lost=true;this.report('3D-контекст потерян. Ожидание восстановления…');});
    canvas.addEventListener('webglcontextrestored',()=>{this.lost=false;this.signature='';this.invalidate();this.report('3D-отрисовка восстановлена');});
  }
  report(text){document.dispatchEvent(new CustomEvent('studio-renderer-status',{detail:text}));}
  useLibrary(summary,load){
    this.controlDefinitions=summary?Object.fromEntries(summary.catalog.map(b=>[b.key,b])):{motor:{id:'create:creative_motor'}};if(this.widgets)this.widgets.revision=null;
    this.externalGeneration++;this.external=summary?{summary,load,catalog:new Map(summary.catalog.map(b=>[b.key,b]))}:null;this.externalRecipes.clear();this.externalPending.clear();this.pendingTextures.clear();this.externalModels.clear();
    this.clearInstances();
    for(const t of this.templates.values())t.traverse(o=>{o.geometry?.dispose();if(o.material?.wireframe)o.material.dispose();});
    for(const material of this.materials.values())material.dispose();
    for(const texture of this.textures.values())texture.dispose();
    for(const texture of this.widgets?.iconCache.values()||[])texture.dispose();
    this.widgets?.iconCache.clear();
    this.templates.clear();this.materials.clear();this.textures.clear();this.signature='';this.invalidate();
  }
  recipeKey(key,properties={}){return key+'|'+JSON.stringify(Object.entries(properties).sort());}
  async prepareScene(model,progress){
    if(!this.external)return;
    const generation=this.externalGeneration,wanted=new Map();
    for(const b of model){
      if(!this.external.catalog.has(b.key))continue;
      const props=this.externalState(b);
      wanted.set(this.recipeKey(b.key,props),[b.key,props]);
    }
    const queue=[...wanted.values()];
    let completed=0;
    const load=async()=>{
      while(queue.length&&generation===this.externalGeneration){
        const [key,props]=queue.pop();
        await this.requestRecipe(key,props);
        progress(++completed,wanted.size);
      }
    };
    await Promise.all(Array.from({length:Math.min(8,queue.length)},load));
    if(generation===this.externalGeneration)await Promise.allSettled([...this.pendingTextures]);
    this.invalidate();
  }
  requestRecipe(key,properties={}){
    const cacheKey=this.recipeKey(key,properties);if(this.externalRecipes.has(cacheKey))return;if(this.externalPending.has(cacheKey))return this.externalPending.get(cacheKey);const entry=this.external?.catalog.get(key);if(!entry)return;
    const generation=this.externalGeneration;
    const pending=this.external.load(entry.id,properties).then(recipe=>{
      if(generation!==this.externalGeneration)return;this.externalRecipes.set(cacheKey,recipe);
      for(const [id,model]of Object.entries(recipe.models))this.externalModels.set(id,model);
      for(const [id,data]of Object.entries(recipe.textures))this.loadExternalTexture(id,data,generation);
      const old=this.templates.get(cacheKey);if(old){old.traverse(o=>{o.geometry?.dispose();if(o.material?.wireframe)o.material.dispose();});this.templates.delete(cacheKey);}
      this.signature='';this.scheduleIcons();this.invalidate();document.dispatchEvent(new CustomEvent('studio-library-model',{detail:{key,properties,status:recipe.status,warnings:recipe.warnings}}));
    }).catch(error=>{if(generation!==this.externalGeneration)return;this.externalRecipes.set(cacheKey,{status:'unsupported',warnings:[error.message],parts:[],models:{},textures:{}});this.templates.get(cacheKey)?.traverse(o=>o.geometry?.dispose());this.templates.delete(cacheKey);this.signature='';this.invalidate();document.dispatchEvent(new CustomEvent('studio-library-model',{detail:{key,properties,status:'unsupported',warnings:[error.message]}}));}).finally(()=>{if(generation===this.externalGeneration)this.externalPending.delete(cacheKey);});
    this.externalPending.set(cacheKey,pending);return pending;
  }
  loadExternalTexture(id,data,generation){
    if(this.textures.has(id)&&this.textures.get(id).userData.library===this.external.summary.id)return;
    const texture=new THREE.Texture();texture.magFilter=THREE.NearestFilter;texture.minFilter=THREE.NearestMipmapNearestFilter;texture.colorSpace=THREE.SRGBColorSpace;texture.userData.library=this.external.summary.id;this.textures.set(id,texture);
    for(const material of this.materials.values())if(material.name===id){material.map=texture;material.needsUpdate=true;}
    const image=new Image();
    const decoded=new Promise(resolve=>{
      image.addEventListener('load',resolve,{once:true});image.addEventListener('error',resolve,{once:true});
    });
    this.pendingTextures.add(decoded);decoded.finally(()=>this.pendingTextures.delete(decoded));
    image.onload=()=>{if(generation!==this.externalGeneration)return;const frame=document.createElement('canvas');frame.width=data.width;frame.height=data.frameHeight;frame.getContext('2d').drawImage(image,0,0,data.width,data.frameHeight,0,0,data.width,data.frameHeight);texture.image=frame;texture.needsUpdate=true;this.invalidate();this.scheduleIcons();};image.onerror=()=>this.report('Не найдена текстура '+id);image.src=data.uri;
  }
  scheduleIcons(){clearTimeout(this.libraryIconTimer);this.libraryIconTimer=setTimeout(()=>this.redrawIcons(),40);}
  placeholder(){
    const group=new THREE.Group(),id='workshop:loading';
    if(!this.materials.has(id))this.materials.set(id,new THREE.MeshStandardMaterial({color:0x786656,roughness:.72}));
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(.94,.94,.94),this.materials.get(id));
    mesh.position.y=.5;group.add(mesh);return group;
  }
  draft(key,properties){
    const model=workshopModel(key,properties,this.materials);
    const tread=this.materials.get('workshop:tread');
    if(tread)this.textures.set('workshop:tread',tread.map);
    return model;
  }
  setPack(version){
    if(this.version===version)return;
    const pack={models:{},textures:{}};
    this.clearInstances();for(const t of this.templates.values())t.traverse(o=>o.geometry?.dispose());for(const m of this.materials.values())m.dispose();for(const t of this.textures.values())t.dispose();
    this.version=version;this.pack=pack;this.templates.clear();this.materials.clear();this.textures.clear();this.signature='';this.assetsReady=false;const generation=(this.packGeneration||0)+1;this.packGeneration=generation;
    const loads=Object.entries(pack.textures).map(([id,data])=>new Promise((resolve,reject)=>{
      const texture=new THREE.Texture();texture.magFilter=THREE.NearestFilter;texture.minFilter=THREE.NearestMipmapNearestFilter;texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=Math.min(8,this.renderer.capabilities.getMaxAnisotropy());this.textures.set(id,texture);
      const image=new Image();image.onload=()=>{if(this.packGeneration!==generation){resolve();return;}const frame=document.createElement('canvas');frame.width=data.width;frame.height=data.frameHeight;frame.getContext('2d').drawImage(image,0,0,data.width,data.frameHeight,0,0,data.width,data.frameHeight);texture.image=frame;texture.needsUpdate=true;resolve();};image.onerror=()=>reject(Error(`Texture load failed: ${id}`));image.src=data.uri;
    }));
    Promise.all(loads).then(()=>{if(this.packGeneration!==generation)return;this.assetsReady=true;this.redrawIcons();this.invalidate();if(!this.external)this.report('Выбери JAR Minecraft и Create для загрузки моделей');}).catch(e=>{if(this.packGeneration!==generation)return;console.error(e);this.report('Не удалось загрузить часть текстур');});
  }
  material(id,tint=null){const key=tint==null?id:id+'|'+tint;if(!this.materials.has(key)){
    const material=new THREE.MeshStandardMaterial({map:this.textures.get(id)||null,color:tint??0xffffff,roughness:.88,metalness:id.includes('axis')?.18:.04,alphaTest:.1,transparent:false,depthTest:true,depthWrite:true,side:THREE.DoubleSide});
    material.name=id;this.materials.set(key,material);
  }return this.materials.get(key);}
  model(id){
    const source=this.externalModels?.get(id)||this.pack.models[id];if(!source)throw Error(`Model not imported: ${id}`);const group=new THREE.Group();group.name=id;group.userData.motion=modelMotion(id);
    for(const data of source.meshes||[]){const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(data.positions,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(data.uvs,2));if(data.normals.some(n=>n!==0))geometry.setAttribute('normal',new THREE.Float32BufferAttribute(data.normals,3));else geometry.computeVertexNormals();const mesh=new THREE.Mesh(geometry,this.material(data.texture));mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);}
    const batches=new Map();
    for(const element of source.elements){
      const [x0,y0,z0]=element.from.map(v=>v/16),[x1,y1,z1]=element.to.map(v=>v/16);
      const corners={north:[[x1,y1,z0],[x0,y1,z0],[x0,y0,z0],[x1,y0,z0]],south:[[x0,y1,z1],[x1,y1,z1],[x1,y0,z1],[x0,y0,z1]],east:[[x1,y1,z1],[x1,y1,z0],[x1,y0,z0],[x1,y0,z1]],west:[[x0,y1,z0],[x0,y1,z1],[x0,y0,z1],[x0,y0,z0]],up:[[x0,y1,z0],[x1,y1,z0],[x1,y1,z1],[x0,y1,z1]],down:[[x0,y0,z1],[x1,y0,z1],[x1,y0,z0],[x0,y0,z0]]};
      for(const [face,faceData] of Object.entries(element.faces||{})){
        const vertices=corners[face].map(p=>new THREE.Vector3(...p));let normal=new THREE.Vector3(...FACE_NORMALS[face]);
        if(element.rotation){const r=element.rotation,axis=new THREE.Vector3(r.axis==='x'?1:0,r.axis==='y'?1:0,r.axis==='z'?1:0),origin=new THREE.Vector3(...r.origin.map(v=>v/16)),angle=THREE.MathUtils.degToRad(r.angle);for(const v of vertices){v.sub(origin);if(r.rescale){const scale=1/Math.cos(angle);for(const a of ['x','y','z'])if(a!==r.axis)v[a]*=scale;}v.applyAxisAngle(axis,angle).add(origin);}normal.applyAxisAngle(axis,angle);}
        const uv=faceData.uv||this.defaultUV(face,element.from,element.to);let coordinates=[[uv[0]/16,1-uv[1]/16],[uv[2]/16,1-uv[1]/16],[uv[2]/16,1-uv[3]/16],[uv[0]/16,1-uv[3]/16]];const rotate=((faceData.rotation||0)/90)%4;if(rotate)coordinates=coordinates.map((_,i)=>coordinates[(i+4-rotate)%4]);
        const sign=new THREE.Vector3().subVectors(vertices[1],vertices[0]).cross(new THREE.Vector3().subVectors(vertices[2],vertices[0])).dot(normal);
        const index=sign>=0?[0,1,2,0,2,3]:[0,2,1,0,3,2];const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(index.flatMap(i=>[vertices[i].x-.5,vertices[i].y,vertices[i].z-.5]),3));geometry.setAttribute('normal',new THREE.Float32BufferAttribute(index.flatMap(()=>normal.toArray()),3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(index.flatMap(i=>coordinates[i]),2));
        const batchKey=faceData.texture+'|'+(faceData.tint??'');if(!batches.has(batchKey))batches.set(batchKey,{texture:faceData.texture,tint:faceData.tint,geometries:[]});batches.get(batchKey).geometries.push(geometry);
      }
    }
    for(const {texture,tint,geometries} of batches.values()){const merged=mergeGeometries(geometries);geometries.forEach(g=>g.dispose());const mesh=new THREE.Mesh(merged,this.material(texture,tint));mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);}
    return group;
  }
  defaultUV(face,a,b){if(face==='up')return[a[0],a[2],b[0],b[2]];if(face==='down')return[a[0],16-b[2],b[0],16-a[2]];if(face==='east'||face==='west')return[a[2],16-b[1],b[2],16-a[1]];return[a[0],16-b[1],b[0],16-a[1]];}
  rotateModel(model,x=0,y=0,z=0){const pivot=new THREE.Group();pivot.position.y=.5;model.position.y-=.5;pivot.rotation.set(x,y,z);pivot.add(model);return pivot;}
  variantModel(model,part){const quaternion=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),-THREE.MathUtils.degToRad(part.y||0)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),-THREE.MathUtils.degToRad(part.z||0))).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),-THREE.MathUtils.degToRad(part.x||0)));if(part.uvlock)this.lockUV(model,quaternion);const pivot=new THREE.Group();pivot.position.y=.5;model.position.y-=.5;pivot.quaternion.copy(quaternion);pivot.add(model);return pivot;}
  lockUV(group,quaternion){
    const tangent=normal=>Math.abs(normal.y)>.9?new THREE.Vector3(1,0,0):Math.abs(normal.z)>.9?new THREE.Vector3(normal.z,0,0):new THREE.Vector3(0,0,-normal.x);
    group.traverse(mesh=>{if(!mesh.isMesh)return;const normals=mesh.geometry.getAttribute('normal'),uv=mesh.geometry.getAttribute('uv');for(let i=0;i<normals.count;i+=3){const normal=new THREE.Vector3().fromBufferAttribute(normals,i);if(Math.max(Math.abs(normal.x),Math.abs(normal.y),Math.abs(normal.z))<.999)continue;const u=tangent(normal),v=normal.clone().cross(u),worldNormal=normal.clone().applyQuaternion(quaternion),worldU=tangent(worldNormal),worldV=worldNormal.clone().cross(worldU);u.applyQuaternion(quaternion);v.applyQuaternion(quaternion);for(let j=i;j<i+3;j++){const a=uv.getX(j)-.5,b=uv.getY(j)-.5;uv.setXY(j,.5+a*u.dot(worldU)+b*v.dot(worldU),.5+a*u.dot(worldV)+b*v.dot(worldV));}}uv.needsUpdate=true;});
  }
  template(key,properties={}){
    const external=this.external?.catalog.has(key),cacheKey=this.recipeKey(key,properties);
    if(this.templates.has(cacheKey))return this.templates.get(cacheKey);const group=new THREE.Group();
    if(external){
      const recipe=this.externalRecipes.get(cacheKey);if(!recipe){this.requestRecipe(key,properties);const waiting=this.placeholder();this.templates.set(cacheKey,waiting);return waiting;}
      if(recipe.adapter==='minecraft:chest')group.add(this.chest(properties));
      for(const part of recipe.parts||[]){try{const model=this.model(part.model),pivot=this.variantModel(model,part);if(part.translate)pivot.position.add(new THREE.Vector3(...part.translate));if(part.parentRotation)group.add(this.variantModel(pivot,part.parentRotation));else group.add(pivot);}catch(error){console.warn(error);}}
      if(!group.children.length)group.add(this.draft(key,properties));group.updateMatrixWorld(true);this.templates.set(cacheKey,group);return group;
    }
    if(!Object.keys(this.pack.models).length){
      const model=this.draft(key,properties);
      this.templates.set(cacheKey,model);return model;
    }
    if(key.startsWith('belt')){
      const part=key.split(':')[1]||'middle';const belt=new THREE.Group();belt.add(this.model(`create:block/belt/${part}`));belt.add(this.model(`create:block/belt/${part}_bottom`));group.add(this.rotateModel(belt,0,Math.PI/2,0));
      if(part!=='middle'){const pulley=this.model('create:block/belt_pulley');group.add(this.rotateModel(pulley,Math.PI/2,0,0));}
    }else if(key==='stone')group.add(this.model('minecraft:block/stone_bricks'));
    else if(key==='chest')group.add(this.chest());
    else if(MODEL_IDS[key]){
      const model=this.model(`create:block/${MODEL_IDS[key]}`);
      group.add(model);
      if(key==='press'){
        const head=this.model('create:block/mechanical_press/head');head.position.y=-.72;group.add(head);
        group.add(this.rotateModel(this.model('create:block/shaft'),Math.PI/2,0,0));
      }
      if(key==='motor')group.add(this.rotateModel(this.model('create:block/shaft'),Math.PI/2,0,0));
    }else group.add(this.placeholder());
    group.updateMatrixWorld(true);this.templates.set(cacheKey,group);return group;
  }
  chest(properties={}){
    const id='minecraft:entity/chest/normal',group=new THREE.Group();
    const make=(from,to,u,v,lid=false)=>{
      const w=to[0]-from[0],h=to[1]-from[1],d=to[2]-from[2];
      const rects={west:[u,v+d,u+d,v+d+h],north:[u+d,v+d,u+d+w,v+d+h],east:[u+d+w,v+d,u+2*d+w,v+d+h],south:[u+2*d+w,v+d,u+2*d+2*w,v+d+h],up:[u+d,v,u+d+w,v+d],down:[u+d+w,v,u+d+2*w,v+d]};
      const source={elements:[{from,to,faces:Object.fromEntries(Object.entries(rects).map(([f,uv])=>[f,{texture:id,uv:uv.map(n=>n/4)}]))}]};
      const temporaryId='studio:chest-part';this.pack.models[temporaryId]=source;const part=this.model(temporaryId);delete this.pack.models[temporaryId];if(lid)part.userData.motion=[{kind:'lid',axis:'x',origin:[0,10/16,15/16-.5]}];group.add(part);
    };
    const min=properties.type==='right'?0:1,max=properties.type==='left'?16:15;
    make([min,0,1],[max,10,15],0,19);make([min,10,1],[max,15,15],0,0,true);
    const start=min===0?0:max===16?15:7;make([start,7,0],[start+(min===0||max===16?1:2),11,1],0,0,true);
    group.rotation.y=-Math.max(0,['north','east','south','west'].indexOf(properties.facing))*Math.PI/2;return group;
  }
  clearInstances(){for(const mesh of this.instances){this.modelRoot.remove(mesh);if(mesh.userData.beltScroll){mesh.geometry.dispose();mesh.material.map?.dispose();mesh.material.dispose();}mesh.dispose();}this.instances=[];this.animationBatches=[];this.pressTargets=new Map();}
  sync(blocks,hiddenLayers,revision){
    const signature=revision==null?JSON.stringify([this.version,blocks,[...hiddenLayers].sort()]):`${this.version}|${revision}|${[...hiddenLayers].sort().join(',')}`;if(signature===this.signature)return;this.signature=signature;this.clearInstances();
    const groups=new Map();
    for(const b of blocks){
      if(hiddenLayers.has(b.y))continue;
      const properties=this.externalState(b);
      const key=b.key==='belt'&&!this.external?.catalog.has('belt')?'belt:'+(properties.part||'middle'):b.key;
      const groupKey=this.recipeKey(key,properties);
      if(!groups.has(groupKey))groups.set(groupKey,{key,properties,items:[]});
      groups.get(groupKey).items.push(b);
    }
    const blockMatrix=new THREE.Matrix4(),instanceMatrix=new THREE.Matrix4();
    for(const {key,properties,items} of groups.values()){const template=this.template(key,properties);template.updateMatrixWorld(true);template.traverse(part=>{if(!part.isMesh)return;const mesh=new THREE.InstancedMesh(part.geometry,part.material,items.length);mesh.castShadow=true;mesh.receiveShadow=true;mesh.userData.blockIds=items.map(b=>b.id);
      items.forEach((b,i)=>{this.worldBlockMatrix(b,blockMatrix);instanceMatrix.multiplyMatrices(blockMatrix,part.matrixWorld);mesh.setMatrixAt(i,instanceMatrix);});mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();mesh.computeBoundingBox();this.modelRoot.add(mesh);this.instances.push(mesh);
      const motions=[];for(let node=part;node;node=node.parent)for(const motion of node.userData.motion||[]){const axis=new THREE.Vector3(motion.axis==='x'?1:0,motion.axis==='y'?1:0,motion.axis==='z'?1:0).transformDirection(node.matrixWorld),origin=new THREE.Vector3(...(motion.origin||[0,.5,0])).applyMatrix4(node.matrixWorld);motions.push({...motion,axis,origin});}
      const scrolling=motions.find(m=>m.kind==='scroll');if(scrolling&&(mesh.material.name==='workshop:tread'||/create:block\/belt(?:_offset|_diagonal)?$/.test(mesh.material.name))){mesh.geometry=mesh.geometry.clone();mesh.geometry.setAttribute('studioBeltOffset',new THREE.InstancedBufferAttribute(new Float32Array(items.length),1).setUsage(THREE.DynamicDrawUsage));mesh.material=mesh.material.clone();if(mesh.material.map){mesh.material.map=mesh.material.map.clone();mesh.material.map.wrapT=THREE.RepeatWrapping;mesh.material.map.needsUpdate=true;}mesh.material.onBeforeCompile=shader=>{shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute float studioBeltOffset;').replace('#include <uv_vertex>','#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv.y += studioBeltOffset;\n#endif');};mesh.material.customProgramCacheKey=()=> 'studio-belt-scroll-v1';mesh.userData.beltScroll=scrolling.factor||1;}
      if(motions.length){mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.boundingSphere.radius+=1.5;mesh.boundingBox.expandByScalar(1.5);this.animationBatches.push({mesh,motions,partMatrix:part.matrixWorld.clone(),items:items.map(block=>({block,matrix:this.worldBlockMatrix(block).clone()}))});}
    });}
    this.world.updateMatrixWorld(true);
  }
  resize(width,height){if(this.width===width&&this.height===height)return;this.width=width;this.height=height;this.renderer.setSize(width,height,false);}
  pressTravel(id){if(this.pressTargets?.has(id))return this.pressTargets.get(id);let bottom=Infinity,block=null;for(const batch of this.animationBatches||[])if(batch.motions.some(m=>['press','deployer'].includes(m.kind)))for(const item of batch.items)if(item.block.id===id){block=item.block;batch.mesh.geometry.computeBoundingBox();const world=item.matrix.clone().multiply(batch.partMatrix),box=batch.mesh.geometry.boundingBox.clone().applyMatrix4(world);bottom=Math.min(bottom,box.min.y);}let travel=0;if(block&&Number.isFinite(bottom)){const ray=new THREE.Raycaster(new THREE.Vector3(block.x,block.y-.001,block.z),new THREE.Vector3(0,-1,0)),hit=ray.intersectObjects(this.instances,false).find(h=>h.object.userData.blockIds[h.instanceId]!==id);if(hit)travel=Math.max(0,bottom-hit.point.y);}this.pressTargets??=new Map();this.pressTargets.set(id,travel);return travel;}
  animate(phases=new Map(),network,processingPoses=new Map(),lids){const matrix=new THREE.Matrix4();for(const batch of this.animationBatches||[]){const scroll=batch.mesh.geometry.getAttribute('studioBeltOffset');for(let i=0;i<batch.items.length;i++){const {block,matrix:base}=batch.items[i],info=network?.blocks.get(block.id),phase=phases.get(block.id)||0;const state=lids?.has(block.id)?{open:lids.get(block.id)}:processingPoses.get(block.id),pose=state||Object.keys(info?.portFactors||{}).length?{...state,portFactors:info?.portFactors,travel:batch.motions.some(m=>m.kind==='press')?this.pressTravel(block.id):.75}:null;animatedPartMatrix(base,batch.partMatrix,batch.motions,phase,info?.axis||block.axis||'y',matrix,pose);batch.mesh.setMatrixAt(i,matrix);if(scroll)scroll.setX(i,(phase/(Math.PI*4)*batch.mesh.userData.beltScroll)%1);}batch.mesh.instanceMatrix.needsUpdate=true;if(scroll)scroll.needsUpdate=true;}}
  render(state){
    if(this.lost||!this.width||!this.height)return;this.lastState=state;this.setPack(state.version);this.sync(state.blocks,state.hiddenLayers,state.sceneRevision);this.animate(state.phases,state.kineticNetwork,state.processingPoses,state.lids);
    const aspect=this.width/this.height,halfHeight=halfViewHeight(aspect)/state.zoom;Object.assign(this.camera,{left:-halfHeight*aspect,right:halfHeight*aspect,top:halfHeight,bottom:-halfHeight,zoom:1});this.camera.updateProjectionMatrix();
    if(state.target)this.target.set(state.target.x,state.target.y,state.target.z);
    const cp=Math.cos(state.pitch),sp=Math.sin(state.pitch);const up=cameraBasis(state).up;this.camera.up.set(up.x,up.y,up.z);this.camera.position.set(-Math.sin(state.yaw)*cp*120,sp*120,-Math.cos(state.yaw)*cp*120).add(this.target);this.camera.lookAt(this.target);this.camera.updateMatrixWorld(true);
    this.grid.visible=state.gridVisible;const selected=state.blocks.find(b=>b.id===state.selectedId);this.selection.visible=false;this.exactOutline?.update(this.instances,selected?.id,!!(state.outlineVisible&&selected&&!state.hiddenLayers.has(selected.y)));this.hoverOutline?.update(this.instances,this.hoveredModelId,!!state.outlineVisible&&this.hoveredModelId!==selected?.id);
    if(this.selection.visible){const template=this.template(selected.key,this.externalState(selected));const box=new THREE.Box3().setFromObject(template);this.selection.box.copy(box).applyMatrix4(this.worldBlockMatrix(selected)).expandByScalar(.012);}
    this.ghost.visible=state.tool==='build'&&!!state.hoverCell;if(this.ghost.visible){const p=state.hoverCell;this.ghost.box.min.set(p.x-.5,p.y,p.z-.5);this.ghost.box.max.set(p.x+.5,p.y+1,p.z+.5);}
    const guide=state.tool==='build'&&state.hoverCell?.axis?{...state.hoverCell,key:state.activeBlock}:selected;
    this.axisGuide.visible=!!(guide&&AXIAL_BLOCKS.has(guide.key)&&!state.hiddenLayers.has(guide.y));if(this.axisGuide.visible)this.axisGuide.matrix.copy(blockMatrixFor(guide));
    this.gizmo?.update(selected,state.transformMode,selected&&!state.hiddenLayers.has(selected.y),(this.camera.top-this.camera.bottom)/this.height);
    this.widgets?.sync(state.blocks,this.controlDefinitions||{},state.hiddenLayers,state.sceneRevision??this.signature);
    if(this.beltGuide){this.beltGuide.visible=!!state.beltPreview?.cells?.length;if(this.beltGuide.visible){const signature=JSON.stringify(state.beltPreview.cells.map(p=>[p.x,p.y,p.z]));if(signature!==this.beltGuideSignature){this.beltGuide.geometry.dispose();this.beltGuide.geometry=new THREE.BufferGeometry().setFromPoints(state.beltPreview.cells.map(p=>new THREE.Vector3(p.x,p.y+.5,p.z)));this.beltGuideSignature=signature;}}}
    this.transportView?.sync(state.transportPackets||[],state.hiddenLayers,this.external?.summary.id||this.version);
    this.transportView?.layoutBeltLabels(this.camera,this.width,this.height);
    this.renderer.render(this.world,this.camera);
  }
  ray(x,y){this.pointer.set(x/this.width*2-1,-y/this.height*2+1);this.raycaster.setFromCamera(this.pointer,this.camera);return this.raycaster;}
  pick(x,y){
    const hits=this.ray(x,y).intersectObjects(this.instances,false);const hit=hits.find(h=>h.instanceId!=null&&visibleSurface(h));if(!hit)return null;
    const matrix=new THREE.Matrix4();hit.object.getMatrixAt(hit.instanceId,matrix);matrix.premultiply(hit.object.matrixWorld);
    const normal=hit.face.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(matrix));
    return {id:hit.object.userData.blockIds[hit.instanceId],normal:faceStep(normal),point:hit.point.clone(),distance:hit.distance};
  }
  hit(x,y){return this.pick(x,y)?.id??null;}
  hoverModel(x,y,pick=x==null?null:this.pick(x,y)){const id=pick?.id??null;if(id!==this.hoveredModelId){this.hoveredModelId=id;this.invalidate();}}
  pickControl(x,y,occlusion=this.pick(x,y)){return this.widgets?.pick(this.ray(x,y).ray,occlusion)||null;}
  hoverControl(x,y,pick){const control=x==null?null:this.pickControl(x,y,pick);if(this.widgets?.setHover(control))this.invalidate();return control;}
  pickGizmo(x,y){return this.gizmo?.pick(this.ray(x,y));}
  hoverGizmo(x,y){const handle=x==null?null:this.pickGizmo(x,y);if(this.gizmo?.setHover(handle))this.invalidate();return handle;}
  dragGizmo(handle,startX,startY,x,y){return this.gizmo.drag(handle,this.camera,this.width,this.height,startX,startY,x,y);}
  panFrom(target,dx,dy){const right=new THREE.Vector3(1,0,0).applyQuaternion(this.camera.quaternion),up=new THREE.Vector3(0,1,0).applyQuaternion(this.camera.quaternion);return panTarget(target,right,up,dx,dy,(this.camera.top-this.camera.bottom)/this.height);}
  groundCell(x,y){const point=this.ray(x,y).ray.intersectPlane(this.ground,new THREE.Vector3());return point?{x:Math.round(point.x),y:0,z:Math.round(point.z)}:null;}
  icon(canvas,key,w,h,orientation){this.icons.set(canvas,{key,w,h,orientation});this.drawIcon(canvas,key,w,h,orientation);}
  forgetIcons(root){for(const canvas of this.icons.keys())if(!canvas.isConnected||root.contains(canvas))this.icons.delete(canvas);}
  redrawIcons(){for(const [canvas,{key,w,h,orientation}] of this.icons){if(canvas.isConnected)this.drawIcon(canvas,key,w,h,orientation);else this.icons.delete(canvas);}}
  drawIcon(canvas,key,w,h,orientation){
    const old=this.iconScene.getObjectByName('icon-model');if(old)this.iconScene.remove(old);const block={x:0,y:0,z:0,key,rotation:orientation?.rotation||0,axis:orientation?.axis||(key==='shaft'?'x':'z'),properties:orientation?.properties||{}};const model=this.template(key,this.externalState(block)).clone(true);model.name='icon-model';model.applyMatrix4(this.worldBlockMatrix(block));this.iconScene.add(model);
    const box=new THREE.Box3().setFromObject(model),center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3()),extent=Math.max(size.x,size.y,size.z,1);const aspect=w/h,half=Math.max(extent*.65,extent*.65/aspect);Object.assign(this.iconCamera,{left:-half*aspect,right:half*aspect,top:half,bottom:-half});this.iconCamera.position.copy(center).add(new THREE.Vector3(3,2.3,-4));this.iconCamera.lookAt(center);this.iconCamera.updateProjectionMatrix();
    const dpr=Math.min(window.devicePixelRatio||1,2);this.iconRenderer.setSize(w*dpr,h*dpr,false);this.iconRenderer.render(this.iconScene,this.iconCamera);canvas.width=w*dpr;canvas.height=h*dpr;const context=canvas.getContext('2d');context.clearRect(0,0,canvas.width,canvas.height);context.drawImage(this.iconRenderer.domElement,0,0);this.iconScene.remove(model);
  }
  diagnostics(){return {engine:`Three.js r${THREE.REVISION}`,depth:this.renderer.getContext().getContextAttributes().depth,assetsReady:this.assetsReady,version:this.version,source:this.pack.source,instances:this.instances.reduce((n,m)=>n+m.count,0),drawCalls:this.renderer.info.render.calls,triangles:this.renderer.info.render.triangles};}
  externalState(block){
    const defaults=this.external?.catalog.get(block.key)?.defaultState||{},state={...defaults,...block.properties};if(AXIAL_BLOCKS.has(block.key))state.axis=axisOf(block)||defaults.axis||'y';
    if(block.key==='belt'&&!block.properties?.facing&&this.lastState?.blocks){const belts=this.lastState.blocks.filter(b=>b.key==='belt'&&b.y===block.y);const left=belts.some(b=>b.x===block.x-1&&b.z===block.z),right=belts.some(b=>b.x===block.x+1&&b.z===block.z);if(left||right){state.facing='east';state.part=!left?'start':!right?'end':'middle';}}
    return state;
  }
  worldBlockMatrix(block,target=new THREE.Matrix4()){if(this.external?.catalog.has(block.key)&&AXIAL_BLOCKS.has(block.key))return target.makeTranslation(block.x,block.y,block.z);return blockMatrixFor(block,target);}
}
globalThis.Studio3D=Studio3D;

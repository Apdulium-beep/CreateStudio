import * as THREE from 'three';
const vectors={x:new THREE.Vector3(1,0,0),y:new THREE.Vector3(0,1,0),z:new THREE.Vector3(0,0,1)},colors={x:0xe67868,y:0x9bc777,z:0x77afe5};
function makeLabel(text,color){const canvas=document.createElement('canvas');canvas.width=96;canvas.height=64;const context=canvas.getContext('2d');context.fillStyle='#'+color.toString(16);context.font='bold 38px sans-serif';context.textAlign='center';context.textBaseline='middle';context.fillText(text,48,33);const texture=new THREE.CanvasTexture(canvas),label=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,depthTest:false,depthWrite:false,toneMapped:false}));label.scale.set(.4,.27,1);label.renderOrder=102;return label;}
export class BlockGizmo{
  constructor(world,{labelFactory=makeLabel}={}){
    this.root=new THREE.Group();this.root.visible=false;world.add(this.root);this.groups={};this.picks=[];this.visuals=new Map();this.center=new THREE.Vector3();this.hovered=null;
    for(const mode of ['move','rotate']){
      const group=new THREE.Group();this.root.add(group);this.groups[mode]=group;
      for(const axis of ['x','y','z'])for(const sign of mode==='move'?[1,-1]:[1]){
        const key=`${mode}:${axis}:${sign}`,handle={axis,mode,sign,key},material=new THREE.MeshBasicMaterial({color:colors[axis],depthTest:false,depthWrite:false,transparent:true,opacity:.88,toneMapped:false}),hitMaterial=new THREE.MeshBasicMaterial({transparent:true,opacity:0,depthTest:false,depthWrite:false}),glowMaterial=new THREE.MeshBasicMaterial({color:colors[axis],transparent:true,opacity:.3,depthTest:false,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false});
        const visual={material,glowMaterial,glows:[],baseColor:new THREE.Color(colors[axis])};this.visuals.set(key,visual);
        const add=(geometry,position,quaternion,kind='visible')=>{const mesh=new THREE.Mesh(geometry,kind==='hit'?hitMaterial:kind==='glow'?glowMaterial:material);mesh.position.copy(position);mesh.quaternion.copy(quaternion);mesh.renderOrder=kind==='glow'?99:100;mesh.userData=handle;group.add(mesh);if(kind==='hit')this.picks.push(mesh);if(kind==='glow'){mesh.visible=false;visual.glows.push(mesh);}return mesh;};
        if(mode==='move'){
          const direction=vectors[axis].clone().multiplyScalar(sign),q=new THREE.Quaternion().setFromUnitVectors(vectors.y,direction),shaft=direction.clone().multiplyScalar(.78),tip=direction.clone().multiplyScalar(1.43);
          add(new THREE.CylinderGeometry(.013,.013,1.12,8),shaft,q);add(new THREE.ConeGeometry(.067,.2,16),tip,q);
          add(new THREE.CylinderGeometry(.075,.075,1.35,8),direction.clone().multiplyScalar(.87),q,'hit');
          add(new THREE.CylinderGeometry(.038,.038,1.12,8),shaft,q,'glow');add(new THREE.ConeGeometry(.105,.24,16),tip,q,'glow');
          const label=labelFactory((sign>0?'+':'−')+axis.toUpperCase(),colors[axis]);if(label){label.position.copy(direction).multiplyScalar(1.76);group.add(label);}
        }else{
          const q=new THREE.Quaternion().setFromUnitVectors(vectors.z,vectors[axis]),origin=new THREE.Vector3();
          add(new THREE.TorusGeometry(.92,.012,8,96),origin,q);add(new THREE.TorusGeometry(.92,.05,8,96),origin,q,'hit');add(new THREE.TorusGeometry(.92,.042,8,96),origin,q,'glow');
        }
      }
    }
  }
  update(selected,_mode,visible,unitsPerPixel){const previous=this.selectedId;this.selectedId=selected?.id;this.root.visible=!!(visible&&selected);if(!this.root.visible||previous!==this.selectedId)this.setHover(null);if(!this.root.visible)return;this.root.position.set(selected.x,selected.y+.5,selected.z);this.center.copy(this.root.position);this.root.scale.setScalar(unitsPerPixel*78);this.root.updateMatrixWorld(true);}
  pick(ray){if(!this.root.visible)return null;return ray.intersectObjects(this.picks,false)[0]?.object.userData||null;}
  setHover(handle){const key=handle?.key||null;if(key===this.hovered)return false;this.hovered=key;for(const[id,visual]of this.visuals){const active=id===key;visual.material.color.copy(visual.baseColor);if(active)visual.material.color.lerp(new THREE.Color(0xffffff),.6);visual.material.opacity=active?1:.88;for(const glow of visual.glows)glow.visible=active;}return true;}
  drag(handle,camera,width,height,startX,startY,x,y){
    if(handle.mode==='rotate'){
      const plane=new THREE.Plane().setFromNormalAndCoplanarPoint(vectors[handle.axis],this.center),ray=new THREE.Raycaster(),point=(px,py)=>{ray.setFromCamera(new THREE.Vector2(px/width*2-1,-py/height*2+1),camera);return Math.abs(ray.ray.direction.dot(plane.normal))<.08?null:ray.ray.intersectPlane(plane,new THREE.Vector3());},start=point(startX,startY),end=point(x,y);
      if(start&&end){const a=start.sub(this.center),b=end.sub(this.center);if(a.lengthSq()>.001&&b.lengthSq()>.001)return Math.round(Math.atan2(vectors[handle.axis].dot(a.clone().cross(b)),a.dot(b))/(Math.PI/2));}
      return Math.round(((x-startX)-(y-startY))/55);
    }
    const origin=this.center.clone().project(camera),end=this.center.clone().add(vectors[handle.axis]).project(camera),dx=(end.x-origin.x)*width/2,dy=-(end.y-origin.y)*height/2,denom=dx*dx+dy*dy;
    return denom<20?Math.round((startY-y)/55):Math.round(((x-startX)*dx+(y-startY)*dy)/denom);
  }
}

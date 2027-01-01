import * as THREE from 'three';
import {drawSampleItem} from '../project/starter.js';

const BELT_ICON_SIZE=.27;
const BELT_LABEL_WIDTH=22;
const BELT_LABEL_HEIGHT=16;
const BELT_LABEL_MARGIN=1;

function beltCountCanvas(count){
  const canvas=document.createElement('canvas'),density=4;
  canvas.width=BELT_LABEL_WIDTH*density;canvas.height=BELT_LABEL_HEIGHT*density;
  const ctx=canvas.getContext('2d');
  ctx.scale(density,density);
  ctx.fillStyle='#25211d';
  ctx.beginPath();
  ctx.roundRect(0,0,BELT_LABEL_WIDTH,BELT_LABEL_HEIGHT,4);
  ctx.fill();
  ctx.lineWidth=1;ctx.strokeStyle='#c9a878';
  ctx.beginPath();
  ctx.roundRect(.5,.5,BELT_LABEL_WIDTH-1,BELT_LABEL_HEIGHT-1,3.5);
  ctx.stroke();
  ctx.font='bold 13px sans-serif';ctx.fillStyle='#fff0ce';
  ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillText(String(count),BELT_LABEL_WIDTH/2,BELT_LABEL_HEIGHT/2+.5);
  return canvas;
}

function overlaps(a,b){
  return a.left<b.right+BELT_LABEL_MARGIN&&a.right+BELT_LABEL_MARGIN>b.left&&
    a.top<b.bottom+BELT_LABEL_MARGIN&&a.bottom+BELT_LABEL_MARGIN>b.top;
}

export class TransportView{
  constructor(world,{loadItem,invalidate=()=>{}}={}){this.root=new THREE.Group();world.add(this.root);this.loadItem=loadItem;this.invalidate=invalidate;this.nodes=new Map();this.materials=new Map();this.generation=0;}
  clear(){for(const node of this.nodes.values())this.remove(node);this.nodes.clear();for(const material of this.materials.values()){material.map?.dispose();material.dispose();}this.materials.clear();this.generation++;}
  remove(node){this.root.remove(node.group);node.label.material.map?.dispose();node.label.material.dispose();}
  material(item){if(this.materials.has(item))return this.materials.get(item);const canvas=document.createElement('canvas');canvas.width=32;canvas.height=32;const ctx=canvas.getContext('2d');if(!drawSampleItem(ctx,item)){ctx.fillStyle='#be955d';ctx.fillRect(6,6,20,20);ctx.strokeStyle='#ffe2a6';ctx.strokeRect(6,6,20,20);}const map=new THREE.CanvasTexture(canvas),material=new THREE.SpriteMaterial({map,transparent:true,alphaTest:.1,depthTest:true,depthWrite:false,toneMapped:false});this.materials.set(item,material);const generation=this.generation;
    this.loadItem?.(item).then(data=>{if(generation!==this.generation||!data?.texture)return;const texture=new THREE.TextureLoader().load(data.texture.uri,()=>this.invalidate());texture.magFilter=THREE.NearestFilter;texture.minFilter=THREE.NearestFilter;texture.colorSpace=THREE.SRGBColorSpace;if(data.texture.frameHeight<data.texture.height){texture.repeat.y=data.texture.frameHeight/data.texture.height;texture.offset.y=1-texture.repeat.y;}map.dispose();material.map=texture;material.needsUpdate=true;this.invalidate();}).catch(()=>{});return material;
  }
  count(node,count){
    if(node.count===count)return;
    node.count=count;
    node.label.visible=count>1;
    node.label.material.map?.dispose();
    node.label.material.map=null;
    if(count>1){
      let canvas;
      if(node.onBelt)canvas=beltCountCanvas(count);
      else{
        canvas=document.createElement('canvas');canvas.width=96;canvas.height=48;
        const ctx=canvas.getContext('2d');
        ctx.font='bold 30px monospace';ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.lineWidth=6;ctx.strokeStyle='#171612';ctx.fillStyle='#fff0ce';
        ctx.strokeText(String(count),48,24);ctx.fillText(String(count),48,24);
      }
      const map=new THREE.CanvasTexture(canvas);
      if(node.onBelt)map.colorSpace=THREE.SRGBColorSpace;
      node.label.material.map=map;
    }
    node.label.material.needsUpdate=true;
  }
  sync(packets=[],hiddenLayers=new Set(),source='local'){
    if(this.source!==source){this.clear();this.source=source;}
    const active=new Set();
    for(const p of packets){
      active.add(p.id);
      let node=this.nodes.get(p.id);
      if(node&&node.item!==p.item){this.remove(node);this.nodes.delete(p.id);node=null;}
      if(!node){
        const group=new THREE.Group(),sprite=new THREE.Sprite(this.material(p.item));
        const label=new THREE.Sprite(new THREE.SpriteMaterial({transparent:true,depthTest:true,depthWrite:false,toneMapped:false}));
        const onBelt=p.chain!=null;
        if(onBelt){
          sprite.scale.set(BELT_ICON_SIZE,BELT_ICON_SIZE,1);
          label.renderOrder=1;
        }else{
          sprite.scale.set(.44,.44,1);
          label.scale.set(.3,.15,1);
          label.position.set(.13,-.13,.01);
        }
        group.add(sprite,label);this.root.add(group);
        node={group,label,item:p.item,onBelt};this.nodes.set(p.id,node);
      }
      this.count(node,p.count);node.group.position.set(p.x,p.y,p.z);
      node.group.visible=!hiddenLayers.has(Math.floor(p.y-.9));
    }
    for(const [id,node]of this.nodes)if(!active.has(id)){this.remove(node);this.nodes.delete(id);}
  }
  layoutBeltLabels(camera,width,height){
    const worldPerPixel=(camera.top-camera.bottom)/height;
    const halfIcon=BELT_ICON_SIZE/worldPerPixel/2;
    const point=new THREE.Vector3(),towardCamera=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,2);
    const depthPerPixel=worldPerPixel*camera.up.y/Math.max(.25,towardCamera.y);
    const occupied=[],labels=[];
    for(const node of this.nodes.values()){
      if(!node.onBelt||!node.group.visible)continue;
      point.copy(node.group.position).project(camera);
      const x=(point.x+1)*width/2,y=(1-point.y)*height/2;
      occupied.push({left:x-halfIcon,right:x+halfIcon,top:y-halfIcon,bottom:y+halfIcon});
      if(node.label.visible)labels.push({sprite:node.label,x,y});
    }
    for(const {sprite,x,y} of labels){
      const left=x-BELT_LABEL_WIDTH/2,right=x+BELT_LABEL_WIDTH/2;
      // Move a badge down a row only when its preferred position covers an icon or another badge.
      let offset=halfIcon+2*BELT_LABEL_MARGIN,rect;
      for(let row=0;row<3;row++){
        rect={left,right,top:y+offset,bottom:y+offset+BELT_LABEL_HEIGHT};
        if(!occupied.some(other=>overlaps(rect,other)))break;
        if(row<2)offset+=BELT_LABEL_HEIGHT+2*BELT_LABEL_MARGIN;
      }
      occupied.push(rect);
      sprite.scale.set(BELT_LABEL_WIDTH*worldPerPixel,BELT_LABEL_HEIGHT*worldPerPixel,1);
      sprite.center.y=1+offset/BELT_LABEL_HEIGHT;
      // Keep the bottom edge above the belt so its surface cannot cut through the digits.
      sprite.position.copy(towardCamera).multiplyScalar((offset+BELT_LABEL_HEIGHT)*depthPerPixel);
    }
  }
}

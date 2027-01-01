// Original scale models for offline design, made of solid mechanical primitives.
// No files from the game are embedded. The installed model takes precedence.
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const iron=0x5d6570,slate=0x393e47,steel=0x9ea5a8,bronze=0xad6734,brass=0xe3aa59;
const cream=0xf5d191,oak=0x9c5e39,cedar=0xbf7a43,walnut=0x603825,rubber=0x292a30;
const pairs=[-1,1],quarter=Math.PI/2;
const turn={north:0,east:-quarter,south:Math.PI,west:quarter};

// Static components are a single instanced mesh per block state. Separate
// groups share the same axes and animation clock as the imported models.
export function workshopModel(key,state={},cache=new Map()){
  const root=new THREE.Group(),components=[];
  root.userData.workshop=true;
  const meshKey='workshop:metal';
  if(!cache.has(meshKey))cache.set(meshKey,new THREE.MeshStandardMaterial({
    vertexColors:true,metalness:.27,roughness:.65,depthWrite:true
  }));
  function part(geometry,color,x,y,z,rx=0,ry=0,rz=0){
    geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx,ry,rz)));
    geometry.translate(x,y,z);
    const geo=geometry.index?geometry.toNonIndexed():geometry;
    if(geometry!==geo)geometry.dispose();
    const rgb=new THREE.Color(color),colors=new Float32Array(geo.attributes.position.count*3);
    for(let i=0;i<colors.length;i+=3)rgb.toArray(colors,i);
    geo.setAttribute('color',new THREE.BufferAttribute(colors,3));components.push(geo);
  }
  const box=(c,w,h,d,...args)=>part(new THREE.BoxGeometry(w,h,d),c,...args);
  const drum=(c,r,h,x,y,z,axis='y',sides=12)=>part(new THREE.CylinderGeometry(r,r,h,sides),c,x,y,z,axis==='z'?quarter:0,0,axis==='x'?quarter:0);
  function finish(motion){
    if(!components.length)return;
    const geometry=mergeGeometries(components);
    for(const g of components)g.dispose();components.length=0;
    const mesh=new THREE.Mesh(geometry,cache.get(meshKey));
    if(motion)mesh.userData.motion=[motion];
    root.add(mesh);
  }
  function spin(axis='y',y=.5){finish({kind:'spin',axis,origin:[0,y,0]});}
  function shaft(axis='y',length=1){
    drum(steel,.116,length,0,.5,0,axis,8);
    if(axis==='y'){
      box(slate,.048,length+.004,.15,0,.5,0);
      for(const s of pairs)drum(brass,.139,.058,0,.5+s*.35,0,axis,8);
    }else{
      box(slate,.048,.15,length+.004,0,.5,0);
      for(const s of pairs)drum(brass,.14,.065,0,.5,s*.35,axis,8);
    }
  }
  function frame(top=1){
    box(slate,.94,top-.08,.94,0,top/2,0);
    for(const y of [.05,top-.05])box(iron,.995,.10,.995,0,y,0);
    for(const x of pairs)for(const z of pairs){
      box(bronze,.09,top-.16,.09,x*.447,top/2,z*.447);
      drum(brass,.041,.018,x*.424,top-.008,z*.424,'y',6);
    }
  }
  function roller(){
    drum(iron,.297,.835,0,.5,0,'z');
    for(const s of pairs){
      drum(steel,.238,.066,0,.5,s*.417,'z',10);
      drum(bronze,.172,.037,0,.5,s*.455,'z',8);
      box(brass,.052,.223,.03,0,.5,s*.473);
    }
    spin('z');
  }
  function conveyor(){
    const {facing='east',slope='horizontal',part='middle'}=state;
    const incline=slope==='upward'?Math.PI/4:slope==='downward'?-Math.PI/4:slope==='vertical'?quarter:0;
    const length=(slope==='upward'||slope==='downward'?Math.SQRT2:1);
    root.rotation.order='YZX';root.rotation.y=(turn[facing]||0)+quarter;root.rotation.z=incline;
    if(slope==='sideways')root.rotation.x=quarter;
    root.position.set(0,.5,0).sub(new THREE.Vector3(0,.5,0).applyEuler(root.rotation));
    box(rubber,length,.092,.872,0,.21,0);
    for(const s of pairs){
      box(slate,length,.127,.065,0,.5,s*.283);
      box(bronze,length,.038,.045,0,.706,s*.427);
    }
    finish();
    if(part!=='middle')roller();
    else{
      drum(iron,.198,.795,0,.5,0,'z');
      for(const s of pairs)drum(brass,.108,.032,0,.5,s*.405,'z',8);
      spin('z');
    }
    const name='workshop:tread';
    if(!cache.has(name)){
      const rows=32,rgb=new Uint8Array(rows*4);
      for(let i=0;i<rows;i++){
        const c=i%8===0?[27,26,28]:i%8===1?[112,95,80]:[62,55,53];
        rgb.set([...c,255],i*4);
      }
      const map=new THREE.DataTexture(rgb,1,rows);
      map.colorSpace=THREE.SRGBColorSpace;map.wrapT=THREE.RepeatWrapping;map.needsUpdate=true;
      const mat=new THREE.MeshStandardMaterial({map,roughness:.85});
      mat.name=name;cache.set(name,mat);
    }
    const belt=new THREE.BoxGeometry(length,.092,.872);
    for(let i=0;i<belt.attributes.uv.count;i++)belt.attributes.uv.setY(i,belt.attributes.position.getX(i)+.5);
    const strip=new THREE.Mesh(belt.translate(0,.793,0),cache.get(name));
    strip.userData.motion=[{kind:'scroll',axis:'y',factor:['east','north'].includes(facing)?2:-2}];
    root.add(strip);
  }
  function wheel(large){
    const radius=large?.899:.413,n=large?24:12;
    drum(bronze,radius,.198,0,.5,0,'y',n*2);
    for(const s of pairs){
      drum(oak,radius-.061,.036,0,.5+s*.102,0,'y',n);
      drum(brass,.226,.069,0,.5+s*.14,0,'y',10);
      for(let i=0;i<6;i++){
        const a=i*Math.PI/3,r=radius*.685;
        drum(walnut,large?.132:.049,.017,Math.sin(a)*r,.5+s*.122,Math.cos(a)*r,'y',8);
      }
    }
    for(let i=0;i<n;i++){
      const a=i*2*Math.PI/n,r=radius+.045;
      box(i%2?brass:0xcc8d44,.136,.207,.126,Math.sin(a)*r,.5,Math.cos(a)*r,0,a);
    }
    shaft();spin();
  }
  if(key.startsWith('belt:')){state={part:key.slice(5),...state};key='belt';}
  if(!['belt','gear','largegear','shaft'].includes(key))root.rotation.y=turn[state.facing]||0;
  switch(key){
    case 'stone':
      box(0x57595b,1,.97,1,0,.485,0);
      box(0x8e8d85,.978,.051,.978,0,.9745,0);
      for(const s of pairs)for(const t of pairs)drum(0x665f57,.023,.009,s*.397,.996,t*.397,'y',6);
      break;
    case 'shaft':shaft();spin();break;
    case 'gear':case 'largegear':wheel(key==='largegear');break;
    case 'belt':conveyor();break;
    case 'casing':
      frame();
      for(const s of pairs){
        for(const y of [.242,.499,.756]){
          box(oak,.811,.245,.031,0,y,s*.474);
          box(cedar,.031,.245,.811,s*.474,y,0);
        }
        box(walnut,.095,.99,.028,0,.5,s*.483,0,0,.724);
        box(bronze,.028,.99,.09,s*.483,.5,0,.724);
      }
      box(cedar,.745,.017,.745,0,.992,0);
      break;
    case 'chest':
      box(walnut,.91,.568,.842,0,.305,0);
      for(let i=0;i<3;i++)box(i%2?oak:cedar,.913,.156,.86,0,.157+i*.166,0);
      for(const s of pairs){
        box(iron,.064,.555,.888,s*.315,.311,0);
      }
      box(slate,.934,.052,.88,0,.037,0);
      box(iron,.948,.051,.894,0,.578,0);
      finish();
      box(cedar,.93,.201,.855,0,.728,0);
      box(bronze,.957,.054,.895,0,.636,0);
      for(const s of pairs)box(iron,.065,.222,.889,s*.315,.731,0);
      box(brass,.146,.204,.080,0,.59,-.448);
      box(walnut,.045,.086,.016,0,.588,-.49);
      finish({kind:'lid',axis:'x',origin:[0,.612,.444]});break;
    case 'press':
      frame();
      for(const s of pairs){
        drum(bronze,.313,.037,0,.5,s*.468,'z',12);
        drum(slate,.202,.034,0,.5,s*.484,'z',10);
        box(iron,.03,.635,.675,s*.464,.5,0);
        for(let i=-1;i<=1;i++)box(brass,.029,.039,.452,s*.48,.5+i*.129,0);
      }
      drum(iron,.315,.18,0,-.013,0);
      drum(brass,.278,.068,0,-.115,0);
      finish();shaft('z');spin('z');
      drum(steel,.179,.94,0,.007,0);
      drum(bronze,.24,.084,0,-.39,0);
      box(brass,.697,.065,.697,0,-.456,0);
      box(slate,.752,.126,.752,0,-.548,0);
      finish({kind:'press',origin:[0,0,0],axis:'y'});break;
    case 'create:water_wheel':{
      root.rotation.x=state.facing==='up'?quarter:state.facing==='down'?-quarter:0;
      root.position.set(0,.5,0).sub(new THREE.Vector3(0,.5,0).applyEuler(root.rotation));
      shaft('z');
      drum(walnut,.268,.79,0,.5,0,'z',12);
      for(const s of pairs){
        drum(brass,.222,.075,0,.5,s*.417,'z',12);
        drum(slate,.164,.043,0,.5,s*.464,'z',8);
      }
      for(let i=0;i<12;i++){
        const a=i*Math.PI/6,x=Math.cos(a),y=Math.sin(a);
        for(const s of pairs){
          box(oak,.6,.073,.102,.492*x,.5+.492*y,s*.32,0,0,a);
          box(bronze,.086,.416,.105,.719*x,.5+.719*y,s*.329,0,0,a);
          drum(brass,.036,.034,.722*x,.5+.722*y,s*.39,'z',6);
        }
        box(i%2?cedar:oak,.286,.082,.907,.826*x,.5+.826*y,0,0,0,a+.16);
        box(walnut,.04,.096,.93,.951*x,.5+.951*y,0,0,0,a);
      }
      spin('z');break;
    }
    case 'motor':
      root.rotation.x=state.facing==='up'?quarter:state.facing==='down'?-quarter:0;
      root.position.set(0,.5,0).sub(new THREE.Vector3(0,.5,0).applyEuler(root.rotation));
      drum(bronze,.293,.643,0,.5,.071,'z',8);
      for(const z of [-.244,.312])drum(brass,.336,.085,0,.5,z,'z',8);
      drum(iron,.236,.13,0,.5,-.344,'z',10);
      drum(slate,.228,.062,0,.5,.405,'z',10);
      finish();drum(steel,.125,.354,0,.5,-.324,'z',8);
      box(slate,.05,.176,.024,0,.5,-.493);spin('z');break;
    case 'depot':
      box(iron,.902,.723,.902,0,.365,0);
      box(bronze,.98,.109,.98,0,.729,0);
      box(steel,.86,.064,.86,0,.815,0);break;
    case 'create:mechanical_saw':{
      const first=(state.axis_along_first??state.axis_along_first_coordinate)==='true';
      root.rotation.y=first?quarter:0;
      frame(.761);
      for(const s of pairs)box(bronze,.757,.036,.057,0,.759,s*.324);
      finish();
      drum(steel,.435,.047,0,.529,0,'z',24);
      for(let i=0;i<20;i++){
        const a=i*Math.PI/10;
        box(iron,.09,.078,.051,Math.cos(a)*.432,.529+Math.sin(a)*.432,0,0,0,a+.3);
      }
      drum(steel,.116,1,0,.529,0,'z',8);spin('z',.529);break;
    }
    case 'create:smart_chute':
      box(iron,.781,.953,.781,0,.503,0);
      for(const y of [.054,.455,.95])box(bronze,.930,.093,.930,0,y,0);
      for(const s of pairs)for(const t of pairs)box(brass,.079,.741,.079,s*.389,.51,t*.389);
      box(slate,.729,.028,.729,0,.983,0);break;
    case 'create:brass_funnel':case 'create:brass_belt_funnel':
    case 'create:andesite_belt_funnel':case 'funnel':{
      const color=key.includes('brass')?brass:steel;
      box(slate,.794,.832,.25,0,.54,.371);
      box(color,.898,.451,.114,0,.717,.148,-Math.PI/8);
      box(rubber,.706,.242,.063,0,.265,.181);
      for(const s of pairs)box(color,.093,.707,.276,s*.373,.457,.164,-Math.PI/11);
      box(bronze,.803,.067,.196,0,.139,.037);
      break;
    }
    case 'glass':
      for(const s of pairs)for(const t of pairs){
        box(iron,.055,1,.055,s*.4725,.5,t*.4725);
        box(steel,1,.055,.055,0,.5+s*.4725,t*.4725);
        box(iron,.055,.055,1,t*.4725,.5+s*.4725,0);
      }
      break;
    default:
      // Solid, neutral placeholder. The inset diagonal distinguishes missing
      // resources without turning a whole assembly into transparent lines.
      frame();
      for(const s of pairs){
        box(bronze,.108,.863,.038,0,.5,s*.471,0,0,-.8);
        box(bronze,.038,.863,.108,s*.471,.5,0,.8);
      }
      box(cream,.371,.038,.371,0,.995,0,0,Math.PI/4);
  }
  finish();root.updateMatrixWorld(true);return root;
}

import {getResourceCore} from './rust-core.mjs';

const minWasmObjLength = 2048;

export function parseOBJ(input,materialTextures={},fallback,flipV=false){
  if(input.length>=minWasmObjLength){
    const meshes=getResourceCore()?.parseObj(input,materialTextures,fallback,flipV);
    if(meshes)return meshes;
  }
  return parseOBJJs(Buffer.isBuffer(input)?input.toString('utf8'):input,materialTextures,fallback,flipV);
}

function parseOBJJs(text,materialTextures,fallback,flipV){
  const positions=[],uvs=[],normals=[],batches=new Map();let material='';
  const index=(value,array)=>{const n=Number(value);return n<0?array.length+n:n-1;};
  for(const raw of text.split(/\r?\n/)){const [type,...args]=raw.trim().split(/\s+/);if(type==='v')positions.push(args.slice(0,3).map(Number));else if(type==='vt')uvs.push(args.slice(0,2).map(Number));else if(type==='vn')normals.push(args.slice(0,3).map(Number));else if(type==='usemtl')material=args.join(' ');else if(type==='f'){
    const texture=materialTextures[material]||fallback;if(!texture)throw Error('OBJ: не найдена текстура материала '+material);if(!batches.has(texture))batches.set(texture,{texture,positions:[],uvs:[],normals:[]});const batch=batches.get(texture);
    for(let i=1;i<args.length-1;i++)for(const item of [args[0],args[i],args[i+1]]){const [v,t,n]=item.split('/'),p=positions[index(v,positions)];if(!p||!p.every(Number.isFinite))throw Error('OBJ: повреждена вершина');const uv=t?uvs[index(t,uvs)]||[0,0]:[0,0];batch.positions.push(p[0]-.5,p[1],p[2]-.5);batch.uvs.push(uv[0],flipV?1-uv[1]:uv[1]);batch.normals.push(...(n?normals[index(n,normals)]||[0,0,0]:[0,0,0]));}
  }}
  return [...batches.values()];
}
export function parseMTL(text){const result={};let material='';for(const line of text.split(/\r?\n/)){const [type,...args]=line.trim().split(/\s+/);if(type==='newmtl')material=args.join(' ');else if(type==='map_Kd'&&material)result[material]=args.at(-1);}return result;}

import {blockState} from './behavior.js';
import {filterAccepts} from './block-controls.js';
import {BELT_PACKET_GAP,reachesBeltPosition} from './belt-packets.js';
import {hasSimulationKernel,runSimulationBatch} from './simulation-batch.js';
import {compileMachinesLayout,MIN_MACHINES_FOR_WASM} from './machines-layout.js';
const idOf=(b,defs)=>defs[b.key]?.id||(b.key==='press'?'create:mechanical_press':b.key==='depot'?'create:depot':b.key);
const beltUnder=(chain,{block})=>chain?.find(b=>b.x===block.x&&b.z===block.z&&block.y-b.y===2);
export const pressStroke=progress=>progress<=0||progress>=1?0:progress<.4?(1-Math.cos(progress/.4*Math.PI))/2:progress<.6?1:(1+Math.cos((progress-.6)/.4*Math.PI))/2;
const MAX_RECIPE_PAIRS=131072;
function rustRecipeIndex(recipes){
  if(!Array.isArray(recipes)||recipes.length<16||!hasSimulationKernel('processing_recipe_index'))return null;
  const items=[null],ids=new Map(),rows=[];
  let pairs=0;
  function id(item){
    if(!ids.has(item)){ids.set(item,items.length);items.push(item);}
    return ids.get(item);
  }
  for(const [index,recipe]of recipes.entries()){
    const deploying=recipe.type==='deploying';
    if(!deploying&&recipe.type!=='pressing')continue;
    const held=deploying?recipe.held:[];
    if(!Array.isArray(recipe.input)||!Array.isArray(held))return null;
    if(deploying&&!held.length)continue;
    pairs+=recipe.input.length*Math.max(1,held.length);
    if(pairs>MAX_RECIPE_PAIRS)return null;
    rows.push(index,recipe.input.length,held.length);
    for(const item of recipe.input)rows.push(id(item));
    for(const item of held)rows.push(id(item));
  }
  if(!pairs)return null;
  const result=runSimulationBatch('processing_recipe_index',Float64Array.from(rows),1+pairs*3);
  if(!result)return null;
  const pressing=new Map(),deploying=new Map();
  for(let i=1;i<=result[0]*3;i+=3){
    const item=items[result[i]],tool=result[i+1],recipe=recipes[result[i+2]];
    if(!tool){pressing.set(item,recipe);continue;}
    if(!deploying.has(item))deploying.set(item,new Map());
    deploying.get(item).set(items[tool],recipe);
  }
  return {pressing,deploying};
}
export class ProcessingPreview{
  constructor(){this.machines=new Map();this.reset();}
  reset(){for(const m of this.machines.values()){m.job=null;m.stroke=0;}this.completed=0;}
  sync(transport,recipes=[]){this.recipes=recipes;this.recipeIndex=undefined;this.machineLayout=undefined;this.localGates=undefined;const machines=new Map();for(const b of transport.blocks.values()){const id=idOf(b,transport.definitions),kind=/(?:mechanical_press|_press)$/.test(id)?'pressing':/(?:^|:)deployer$|_deployer$/.test(id)?'deploying':null;if(!kind)continue;const state=blockState(b,transport.definitions[b.key]);if(kind==='deploying'&&state.facing!=='down')continue;const old=this.machines.get(b.id),same=old&&['x','y','z'].every((a,i)=>old.location[i]===b[a]);machines.set(b.id,{block:b,location:[b.x,b.y,b.z],kind,stroke:same?old.stroke:0,job:same?old.job:null});}this.machines=machines;}
  rpm(m,t){const info=t.network.blocks.get(m.block.id);return info?.status==='powered'?Math.abs(info.rpm):0;}
  held(m,t){const tool=m.block.settings?.processing?.heldItem;return{item:tool||null,count:t.tools.get(m.block.id)||0};}
  recipe(m,item,t){
    const held=this.held(m,t);
    if(m.kind==='deploying'&&!filterAccepts(m.block.settings?.filter,held.item))return;
    if(this.recipeIndex===undefined)this.recipeIndex=rustRecipeIndex(this.recipes);
    if(this.recipeIndex){
      if(m.kind==='deploying')return held.count>0?this.recipeIndex.deploying.get(item)?.get(held.item):undefined;
      return this.recipeIndex.pressing.get(item);
    }
    return this.recipes?.find(r=>r.type===m.kind&&r.input.includes(item)&&(m.kind!=='deploying'||r.held.includes(held.item)&&held.count>0));
  }
  beltGates(chain){
    if(this.machineLayout)return this.machineLayout.gates.get(chain);
    if(!chain||!this.machines.size||this.machines.size>=MIN_MACHINES_FOR_WASM)return;
    this.localGates??=new WeakMap();
    let gates=this.localGates.get(chain);
    if(!gates){
      gates=[];
      for(const machine of this.machines.values()){
        const belt=beltUnder(chain,machine);
        if(belt)gates.push({machine,index:belt.settings.belt.index});
      }
      this.localGates.set(chain,gates);
    }
    return gates;
  }
  hasBeltMachine(chain,old,next,sign){
    const gates=this.beltGates(chain);
    if(gates)return gates.some(gate=>reachesBeltPosition(gate.index,old,next,sign));
    for(const machine of this.machines.values()){
      const belt=beltUnder(chain,machine);
      if(belt&&reachesBeltPosition(belt.settings.belt.index,old,next,sign))return true;
    }
    return false;
  }
  gate(p,old,next,chainId,sign,t){
    const chain=t.chains.get(chainId);
    const gates=this.beltGates(chain);
    for(const entry of gates??this.machines.values()){
      const m=gates?entry.machine:entry;
      const index=gates?entry.index:beltUnder(chain,m)?.settings.belt.index;
      if(index===undefined)continue;
      if(m.job?.packet===p)return{position:index,held:true};
      if(p.skipMachines?.includes(m.block.id)||!this.rpm(m,t)||!reachesBeltPosition(index,old,next,sign))continue;
      const recipe=this.recipe(m,p.item,t);if(!recipe)continue;
      if(!m.job)m.job={packet:p,recipe,progress:0,emitted:false,chain:chainId,index,sign};
      return{position:index,held:true};
    }
    return{position:next,held:false};
  }
  emit(m,job,t){const r=job.recipe;if(m.kind==='deploying'){const held=this.held(m,t);if(!r.held.includes(held.item)||held.count<1)return false;}
    if(job.packet){const p=job.packet;if(p.count<1)return false;const chain=t.chains.get(job.chain);if(!chain)return false;const b=chain[job.index];try{t.spawn(b,r.result.item,r.result.count,{position:job.index+(Math.sign(t.chainSpeed(chain))||job.sign)*BELT_PACKET_GAP,skipMachines:[m.block.id]});}catch{return false;}p.count--;}
    else{const inv=t.inventories.get(job.depot),n=inv?.get(job.input)||0;if(!n)return false;if(n===1)inv.delete(job.input);else inv.set(job.input,n-1);inv.set(r.result.item,(inv.get(r.result.item)||0)+r.result.count);t.recordFlow(job.depot,'received',r.result.count,r.result.item);}
    if(m.kind==='deploying'&&!r.keepHeld)t.tools.set(m.block.id,this.held(m,t).count-1);t.craftedDelta+=r.result.count-1;this.completed++;t.revision++;return true;
  }
  tick(dt,t){
    if(this.machineLayout===undefined)this.machineLayout=compileMachinesLayout(t,this.machines);
    for(const m of this.machines.values()){
      const rpm=this.rpm(m,t);
      if(!m.job&&rpm){
        const depot=this.machineLayout?this.machineLayout.depots.get(m.block.id):
          t.grid.get([m.block.x,m.block.y-2,m.block.z].join(','));
        if(depot&&idOf(depot,t.definitions)==='create:depot'){
          for(const [item,count]of t.inventories.get(depot.id)||[]){
            const recipe=count&&this.recipe(m,item,t);
            if(recipe){m.job={depot:depot.id,input:item,recipe,progress:0,emitted:false};break;}
          }
        }
      }
      const job=m.job;
      if(!job){m.stroke=0;continue;}
      if(job.packet&&!t.packets.includes(job.packet)&&!job.emitted||job.depot&&!t.inventories.has(job.depot)){
        m.job=null;m.stroke=0;continue;
      }
      if(!job.emitted&&!this.recipe(m,job.packet?.item||job.input,t)){m.job=null;m.stroke=0;continue;}
      if(!rpm)continue;
      const next=Math.min(1,job.progress+dt*Math.max(.25,rpm/32));
      if(next>=.5&&!job.emitted&&this.emit(m,job,t))job.emitted=true;
      job.progress=next;
      m.stroke=pressStroke(next);
      if(next>=1&&job.emitted){m.job=null;m.stroke=0;}
    }
  }
  poses(){return new Map([...this.machines].map(([id,m])=>[id,{stroke:m.stroke,kind:m.kind,working:!!m.job,waitingOutput:!!m.job&&m.job.progress>=1&&!m.job.emitted,recipe:m.job?.recipe.id}]));}
}

import {blockState} from './behavior.js';
import {filterAccepts,readFilter,tunnelSides} from './block-controls.js';
import {reachesBeltPosition} from './belt-packets.js';
import {hasSimulationKernel,integerGridPosition,runSimulationBatch} from './simulation-batch.js';

const steps={north:[0,0,-1],east:[1,0,0],south:[0,0,1],west:[-1,0,0],up:[0,1,0],down:[0,-1,0]};
const face=([x,y,z])=>x?(x>0?'east':'west'):z?(z>0?'south':'north'):y>0?'up':'down';
const at=(t,b,offset)=>t.grid.get([b.x+offset[0],b.y+offset[1],b.z+offset[2]].join(','));
const opposite=d=>d.map(v=>-v);
function configuredCount(filter,count){
  if(filter.mode==='exactly'&&count<filter.count)return 0;
  return Math.min(count,filter.mode==='any'?64:filter.count);
}
function spec(t,b){
  const def=t.definitions[b.key];return {block:b,state:blockState(b,def),filter:readFilter(b),id:def?.id||b.key};
}
function fromStore(t,b){
  if(!b)return [];
  const source=t.sources.get(b.id);
  if(source)return source.filter.item?[{item:source.filter.item,count:64}]:[];
  return t.stock(b.id);
}
function extract(t,b,item,n){
  if(t.sources.has(b.id)){t.added+=n;return n;}
  return t.withdraw(b.id,item,n);
}
function accepted(t,b,item){
  if(!b||t.sources.has(b.id))return false;
  const chute=t.chutes.get(b.id);
  if(chute&&(chute.state.powered==='true'||!filterAccepts(chute.filter,item)))return false;
  return true;
}
function send(t,b,item,count,exact=false){
  if(!accepted(t,b,item)||!count)return 0;
  if(b.settings?.belt){
    const chain=t.chains.get(b.settings.belt.chain);
    if(!chain||!['horizontal','upward','downward'].includes(b.properties?.slope||'horizontal'))return 0;
    try{t.spawn(b,item,count);return count;}catch{return 0;}
  }
  if(exact&&t.room(b.id,item)<count)return 0;
  return t.deposit(b.id,item,count);
}
function move(t,source,target,filter){
  if(!source||!target||t.members(source.id).includes(target.id))return 0;
  for(const {item,count}of fromStore(t,source)){
    if(!filterAccepts(filter,item))continue;
    const n=configuredCount(filter,count);if(!n)continue;
    const sent=send(t,target,item,n,filter.mode==='exactly');
    if(sent){extract(t,source,item,sent);return sent;}
  }
  return 0;
}
function resolveLinks(t,devices){
  if(!devices.length)return;
  const cells=t.grid.size<=8*devices.length&&hasSimulationKernel('logistics_links')?[...t.grid.values()]:null;
  let links=null;
  if(cells&&cells.every(integerGridPosition)&&devices.every(({block,direction})=>Array.isArray(direction)&&integerGridPosition(block))){
    const input=new Float64Array(cells.length*3+devices.length*7);
    for(const [index,{x,y,z}]of cells.entries())input.set([x,y,z],index*3);
    for(const [index,{block:{x,y,z},direction,kind}]of devices.entries())
      input.set([x,y,z,...direction,kind],cells.length*3+index*7);
    links=runSimulationBatch('logistics_links',input,devices.length*3,cells.length);
  }
  for(const [index,{block,direction,kind,connect}]of devices.entries()){
    if(links){
      connect(cells[links[index*3]],cells[links[index*3+1]],cells[links[index*3+2]]);
    }else if(kind===0){
      connect(at(t,block,steps.up),at(t,block,[direction[0],-1,direction[2]]));
    }else if(kind===1){
      connect(at(t,block,direction));
    }else if(kind===2){
      connect(at(t,block,steps.down));
    }else{
      connect(at(t,block,opposite(direction)),at(t,block,steps.down),at(t,block,direction));
    }
  }
}
export function syncLogistics(t,recipes){
  const previous=t.saws;
  t.chutes=new Map();t.sources=new Map();t.detectors=new Map();t.saws=new Map();t.tunnels=new Map();t.transfers=[];
  const cutting=recipes.filter(r=>r.type==='cutting'),devices=[];
  for(const b of t.blocks.values()){
    const id=t.definitions[b.key]?.id||b.key;
    if(!id.startsWith('create:'))continue;
    if(id==='create:smart_chute'||id==='create:chute'){
      const chute=spec(t,b),d=steps[chute.state.facing]||steps.down;
      if(id==='create:chute')chute.filter={item:null,count:0,mode:'any'};
      devices.push({block:b,direction:d,kind:0,connect(input,output){chute.input=input;chute.output=output;}});
      t.chutes.set(b.id,chute);
    }else if(id==='create:creative_crate')t.sources.set(b.id,spec(t,b));
    else if(id==='create:content_observer'||id==='create:stockpile_switch'){
      const detector=spec(t,b),{target,facing}=detector.state;
      const direction=steps[target==='floor'?'down':target==='ceiling'?'up':facing]||steps.north;
      devices.push({block:b,direction,kind:1,connect(source){detector.source=source;}});
      t.detectors.set(b.id,detector);
    }else if(id==='create:mechanical_saw'&&t.inventories.has(b.id)){
      const saw=spec(t,b),old=previous?.get(b.id),first=(saw.state.axis_along_first??saw.state.axis_along_first_coordinate)==='true';
      saw.travel=first?[0,0,-1]:[1,0,0];saw.recipes=cutting.filter(r=>filterAccepts(saw.filter,r.result.item));
      saw.job=old?.job||null;saw.ready=old?.ready||new Map();t.saws.set(b.id,saw);
    }else if(id==='create:brass_tunnel'){
      const tunnel=spec(t,b);
      devices.push({block:b,direction:steps.down,kind:2,connect(belt){
        if(!belt?.settings?.belt)return;
        tunnel.sides=tunnelSides(tunnel.state);t.tunnels.set(belt.id,tunnel);
      }});
    }else if(/^create:(andesite|brass)_(belt_)?funnel$/.test(id)){
      const f=spec(t,b),direction=steps[f.state.facing]||steps.north;
      if(f.state.powered==='true')continue;
      devices.push({block:b,direction,kind:3,connect(back,below,forward){
        if(below?.settings?.belt&&id.includes('_belt_'))return;
        const front=below&&t.inventories.has(below.id)&&!direction[1]?below:forward;
        const pushing=f.state.shape?f.state.shape==='pushing':f.state.extracting==='true';
        if(!front||!back)return;
        t.transfers.push({...f,source:pushing?back:front,target:pushing?front:back});
      }});
    }
  }
  resolveLinks(t,devices);
  t.gravity=[...t.chutes.values()].sort((a,b)=>a.block.y-b.block.y);
  t.passive=!!(t.gravity.length||t.transfers.length);
  t.hasSources=t.sources.size>0;
}
export function detectorState(t,id){
  const detector=t.detectors?.get(id);if(!detector)return null;
  const {filter,source}=detector;
  if(!source)return {count:0,source:null};
  let count=0;
  for(const s of fromStore(t,source))if(filterAccepts(filter,s.item))count+=s.count;
  const belt=source.settings?.belt;
  if(belt)for(const p of t.packets)if(p.chain===belt.chain&&Math.abs(p.position-belt.index)<.5&&filterAccepts(filter,p.item))count+=p.count;
  return {count,source:source.id};
}
export function tickTransfers(t){
  for(const {block,input,output,filter,state}of t.gravity){
    if(state.powered==='true'||t.cooldowns.get(block.id)>0)continue;
    const inventory=t.stock(block.id);
    // Keep an accepted stack in the chute while its destination is blocked.
    // Previously accepted items are still allowed to leave after a filter change.
    const moved=inventory.length?move(t,block,output,{mode:'any'}):
      input&&!t.chutes.has(input.id)&&!t.saws.has(input.id)?move(t,input,block,filter):0;
    if(moved){t.cooldowns.set(block.id,.2);if(inventory.length&&t.inventories.has(output?.id)&&!t.chutes.has(output.id)&&!t.saws.has(output.id))t.collected+=moved;}
  }
  for(const f of t.transfers){
    if(t.cooldowns.get(f.block.id)>0)continue;
    const n=move(t,f.source,f.target,f.filter);
    if(n){t.cooldowns.set(f.block.id,.4);if(t.inventories.has(f.target.id))t.collected+=n;}
  }
}
export function tunnelGate(t,p,chain,old,next,sign){
  if(!t.tunnels.size)return null;
  for(const b of chain){
    const gate=t.tunnels.get(b.id),i=b.settings.belt.index;
    if(!gate||!reachesBeltPosition(i,old,next,sign))continue;
    const d=[Math.sign(chain.at(-1).x-chain[0].x)*sign,0,Math.sign(chain.at(-1).z-chain[0].z)*sign];
    const front=face(d),back=face(opposite(d));
    const allows=side=>filterAccepts(readFilter(gate.block,side),p.item);
    if(!allows(back))return i;
    for(const side of gate.sides){
      if(side===front||side===back||!gate.block.settings?.filters?.[side]||!allows(side))continue;
      const target=at(t,gate.block,steps[side]),adjacent=at(t,b,steps[side]);
      const dest=t.inventories.has(target?.id)?target:adjacent;
      if(dest?.settings?.belt?.chain===p.chain)continue;
      const moved=send(t,dest,p.item,p.count);
      if(moved){p.count-=moved;if(t.inventories.has(dest.id))t.collected+=moved;return i;}
    }
    if(!allows(front))return i;
  }
  return null;
}
export {fromStore,extract};

// The upward saw has a work surface of its own. It receives stacks at the
// end of a belt, from above or by hand, and feeds the next block along its axis.
function sawSpeed(t,saw){const info=t.network.blocks.get(saw.block.id);return info?.status==='powered'?info.rpm:0;}
const sawDirection=(saw,rpm)=>saw.travel.map(v=>v*Math.sign(rpm));
export function feedSaw(t,p,chain,sign){
  const inlets=t.processing?.machineLayout?.inlets.get(chain),linked=inlets?.[sign>0?1:0];
  if(inlets&&!linked)return false;
  const b=sign>0?chain.at(-1):chain[0];
  const step=[Math.sign(chain.at(-1).x-chain[0].x)*sign,0,Math.sign(chain.at(-1).z-chain[0].z)*sign];
  const saw=linked??t.saws.get(at(t,b,step)?.id);if(!saw)return false;
  const rpm=sawSpeed(t,saw);
  if(!rpm||!sawDirection(saw,rpm).every((v,i)=>v===step[i]))return true;
  const n=send(t,saw.block,p.item,p.count,true);p.count-=n;return true;
}
export function tickSaws(t,dt){
  for(const saw of t.saws.values()){
    const {block,ready}=saw,id=block.id,rpm=sawSpeed(t,saw);
    if(!rpm)continue;
    const outputs=t.processing?.machineLayout?.outputs.get(id);
    const dest=outputs?outputs[rpm>0?1:0]:at(t,block,sawDirection(saw,rpm)),inventory=t.inventories.get(id);
    for(const [item,amount]of ready){
      const available=Math.min(amount,inventory.get(item)||0);
      if(!available){ready.delete(item);continue;}
      const moved=send(t,dest,item,Math.min(64,available));
      if(moved){t.withdraw(id,item,moved);if(t.inventories.has(dest.id))t.collected+=moved;}
    }
    const input=[...inventory].find(([key,n])=>n>(ready.get(key)||0))?.[0];
    const recipe=input&&saw.recipes.find(r=>r.input.includes(input));
    if(!recipe){saw.job=null;continue;}
    if(saw.job?.input!==input||saw.job?.recipeId!==recipe.id)saw.job={input,recipeId:recipe.id,progress:0};
    const job=saw.job;
    job.progress=Math.min(1,job.progress+dt*Math.max(.25,Math.abs(rpm)/16)*20/(recipe.time||50));
    if(job.progress<1)continue;
    const {item,count}=recipe.result;
    if(t.room(id,item)<count&&(inventory.get(input)>1||inventory.has(item))){job.blocked=true;continue;}
    const left=inventory.get(input)-1;
    if(left)inventory.set(input,left);else inventory.delete(input);
    inventory.set(item,(inventory.get(item)||0)+count);
    ready.set(item,(ready.get(item)||0)+count);t.recordFlow(id,'received',count,item);
    t.craftedDelta+=count-1;t.processing.completed++;saw.job=null;
  }
}

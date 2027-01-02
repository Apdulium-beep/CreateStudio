import {blockState} from './behavior.js';
import {hasSimulationKernel,integerGridPosition,runSimulationBatch} from './simulation-batch.js';

export function inventorySlots(id){
  if(['minecraft:chest','minecraft:trapped_chest','minecraft:barrel'].includes(id)||/^minecraft:(?:[a-z_]+_)?shulker_box$/.test(id))return 27;
  if(id==='create:item_vault')return 20;
  if(['minecraft:dropper','minecraft:dispenser','create:basin'].includes(id))return 9;
  if(id==='minecraft:hopper')return 5;
  if(id==='create:mechanical_saw')return 2;
  if(['create:depot','create:chute','create:smart_chute'].includes(id))return 1;
  return 0;
}
const chest=id=>id==='minecraft:chest'||id==='minecraft:trapped_chest';
const location=({x,y,z})=>x+','+y+','+z;
const sum=values=>Array.from(values).reduce((a,b)=>a+b,0);
function space(inventory,slots,item){
  let used=0;
  for(const count of inventory.values())used+=Math.ceil(count/64);
  const rest=(inventory.get(item)||0)%64;
  return Math.max(0,(slots-used)*64+(rest?64-rest:0));
}

function rustGroups(candidates,states,idOf,grid){
  if(!candidates.length||!hasSimulationKernel('storage_groups')||
    !candidates.every(integerGridPosition))return null;
  const facingCodes=new Map([['north',0],['south',1]]);
  const input=new Float64Array(candidates.length*9);
  for(const [index,b]of candidates.entries()){
    const state=states.get(b.id),id=idOf(b),facing=state.facing||'north',axis=state.axis||'x';
    if(!facingCodes.has(facing))facingCodes.set(facing,facingCodes.size);
    input.set([b.x,b.y,b.z,Number(grid.get(location(b))===b),
      id==='minecraft:chest'?0:id==='minecraft:trapped_chest'?1:2,
      facingCodes.get(facing),axis==='x'?0:axis==='z'?2:1,
      state.type==='left'?1:state.type==='right'?2:0,
      Number(b.autoConnect===false||!!b.manualProperties?.includes('type'))],index*9);
  }
  const result=runSimulationBatch('storage_groups',input,1+2*candidates.length);
  if(!result)return null;
  const groups=[];
  let cursor=1;
  for(let i=0;i<result[0];i++){
    const size=result[cursor++],members=[];
    for(let j=0;j<size;j++)members.push(candidates[result[cursor++]]);
    groups.push(members);
  }
  return groups;
}

// Each physical block owns its contents. Joining/splitting a vault or a double
// chest changes which inventories are accessible, without duplicating stacks.
export class InventoryPreview{
  constructor(){
    this.inventories=new Map();this.groups=new Map();this.flows=new Map();this.capacities=new Map();
  }
  resetStorage(){
    for(const inventory of this.inventories.values())inventory.clear();
    this.flows.clear();this.removed=0;
  }
  syncStorage(idOf){
    this.groups.clear();this.capacities.clear();this.depots=[];
    const candidates=[],states=new Map();
    for(const b of this.blocks.values()){
      const id=idOf(b),slots=inventorySlots(id);if(!slots)continue;
      const state=blockState(b,this.definitions[b.key]);
      if(id==='create:mechanical_saw'&&state.facing!=='up')continue;
      if(id==='create:depot')this.depots.push(b);
      if(!this.inventories.has(b.id))this.inventories.set(b.id,new Map());
      this.capacities.set(b.id,slots);states.set(b.id,state);
      if(chest(id)||id==='create:item_vault')candidates.push(b);
    }
    for(const [id,inventory]of this.inventories)if(!this.capacities.has(id)){
      this.recovered+=sum(inventory.values());this.inventories.delete(id);this.flows.delete(id);
    }
    const group=members=>{const ids=members.map(b=>b.id);for(const id of ids)this.groups.set(id,ids);};
    const grouped=rustGroups(candidates,states,idOf,this.grid);
    if(grouped){for(const members of grouped)group(members);return;}
    candidates.sort((a,b)=>a.y-b.y||a.x-b.x||a.z-b.z);
    for(const b of candidates){
      if(this.groups.has(b.id))continue;
      const id=idOf(b),state=states.get(b.id),available=other=>other&&idOf(other)===id&&!this.groups.has(other.id);
      if(chest(id)){
        const facing=state.facing||'north',axis=['north','south'].includes(facing)?'x':'z';
        const neighbor=this.grid.get(location({...b,[axis]:b[axis]+1}));
        if(!available(neighbor)||(states.get(neighbor.id).facing||'north')!==facing)continue;
        if(b.autoConnect===false||neighbor.autoConnect===false||b.manualProperties?.includes('type')||neighbor.manualProperties?.includes('type')){
          if(!['left','right'].includes(state.type)||state.type===states.get(neighbor.id).type||!['left','right'].includes(states.get(neighbor.id).type))continue;
        }
        group([b,neighbor]);continue;
      }
      const axis=state.axis==='z'?'z':'x',cross=axis==='x'?'z':'x';
      for(let width=3;width>0;width--){
        const members=[];
        for(let i=0;i<width*3;i++){
          const slice=[];
          for(let y=0;y<width;y++)for(let j=0;j<width;j++){
            const other=this.grid.get(location({...b,y:b.y+y,[axis]:b[axis]+i,[cross]:b[cross]+j}));
            if(available(other)&&(states.get(other.id).axis||'x')===axis)slice.push(other);
          }
          if(slice.length!==width*width)break;
          members.push(...slice);
        }
        if(members.length){group(members);break;}
      }
    }
  }
  members(id){return this.groups.get(id)||(this.inventories.has(id)?[id]:[]);}
  stock(id){
    const combined=new Map();
    for(const slot of this.members(id))for(const [item,count]of this.inventories.get(slot))combined.set(item,(combined.get(item)||0)+count);
    return Array.from(combined,([item,count])=>({item,count}));
  }
  room(id,item){
    let total=0;
    for(const n of this.members(id))total+=space(this.inventories.get(n),this.capacities.get(n),item);
    return total;
  }
  recordFlow(id,field,amount,item){
    const flow=this.flows.get(id)||{received:0,sent:0,placed:0,taken:0};
    flow[field]+=amount;flow.last={field,item,amount,revision:++this.revision};this.flows.set(id,flow);
  }
  deposit(id,item,count,field='received'){
    if(!Number.isInteger(count)||count<=0)return 0;
    let rest=count;
    let ids=this.members(id);
    if(ids.length>1){
      const withItem=[],withoutItem=[];
      for(const n of ids)(this.inventories.get(n).has(item)?withItem:withoutItem).push(n);
      ids=withItem.concat(withoutItem);
    }
    for(const n of ids){
      const inventory=this.inventories.get(n),amount=Math.min(rest,space(inventory,this.capacities.get(n),item));
      if(!amount)continue;
      inventory.set(item,(inventory.get(item)||0)+amount);this.recordFlow(n,field,amount,item);
      rest-=amount;if(!rest)break;
    }
    return count-rest;
  }
  withdraw(id,item,count,field='sent'){
    if(!Number.isInteger(count)||count<=0)return 0;
    let rest=count;
    for(const n of this.members(id)){
      const inventory=this.inventories.get(n),available=inventory.get(item)||0,amount=Math.min(rest,available);
      if(!amount)continue;
      if(amount===available)inventory.delete(item);else inventory.set(item,available-amount);
      const ready=this.saws?.get(n)?.ready;
      if(ready?.has(item)){const left=ready.get(item)-amount;if(left>0)ready.set(item,left);else ready.delete(item);}
      this.recordFlow(n,field,amount,item);rest-=amount;if(!rest)break;
    }
    if(field==='taken')this.removed+=count-rest;
    return count-rest;
  }
  inspect(id){
    const ids=this.members(id),slots=[],flows={received:0,sent:0,placed:0,taken:0};
    if(!ids.length)return null;
    let total=0,capacity=0,last=null;
    for(const n of ids){
      capacity+=this.capacities.get(n);
      for(const [item,count]of this.inventories.get(n)){
        total+=count;
        for(let left=count;left>0;left-=64)slots.push({item,count:Math.min(64,left)});
      }
      const flow=this.flows.get(n);
      if(!flow)continue;
      for(const key of Object.keys(flows))flows[key]+=flow[key];
      if(!last||flow.last.revision>last.revision)last=flow.last;
    }
    return {members:ids.length,capacity,total,slots,...flows,last};
  }
}

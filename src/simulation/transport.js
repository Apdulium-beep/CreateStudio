import {blockState} from './behavior.js';
import {ProcessingPreview} from './processing.js';
import {filterAccepts,normalizeFilter,validItemId} from './block-controls.js';
import {syncLogistics,tickTransfers,detectorState,tunnelGate,tickSaws,feedSaw,fromStore,extract} from './logistics.js';
import {InventoryPreview,inventorySlots} from './storage.js';
import {beltTravelSpeed,beltTravelLimit,moveUninterruptedBelt,moveBeltPacket,reachesBeltPosition,touchingBeltPacket,
  overlapsBeltPacket,stationaryBeltPacket,interpolateBeltPacket} from './belt-packets.js';
const directions={north:[0,0,-1],south:[0,0,1],east:[1,0,0],west:[-1,0,0]},key=b=>`${b.x},${b.y},${b.z}`;
const legacy={belt:'create:belt',chest:'minecraft:chest',depot:'create:depot',funnel:'create:andesite_funnel'};
const idOf=(b,defs)=>defs[b.key]?.id||legacy[b.key]||b.key;
export function beltVelocity(block,definition,rpm){const s=blockState(block,definition),f=s.facing||'east';return beltTravelSpeed(rpm,({east:-1,west:1,north:-1,south:1}[f]||1));}
export function canCarry(block,definition){return ['horizontal','upward','downward'].includes(blockState(block,definition).slope||'horizontal');}
export class TransportPreview extends InventoryPreview{
  constructor(){super();this.blocks=new Map();this.chains=new Map();this.tools=new Map();this.processing=new ProcessingPreview();this.reset();}
  reset(){this.packets=[];this.resetStorage();for(const saw of this.saws?.values()||[]){saw.job=null;saw.ready.clear();}this.cooldowns=new Map();this.nextId=1;this.accumulator=0;this.revision=(this.revision||0)+1;this.added=0;this.collected=0;this.recovered=0;this.craftedDelta=0;this.processing.reset();this.tools.clear();for(const b of this.blocks.values())if(b.settings?.processing?.heldItem)this.tools.set(b.id,Math.max(1,Math.min(64,b.settings.processing.heldCount||1)));}
  sync(blocks,definitions={},network={blocks:new Map()},recipes=[]){
    this.definitions=definitions;this.network=network;this.blocks=new Map(blocks.map(b=>[b.id,b]));this.grid=new Map(blocks.map(b=>[key(b),b]));this.chains=new Map();this.funnels=[];
    for(const b of blocks){const id=idOf(b,definitions),meta=b.settings?.belt;if(id==='create:belt'&&meta){if(!this.chains.has(meta.chain))this.chains.set(meta.chain,[]);this.chains.get(meta.chain).push(b);}}
    for(const [id,chain]of this.chains){chain.sort((a,b)=>a.settings.belt.index-b.settings.belt.index);if(chain.length<2||chain.some((b,i)=>b.settings.belt.index!==i||b.settings.belt.length!==chain.length))this.chains.delete(id);}
    this.carryingChains=new Set();
    for(const [id,chain]of this.chains)if(chain.every(b=>canCarry(b,definitions[b.key])))this.carryingChains.add(id);
    this.syncStorage(b=>idOf(b,definitions));
    syncLogistics(this,recipes);
    this.packets=this.packets.filter(p=>{const chain=this.chains.get(p.chain),ok=this.carryingChains.has(p.chain)&&chain.length===p.length&&chain.every((b,i)=>b.id===p.members[i]);if(!ok)this.recovered+=p.count;return ok;});
    for(const b of blocks){if(!/^create:(?:brass|andesite)_belt_funnel$/.test(idOf(b,definitions)))continue;const state=blockState(b,definitions[b.key]),d=directions[state.facing],belt=this.grid.get(key({...b,y:b.y-1}));if(!d||!belt?.settings?.belt||!canCarry(belt,definitions[belt.key]))continue;const storage=this.grid.get(key({x:b.x-d[0],y:b.y,z:b.z-d[2]}));let filter;try{filter=normalizeFilter(b.settings?.filter);}catch{filter=normalizeFilter(null);}this.funnels.push({block:b,belt,storage:storage&&(this.inventories.has(storage.id)||this.sources.has(storage.id))?storage:null,state,filter});}
    for(const b of blocks){const held=b.settings?.processing?.heldItem;if(held&&this.toolSignatures?.get(b.id)!==held+'|'+(b.settings.processing.heldCount||1))this.tools.set(b.id,b.settings.processing.heldCount||1);}this.toolSignatures=new Map(blocks.filter(b=>b.settings?.processing?.heldItem).map(b=>[b.id,b.settings.processing.heldItem+'|'+(b.settings.processing.heldCount||1)]));this.processing.sync(this,recipes);
    this.revision++;
  }
  chainSpeed(chain){if(!chain?.length)return 0;const b=chain[0],info=this.network.blocks.get(b.id);return info?.status==='powered'?beltVelocity(b,this.definitions[b.key],info.rpm):0;}
  funnelMode(f){if(f.state.powered==='true')return 'paused';if(f.state.shape==='pushing')return 'push';if(f.state.shape==='pulling')return 'pull';if(f.state.shape==='retracted'||f.state.shape==='extended'){const speed=this.chainSpeed(this.chains.get(f.belt.settings.belt.chain)||[f.belt]),chain=this.chains.get(f.belt.settings.belt.chain),a=chain?.[0],z=chain?.at(-1);if(!speed||!a||!z)return 'paused';const d=directions[f.state.facing],dot=(z.x-a.x)*d[0]+(z.z-a.z)*d[2];return Math.sign(dot)*Math.sign(speed)>0?'push':'pull';}return 'paused';}
  detect(id){return detectorState(this,id);}
  add(id,item,count=1){if(!validItemId(item)||!Number.isInteger(count)||count<1||count>64)throw Error('Укажи ID предмета и количество от 1 до 64');const b=this.blocks.get(id);if(!b)throw Error('Блок больше не существует');if(this.inventories.has(id)){const chute=this.chutes.get(id);if(chute&&!filterAccepts(chute.filter,item))throw Error('Фильтр жёлоба не принимает этот предмет');if(this.room(id,item)<count)throw Error('В пробном хранилище недостаточно места');this.deposit(id,item,count,'placed');}else if(b.settings?.belt&&canCarry(b,this.definitions[b.key])){this.spawn(b,item,count);}else throw Error('Выбери транспортирующий ремень или поддерживаемое хранилище');this.added+=count;this.revision++;}
  spawn(b,item,count,options={}){
    if(this.packets.length>=256)throw Error('В пробе уже 256 стопок; очисти её или разгрузи ленту');
    const chainId=b.settings.belt.chain,chain=this.chains.get(chainId);
    if(!chain)throw Error('Сначала натяни ремень между валами');
    const position=options.position??b.settings.belt.index;
    // A new packet is drawn throughout the interpolated step.
    const occupied=this.packets.some(p=>p.count&&p.chain===chainId&&overlapsBeltPacket(position,p.previous,p.position));
    if(occupied)throw Error('На этом месте ленты уже лежит предмет');
    const packet={id:this.nextId++,chain:chainId,members:chain.map(b=>b.id),length:chain.length,item,count,position,previous:position,status:'waiting',skipMachines:options.skipMachines||[]};
    this.packets.push(packet);this.revision++;return packet;
  }
  receiveExact(funnel,sorted,packetIndex,chain,sign){
    const first=sorted[packetIndex],index=funnel.belt.settings.belt.index,wanted=funnel.filter.count;
    if(this.room(funnel.storage.id,first.item)<wanted)return 0;
    const batch=[first];
    let remaining=wanted-first.count,front=index;
    // Fill an exact request from touching stacks at the intake, without merging them.
    for(let i=packetIndex+1;remaining>0&&i<sorted.length;i++){
      const p=sorted[i];
      if(!p.count||p.item!==first.item||!touchingBeltPacket(front,p.position,sign))break;
      if(this.processing.hasBeltMachine(chain,p.position,front,sign)||
        chain.some(b=>this.tunnels.has(b.id)&&reachesBeltPosition(b.settings.belt.index,p.position,front,sign))||
        this.funnels.some(f=>f!==funnel&&f.belt.settings.belt.chain===first.chain&&this.funnelMode(f)==='pull'&&
          reachesBeltPosition(f.belt.settings.belt.index,p.position,front,sign)))break;
      batch.push(p);remaining-=p.count;front=p.position;
    }
    if(remaining>0)return 0;
    const received=this.deposit(funnel.storage.id,first.item,wanted);
    remaining=received;
    for(const p of batch){
      const n=Math.min(p.count,remaining);
      p.count-=n;remaining-=n;
    }
    return received;
  }
  advance(seconds){if(!Number.isFinite(seconds)||seconds<=0)return;this.accumulator+=Math.min(seconds,.5);while(this.accumulator>=.05-1e-10){this.tick(.05);this.accumulator=Math.max(0,this.accumulator-.05);}}
  tick(dt){
    for(const p of this.packets)p.previous=p.position;
    this.processing.tick(dt,this);
    for(const [id,t]of this.cooldowns)this.cooldowns.set(id,Math.max(0,t-dt));
    tickTransfers(this);tickSaws(this,dt);
    for(const [chainId,chain]of this.chains){
      if(!this.carryingChains.has(chainId))continue;
      const sorted=this.packets.filter(p=>p.chain===chainId);
      if(!sorted.length)continue;
      const speed=this.chainSpeed(chain),sign=Math.sign(speed);
      if(!sign){for(const p of sorted)p.status='stopped';continue;}
      const limit=beltTravelLimit(chain.length,sign),step=speed*dt;
      const uninterrupted=!this.funnels.length&&!this.tunnels.size&&!this.saws.size&&!this.processing.machines.size;
      if(uninterrupted&&moveUninterruptedBelt(sorted,step,limit,sign))continue;
      if(sorted.length>1)sorted.sort((a,b)=>sign*(b.position-a.position));
      let ahead=null;
      for(const [packetIndex,p]of sorted.entries()){
        if(!p.count)continue;
        const old=p.position;
        let next=moveBeltPacket(old,step,limit,sign,ahead?.position);
        if(uninterrupted){
          p.status=stationaryBeltPacket(old,next)?'queued':'moving';
          p.position=next;ahead=p;continue;
        }
        const gate=this.processing.gate(p,old,next,chainId,sign,this);
        next=gate.position;p.status=gate.held?'processing':stationaryBeltPacket(old,next)?'queued':'moving';
        const stopped=gate.held?null:tunnelGate(this,p,chain,old,next,sign);
        if(stopped!=null){next=stopped;p.status='filtered';}
        for(const f of gate.held||stopped!=null?[]:this.funnels){
          const index=f.belt.settings.belt.index;
          if(f.belt.settings.belt.chain!==chainId||this.funnelMode(f)!=='pull'||
            !reachesBeltPosition(index,old,next,sign)||!filterAccepts(f.filter,p.item))continue;
          next=index;
          if(!f.storage){p.status='no-storage';break;}
          const wanted=f.filter.mode==='any'?p.count:f.filter.count;
          let received;
          if(f.filter.mode==='exactly'){
            received=this.receiveExact(f,sorted,packetIndex,chain,sign);
            p.status=received?'waiting':'waiting-count';
          }else{
            received=this.deposit(f.storage.id,p.item,Math.min(p.count,wanted));
            p.count-=received;p.status=received?'waiting':'full';
          }
          this.collected+=received;
          break;
        }
        if(p.count&&this.saws.size&&!gate.held&&stopped==null&&Math.abs(next-limit)<.001&&feedSaw(this,p,chain,sign))p.status='waiting';
        p.position=next;
        if(p.count)ahead=p;
      }
    }
    this.packets=this.packets.filter(p=>p.count>0);
    for(const f of this.funnels){if(this.funnelMode(f)!=='push'||!f.storage||this.cooldowns.get(f.block.id)>0)continue;const chain=this.chains.get(f.belt.settings.belt.chain);if(!this.chainSpeed(chain))continue;for(const {item,count}of fromStore(this,f.storage)){if(!filterAccepts(f.filter,item))continue;const wanted=!f.filter.item&&!f.filter.items&&f.filter.mode==='any'&&idOf(f.block,this.definitions).startsWith('create:brass_')?1:f.filter.mode==='any'?64:f.filter.count;if(f.filter.mode==='exactly'&&count<wanted)continue;const amount=Math.min(count,wanted);try{this.spawn(f.belt,item,amount);}catch{break;}extract(this,f.storage,item,amount);this.cooldowns.set(f.block.id,.4);this.revision++;break;}}
  }
  packetPosition(p,alpha=1){const chain=this.chains.get(p.chain);if(!chain)return null;const t=interpolateBeltPacket(p.previous,p.position,alpha),index=Math.min(chain.length-2,Math.max(0,Math.floor(t))),a=chain[index],b=chain[index+1]||a,f=t-index;return{x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f+1.05,z:a.z+(b.z-a.z)*f};}
  renderPackets(){const alpha=Math.min(1,this.accumulator/.05),packets=this.packets.map(p=>({...p,...this.packetPosition(p,alpha)}));for(const b of this.depots||[])for(const [i,s]of this.stock(b.id).slice(0,2).entries())packets.push({id:'depot-'+b.id+'-'+s.item,item:s.item,count:s.count,x:b.x+(i? .12:-.12),y:b.y+1.05,z:b.z});for(const {block:b} of this.saws?.values()||[])for(const [i,s]of this.stock(b.id).entries())packets.push({id:'saw-'+b.id+'-'+s.item,item:s.item,count:s.count,x:b.x+(i?.2:-.2),y:b.y+.96,z:b.z});return packets;}
  target(id){const b=this.blocks.get(id);if(!b)return null;if(this.inventories.has(id))return{kind:'inventory',id};if(b.settings?.belt)return{kind:canCarry(b,this.definitions[b.key])?'belt':'unsupported',id,chain:b.settings.belt.chain};const f=this.funnels.find(f=>f.block.id===id);return f?{kind:'funnel',id:f.storage?.id,mode:this.funnelMode(f),chain:f.belt.settings.belt.chain}:null;}
  totals(){return{added:this.added,removed:this.removed,onBelts:this.packets.reduce((n,p)=>n+p.count,0),stored:[...this.inventories.values()].reduce((n,inv)=>n+[...inv.values()].reduce((a,b)=>a+b,0),0),collected:this.collected,crafted:this.processing.completed,craftedDelta:this.craftedDelta,recovered:this.recovered,stacks:this.packets.length};}
}
globalThis.StudioTransport={TransportPreview,beltVelocity,inventorySlots,canCarry};
export {inventorySlots};

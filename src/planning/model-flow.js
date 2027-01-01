import {emptyFlow,newNode,newPort,connect,arrange,MAX_NODES} from './flows.js';
import {DIRECTIONS} from '../simulation/behavior.js';
import {canCarry} from '../simulation/transport.js';
import {filterAccepts,readFilter,describeFilter} from '../simulation/block-controls.js';

const location=b=>[b.x,b.y,b.z].join(', ');
const name=(t,b)=>t.definitions[b.key]?.name||t.definitions[b.key]?.id||b.key;
const identity=(t,b)=>t.definitions[b?.key]?.id||b?.key;
const at=(t,b,d)=>t.grid.get([b.x+d[0],b.y+d[1],b.z+d[2]].join(','));
const sole=values=>values.length&&values.every(v=>v===values[0])?values[0]:'';
const filterItem=filter=>filter?.item||filter?.policy==='allow'&&sole(filter.items||[])||'';
const feeding=(a,b)=>[Math.sign(b.x-a.x),0,Math.sign(b.z-a.z)];
const numbered=(flow,existing)=>{
  const base=flow.name;let i=2;
  while(existing.some(x=>x.name===flow.name))flow.name=base.slice(0,90)+' · '+i++;
  return flow;
};
function result(flow,existing,notices){
  flow.origin='model';
  return {flow:arrange(numbered(flow,existing)),notices:[...notices]};
}
function warn(notices,node,reason){
  notices.add(node.title+' — '+reason);
  node.warning=reason;
  node.notes=(node.notes+' '+reason+'.').trim().slice(0,2000);
}

// A material graph is a snapshot of the same connections as the transport preview.
// Touching blocks alone do not constitute an input or a destination.
export function modelFlow(t,{existing=[],title='Поток предметов',feed=null}={}){
  const flow=emptyFlow(title,existing),notices=new Set(),mapped=new Map(),info=new Map(),routes=[],sideRoutes=[];
  const point=(b,type,title,detail={})=>{
    if(flow.nodes.length>=MAX_NODES)throw Error('Для этой линии требуется больше 300 этапов. Раздели конструкцию на участки.');
    const node=newNode(flow,type,0,0,{title,blockId:b.id,inputs:[],outputs:[],notes:'В модели ('+location(b)+'). '+(detail.notes||'')});
    info.set(node,{b,entries:[],exits:[],...detail});mapped.set(b.id,node);return node;
  };
  const lookup=b=>mapped.get(b?.id);
  function route(from,to,via,filter){
    if(!from||!to||from===to||routes.some(r=>r.a===from&&r.b===to&&r.via===via))return;
    if(info.get(from).exits.length>=12||info.get(to).entries.length>=12){
      warn(notices,from,'Не все ответвления поместились на карточке');return;
    }
    const r={a:from,b:to,via,filter,item:filterItem(filter),amount:filter?.mode==='exactly'?filter.count:0};
    routes.push(r);info.get(from).exits.push(r);info.get(to).entries.push(r);
  }
  for(const [id]of t.inventories){
    const b=t.blocks.get(id);
    if(lookup(b))continue;
    const members=t.members(id),saw=t.saws.get(id),chute=t.chutes.get(id);
    const block=point(b,saw?'process':chute?'transport':'storage',name(t,b),{saw,chute,notes:
      members.length>1?'Общее хранилище из '+members.length+' блоков.':chute||saw?'Фильтр — '+describeFilter((chute||saw).filter)+'.':''});
    for(const n of members)mapped.set(n,block);
  }
  for(const {block,filter}of t.sources.values())point(block,'source',name(t,block),{filter});
  const above=new Map();
  for(const m of t.processing.machines.values()){
    const below=at(t,m.block,[0,-2,0]);
    const node=point(m.block,'process',name(t,m.block),{machine:m});
    if(below?.settings?.belt||identity(t,below)==='create:depot')above.set(below.id,node);
    else if(identity(t,below)!=='create:basin')warn(notices,node,'Нет ленты или депо на рабочей высоте');
    if(!t.processing.rpm(m,t))warn(notices,node,'Механизм без вращения');
  }
  const sawRoutes=[];
  for(const [key,unsorted] of t.chains){
    if(!unsorted.every(b=>canCarry(b,t.definitions[b.key]))){notices.add('Пропущен ремень без транспортировки на '+location(unsorted[0])+'.');continue;}
    const speed=t.chainSpeed(unsorted),chain=speed<0?[...unsorted].reverse():unsorted;
    const d=feeding(chain[0],chain.at(-1)),packetItems=t.packets.filter(p=>p.chain===key);
    let previous=null,run=null;
    const segment=(tile)=>{
      if(run)return run;
      run=point(tile,'transport','Конвейер',{tiles:[],notes:!speed?'':(Math.abs(speed).toLocaleString('ru',{maximumFractionDigits:2})+' блок/с.')});
      if(!speed)warn(notices,run,'Лента стоит, направление не определено');
      if(previous)route(previous,run,'Выход');
      previous=run;return run;
    };
    for(const tile of chain){
      const machine=above.get(tile.id),gate=t.tunnels.get(tile.id);
      if(!speed){
        const n=segment(tile);mapped.set(tile.id,n);info.get(n).tiles.push(tile);
        if(machine)warn(notices,machine,'Нет направления ленты');continue;
      }
      if(machine||gate){
        const n=machine||point(gate.block,'split','Латунный тоннель');
        if(previous)route(previous,n,machine?'Подача':'Тоннель');
        previous=n;run=null;mapped.set(tile.id,n);
        if(gate&&!machine)for(const side of gate.sides){
          const step=DIRECTIONS[side];
          if(!step||step.some((v,i)=>v*d[i]!==0)||!gate.block.settings?.filters?.[side])continue;
          const beside=at(t,gate.block,step),dest=t.inventories.has(beside?.id)?beside:at(t,tile,step);
          if(dest&&dest.settings?.belt?.chain!==key)sideRoutes.push({n,dest,filter:readFilter(gate.block,side)});
        }
      }else{
        const n=segment(tile);mapped.set(tile.id,n);info.get(n).tiles.push(tile);
      }
    }
    for(const n of new Set(chain.map(lookup))){
      const m=info.get(n);if(!m?.tiles)continue;
      const indices=m.tiles.map(tile=>tile.settings.belt.index);
      m.stock=packetItems.filter(p=>indices.includes(Math.round(p.position)));
      n.notes+= ' Участок ленты из '+indices.length+' бл.';
    }
    if(!speed)continue;
    const saw=t.saws.get(at(t,chain.at(-1),d)?.id);
    if(saw)sawRoutes.push({saw,d,from:previous});
  }
  for(const {n,dest,filter}of sideRoutes)route(n,lookup(dest),'Отвод',filter);
  // A depot with a machine above it receives the material first.
  const exit=b=>above.get(b?.id)&&identity(t,b)==='create:depot'?above.get(b.id):lookup(b);
  for(const b of t.depots)if(above.has(b.id))route(lookup(b),above.get(b.id),'На депо');
  for(const f of t.funnels){
    const mode=t.funnelMode(f),n=lookup(f.belt);
    if(!f.storage||mode==='paused'){
      if(n)warn(notices,n,!f.storage?'У шлюза нет хранилища':'Направление шлюза не определено');
      continue;
    }
    if(mode==='push')route(exit(f.storage),n,'Шлюз',f.filter);
    else route(n,lookup(f.storage),'Шлюз',f.filter);
  }
  for(const f of t.transfers)route(exit(f.source),lookup(f.target),'Шлюз',f.filter);
  for(const {block,input,output,filter,state}of t.chutes.values()){
    const n=lookup(block);
    if(state.powered==='true'){warn(notices,n,'Жёлоб заблокирован сигналом');continue;}
    route(exit(input),n,'Подача',filter);route(n,lookup(output),'Вниз',filter);
  }
  for(const saw of t.saws.values()){
    const n=lookup(saw.block),power=t.network.blocks.get(saw.block.id),sign=Math.sign(power?.rpm||0);
    if(!sign){warn(notices,n,'Пила без вращения');continue;}
    const step=saw.travel.map(v=>v*sign);
    route(n,lookup(at(t,saw.block,step)),'Выход',saw.filter);
    for(const r of sawRoutes)if(r.saw===saw&&r.d.every((v,i)=>v===step[i]))route(r.from,n,'Подача');
  }
  for(const b of t.blocks.values()){
    const id=identity(t,b);
    if(lookup(b)||!/^create:(?:mechanical_mixer|millstone|crushing_wheel|spout|encased_fan|basin|mechanical_crafter)$/.test(id))continue;
    const node=point(b,'process',name(t,b));
    warn(notices,node,'Маршрут этого блока нужно указать вручную');
  }
  if(!flow.nodes.length)throw Error('Для потока предметов нужны конвейер, хранилище или обработчик. Для валов и передач выбери кинематику.');
  const fill=(r,item,n=0)=>{
    if(!item||!r)return false;
    if(r.item&&r.item!==item||!filterAccepts(r.filter,item)){
      warnOnce(r.b,'Предмет не совпадает с фильтром или соседним этапом');
      return false;
    }
    const changed=!r.item||!r.amount&&n;
    if(!r.item)r.item=item;
    if(!r.amount&&n>0)r.amount=n;
    return changed;
  };
  function warnOnce(node,reason){if(!node.warning)warn(notices,node,reason);}
  for(const [node,m] of info){
    if(node.type==='storage'&&!m.entries.length&&m.exits.length)node.type='source';
    else if(node.type==='storage'&&!m.exits.length&&m.entries.length)node.type='sink';
    if(m.saw||m.machine)continue;
    const stock=m.stock||t.stock(m.b.id),known=sole(stock.map(p=>p.item)),live=t.inspect(m.b.id),sample=t.members(m.b.id).includes(feed?.id)?feed:null;
    const confirmed=known||filterItem(m.filter)||filterItem(m.chute?.filter);
    const item=confirmed||(!stock.length&&live?.last?.item)||(!stock.length&&sample?.item);
    const count=known?stock.reduce((n,p)=>n+p.count,0):!confirmed&&live?.last?live.last.amount:!confirmed&&sample?sample.count:0;
    if(stock.length>1&&!known)warnOnce(node,'Несколько разных предметов, уточни потоки вручную');
    if(!confirmed&&item===sample?.item&&item&&!live?.last)node.notes+=' Пример из пробной партии.';
    if(!m.entries.length||m.chute)for(const r of m.exits)fill(r,item,count);
    if(!m.exits.length||m.chute)for(const r of m.entries)fill(r,item,count);
  }
  // Propagate in both directions. An unknown recipe cannot silently turn into
  // a conversion just because two machines share a conveyor.
  for(let pass=0;pass<flow.nodes.length+1;pass++){
    let changed=false;
    for(const [node,m]of info){
      const inPort=m.entries[0],out=m.exits[0];
      if(m.machine||m.saw){
        const held=m.b.settings?.processing?.heldItem;
        const recipes=m.saw?.recipes||t.processing.recipes.filter(r=>r.type===m.machine.kind&&
          (r.type!=='deploying'||held&&r.held.includes(held)&&filterAccepts(readFilter(m.b),held)));
        const input=inPort?.item||t.stock(m.b.id).find(p=>!m.saw?.ready.has(p.item))?.item;
        const output=out?.item||filterItem(m.saw?.filter);
        if(!input&&!output)continue;
        const choices=recipes.filter(r=>(!input||r.input.includes(input))&&(!output||r.result.item===output));
        if(!choices.length)continue;
        const recipe=choices[0];
        if(!m.saw&&choices.some(r=>r.result.item!==recipe.result.item))continue;
        const base=input||sole(choices.flatMap(r=>r.input));if(!base)continue;
        const n=inPort?.amount||Math.max(1,Math.ceil((out?.amount||1)/recipe.result.count));
        m.recipe=recipe;m.material=base;node.recipe=recipe.id;
        node.cycle={runs:n,kind:'create:'+recipe.type,...recipe.time>0?{ticks:recipe.time}:{}};
        changed=fill(inPort,base,n)||changed;
        changed=fill(out,recipe.result.item,n*recipe.result.count)||changed;
      }else if(m.entries.length===1&&m.exits.length===1){
        changed=fill(out,inPort.item,inPort.amount)||changed;
        changed=fill(inPort,out.item,out.amount)||changed;
      }
    }
    if(!changed)break;
  }
  for(const r of routes){
    const from=newPort(r.a.outputs,r.item,r.amount||1),to=newPort(r.b.inputs,r.item,r.amount||1);
    r.a.outputs.push(from);r.b.inputs.push(to);
    connect(flow,r.a.id,from.id,r.b.id,to.id,r.via);
    if(!r.item)warnOnce(r.b,'Укажи предмет для этого маршрута');
  }
  for(const [node,m]of info){
    if(m.machine||m.saw){
      if(!m.recipe)warnOnce(node,'Для выбора рецепта нужна пробная партия или фильтр');
      if(!m.entries.length)node.inputs.push(newPort(node.inputs,m.material||'',1));
      if(!m.exits.length)node.outputs.push(newPort(node.outputs,m.recipe?.result.item||filterItem(m.saw?.filter),m.recipe?.result.count||1));
      if(m.recipe?.type==='deploying'&&m.b.settings?.processing?.heldItem){
        const item=m.b.settings.processing.heldItem,amount=m.recipe.keepHeld?1:node.inputs[0].amount;
        const supply=newNode(flow,'source',0,0,{title:'Рука активатора',outputs:[{item,amount}],notes:m.recipe.keepHeld?'Многоразовый инструмент.':'Расходуется при каждой операции.'});
        const held=newPort(node.inputs,item,amount);if(m.recipe.keepHeld)held.tool=true;node.inputs.push(held);connect(flow,supply.id,supply.outputs[0].id,node.id,held.id,'Рука');
      }
    }
    if(!m.entries.length&&!m.exits.length)warnOnce(node,'Нет подтверждённых соединений');
  }
  return result(flow,existing,notices);
}

// Orient a solved mechanical network outwards from all real drives at once.
// Edges of a closed mesh are shown once and marked as cross-connections.
export function kineticFlow(t,{existing=[],title='Передача вращения'}={}){
  const flow=emptyFlow(title,existing),notices=new Set(),nodes=new Map(),edges=t.network.edges;
  if(!t.network.blocks.size||!edges)throw Error('На сцене нет механических передач.');
  for(const net of t.network.networks){
    const start=net.sources.length?net.sources:[net.members[0]];
    const depth=new Map(start.map(id=>[id,0])),queue=[...start];
    for(let i=0;i<queue.length;i++){
      const id=queue[i],info=t.network.blocks.get(id),block=t.blocks.get(id);
      const n=newNode(flow,info.source?'source':'transport',0,0,{title:name(t,block),blockId:id,inputs:[],outputs:[],
        notes:'В модели ('+location(block)+'). Сеть '+net.id+'. '+(info.status==='powered'?Number(info.rpm.toFixed(3))+' об/мин.':info.reason+'.')});
      if(info.status!=='powered')warn(notices,n,info.reason);
      nodes.set(id,n);
      for(const {id:other} of edges.get(id))if(!depth.has(other)){queue.push(other);depth.set(other,depth.get(id)+1);}
    }
    for(const id of queue){
      const a=nodes.get(id),rpm=t.network.blocks.get(id).rpm;
      for(const {id:other,ratio}of edges.get(id)){
        if(depth.get(other)<depth.get(id)||depth.get(other)===depth.get(id)&&id>=other)continue;
        const b=nodes.get(other),label=rpm?(rpm>0?'↻ ':'↺ ')+Number(Math.abs(rpm).toFixed(3))+' об/мин':'Остановлено';
        const out=newPort(a.outputs,label),input=newPort(b.inputs,label);
        a.outputs.push(out);b.inputs.push(input);
        connect(flow,a.id,out.id,b.id,input.id,depth.get(other)===depth.get(id)?'Связь':'× '+Number(ratio.toFixed(3)));
      }
    }
  }
  for(const n of nodes.values())if(!n.outputs.length&&n.inputs.length)n.type='sink';else if(n.outputs.length>1&&n.type!=='source')n.type='split';
  flow.kinetic=true;return result(flow,existing,notices);
}
globalThis.StudioModelFlow={modelFlow,kineticFlow};

import {batchOptions,nodeOptions,standby} from './batch-data.js';
import {operation,useRustPlanning,runPlanning} from './rust-planning.js';
export const TYPES={
  source:{name:'Источник',color:'#87b8a5',symbol:'↗'},
  process:{name:'Обработка',color:'#dfaf6c',symbol:'⚙'},
  transport:{name:'Транспорт',color:'#86afcc',symbol:'→'},
  storage:{name:'Хранилище',color:'#ba99d0',symbol:'▤'},
  split:{name:'Развилка',color:'#cd936e',symbol:'⑂'},
  sink:{name:'Результат',color:'#9fb977',symbol:'✓'}
};
export const WIDTH=214,ROW=30,STEP=316,MAX_FLOWS=60,MAX_NODES=300;
const token=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(id);
const validList=(list,max)=>Array.isArray(list)&&list.length<=max;
const label=(v,max=100)=>typeof v==='string'?v.trim().slice(0,max):'';
const coordinate=n=>Number.isFinite(n)&&Math.abs(n)<=100000;
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
export function nextKey(list,prefix){
  const used=new Set(list.map(v=>v.id.toLowerCase()));
  let i=1;while(used.has((prefix+i).toLowerCase()))i++;return prefix+i;
}
function checkedPlan(info){
  const validId=value=>typeof value==='string'&&value.length<=200&&/^#?[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(value);
  if(!validId(info?.target)||!Number.isInteger(info.amount)||info.amount<1||info.amount>100000||
    !validList(info.bases,128)||!info.bases.every(validId)||!Number.isInteger(info.depth)||info.depth<1||info.depth>12)
    throw Error('Повреждены параметры расчёта блок-схемы.');
  const mapping=(values,ingredient=false)=>{
    if(!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).length>600)throw Error('Повреждён список выбранных рецептов.');
    return Object.fromEntries(Object.entries(values).filter(([k,v])=>ingredient?
      k.length<=330&&/^[a-z0-9_.:/-]+\|[0-9]+$/.test(k)&&validId(v):validId(k)&&(v==='@source'||validId(v))));
  };
  return {target:info.target,amount:info.amount,bases:[...info.bases],depth:info.depth,
    expandAssembly:info.expandAssembly!==false,transport:info.transport!==false,byproducts:info.byproducts!==false,overrides:mapping(info.overrides),ingredients:mapping(info.ingredients,true)};
}
export function emptyFlow(name,existing=[]){
  if(existing.length>=MAX_FLOWS)throw Error('В проекте может быть до 60 блок-схем.');
  return {format:'create-studio-flow',version:1,id:nextKey(existing,'flow-'),name:label(name)||'Новая блок-схема',nodes:[],edges:[]};
}
export function newPort(list,item='',amount=1){
  if(list.length>=12)throw Error('Можно добавить до 12 позиций на каждой стороне.');
  return {id:nextKey(list,'p'),item:label(item,200),amount};
}
export function newNode(flow,type,x,y,options={}){
  if(flow.nodes.length>=MAX_NODES)throw Error('На одном листе может быть до 300 этапов.');
  const node={id:nextKey(flow.nodes,'n'),type,title:options.title||TYPES[type].name,notes:options.notes||'',
    blockId:options.blockId??null,recipe:options.recipe||'',x:Math.round(x),y:Math.round(y),inputs:[],outputs:[]};
  const add=(side,entries)=>{for(const entry of entries)node[side].push({...newPort(node[side],entry.item,entry.amount??1),...entry.chance!=null?{chance:entry.chance}:{},...entry.fluid?{fluid:true}:{},...entry.expected?{expected:true}:{},...entry.tool?{tool:true}:{}});};
  add('inputs',options.inputs??(type==='source'?[]:[{}]));
  add('outputs',options.outputs??(type==='sink'?[]:type==='split'?[{},{}]:[{}]));
  Object.assign(node,nodeOptions(options));
  flow.nodes.push(node);return node;
}
export function connect(flow,from,out,to,input,via=''){
  if(from===to)throw Error('Соедини два разных этапа.');
  const a=flow.nodes.find(n=>n.id===from)?.outputs.find(p=>p.id===out);
  const b=flow.nodes.find(n=>n.id===to)?.inputs.find(p=>p.id===input);
  if(!a||!b)throw Error('Выбери выход и вход на карточках этапов.');
  if(flow.edges.some(e=>e.from===from&&e.out===out&&e.to===to&&e.input===input))throw Error('Эти позиции уже соединены.');
  if(flow.edges.length>=1200)throw Error('Слишком много связей на одном листе.');
  if(a.item&&!b.item)Object.assign(b,{item:a.item,amount:a.amount,...a.fluid?{fluid:true}:{}});
  else if(b.item&&!a.item)Object.assign(a,{item:b.item,amount:b.amount,...b.fluid?{fluid:true}:{}});
  const edge={id:nextKey(flow.edges,'e'),from,out,to,input,via:label(via,60)};
  flow.edges.push(edge);return edge;
}
export function pruneEdges(flow){
  const byId=new Map(flow.nodes.map(n=>[n.id,n]));
  flow.edges=flow.edges.filter(e=>byId.get(e.from)?.outputs.some(p=>p.id===e.out)&&byId.get(e.to)?.inputs.some(p=>p.id===e.input));
}
export function setRecipe(flow,node,recipe,batches=1){
  if(!Number.isInteger(batches)||batches<1||batches>10000)throw Error('Укажи от 1 до 10 000 операций.');
  const rows=[{item:recipe.input.includes(node.inputs[0]?.item)?node.inputs[0].item:recipe.input[0],amount:batches}];
  if(recipe.held?.length)rows.push({item:recipe.held.includes(node.inputs[1]?.item)?node.inputs[1].item:recipe.held[0],amount:recipe.keepHeld?1:batches,...recipe.keepHeld?{tool:true}:{}});
  const replace=(side,values)=>{node[side]=values.map((p,i)=>({...p,id:node[side][i]?.id||nextKey(node[side],'p'+i+'-')}));};
  replace('inputs',rows);replace('outputs',[{item:recipe.result.item,amount:recipe.result.count*batches}]);
  node.recipe=recipe.id;node.cycle={kind:'create:'+recipe.type,runs:batches};pruneEdges(flow);
}
function checkedPorts(rows){
  if(!validList(rows,12))throw Error('Повреждены входы или выходы этапа.');
  const seen=new Set();
  return rows.map(p=>{
    if(!token(p?.id)||seen.has(p.id)||typeof p.item!=='string'||p.item.length>200||!Number.isFinite(p.amount)||p.amount<=0||p.amount>1e12)throw Error('Проверь предметы и количество на этапе.');
    if(p.chance!=null&&(!Number.isFinite(p.chance)||p.chance<=0||p.chance>1))throw Error('Неверная вероятность выхода.');
    seen.add(p.id);return {id:p.id,item:p.item,amount:p.amount,...p.chance!=null?{chance:p.chance}:{},...p.fluid?{fluid:true}:{},...p.expected?{expected:true}:{},...p.tool?{tool:true}:{}};
  });
}
export function readFlows(data){
  if(data===undefined)return [];
  if(!validList(data,MAX_FLOWS))throw Error('Повреждён список блок-схем.');
  const ids=new Set();
  return data.map(d=>{
    if(d?.format!=='create-studio-flow'||d.version!==1||!token(d.id)||ids.has(d.id.toLowerCase())||!label(d.name)||
      !validList(d.nodes,MAX_NODES)||!validList(d.edges,1200))throw Error('Не удалось прочитать лист блок-схемы.');
    ids.add(d.id.toLowerCase());
    const nodes=new Map();
    for(const n of d.nodes){
      if(!token(n?.id)||nodes.has(n.id)||!Object.hasOwn(TYPES,n.type)||!coordinate(n.x)||!coordinate(n.y)||
        n.blockId!=null&&(!Number.isSafeInteger(n.blockId)||n.blockId<=0))throw Error('Повреждены данные этапа блок-схемы.');
      nodes.set(n.id,{id:n.id,type:n.type,...nodeOptions(n),...n.reverse?{reverse:true}:{},...n.warning?{warning:label(n.warning,300)}:{},title:label(n.title)||TYPES[n.type].name,notes:label(n.notes,2000),
        ...(label(n.entity?.id,200)&&label(n.entity?.name,120)&&Number.isSafeInteger(n.entity?.count)&&n.entity.count>0?{entity:{id:label(n.entity.id,200),name:label(n.entity.name,120),count:n.entity.count}}:{}),
        blockId:n.blockId??null,recipe:label(n.recipe,300),x:n.x,y:n.y,inputs:checkedPorts(n.inputs),outputs:checkedPorts(n.outputs)});
    }
    const seen=new Set(),pairs=new Set();
    const edges=d.edges.map(e=>{
      if(!token(e?.id)||seen.has(e.id)||e.from===e.to||!nodes.get(e.from)?.outputs.some(p=>p.id===e.out)||
        !nodes.get(e.to)?.inputs.some(p=>p.id===e.input))throw Error('Связь указывает на отсутствующий вход или выход.');
      const key=[e.from,e.out,e.to,e.input].join('|');
      if(pairs.has(key))throw Error('Повторяющаяся связь между этапами.');
      seen.add(e.id);pairs.add(key);
      return {id:e.id,from:e.from,out:e.out,to:e.to,input:e.input,via:label(e.via,60)};
    });
    const flow={format:'create-studio-flow',version:1,id:d.id,name:label(d.name),nodes:[...nodes.values()],edges};
    if(d.plan)flow.plan=checkedPlan(d.plan);
    if(d.batch)flow.batch=batchOptions(d.batch);
    if(d.origin==='model')flow.origin='model';
    if(d.kinetic===true)flow.kinetic=true;
    if(coordinate(d.view?.x)&&coordinate(d.view?.y)&&Number.isFinite(d.view?.zoom))flow.view={x:d.view.x,y:d.view.y,zoom:clamp(d.view.zoom,.04,2)};
    return flow;
  });
}
export function issues(flow,blockIds){
  const result=[],byId=new Map(flow.nodes.map(n=>[n.id,n]));
  const ports=new Map(),add=(id,message,edge)=>result.push({node:id,message,edge});
  for(const e of flow.edges){
    const from=byId.get(e.from),to=byId.get(e.to),a=from?.outputs.find(p=>p.id===e.out),b=to?.inputs.find(p=>p.id===e.input);
    if(!a||!b){add(e.from,'Потеряно подключение',e.id);continue;}
    if(a.item&&b.item&&(a.item!==b.item||!!a.fluid!==!!b.fluid))add(e.to,'Не совпадают предметы на входе и выходе',e.id);
    for(const [p,other] of [[a,b],[b,a]]){if(!ports.has(p))ports.set(p,[]);ports.get(p).push({other,e});}
  }
  for(const n of flow.nodes){
    if(n.warning)add(n.id,n.warning);
    if(n.blockId!=null&&!blockIds.has(n.blockId))add(n.id,'Удалён связанный блок в 3D');
    for(const [direction,side]of [['Вход',n.inputs],['Выход',n.outputs]])for(const p of side){
      const neighbors=ports.get(p);
      if(!p.item)add(n.id,direction+' без предмета');
      if(!neighbors)add(n.id,direction+' без связи');
      else if(neighbors.length>1&&Math.abs(neighbors.reduce((sum,v)=>sum+v.other.amount,0)-p.amount)>1e-6)add(n.id,direction+' не сбалансирован по количеству');
      else if(direction==='Вход'&&neighbors.length===1&&ports.get(neighbors[0].other)?.length===1&&Math.abs(p.amount-neighbors[0].other.amount)>1e-6)add(n.id,'Разное количество на концах связи',neighbors[0].e.id);
    }
  }
  return result;
}
export const nodeHeight=n=>82+(n.inputs.length+n.outputs.length)*ROW;
export function portPoint(node,side,id){
  const index=node[side].findIndex(p=>p.id===id);
  const right=(side==='outputs')!==!!node.reverse;
  return {x:node.x+(right?WIDTH:0),y:node.y+67+(index+(side==='outputs'?node.inputs.length:0))*ROW,dir:right?1:-1};
}
export function linkShape(a,b,offset=0){
  const d=a.dir||1,dy=b.y-a.y,dx=(b.x-a.x)*d;
  const r=Math.min(12,Math.abs(dy)/2),s=Math.sign(dy),middle=(a.x+b.x)/2;
  const elbow=(x,sign)=>' H '+(x-d*r)+' Q '+x+' '+a.y+' '+x+' '+(a.y+s*r)+' V '+(b.y-s*r)+' Q '+x+' '+b.y+' '+(x+sign*d*r)+' '+b.y+' H '+b.x;
  const move='M '+a.x+' '+a.y;
  if(b.dir===d){
    const outside=(d>0?Math.max(a.x,b.x):Math.min(a.x,b.x))+d*(36+Math.min(38,Math.abs(dy)*.10)+offset);
    return {path:move+elbow(outside,-1),x:outside,y:Math.abs(dy)>282?b.y-Math.sign(dy)*54:(a.y+b.y)/2};
  }
  if(dx>=44)return {path:move+elbow(middle,1),x:middle,y:(a.y+b.y)/2};
  const right=a.x+d*(24+offset),left=b.x-d*(24+offset),mid=Math.max(a.y,b.y)+68+offset;
  return {path:move+' H '+right+' V '+mid+' H '+left+' V '+b.y+' H '+b.x,x:middle,y:mid};
}
export function bounds(flow){
  if(!flow.nodes.length)return {x:0,y:0,width:440,height:200};
  const nodes=new Map(flow.nodes.map(n=>[n.id,n]));
  let x=Infinity,y=Infinity,x2=-Infinity,y2=-Infinity;
  for(const n of flow.nodes){
    x=Math.min(x,n.x-22);y=Math.min(y,n.y-24);
    x2=Math.max(x2,n.x+WIDTH+22);y2=Math.max(y2,n.y+nodeHeight(n)+24);
  }
  for(const e of flow.edges){
    const a=portPoint(nodes.get(e.from),'outputs',e.out),b=portPoint(nodes.get(e.to),'inputs',e.input);
    const line=linkShape(a,b);
    x=Math.min(x,a.x-34,b.x-34,line.x-48);x2=Math.max(x2,a.x+34,b.x+34,line.x+48);
    y2=Math.max(y2,line.y+25);
  }
  return {x,y,width:x2-x,height:y2-y};
}
// Group prerequisites into waves so that long chains and independent inputs
// can be followed in production order without evaluating a cycle indefinitely.
export function routeWaves(flow){
  const {level}=levels(flow);
  const waves=[];
  for(const n of flow.nodes){
    const step=level.get(n.id);
    (waves[step]??={nodes:[],edges:[]}).nodes.push(n.id);
  }
  for(const e of flow.edges)waves[level.get(e.from)].edges.push(e.id);
  return waves.filter(Boolean);
}
function levels(flow){
  const incoming=new Map(flow.nodes.map(n=>[n.id,0])),links=new Map(),level=new Map();
  const nodeCount=incoming.size;
  for(const e of flow.edges){
    incoming.set(e.to,incoming.get(e.to)+1);
    if(!links.has(e.from))links.set(e.from,[]);links.get(e.from).push(e.to);
  }
  if(useRustPlanning(operation.levels,nodeCount+flow.edges.length)&&incoming.size===nodeCount&&[...links.keys()].every(id=>incoming.has(id))){
    const ids=[...incoming.keys()];
    const indices=new Map(ids.map((id,i)=>[id,i]));
    const values=[ids.length];
    for(const id of ids){
      const destinations=links.get(id)||[];
      values.push(destinations.length);
      for(const to of destinations)values.push(indices.get(to));
    }
    const result=runPlanning(operation.levels,values);
    if(result){
      for(let i=1;i<result.length;i+=2)level.set(ids[result[i]],result[i+1]);
      return {level,links};
    }
  }
  const remaining=new Set(incoming.keys()),queue=[...remaining].filter(id=>!incoming.get(id));
  // A feedback loop has no first node. Break layout ties in document order without removing its edges.
  while(remaining.size){
    const id=queue.shift()||remaining.values().next().value;if(!remaining.delete(id))continue;
    level.set(id,level.get(id)||0);
    for(const next of links.get(id)||[])if(remaining.has(next)){
      level.set(next,Math.max(level.get(next)||0,level.get(id)+1));
      incoming.set(next,incoming.get(next)-1);if(incoming.get(next)===0)queue.push(next);
    }
  }
  return {level,links};
}
export function arrange(flow){
  const {level,links}=levels(flow);
  // Align raw inputs with their first consumer on multi-ingredient lines.
  for(const [id,depth] of [...level].sort((a,b)=>b[1]-a[1])){
    const consumers=links.get(id);
    if(!consumers?.length)continue;
    level.set(id,Math.max(depth,Math.min(...consumers.map(n=>level.get(n)))-1));
  }
  const columns=new Map();
  for(const n of flow.nodes){
    const i=level.get(n.id);if(!columns.has(i))columns.set(i,[]);columns.get(i).push(n);
  }
  // Keep the main route on top and place short by-product branches below it.
  const longest=new Map();
  for(const i of [...columns.keys()].sort((a,b)=>b-a))for(const n of columns.get(i)){
    longest.set(n.id,1+Math.max(0,...(links.get(n.id)||[]).map(id=>longest.get(id)||0)));
  }
  const last=Math.max(0,...columns.keys()),width=last<4||flow.nodes.length>16?last+1:Math.max(3,Math.ceil(Math.sqrt(last+1)));
  let top=0;
  for(let first=0;first<=last;first+=width){
    const reversed=!!((first/width)%2);
    let nextTop=top;
    for(let i=first;i<first+width;i++){
      const nodes=columns.get(i)||[];
      nodes.sort((a,b)=>longest.get(b.id)-longest.get(a.id));
      let y=top;
      for(const n of nodes){
        n.x=(reversed?width-1-(i-first):i-first)*STEP;n.y=y;
        if(reversed)n.reverse=true;else delete n.reverse;
        y+=nodeHeight(n)+38;nextTop=Math.max(nextTop,y);
      }
    }
    top=nextTop+44;
  }
  delete flow.view;return flow;
}
export function templateFlow(template,blocks){
  if(!['demo','cutting'].includes(template))return [];
  const saw=template==='cutting';
  const d=emptyFlow(saw?'Распил андезита':'Производство железных листов');
  const input={item:saw?'minecraft:andesite':'minecraft:iron_ingot',amount:saw?4:8};
  const output={item:saw?'minecraft:andesite_slab':'create:iron_sheet',amount:8};
  const ids=key=>blocks.filter(b=>b.key===key).map(b=>b.id),chests=ids('chest');
  const start=newNode(d,'source',0,0,{title:'Входной сундук',blockId:chests[0],outputs:[input]});
  const gate=saw?newNode(d,'transport',0,0,{title:'Умный жёлоб',blockId:ids('create:smart_chute')[0],inputs:[input],outputs:[input],notes:'Принимать ровно четыре блока андезита.'}):null;
  const process=newNode(d,'process',0,0,{title:saw?'Механическая пила':'Механический пресс',blockId:ids(saw?'create:mechanical_saw':'press')[0],
    inputs:[input],outputs:[output],cycle:{runs:input.amount,kind:saw?'create:cutting':'create:pressing'},recipe:saw?'minecraft:andesite_slab_from_andesite_stonecutting':'create:pressing/iron_ingot',notes:saw?'Фильтр результата выбирает андезитовые плиты.':'Пресс обрабатывает один слиток за цикл.'});
  const end=newNode(d,'sink',0,0,{title:'Выходной сундук',blockId:chests[1],inputs:[output]});
  const link=(a,b,title)=>connect(d,a.id,a.outputs[0].id,b.id,b.inputs[0].id,title);
  if(gate){link(start,gate,'Выдача');link(gate,process,'Подача');}
  else link(start,process,'Шлюз');
  link(process,end,'Лента');return [arrange(d)];
}

// Standalone drawings contain no external images, links or user-supplied markup.
const xml=value=>String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'')
  .replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const textWidth=(value,size)=>[...value].reduce((w,c)=>w+size*(
  /[ .,:;!|iI1л]/.test(c)?.36:/[ЖжШшЩщЫЮМФW@%]/.test(c)?.91:/[\u0020-\u04ff]/.test(c)?.606:1),0);
function fitted(value,size,room){
  const oneLine=String(value).replace(/\s+/g,' ').trim();
  if(textWidth(oneLine,size)<=room)return oneLine;
  let prefix='',width=size;
  for(const c of oneLine){
    width+=textWidth(c,size);if(width>room)break;
    prefix+=c;
  }
  return prefix.trimEnd()+'…';
}
export const quantity=p=>(p.expected||p.chance&&p.chance<1?'≈':'')+p.amount.toLocaleString('ru',{maximumFractionDigits:8})+(p.fluid?' мБ':'');
function stageCaption(n){
  if(n.warning)return '! '+n.warning;
  if(n.entity)return n.entity.name+' × '+n.entity.count+' · без чар';
  if(n.blockId)return n.notes.split('. ')[0]||'В модели · '+n.blockId;
  if(n.recipe)return n.notes.match(/^.+? · [\d\s]+ оп\./u)?.[0]||n.notes.split('. ')[0]||n.recipe;
  if(n.type==='sink')return n.title==='Побочный продукт'?'Раздельный сбор':n.notes||'Приём партии';
  return n.notes||'';
}
export function diagramSVG(flow,name=id=>id||'Предмет',time=''){
  const pause=standby(flow);
  const box=bounds(flow),nodes=new Map(flow.nodes.map(n=>[n.id,n]));
  const w=Math.max(360,Math.ceil(box.width)+40),h=Math.ceil(box.height)+144;
  const x=box.x-20,y=box.y-94;
  const rows=['<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="'+[x,y,w,h].join(' ')+'" role="img">',
    '<title>'+xml(flow.name)+'</title>',
    '<defs><marker id="arrow" markerWidth="7" markerHeight="7" refX="6.8" refY="3.5" orient="auto"><path d="M0 0L7 3.5L0 7Z" fill="#d5aa72"/></marker></defs>',
    '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="#242321"/>','<g font-family="Segoe UI, Arial, sans-serif">'];
  const text=(x,y,label,size=12,color='#e7e0d5',anchor='start',weight=400)=>
    rows.push('<text x="'+x+'" y="'+y+'" font-size="'+size+'" fill="'+color+'" font-weight="'+weight+'" text-anchor="'+anchor+'">'+xml(label)+'</text>');
  const line=(y,color='#5a5145')=>rows.push('<path d="M '+box.x+' '+y+' h '+(w-40)+'" stroke="'+color+'"/>');
  const subtitle=flow.kinetic?'ВРАЩЕНИЕ':flow.origin==='model'?'ПОТОК ПРЕДМЕТОВ':flow.plan?'РАСЧЁТ ПАРТИИ':'БЛОК-СХЕМА';
  text(box.x,y+25,'CREATE STUDIO   /   '+subtitle,11,'#bc9d75','start',600);
  const allowance=time&&w>480?180:0;
  if(allowance)text(x+w-20,y+58,fitted(time,14,168),14,'#e1ba7d','end',600);
  text(box.x,y+58,fitted(flow.name,23,w-40-allowance),23,'#f3dbb7','start',600);
  if(w>480)text(x+w-20,y+25,'Этапов '+flow.nodes.length+'    ·    Связей '+flow.edges.length,12,'#bdb3a5','end');
  line(y+77);
  for(const e of flow.edges){
    const a=nodes.get(e.from),b=nodes.get(e.to),line=linkShape(portPoint(a,'outputs',e.out),portPoint(b,'inputs',e.input));
    rows.push('<path d="'+line.path+'" stroke="#d5aa72" fill="none" stroke-width="2" marker-end="url(#arrow)"/>');
    if(e.via){
      const label=fitted(e.via,10,78),width=Math.ceil(textWidth(label,10))+14;
      rows.push('<rect x="'+(line.x-width/2)+'" y="'+(line.y-10)+'" width="'+width+'" height="20" rx="5" fill="#292622" stroke="#685540"/>');
      text(line.x,line.y+3.5,label,10,'#edc890','middle');
    }
  }
  const numbers=new Map(routeWaves(flow).flatMap(wave=>wave.nodes).map((id,i)=>[id,String(i+1).padStart(2,'0')]));
  for(const n of flow.nodes){
    const type=TYPES[n.type];
    rows.push('<g><title>'+xml([n.title,n.recipe,n.notes].filter(Boolean).join(' · '))+'</title>',
      '<rect x="'+n.x+'" y="'+n.y+'" rx="8" width="'+WIDTH+'" height="'+nodeHeight(n)+'" fill="#35312e" stroke="'+type.color+'"/>',
      '<circle cx="'+(n.x+17)+'" cy="'+(n.y+15)+'" r="3" fill="'+type.color+'"/>');
    text(n.x+26,n.y+18,type.name.toUpperCase(),10,type.color,'start',600);
    text(n.x+WIDTH-12,n.y+18,n.blockId?'3D · '+n.blockId:numbers.get(n.id),10,'#bdad9a','end');
    text(n.x+12,n.y+41,fitted(n.title,14,WIDTH-24),14,'#f5eee4','start',600);
    for(const side of ['inputs','outputs'])for(const p of n[side]){
      const {x,y}=portPoint(n,side,p.id),color=side==='inputs'?'#9ac7e7':'#9ed0b5';
      const q=flow.kinetic?'':pause.nodes.has(n.id)||pause.ports.has(p)?'0':quantity(p),chance=p.chance<1?Number((p.chance*100).toFixed(3)).toLocaleString('ru')+'%':'';
      const value=flow.kinetic?p.item:name(p.item)||p.item||'Предмет';
      const space=Math.max(textWidth(q,11.5),textWidth(chance,9.5));
      rows.push('<g><title>'+xml(value+' '+q+(chance?' · '+chance:''))+'</title>',
        '<rect x="'+(n.x+6)+'" y="'+(y-14)+'" width="'+(WIDTH-12)+'" height="28" rx="3" fill="#2c2927"/>',
        '<circle cx="'+x+'" cy="'+y+'" r="4" fill="'+color+'"/>');
      text(n.x+12,y+4,side==='inputs'?'Вх':'Вых',10,color);
      text(n.x+42,y+4,fitted(value,11.5,WIDTH-59-space),11.5);
      if(q)text(n.x+WIDTH-12,y+(chance?-1:4),q,11.5,color,'end',600);
      if(chance)text(n.x+WIDTH-12,y+10,chance,9.5,'#dfba80','end');
      rows.push('</g>');
    }
    text(n.x+12,n.y+nodeHeight(n)-9,fitted(pause.nodes.has(n.id)?'Резерв · нет расхода':stageCaption(n),10,WIDTH-24),10,n.warning?'#e4a675':'#bbac98');
    rows.push('</g>');
  }
  const stochastic=flow.nodes.some(n=>n.outputs.some(p=>p.expected||p.chance<1));
  const note=flow.kinetic?'Стрелки показывают передачу вращения от привода. Скорость указана в оборотах в минуту.':
    stochastic?'≈ — ожидаемый выход на партию. Процент под количеством показывает шанс за одну операцию.':
    flow.origin==='model'?'Снимок маршрутов 3D-модели. Номера на карточках соответствуют блокам проекта.':
    'Вх — поступление на этап. Вых — передача на следующий этап.';
  line(y+h-43);
  text(box.x,y+h-17,fitted(note,11,w-42),11,'#bfb3a4');
  rows.push('</g></svg>');return rows.join('\n');
}
globalThis.StudioFlows={TYPES,WIDTH,ROW,STEP,MAX_FLOWS,MAX_NODES,emptyFlow,newNode,newPort,connect,pruneEdges,setRecipe,readFlows,issues,nodeHeight,portPoint,linkShape,bounds,arrange,routeWaves,templateFlow,quantity,diagramSVG,nextKey};

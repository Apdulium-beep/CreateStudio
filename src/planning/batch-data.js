import {operation,useRustPlanning,runPlanning} from './rust-planning.js';

// Optional extensions to version 1 flow documents. Existing documents remain
// readable without an installed game or a current recipe catalogue.
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const range=(v,lo,hi,integral=false)=>Number.isFinite(v)&&v>=lo&&v<=hi&&(!integral||Number.isSafeInteger(v));
const itemId=/^#?[a-z0-9_.-]+:[a-z0-9_./-]+$/;
const error=()=>{throw Error('Проверь параметры партии, времени и запасов.');};
export function timingOptions(v){
  if(v==null)return {};
  if(!object(v))error();
  const options={};
  for(const [key,lo,hi,int]of [['rpm',1,256,true],['feed',.001,1e9],['length',0,4096,true],
    ['machines',1,10000,true],['seconds',0,86400],['bundle',1,10000,true]]){
    if(v[key]==null)continue;
    if(!range(v[key],lo,hi,int))error();
    options[key]=v[key];
  }
  return options;
}
export function batchOptions(v){
  const options=timingOptions(v);
  if(!v)return options;
  if(v.stock!=null){
    if(!object(v.stock)||Object.keys(v.stock).length>4096)error();
    const pairs=Object.entries(v.stock);
    for(const [id,value]of pairs)if(id.length>200||!itemId.test(id)||!range(value,0,1e12))error();
    options.stock=Object.fromEntries(pairs);
  }
  if(v.strict===true)options.strict=true;
  if(v.auto===false)options.auto=false;
  if(v.priority==='material')options.priority='material';
  return options;
}
export function nodeOptions(n){
  const options={};
  if(n.timing)options.timing=timingOptions(n.timing);
  if(n.mix!=null){
    if(!Array.isArray(n.mix)||n.mix.length!==2||n.mix.some(q=>!range(q,1,100000,true)))error();
    options.mix=[...n.mix];
  }
  if(['target','side','extra'].includes(n.role))options.role=n.role;
  if(n.cycle){
    const {runs,kind,ticks,loops}=n.cycle;
    if(!range(runs,1,1e15,true)||typeof kind!=='string'||kind.length>240||!itemId.test(kind))error();
    options.cycle={runs,kind};
    if(ticks!=null){
      if(!range(ticks,.00000001,1e12))error();
      options.cycle.ticks=ticks;
    }
    if(loops!=null){
      if(!range(loops,1,100,true))error();
      options.cycle.loops=loops;
    }
  }
  return options;
}
export function operationCount(n){
  if(n.cycle)return n.cycle.runs;
  if(n.entity)return n.entity.count;
  // 0.10.0 stored only the number printed in the recipe description.
  const legacy=n.recipe&&n.notes?.match(/·\s*([\d \u00a0\u202f]+)\s*оп\./u);
  const runs=legacy?Number(legacy[1].replace(/\s/g,'')):0;
  if(range(runs,1,1e15,true))return runs;
  return null;
}
export function roleOf(n){
  if(n.type!=='sink')return null;
  return n.role||({'Избыток партии':'extra','Побочный продукт':'side'})[n.title]||null;
}
export function goalOf(d){
  if(d.kinetic)return null;
  const sinks=d.nodes.filter(n=>n.type==='sink'&&n.inputs.length&&n.outputs.length===0&&!['extra','side'].includes(roleOf(n)));
  const node=sinks.find(n=>n.role==='target')||(d.plan?sinks.findLast(n=>n.inputs.some(p=>p.item===d.plan.target)):sinks.length===1?sinks[0]:null);
  const port=node&&(d.plan?node.inputs.find(p=>p.item===d.plan.target):node.inputs.length===1?node.inputs[0]:null);
  return port?{node,port}:null;
}
function collectDemand(d,options){
  if(!useRustPlanning(operation.demand,d.nodes.length))return null;
  const grouped=new Map();
  for(const n of runningFlow(d).nodes){
    if(n.type!=='source')continue;
    const supplies=n.entity?[{item:n.entity.id,amount:n.entity.count,entity:n.entity.name}]:n.outputs;
    for(const p of supplies){
      if(!p.item)continue;
      if(!Number.isFinite(p.amount))return null;
      if(!grouped.has(p.item)){
        const row={item:p.item,amount:0,fluid:!!p.fluid,entity:p.entity,ids:[],
          available:options.stock?.[p.item]??(options.strict?0:null)};
        if(row.available!=null&&!Number.isFinite(row.available))return null;
        grouped.set(p.item,{row,amounts:[]});
      }
      const {row,amounts}=grouped.get(p.item);
      row.ids.push(n.id);
      amounts.push(p.amount);
    }
  }
  const values=[grouped.size];
  for(const {row,amounts} of grouped.values()){
    values.push(Number(row.fluid),Number(row.available!=null),row.available??0,amounts.length);
    for(const amount of amounts)values.push(amount);
  }
  const result=runPlanning(operation.demand,values);
  if(!result)return null;
  let offset=2;
  const rows=[],missing=[];
  for(const {row} of grouped.values()){
    row.amount=result[offset++];
    row.missing=result[offset++];
    rows.push(row);
    if(row.missing>0)missing.push(row);
  }
  return {rows,missing,material:result[0],lack:result[1]};
}

export function demandRows(d,options=d.batch||{}){
  return collectDemand(d,options)?.rows??demandRowsJs(d,options);
}

function demandRowsJs(d,options){
  const rows=new Map();
  for(const n of runningFlow(d).nodes){
    if(n.type!=='source')continue;
    const supplies=n.entity?[{item:n.entity.id,amount:n.entity.count,entity:n.entity.name}]:n.outputs;
    for(const p of supplies){
      const id=p.item;if(!id)continue;
      if(!rows.has(id))rows.set(id,{item:id,amount:0,fluid:!!p.fluid,entity:p.entity,ids:[]});
      const row=rows.get(id);
      row.amount+=p.amount;row.ids.push(n.id);
    }
  }
  for(const r of rows.values()){
    r.available=options.stock?.[r.item]??(options.strict?0:null);
    r.missing=r.available==null?0:Number(Math.max(0,r.amount-r.available).toFixed(8));
  }
  return [...rows.values()];
}

export function inventoryMetrics(d,options){
  const accelerated=collectDemand(d,options);
  if(accelerated)return accelerated;
  const rows=demandRowsJs(d,options);
  const missing=rows.filter(r=>r.missing>0);
  const material=rows.reduce((s,r)=>s+r.amount/(r.fluid?1000:1),0);
  const lack=missing.reduce((s,r)=>s+r.missing/Math.max(1,r.amount),0);
  return {rows,missing,material,lack};
}

// A mixed order keeps both independent routes on the sheet when it shrinks
// to one unit. The spare branch retains nominal ratios for the next resize,
// but contributes no ingredients, machine time or deliveries to this order.
export function isJoin(n){
  return n.type==='storage'&&n.mix&&n.inputs.length===2&&n.outputs.length===1&&
    n.inputs.every(p=>p.item===n.outputs[0].item&&!!p.fluid===!!n.outputs[0].fluid);
}
export function lineCounts(mix,amount){
  if(!Number.isSafeInteger(amount)||amount<1)throw Error('Для двух линий нужно целое количество изделий.');
  if(amount===1)return [1,0];
  const first=Math.min(amount-1,Math.max(1,Math.round(amount*mix[0]/(mix[0]+mix[1]))));
  return [first,amount-first];
}
export function standby(d){
  const nodes=new Set(),ports=new Set();
  const join=d.nodes.find(n=>isJoin(n)&&n.outputs[0].amount===1);
  if(!join)return {nodes,ports};
  const idle=join.inputs[1];
  ports.add(idle);
  const links=d.edges.filter(e=>e.to===join.id&&e.input===idle.id);
  const incoming=new Map(),outgoing=new Map();
  for(const e of d.edges){
    if(!incoming.has(e.to))incoming.set(e.to,[]);
    if(!outgoing.has(e.from))outgoing.set(e.from,[]);
    incoming.get(e.to).push(e.from);outgoing.get(e.from).push(e);
  }
  const byId=new Map(d.nodes.map(n=>[n.id,n]));
  const queue=links.map(e=>e.from);
  for(let i=0;i<queue.length;i++){
    const id=queue[i];
    if(nodes.has(id))continue;
    const children=outgoing.get(id)||[];
    const side=e=>['side','extra'].includes(roleOf(byId.get(e.to)));
    if(children.some(e=>!nodes.has(e.to)&&!links.includes(e)&&!side(e)))continue;
    nodes.add(id);
    for(const e of children)if(side(e))nodes.add(e.to);
    queue.push(...incoming.get(id)||[]);
  }
  return {nodes,ports};
}
export function runningFlow(d){
  const pause=standby(d);
  if(!pause.ports.size)return d;
  return {...d,nodes:d.nodes.filter(n=>!pause.nodes.has(n.id)).map(n=>n.mix?
    {...n,inputs:n.inputs.filter(p=>!pause.ports.has(p))}:n),
    edges:d.edges.filter(e=>!pause.nodes.has(e.from)&&!pause.nodes.has(e.to))};
}

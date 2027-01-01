import {goalOf,demandRows,batchOptions,inventoryMetrics} from './batch-data.js';
import {estimate} from './duration.js';
import {recalculate} from './recalculate.js';
import {sourceChoice} from './planner.js';
import {issues,emptyFlow,newNode,connect,arrange,readFlows,MAX_NODES} from './flows.js';
import {operation,useRustPlanning,runPlanning} from './rust-planning.js';

const keyOf=n=>JSON.stringify([n.type,n.recipe,n.cycle?.kind,n.inputs.map(p=>p.item),n.outputs.map(p=>p.item)]);
const signature=(plan)=>JSON.stringify([plan.bases.slice().sort(),Object.entries(plan.overrides).sort(),Object.entries(plan.ingredients).sort()]);
const compare=(a,b)=>{
  for(let i=0;i<a.length;i++)if(Math.abs(a[i]-b[i])>1e-8)return a[i]-b[i];
  return 0;
};
function moveSettings(draft,before){
  const pool=new Map();
  for(const n of before.nodes){
    const key=keyOf(n);
    if(!pool.has(key))pool.set(key,[]);
    pool.get(key).push(n);
  }
  let same=draft.nodes.length===before.nodes.length;
  for(const n of draft.nodes){
    const old=pool.get(keyOf(n))?.shift();
    if(!old){same=false;continue;}
    if(old.timing)n.timing={...old.timing};
    n.blockId=old.blockId;
    n.title=old.title;
    if(old.notes&&!old.notes.includes(' оп.')&&!old.entity)n.notes=old.notes;
  }
  if(same){
    const used=new Set();
    for(const n of draft.nodes){
      const old=before.nodes.find(b=>!used.has(b)&&keyOf(b)===keyOf(n));used.add(old);
      n.x=old.x;n.y=old.y;
      if(old.reverse)n.reverse=true;else delete n.reverse;
    }
  }
  return draft;
}
function metrics(d,opts,network){
  const {rows,missing,material,lack}=inventoryMetrics(d,opts);
  const time=estimate(d,network);
  const seconds=time?.total??1e30;
  const preference=opts.priority==='material'?[material,seconds]:[seconds,material];
  return {rows,missing,material,time,score:[Number(!!missing.length),lack,...preference]};
}
export function fitsStock(d,opts=d.batch){
  return !demandRows(d,opts).some(r=>r.missing>0);
}
// Maximum attainable count up to the requested amount, respecting rounding
// and reusable tools on every step. This never mutates the user's plan.
export function achievable(d){
  const goal=goalOf(d);
  if(!goal||!Number.isSafeInteger(goal.port.amount)||goal.port.amount>100000)return null;
  let hi=goal.port.amount,lo=0;
  if(fitsStock(d))return hi;
  try{
    while(hi>lo+1){
      const mid=Math.floor((hi+lo)/2);
      if(fitsStock(recalculate(d,mid)))lo=mid;else hi=mid;
    }
  }catch{return null;}
  return lo;
}
function variantsRust(result,opts){
  const {stages,flow:{plan}}=result;
  const choices=stages.reduce((count,stage)=>count+stage.candidates.length,stages.length);
  if(!useRustPlanning(operation.variants,choices))return null;
  const stock=opts.stock||{},values=[stages.length];
  for(const stage of stages){
    const allowSource=stage.item!==plan.target&&stage.choice!==sourceChoice;
    values.push(Number(allowSource),stage.amount,stock[stage.item]??0,stage.candidates.length);
    for(const c of stage.candidates){
      if(c.recipe.conditional){
        values.push(1,0,0,0,0,0);
        continue;
      }
      const {entity}=c.recipe;
      values.push(0,Number(stage.choice===c.recipe.id),Number(c.reachable),Number(!!entity),
        Number(stock[entity]>0),c.selected.length);
      for(const row of c.selected){
        const selected=row.variants.indexOf(row.item);
        values.push(selected,row.variants.length);
        for(const [index,item] of row.variants.entries())
          values.push(index!==selected&&item===row.item?0:stock[item]??0);
      }
    }
  }
  const output=runPlanning(operation.variants,values);
  if(!output)return null;
  const options=[];
  let offset=1;
  while(offset<output.length){
    const weight=output[offset++],stage=stages[output[offset++]],type=output[offset++];
    const candidate=type?stage.candidates[output[offset++]]:null;
    const data={...plan,overrides:{...plan.overrides,[stage.item]:candidate?.recipe.id??sourceChoice}};
    if(type>=2){
      data.ingredients={...plan.ingredients};
      const count=type===2?1:output[offset++];
      for(let i=0;i<count;i++){
        const row=candidate.selected[output[offset++]];
        data.ingredients[candidate.recipe.id+'|'+row.index]=row.variants[output[offset++]];
      }
    }
    options.push({data,weight});
  }
  return options;
}

function variantsJs(result,opts){
  const options=[],stock=opts.stock||{};
  function add(data,weight){
    options.push({data,weight});
  }
  const plan=result.flow.plan;
  const changed=(item,id)=>({...plan,overrides:{...plan.overrides,[item]:id}});
  for(const stage of result.stages){
    if(stage.item!==plan.target&&stock[stage.item]>0&&stage.choice!==sourceChoice)
      add(changed(stage.item,sourceChoice),stock[stage.item]>=stage.amount?0:4);
    for(const c of stage.candidates){
      if(c.recipe.conditional)continue;
      const available=c.selected.filter(v=>v.variants.some(id=>stock[id]>0)).length;
      const weight=c.recipe.entity?(stock[c.recipe.entity]>0?1:7):
        available===c.selected.length?1:available?2:c.reachable?3:6;
      const choose=changed(stage.item,c.recipe.id);
      if(stage.choice!==c.recipe.id)add(choose,weight);
      const preferred={...plan.ingredients};
      let override=false;
      for(const row of c.selected){
        const id=c.recipe.id+'|'+row.index;
        const alternatives=row.variants.filter(k=>k!==row.item&&stock[k]>0).sort((a,b)=>stock[b]-stock[a]).slice(0,8);
        for(const other of alternatives)add({...choose,ingredients:{...plan.ingredients,[id]:other}},1);
        if(alternatives.length&&!(stock[row.item]>0)){
          override=true;preferred[id]=alternatives[0];
        }
      }
      if(override)add({...choose,ingredients:preferred},0);
    }
  }
  return options.sort((a,b)=>a.weight-b.weight);
}
// Join two independently rounded production plans. Never combine estimates
// per item: whole crafts, tools and chance drops have to be recomputed at
// each branch's actual size before checking the shared inventory.
function combine(original,a,b,opts){
  const pair=[a,b].sort((a,b)=>goalOf(b).port.amount-goalOf(a).port.amount);
  const out=emptyFlow(original.name),amount=goalOf(original).port.amount;
  const delivery=[],mix=[],lines=[];
  out.id=original.id;out.batch=opts;
  for(const [index,flow]of pair.entries()){
    const {node,port}=goalOf(flow);
    const ends=flow.edges.filter(e=>e.to===node.id);
    if(ends.length!==1||node.inputs.length!==1)return null;
    const endpoint=ends[0],prefix=index?'b':'a';
    const rename=id=>prefix+id;
    const recipe=flow.nodes.filter(n=>n.recipe).map(n=>n.title);
    for(const n of flow.nodes)if(n!==node)out.nodes.push({...n,id:rename(n.id)});
    for(const e of flow.edges)if(e!==endpoint)out.edges.push({...e,id:rename(e.id),from:rename(e.from),to:rename(e.to)});
    delivery.push({id:rename(endpoint.from),port:endpoint.out});
    mix.push(port.amount);
    lines.push({amount:port.amount,steps:recipe});
  }
  const main=goalOf(pair[0]),unit={item:main.port.item,amount,fluid:main.port.fluid};
  const merge=newNode(out,'storage',0,0,{title:'Сбор партии',mix,notes:'Параллельные линии с общим складом.',
    inputs:mix.map(q=>({...unit,amount:q})),outputs:[unit]});
  const sink=newNode(out,'sink',0,0,{role:'target',title:main.node.title,inputs:[unit]});
  delivery.forEach((v,i)=>connect(out,v.id,v.port,merge.id,merge.inputs[i].id,'Линия '+(i+1)));
  connect(out,merge.id,merge.outputs[0].id,sink.id,sink.inputs[0].id,'Поставка');
  out.plan={...pair[0].plan,amount};
  return {flow:readFlows([arrange(out)])[0],lines};
}
function canMix(flow,planner){
  if(!flow.plan||flow.nodes.some(n=>n.blockId!=null||n.mix||n.warning))return false;
  if(flow.nodes.some(n=>n.recipe&&(!planner.ids.has(n.recipe)||planner.ids.get(n.recipe).conditional)))return false;
  if(issues(flow,new Set()).length)return false;
  const goal=goalOf(flow);
  return !!goal&&!goal.port.fluid&&goal.node.inputs.length===1;
}
function* combineCandidates(routes,current,opts,network,attempts){
  const amount=goalOf(current).port.amount;
  let best=null,checked=0;
  // Limit pair search independently of the recipe budget. Separate stocks
  // are common, so keep multiple distinct material lists before speed ties.
  const sorted=routes.slice().sort((a,b)=>compare(a.score,b.score));
  const groups=new Map();
  for(const r of sorted){
    const inputs=r.rows.map(v=>v.item).sort().join('|');
    if(!groups.has(inputs))groups.set(inputs,[]);
    const rows=groups.get(inputs);
    if(rows.length<3)rows.push(r);
  }
  const pool=[];
  for(let i=0;i<3;i++)for(const g of groups.values()){
    const candidate=g[i];if(!candidate||pool.length>=10)continue;
    yield {attempts,checked};
    const capacity=achievable(candidate.flow);
    if(capacity)pool.push({...candidate,capacity});
  }
  for(const [i,a]of pool.entries())for(const b of pool.slice(i+1)){
    if(a.capacity+b.capacity<amount||a.flow.nodes.length+b.flow.nodes.length>MAX_NODES)continue;
    const min=amount-b.capacity,max=a.capacity;
    const tA=a.time.total,tB=b.time.total;
    const balance=Math.round(amount*tB/(tA+tB||1));
    const sizes=new Set([max,min,Math.min(max,Math.max(min,balance)),Math.round((min+max)/2)]);
    if(max-min<10)for(let k=min;k<=max;k++)sizes.add(k);
    for(const x of sizes){
      if(checked>=80)return {best,checked};
      yield {attempts,checked};
      try{
        const left=recalculate(a.flow,x),right=recalculate(b.flow,amount-x);
        checked++;
        const need=new Map();
        for(const row of [...demandRows(left),...demandRows(right)])need.set(row.item,(need.get(row.item)||0)+row.amount);
        if([...need].some(([id,total])=>total>(opts.stock?.[id]??(opts.strict?0:Infinity))+1e-8))continue;
        const joined=combine(current,left,right,opts);
        if(!joined||issues(joined.flow,new Set()).length)continue;
        const result=metrics(joined.flow,opts,network);
        if(result.missing.length||result.time?.total==null)continue;
        if(!best||compare(result.score,best.score)<0)best={...joined,...result};
      }catch{continue;}
    }
  }
  return {best,checked};
}
// Yield between small groups of candidates so a large modpack can be
// searched in a cancellable dialog without blocking the editor.
export function* searchRecipes(current,planner,{name=id=>id,network=null,limit=120}={}){
  const goal=goalOf(current);
  if(!goal||!goal.port.item||!Number.isSafeInteger(goal.port.amount))throw Error('Нужен конечный склад с целым количеством предметов.');
  const opts=batchOptions(current.batch),stock=opts.stock||{};
  const original=metrics(current,opts,network);
  const accepted=new Set([...original.rows.map(r=>r.item),...Object.keys(stock)]);
  const target=goal.port.item,amount=goal.port.amount;
  const base={bases:[],overrides:{},ingredients:{},...current.plan,target,amount};
  if(!planner.options.has(target))throw Error('Подключи моды с рецептами для выбранного результата.');
  const supply=[...accepted].filter(id=>id!==target&&stock[id]>0&&!id.startsWith('#')).slice(0,128);
  const seen=new Set(),routes=new Set(),suggest=new Set(),queue=[];
  const enqueue=(spec,priority=0)=>{
    if(seen.size>limit*20)return;
    const k=signature(spec);if(seen.has(k))return;
    seen.add(k);queue.push({spec,priority});
  };
  enqueue(base);
  if(base.bases.length||Object.keys(base.overrides).length||Object.keys(base.ingredients).length)
    enqueue({...base,bases:[],overrides:{},ingredients:{}});
  if(supply.length)enqueue({...base,bases:supply,overrides:{},ingredients:{}});
  let best=null,attempts=0,checked=0;
  const partial=[],trySplit=amount>1&&!goal.port.fluid&&original.missing.length>0;
  if(trySplit&&original.time?.total!=null&&canMix(current,planner))partial.push({...original,flow:current});
  const originalShape=JSON.stringify(current.nodes.map(keyOf).sort());
  while(queue.length&&attempts<limit){
    const {spec,priority}=queue.shift();attempts++;
    if(attempts%4===0)yield {attempts,limit,checked};
    let result;
    try{result=planner.plan({...spec,name});}catch{continue;}
    const {flow}=result;
    const fingerprint=JSON.stringify(flow.nodes.map(keyOf).sort());
    if(routes.has(fingerprint))continue;
    routes.add(fingerprint);
    if(priority<12&&queue.length<limit*3){
      const alternatives=variantsRust(result,opts)??variantsJs(result,opts);
      for(const variant of alternatives)enqueue(variant.data,priority+variant.weight+1);
      queue.sort((a,b)=>a.priority-b.priority);
    }
    if(fingerprint===originalShape||issues(flow,new Set()).length)continue;
    if(flow.nodes.some(n=>n.recipe&&planner.ids.get(n.recipe)?.conditional))continue;
    if(flow.nodes.some(n=>n.type==='source'&&n.outputs.some(p=>p.item.startsWith('#'))))continue;
    if(result.warnings.some(w=>w.startsWith('Замкнутый')||w.startsWith('Достигнут предел')||w.startsWith('Развёртка остановлена')))continue;
    flow.name=current.name;flow.id=current.id;flow.batch=opts;
    moveSettings(flow,current);
    const candidate=metrics(flow,opts,network);
    checked++;
    // A faster recipe that silently assumes unlimited new material, a rare
    // mob or a missing tag is not an improvement over the stated inventory.
    const extra=candidate.rows.filter(r=>!accepted.has(r.item));
    if(extra.length){
      if(extra.length<=3)for(const r of extra)if(!r.entity)suggest.add(r.item);
      continue;
    }
    if(candidate.time?.total==null)continue;
    if(candidate.missing.length){
      if(trySplit&&candidate.missing.every(r=>r.available>0)&&canMix(flow,planner))
        partial.push({...candidate,flow});
      continue;
    }
    if(compare(candidate.score,best?.score||original.score)<0)
      best={...candidate,flow,warnings:result.warnings};
  }
  let combinations=0;
  if(!best&&partial.length>1){
    const mixed=yield* combineCandidates(partial,current,opts,network,attempts);
    best=mixed.best;combinations=mixed.checked;
  }
  return {original,best,checked,attempts,combinations,suggestions:[...suggest].slice(0,8),truncated:!!queue.length};
}
export function optimize(current,planner,options){
  const generator=searchRecipes(current,planner,options);
  let frame=generator.next();
  while(!frame.done)frame=generator.next();
  return frame.value;
}

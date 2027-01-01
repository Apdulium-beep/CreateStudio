import {goalOf,roleOf,operationCount,isJoin,lineCounts} from './batch-data.js';
import {newNode,connect,pruneEdges,nodeHeight,WIDTH} from './flows.js';

const zero=1e-8;
const number=n=>{
  if(!Number.isFinite(n)||n<=0||n>1e12)throw Error('Для этой партии количество выходит за пределы листа.');
  const result=Number(n.toFixed(8));
  if(!result)throw Error('Слишком малая доля предмета для расчёта.');
  return result;
};
const match=(a,b)=>a.item===b.item&&!!a.fluid===!!b.fluid;
const bundle=(map,key,v)=>{if(!map.has(key))map.set(key,[]);map.get(key).push(v);};
export function graph(d){
  const nodes=new Map(d.nodes.map(n=>[n.id,n]));
  const parents=new Map(),children=new Map();
  for(const edge of d.edges){
    const from=nodes.get(edge.from),to=nodes.get(edge.to);
    const out=from?.outputs.find(p=>p.id===edge.out),input=to?.inputs.find(p=>p.id===edge.input);
    if(!out||!input)throw Error('Проверь оборванную связь на листе.');
    const step={from,to,out,input,edge};
    bundle(parents,input,step);bundle(children,out,step);
  }
  // Restrict work to the ancestors of the edited demand. A separate
  // experiment on the same sheet cannot change the cost of this product.
  const order=(node,port=null)=>{
    const seen=new Set(),pending=new Set(),result=[];
    function visit(n){
      if(pending.has(n))throw Error('Петля в маршруте «'+n.title+'». Разорви цикл для автоматического расчёта.');
      if(seen.has(n))return;
      pending.add(n);
      for(const p of n===node&&port?[port]:n.inputs){
        for(const row of parents.get(p)||[]){
          if(!p.item||!match(row.out,p))throw Error('Проверь предмет или жидкость на входе «'+n.title+'».');
          visit(row.from);
        }
      }
      pending.delete(n);seen.add(n);result.push(n);
    }
    visit(node);return result;
  };
  return {nodes,parents,children,order};
}

function replaceRuns(n,count){
  if(n.entity){
    n.entity.count=count;
    n.notes=n.notes.replace(/(Мобов в расчёте · |В расчёте )[\d\s]+(?=\.| мобов)/u,'$1'+count);
  }
  if(n.cycle)n.cycle.runs=count;
  if(n.recipe)n.notes=n.notes.replace(/·\s*[\d \u00a0\u202f]+\s*оп\./u,'· '+count.toLocaleString('ru')+' оп.');
}
function placeExtra(d,owner,p,amount){
  const x=owner.x;
  let y=owner.y+nodeHeight(owner)+38;
  for(const node of d.nodes.filter(n=>Math.abs(n.x-x)<WIDTH+22).sort((a,b)=>a.y-b.y)){
    if(node.y+nodeHeight(node)+18>y&&node.y<y+130)y=node.y+nodeHeight(node)+38;
  }
  if(y>100000)throw Error('Нет места для карточки остатка. Сначала разложи этапы.');
  const extra=newNode(d,'sink',x,y,{role:'extra',title:'Избыток партии',inputs:[{...p,amount}]});
  if(owner.reverse)extra.reverse=true;
  connect(d,owner.id,p.id,extra.id,extra.inputs[0].id,'Запас');
}
function auxiliary(row){
  // A branch extended by the user is no longer an automatic discard sink.
  return row.to.inputs.length===1&&!row.to.outputs.length&&['extra','side'].includes(roleOf(row.to));
}
function updateOutput(d,n,p,rows,wanted){
  const side=rows.filter(auxiliary);
  if(side.length>1)throw Error('Уточни распределение побочных продуктов у «'+n.title+'».');
  const remaining=Number((p.amount-wanted).toFixed(8));
  if(remaining< -zero)throw Error('Не хватает выхода «'+n.title+'» для этой партии.');
  const row=side[0];
  if(row){
    if(remaining>0){
      row.input.amount=remaining;
      if(p.chance!=null)row.input.chance=p.chance;
    }else{
      d.nodes=d.nodes.filter(v=>v!==row.to);
      pruneEdges(d);
    }
  }else if(remaining>zero&&rows.length)placeExtra(d,n,p,remaining);
}
function needed(output,children,shares){
  let total=0;
  for(const link of children.get(output)||[]){
    if(auxiliary(link))continue;
    if(!match(link.out,link.input))throw Error('Исправь связь с этапом «'+link.to.title+'».');
    total+=link.input.amount*(shares.get(link)??1);
  }
  return total;
}
// Reuse the ratios on the sheet (including manual quantities, selected
// ingredients and user-edited links). No recipe resolver is run on a resize.
export function recalculate(flow,value,options={}){
  if(flow.kinetic)throw Error('Лист вращения не содержит партии.');
  const d=structuredClone(flow),goal=goalOf(d);
  const target=options.nodeId?d.nodes.find(n=>n.id===options.nodeId):goal?.node;
  const port=options.portId?target?.inputs.find(p=>p.id===options.portId):goal?.port;
  if(!target||!port||!target.inputs.includes(port))throw Error('Выбери вход конечного этапа.');
  const main=goal?.port===port;
  if(main&&d.plan&&(!Number.isSafeInteger(value)||value<1||value>100000))throw Error('Размер партии — от 1 до 100 000.');
  if(!main&&['extra','side'].includes(roleOf(target)))throw Error('Рассчитывай от основного результата. Отводы зависят от него.');
  const {order,parents,children}=graph(d),upstream=order(target,port);
  if(!parents.has(port))throw Error('У выбранного входа нет поставщика.');
  const shares=new Map();
  for(const node of upstream)for(const p of node.inputs){
    const rows=parents.get(p)||[];
    if(rows.length<2)continue;
    const sum=rows.reduce((s,r)=>s+r.out.amount,0);
    for(const row of rows){
      if(children.get(row.out).filter(v=>!auxiliary(v)).length!==1)
        throw Error('Добавь развилку между общими входами и выходами.');
      shares.set(row,row.out.amount/sum);
    }
  }
  port.amount=number(value);
  if(main&&d.plan){
    const original=d.plan.amount;
    d.plan.amount=value;
    if(original!==value&&d.name.endsWith(' × '+original))d.name=(d.name.slice(0,-String(original).length)+value).slice(0,100);
  }
  const touched=new Set([port]);
  for(const n of upstream.reverse().slice(1)){
    const requests=n.outputs.map(p=>({p,rows:children.get(p)||[],want:needed(p,children,shares)}));
    const changing=requests.filter(r=>r.rows.some(link=>touched.has(link.input)));
    if(!changing.length)continue;
    const runs=operationCount(n);
    const split=n.type==='split'&&n.inputs.length===1&&n.outputs.every(p=>match(p,n.inputs[0]))&&!runs;
    let factor;
    if(split){
      const before=n.outputs.reduce((sum,p)=>sum+p.amount,0);
      for(const r of requests)if(r.want)r.p.amount=number(r.want);
      factor=n.outputs.reduce((sum,p)=>sum+p.amount,0)/before;
    }else{
      // All outputs of a machine are produced together. A 3-piece craft
      // requested twice still consumes one whole operation, leaving one spare.
      factor=Math.max(...requests.map(({want,p})=>want/p.amount));
      if(runs){
        const exact=factor*runs;
        const next=Math.max(1,Math.ceil(exact-Math.max(1e-8,Number.EPSILON*exact*4)));
        if(!Number.isSafeInteger(next)||next>1e15)throw Error('Слишком много операций. Уменьши партию.');
        factor=next/runs;replaceRuns(n,next);
      }
      for(const p of n.outputs)p.amount=number(p.amount*factor);
    }
    for(const {p,rows,want}of requests)updateOutput(d,n,p,rows,want);
    const counts=isJoin(n)?lineCounts(n.mix,n.outputs[0].amount):null;
    for(const [i,p]of n.inputs.entries()){
      if(counts)p.amount=Math.max(1,counts[i]);
      else if(!p.tool)p.amount=number(p.amount*factor);
      touched.add(p);
    }
  }
  return d;
}
export function editChance(flow,nodeId,portId,chance){
  const d=structuredClone(flow);
  const n=d.nodes.find(node=>node.id===nodeId),p=n?.outputs.find(port=>port.id===portId);
  if(!p||!Number.isFinite(chance)||chance<=0||chance>1)throw Error('Проверь шанс выхода.');
  const goal=goalOf(d);
  const active=goal&&d.batch?.auto!==false&&graph(d).order(goal.node,goal.port).includes(n);
  if(active)p.amount=number(p.amount*chance/(p.chance||1));
  p.chance=chance;
  return active?recalculate(d,goal.port.amount):d;
}

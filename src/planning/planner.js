import {emptyFlow,newNode,connect,arrange} from './flows.js';
import {operation,useRustPlanning,runPlanning} from './rust-planning.js';

const methods={
  milling:'Жернова',crushing:'Дробильные колёса',splashing:'Промывка гравия',pressing:'Механический пресс',
  compacting:'Пресс и чаша',mixing:'Мешалка и чаша',deploying:'Автономный активатор',cutting:'Механическая пила',
  stonecutting:'Камнерез',mechanical_crafting:'Механический крафт',crafting_shaped:'Крафт по сетке',crafting_shapeless:'Крафт',
  filling:'Наполнение',emptying:'Опустошение',smelting:'Плавка',blasting:'Доменная плавка',smoking:'Копчение',
  campfire_cooking:'Костёр',haunting:'Обработка душ',sequenced_assembly:'Пошаговая сборка',item_application:'Применение предмета',
  extruding:'Экструдер',charging:'Зарядка',rolling:'Прокатка',grinding:'Измельчение',cooking:'Готовка',melting:'Плавление',smithing_transform:'Кузнечный стол',
  bulk_melting:'Плавление в потоке',casting_in_table:'Литьё в форму',casting_in_basin:'Литьё в чаше',mix:'Смешивание'
};
export function methodName(recipe){
  const [mod,kind]=recipe.type.split(':');
  if(recipe.entity)return 'Добыча · '+recipe.entityName;
  if(recipe.compactable)return 'Пресс и чаша';
  if(kind==='splashing')return 'Промывка водой';
  if(kind==='cutting'&&mod==='farmersdelight')return 'Разделочная доска';
  return methods[kind]||kind.replaceAll('_',' ');
}
export const sourceChoice='@source';
const round=n=>Number(n.toFixed(8));
const validItem=id=>typeof id==='string'&&id.length<=200&&/^#?[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id);
function baseCost(r,output){
  const penalty=r.conditional?500:r.entity?35:0;
  return penalty+(r.compactable? .7:r.type.startsWith('create:')?1:1.55)+Math.min(5,-Math.log2(output.chance)*.24);
}
function notesFor(r,runs){
  const result=[r.owner+' · '+runs.toLocaleString('ru')+' оп.'];
  if(r.compactable)result.push('Уплотнение по обратимому рецепту 3 × 3 в чаше под прессом.');
  if(r.heat)result.push(r.heat==='superheated'?'Нужен сильный нагрев.':'Нужен нагрев.');
  if(r.steps)result.push('Повторить '+r.loops+' раз — '+r.steps.map(type=>methodName({type})).join(' → ')+'.');
  if(r.inputs.some(p=>p.tool))result.push('Инструмент сохраняется.');
  if(r.duration)result.push('Время рецепта '+r.duration+' тиков.');
  if(r.conditional)result.push('Дополнительное условие нужно проверить в игре.');
  return result.join(' ');
}
const rawMaterial=item=>/^minecraft:(cobblestone|water|lava|sand|dirt|gravel|clay|[a-z_]+_(log|stem|ore))$/.test(item)||item.startsWith('#');

// Planner instances own their catalog. Switching the supply list reuses
// the packed recipes and writes only the new base IDs before the payload.
const packedCatalogs=new WeakMap();
function packCatalog(recipes){
  const index=new Map(),items=[];
  function id(item){
    if(!index.has(item)){
      index.set(item,items.length);
      items.push(item);
    }
    return index.get(item);
  }
  const values=[];
  let count=0;
  for(const recipe of recipes){
    if(recipe.conditional||recipe.entity)continue;
    count++;
    values.push(recipe.inputs.length);
    for(const input of recipe.inputs){
      values.push(input.items.length);
      for(const item of input.items)values.push(id(item));
    }
    values.push(recipe.products.length);
    for(const output of recipe.products){
      const increment=baseCost(recipe,output);
      if(!Number.isFinite(increment))return null;
      values.push(id(output.item),increment);
    }
  }
  const packed={index,items,count,values:Float64Array.from(values),size:recipes.length};
  packedCatalogs.set(recipes,packed);
  return packed;
}

function reachableRust(recipes,bases){
  if(!useRustPlanning(operation.reachable,recipes.length))return null;
  const cached=packedCatalogs.get(recipes);
  const catalog=cached?.size===recipes.length?cached:packCatalog(recipes);
  if(!catalog)return null;
  const {index,items,count,values}=catalog,extra=new Map(),outside=[];
  const header=[0,bases.length];
  for(const item of bases){
    if(index.has(item)){
      header.push(index.get(item));
      continue;
    }
    if(!extra.has(item)){
      extra.set(item,items.length+outside.length);
      outside.push(item);
    }
    header.push(extra.get(item));
  }
  header[0]=items.length+outside.length;
  header.push(count);
  const result=runPlanning(operation.reachable,header,values);
  if(!result)return null;
  const costs=new Map();
  for(let i=1;i<result.length;i+=2){
    const item=result[i];
    costs.set(item<items.length?items[item]:outside[item-items.length],result[i+1]);
  }
  return costs;
}

function rankRust(options,item,path,fluid,avoid,ingredients,costs){
  if(!useRustPlanning(operation.rank,options.length))return null;
  const values=[options.length];
  for(const {recipe,output} of options){
    const eligible=!path.length||!!fluid===!!output.fluid;
    if(!eligible){
      values.push(0,0,0,0);
      continue;
    }
    const cost=baseCost(recipe,output);
    if(!Number.isFinite(cost))return null;
    values.push(1,Number(!recipe.entity),cost,recipe.inputs.length);
    for(const [index,input] of recipe.inputs.entries()){
      const seed=!!input.fluid!==!!output.fluid||output.amount*output.chance>input.amount;
      const penalty=Number(input.amount===1&&output.amount>=4&&recipe.type==='minecraft:crafting_shapeless')*8;
      const preferred=ingredients[recipe.id+'|'+index];
      values.push(seed?input.items.indexOf(item)+1:0,penalty,input.items.length);
      for(const id of input.items)
        values.push(Number(avoid.has(id)),costs.get(id)??Infinity,rawMaterial(id)?1.5:3.25,Number(id===preferred));
    }
  }
  const result=runPlanning(operation.rank,values);
  if(!result)return null;
  const candidates=[];
  let offset=1;
  while(offset<result.length){
    const {recipe,output}=options[result[offset++]];
    const reachable=!!result[offset++],rank=result[offset++];
    const selected=recipe.inputs.map((input,index)=>{
      const item=input.items[result[offset++]];
      const seed=!!result[offset++],count=result[offset++];
      const variants=Array.from(result.subarray(offset,offset+count),i=>input.items[i]);
      offset+=count;
      return {item,input,variants,index,seed};
    });
    candidates.push({recipe,output,selected,reachable,rank});
  }
  return candidates;
}

function rankJs(options,item,path,fluid,avoid,ingredients,costs){
  const candidates=[];
  for(const {recipe,output} of options){
    if(path.length&&!!fluid!==!!output.fluid)continue;
    const selected=[];let rank=baseCost(recipe,output),reachable=!recipe.entity;
    for(const [index,input] of recipe.inputs.entries()){
      const variants=input.items.filter(id=>!avoid.has(id));
      // Copy recipes require an existing sample instead of a dependency on themselves.
      const seed=!variants.length&&input.items.includes(item)&&
        (!!input.fluid!==!!output.fluid||output.amount*output.chance>input.amount);
      if(seed){variants.push(item);rank+=15;reachable=false;}
      if(!variants.length)break;
      const preferred=ingredients[recipe.id+'|'+index];
      const best=variants.includes(preferred)?preferred:variants.reduce((a,b)=>(costs.get(b)??Infinity)<(costs.get(a)??Infinity)?b:a);
      const price=costs.get(best);if(price==null)reachable=false;
      rank+=price??(rawMaterial(best)?1.5:3.25);
      if(input.amount===1&&output.amount>=4&&recipe.type==='minecraft:crafting_shapeless')rank+=8;
      selected.push({item:best,input,variants,index,seed});
    }
    if(selected.length===recipe.inputs.length)candidates.push({recipe,output,selected,reachable,rank:rank+(reachable?0:100)});
  }
  return candidates;
}
// A single recipe can guarantee part of a drop and roll more of the same
// item independently. A material has one production choice per recipe.
function combineResults(recipe){
  const groups=new Map();
  for(const entry of recipe.outputs){
    const key=(entry.fluid?'fluid:':'item:')+entry.item;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(entry);
  }
  if(groups.size===recipe.outputs.length)return recipe;
  const outputs=[...groups.values()].map(parts=>{
    if(parts.length===1)return parts[0];
    const expected=parts.some(part=>part.chance<1||part.min!==part.max);
    const amount=parts.reduce((sum,p)=>sum+p.amount*p.chance,0);
    return {...parts[0],chance:1,amount,expected,parts};
  });
  return {...recipe,outputs};
}
// The catalog, route planner and physical processing preview all use the
// current project profile. Cache the filtered view while a project is edited.
const activeIndex=new WeakMap();
function profileRecipes(index,mods){
  if(!index?.recipes)return [];
  if(!mods)return index.recipes;
  const signature=mods.join('|'),known=activeIndex.get(index);
  if(known?.signature===signature)return known.recipes;
  const enabled=new Set(mods),recipes=[];
  const domains=new Set(['minecraft','create',...index.namespaces||[],...index.recipes.map(r=>r.owner)]);
  const visible=id=>id.startsWith('#')||!domains.has(id.split(':')[0])||enabled.has(id.split(':')[0]);
  for(const recipe of index.recipes){
    const provider=recipe.type.split(':')[0];
    if(!enabled.has(recipe.owner)||provider!=='studio'&&domains.has(provider)&&!enabled.has(provider))continue;
    if(recipe.outputs.some(row=>!visible(row.item)))continue;
    const inputs=recipe.inputs.map(input=>({...input,items:input.items.filter(visible)}));
    if(inputs.some(row=>!row.items.length))continue;
    recipes.push({...recipe,inputs,...!enabled.has('create')&&recipe.compactable?{compactable:false}:{}});
  }
  activeIndex.set(index,{signature,recipes});return recipes;
}
export function processingForProfile(summary,mods){
  if(!summary)return null;
  if(!mods||!summary.production)return summary.processingRecipes;
  if(!mods.includes('create'))return [];
  const rules=profileRecipes(summary.production,mods);
  const cached=activeIndex.get(summary.production);
  if(cached.processing)return cached.processing;
  const byId=new Map(rules.map(r=>[r.id,r]));
  const processing=[];
  for(const row of summary.processingRecipes){
    const data=byId.get(row.id);if(!data)continue;
    const allowed=new Set(data.inputs.flatMap(input=>input.items));
    const input=row.input.filter(id=>allowed.has(id)),held=row.held.filter(id=>allowed.has(id));
    if(input.length&&(!row.held.length||held.length))processing.push({...row,input,held});
  }
  return cached.processing=processing;
}

export class ProductionPlanner{
  constructor(index,mods=null){
    this.counts=index||{};this.options=new Map();this.costCache=new Map();this.recipes=[];this.ids=new Map();
    for(let recipe of profileRecipes(index,mods)){
      recipe=combineResults(recipe);
      // A reset, recolouring or returned workpiece is a real output but
      // cannot supply its own input. Keep it on the diagram for other
      // products, without offering it as a manufacturing route.
      const products=recipe.outputs.filter(out=>{
        const consumed=recipe.inputs.reduce((n,row)=>n+(
          !!row.fluid===!!out.fluid&&row.items.length===1&&row.items[0]===out.item?row.amount:0),0);
        return out.amount*out.chance>consumed;
      });
      if(!products.length)continue;
      this.recipes.push({...recipe,products});this.ids.set(recipe.id,recipe);
      for(const output of products){
        if(!this.options.has(output.item))this.options.set(output.item,[]);
        this.options.get(output.item).push({recipe,output});
      }
    }
  }
  reachable(bases){
    // The optimizer alternates between the original and available supplies.
    // Avoid re-indexing the entire modpack on every switch.
    const signature=bases.join('|');
    if(this.costCache.has(signature))return this.costCache.get(signature);
    const cost=reachableRust(this.recipes,bases)??this.reachableJs(bases);
    if(this.costCache.size>=4)this.costCache.delete(this.costCache.keys().next().value);
    this.costCache.set(signature,cost);return cost;
  }
  reachableJs(bases){
    const cost=new Map(bases.map(item=>[item,0]));
    // Positively weighted dependencies. A recycling loop cannot produce its
    // own starting stock, and an unresolved tag is never treated as free.
    for(let i=0;i<14;i++){
      let improved=false;
      for(const recipe of this.recipes){
        if(recipe.conditional||recipe.entity)continue;
        let price=0;
        for(const input of recipe.inputs){
          let best=Infinity;
          for(const id of input.items)if(cost.has(id))best=Math.min(best,cost.get(id));
          price+=best;if(!Number.isFinite(price))break;
        }
        if(!Number.isFinite(price))continue;
        for(const output of recipe.products){
          const value=price+baseCost(recipe,output);
          if(value<(cost.get(output.item)??Infinity)){cost.set(output.item,value);improved=true;}
        }
      }
      if(!improved)break;
    }
    return cost;
  }
  plan({target,amount=1,bases=[],overrides={},ingredients={},depth=8,transport=true,byproducts=true,expandAssembly=true,name=id=>id,existing=[]}){
    if(!validItem(target))throw Error('Выбери конечный предмет.');
    if(!Number.isSafeInteger(amount)||amount<1||amount>100000)throw Error('Укажи от 1 до 100 000 предметов.');
    if(!this.options.has(target))throw Error('Для этого результата в подключённых JAR нет известных рецептов.');
    const supplied=new Set(bases.filter(validItem)),auto=!supplied.size;
    const costs=this.reachable(auto?['minecraft:cobblestone']:[...supplied]);
    const mainName=(name(target)+(amount>1?' × '+amount:'')).slice(0,90);
    let title=mainName,number=2;
    while(existing.some(x=>x.name===title))title=mainName+' · '+number++;
    const d=emptyFlow(title,existing),warnings=new Set(),stages=[],sources=new Map(),entities=new Map(),used=new Set();
    const batch=Math.min(12,Math.max(1,Math.trunc(Number(depth))||8));
    let stochastic=false;
    const link=(from,port,to,input,via='')=>connect(d,from.id,port.id,to.id,input.id,via);
    function add(type,options){
      if(d.nodes.length>=240)throw Error('Слишком много этапов. Уменьши глубину или выбери больше готового сырья.');
      return newNode(d,type,0,0,options);
    }
    const liquids=new Set();
    const source=(item,n,fluid=false)=>{
      if(fluid)liquids.add(item);
      let title=item==='minecraft:cobblestone'?'Добыча булыжника':fluid?'Подача жидкости':'Подача сырья';
      if(item.startsWith('#'))warnings.add('Нет списка предметов для тега '+item+'.');
      if(!auto&&!supplied.has(item)&&overrides[item]!==sourceChoice)warnings.add('Нужно дополнительное сырьё — '+name(item)+'.');
      const output={item,amount:n,fluid};
      const node=add('source',{title,outputs:[output],notes:item==='minecraft:cobblestone'?'Генератор и механический бур.':'Входной запас на всю партию.'});
      sources.set(item,round((sources.get(item)||0)+n));return {node,port:node.outputs[0]};
    };
    const planItem=(item,amount,path,fluid=false)=>{
      if(!Number.isFinite(amount)||amount<=0||amount>1e12)throw Error('Размер партии слишком велик. Уменьши количество.');
      if((supplied.has(item)||auto&&item==='minecraft:cobblestone'&&!overrides[item])&&path.length||path.includes(item)||path.length>=batch||d.nodes.length>135){
        if(path.includes(item))warnings.add('Замкнутый цикл остановлен на '+name(item)+'.');
        if(path.length>=batch||d.nodes.length>135)warnings.add('Достигнут предел развёртки. Остальные входы оставлены сырьём.');
        return source(item,amount,fluid);
      }
      const avoid=new Set([...path,item]),options=this.options.get(item)||[];
      const candidates=rankRust(options,item,path,fluid,avoid,ingredients,costs)??
        rankJs(options,item,path,fluid,avoid,ingredients,costs);
      candidates.sort((a,b)=>a.rank-b.rank||a.recipe.id.localeCompare(b.recipe.id));
      const override=overrides[item];
      const chosen=candidates.find(v=>v.recipe.id===override),best=chosen||candidates[0];
      if(override===sourceChoice&&path.length&&!best)return source(item,amount,fluid);
      if(override&&override!==sourceChoice&&!chosen)warnings.add('Выбранный способ для «'+name(item)+'» недоступен. Проверь замену.');
      if(!best){
        if(!path.length)throw Error('Не найден рецепт без замкнутой зависимости. Проверь доступные материалы.');
        if(this.options.has(item)&&!rawMaterial(item))warnings.add('Развёртка остановлена на '+name(item)+' во избежание цикла.');
        return source(item,amount,fluid);
      }
      const stop=override===sourceChoice&&path.length>0||(!override&&path.length&&!best.reachable&&(rawMaterial(item)||best.recipe.conditional));
      if(!used.has(item)){
        stages.push({item,amount,candidates,choice:stop?sourceChoice:best.recipe.id,selected:stop?[]:best.selected});
        used.add(item);
      }
      if(stop)return source(item,amount,fluid);
      const {recipe,output,selected}=best;
      if(recipe.conditional)warnings.add('Проверь условие загрузки рецепта '+recipe.id+'.');
      const operations=Math.max(1,Math.ceil(amount/(output.amount*output.chance)-1e-8));
      const inputs=selected.map(({item,input})=>({item,amount:input.amount*(input.tool?1:operations),fluid:input.fluid,tool:input.tool}));
      const cycle={runs:operations,kind:recipe.compactable?'create:compacting':recipe.type};
      if(recipe.duration>0&&recipe.duration<=1e12)cycle.ticks=recipe.duration;
      if(recipe.loops)cycle.loops=recipe.loops;
      const outputRows=byproducts?[output,...recipe.outputs.filter(p=>p!==output)]:[output];
      const results=outputRows.map(out=>({item:out.item,amount:round(operations*out.amount*out.chance),chance:out.chance,expected:!!out.expected||out.min!==out.max,fluid:out.fluid}));
      if(results.some(p=>!p.amount||p.amount>1e12))throw Error('Результат рецепта выходит за допустимые пределы количества.');
      if(results.some(p=>p.chance<1||p.expected))stochastic=true;
      const upstream=inputs.map((p,index)=>{
        if(selected[index].seed){
          warnings.add('Нужен исходный образец — '+name(p.item)+'. Для партии показан расчёт без повторного использования результатов.');
          return source(p.item,p.amount,p.fluid);
        }
        return planItem(p.item,p.amount,[...path,item],p.fluid);
      });
      let process;
      if(recipe.entity){
        const note='Мобов в расчёте · '+operations+'. Базовая добыча без чар и дополнительных условий.';
        process=add('source',{title:methodName(recipe),recipe:recipe.id,cycle,notes:note,inputs:[],outputs:results});
        process.entity={id:recipe.entity,name:recipe.entityName,count:operations};
        entities.set(recipe.entity,{name:recipe.entityName,count:(entities.get(recipe.entity)?.count||0)+operations});
      }else if(expandAssembly&&recipe.sequence?.length&&recipe.sequence.length<30){
        // A stage represents all passes through that machine. The workpiece
        // travels between stages once on paper, while consumables include every pass.
        let preceding=null;
        const part={item:recipe.intermediate,amount:operations};
        const extraBase=recipe.sequence.reduce((sum,step)=>sum+step.extras.filter(x=>x.index===0).reduce((n,x)=>n+x.amount,0),0);
        const first={...inputs[0],amount:inputs[0].amount-extraBase*operations};
        for(const [stepIndex,step]of recipe.sequence.entries()){
          const fed=step.extras.map(({index,amount})=>({...inputs[index],amount:amount*(recipe.inputs[index].tool?1:operations)}));
          const label=methodName(step),last=stepIndex===recipe.sequence.length-1;
          const note='Сборка, шаг '+(stepIndex+1)+' из '+recipe.sequence.length+'. Циклов '+recipe.loops+'. Расход на все циклы. '+notesFor(recipe,operations);
          process=add('process',{title:label+(recipe.loops>1?' ×'+recipe.loops:''),recipe:recipe.id,notes:note,cycle:{...cycle,kind:step.type},
            inputs:[preceding?part:first,...fed],outputs:last?results:[part]});
          const parent=preceding||upstream[0];link(parent.node,parent.port,process,process.inputs[0],preceding?'Далее':'Подача');
          for(const [i,extra]of step.extras.entries()){
            const from=upstream[extra.index];link(from.node,from.port,process,process.inputs[i+1],fed[i].fluid?'Труба':'Детали');
          }
          preceding={node:process,port:process.outputs[0]};
        }
      }else{
        process=add('process',{title:methodName(recipe),recipe:recipe.id,cycle,notes:notesFor(recipe,operations),inputs,outputs:results});
        for(const [i,pair]of upstream.entries())link(pair.node,pair.port,process,process.inputs[i],inputs[i].fluid?'Труба':'Лента');
      }
      if(byproducts)for(let i=1;i<results.length;i++){
        const side=add('sink',{title:'Побочный продукт',role:'side',inputs:[results[i]],notes:results[i].fluid?'Отдельный резервуар.':'Фильтр и отдельный склад.'});
        link(process,process.outputs[i],side,side.inputs[0],'Фильтр');
      }
      const surplus=round(results[0].amount-amount);
      if(surplus>1e-5){
        const extra=add('sink',{title:'Избыток партии',role:'extra',inputs:[{...results[0],amount:surplus}]});
        link(process,process.outputs[0],extra,extra.inputs[0],'Запас');
      }
      return {node:process,port:process.outputs[0]};
    };
    let {node,port}=planItem(target,amount,[]);
    const product={item:target,amount,fluid:port.fluid};
    if(transport){
      const carry=add('transport',{title:port.fluid?'Подача по трубе':'Транспортировка',inputs:[product],outputs:[product],notes:port.fluid?'Насос и трубопровод.':'Конвейер и приёмный шлюз.'});
      link(node,port,carry,carry.inputs[0],port.fluid?'Насос':'Шлюз');node=carry;port=carry.outputs[0];
    }
    const end=add('sink',{role:'target',title:port.fluid?'Резервуар':'Склад',inputs:[product]});link(node,port,end,end.inputs[0],port.fluid?'Труба':'Поставка');
    if(stochastic)warnings.add('Вероятностные выходы показаны в среднем. Фактическая партия может отличаться.');
    d.plan={target,amount,bases:[...supplied],overrides:{...overrides},ingredients:{...ingredients},depth:batch,transport,byproducts,expandAssembly};
    arrange(d);
    return {flow:d,stages,entities:[...entities.values()],sources:[...sources].map(([item,amount])=>({item,amount,...liquids.has(item)?{fluid:true}:{}})),warnings:[...warnings],stochastic};
  }
}
globalThis.StudioPlanner={ProductionPlanner,methodName,sourceChoice,processingForProfile};

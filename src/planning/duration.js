import {goalOf,operationCount,runningFlow} from './batch-data.js';
import {graph} from './recalculate.js';
import {operation,useRustPlanning,runPlanning} from './rust-planning.js';

export const defaults={rpm:32,feed:60,length:8};
const fixedTicks={smelting:200,blasting:100,smoking:100,campfire_cooking:600};
const rotorTicks={milling:250,crushing:250,cutting:50,mixing:100,pressing:20,deploying:20,
  compacting:20,mechanical_crafting:40,rolling:40,grinding:100,sequenced_assembly:60};
const stream=new Set(['splashing','haunting','bulk_melting']);
const guessedKind=n=>n.entity?'entity_drops':n.title==='Пресс и чаша'?'compacting':
  n.recipe?.split(':').at(-1).split('/')[0]||'manual';
const roundUp=n=>Math.max(1,Math.ceil(n-1e-8));
const fmt=n=>Number(n.toFixed(3)).toLocaleString('ru');
export function prettyTime(seconds){
  if(!Number.isFinite(seconds)||seconds<0)return 'нет оценки';
  if(seconds===0)return '0 с';
  if(seconds<1)return seconds<.01?'< 0,01 с':Number(seconds.toFixed(2)).toLocaleString('ru')+' с';
  const sec=Math.ceil(seconds),minutes=Math.floor(sec/60),hours=Math.floor(minutes/60),days=Math.floor(hours/24);
  if(days)return days.toLocaleString('ru')+' д '+hours%24+' ч'+(minutes%60?' '+minutes%60+' мин':'');
  if(hours)return hours+' ч '+String(minutes%60).padStart(2,'0')+' мин';
  if(minutes)return minutes+' мин '+String(sec%60).padStart(2,'0')+' с';
  return sec+' с';
}

export function stageTime(n,options={},network=null){
  const settings=n.timing||{};
  const linked=network?.blocks.get(n.blockId);
  const targetRpm=settings.rpm??(linked?Math.abs(linked.rpm):options.rpm??defaults.rpm);
  const machines=settings.machines??1,kind=n.cycle?.kind?.split(':').at(-1)??guessedKind(n);
  const units=n.outputs[0]?.amount??n.inputs[0]?.amount??1;
  let runs=operationCount(n)??roundUp(n.type==='process'?n.inputs[0]?.amount||units:units);
  const loops=n.cycle?.loops??1;
  let seconds=0,mechanical=false,detail='',type='process',interval=null;
  const ticks=n.cycle?.ticks||Number(n.notes?.match(/Время рецепта ([\d.]+) тиков/)?.[1]);
  const rpm=targetRpm||1;
  let bundle=1;
  if(n.entity){
    type='mob';seconds=15;detail='Ожидание одного моба, оценка';
  }else if(n.type==='source'){
    type='feed';
    const fluid=n.outputs[0]?.fluid;
    const rate=settings.feed??(options.feed??defaults.feed)*(fluid?1000:1);
    seconds=60/rate;
    detail=fmt(rate)+(fluid?' мБ/мин':' шт/мин')+' на одну линию';
  }else if(n.type==='transport'){
    type='travel';mechanical=true;
    const length=settings.length??options.length??defaults.length;
    seconds=length*24/rpm;
    // Travel latency and gaps are distinct: a belt does not wait for each
    // item to arrive before accepting the next one.
    interval=length?12/rpm:0;detail=length+' бл. · '+fmt(targetRpm)+' об/мин';
  }else if(n.type==='process'){
    if(stream.has(kind)){
      seconds=(ticks||150)/20;
      bundle=settings.bundle??16;
      type='stream';detail='Обдув · до '+bundle+' шт. за проход';
    }else if(Object.hasOwn(fixedTicks,kind)){
      seconds=(ticks||fixedTicks[kind])/20;
      detail=(ticks?'Рецепт':'Оценка')+' · '+fmt(seconds*20)+' тиков';
    }else if(Object.hasOwn(rotorTicks,kind)){
      mechanical=true;
      const duration=ticks||rotorTicks[kind];
      const speed=kind==='milling'?Math.max(1,Math.floor(rpm/16)):
        kind==='crushing'?Math.min(20,Math.max(.25,rpm*4/50)):Math.max(.25,rpm/32);
      seconds=Math.ceil(duration/speed)/20;
      detail=(ticks?'Рецепт':'Оценка')+' · '+fmt(duration)+' тиков · '+fmt(targetRpm)+' об/мин';
    }else{
      seconds=(ticks||20)/20;
      detail=ticks?'Рецепт · '+fmt(ticks)+' тиков':'Оценка · ручная операция';
    }
  }else{
    detail='Без задержки';type='pass';
  }
  if(settings.seconds!=null){
    seconds=settings.seconds;detail='Задано вручную';mechanical=false;
    if(type==='travel')interval=0;
  }
  const stopped=mechanical&&!targetRpm;
  seconds*=loops;
  if(loops>1)detail+=' · '+loops+' циклов';
  const rounds=roundUp(runs/bundle/machines);
  const span=seconds+(rounds-1)*(interval??seconds);
  return {id:n.id,title:n.title,seconds,rounds,machines,runs,bundle,loops,span,type,mechanical,rpm:targetRpm,stopped,
    detail,linked:!!linked&&settings.rpm==null};
}

function scheduleRust(chain,parents,goal,batch,network){
  if(!useRustPlanning(operation.schedule,chain.length))return null;
  const stages=[],indices=new Map(),values=[chain.length];
  for(const n of chain){
    const stage=stageTime(n,batch,network);
    const {seconds,span,rounds,bundle,runs,type}=stage;
    if(![seconds,span,rounds,bundle,runs].every(Number.isFinite)||runs<=0)return null;
    const links=[];
    for(const p of n===goal.node?[goal.port]:n.inputs){
      const suppliers=parents.get(p);
      if(!suppliers?.length)throw Error('Для «'+n.title+'» не указан источник материала.');
      for(const row of suppliers)links.push(indices.get(row.from.id),Number(!!p.tool));
    }
    values.push(seconds,span,rounds,bundle,runs,Number(type==='pass'&&!seconds),links.length/2);
    for(const value of links)values.push(value);
    indices.set(n.id,stages.length);
    stages.push(stage);
  }
  const result=runPlanning(operation.schedule,values);
  if(!result)return null;
  for(const [index,stage] of stages.entries()){
    const offset=1+3*index;
    stage.start=result[offset];
    stage.first=result[offset+1];
    stage.end=result[offset+2];
  }
  return stages;
}

// A streaming estimate, in seconds. Stages run concurrently. Each consumer
// waits for all its inputs, starts when its first run is supplied, and cannot
// finish before its own final cycle after the last input. A pair of independent
// feeders is bounded by the slower feeder, not the sum of both feed times.
export function estimate(d,network=null){
  d=runningFlow(d);
  const goal=goalOf(d);
  if(!goal)return null;
  try{
    const {order,parents}=graph(d),chain=order(goal.node,goal.port),rows=new Map();
    let bottleneck=null,stopped=null;
    const accelerated=scheduleRust(chain,parents,goal,d.batch,network);
    if(accelerated){
      for(const stage of accelerated){
        if(stage.stopped&&!stopped)stopped=stage;
        if(stage.span>(bottleneck?.span||0))bottleneck=stage;
        rows.set(stage.id,stage);
      }
    }else for(const n of chain){
      const stage=stageTime(n,d.batch,network);
      if(stage.stopped&&!stopped)stopped=stage;
      let firstInput=0,lastInput=0;
      for(const p of n===goal.node?[goal.port]:n.inputs){
        const links=parents.get(p);
        if(!links?.length)throw Error('Для «'+n.title+'» не указан источник материала.');
        for(const link of links){
          const prev=rows.get(link.from.id);
          // Interpolate the arrival of the first bundle between the first
          // and last waves of the supplier. A tool must be present at start.
          const fraction=p.tool?1:Math.min(1,stage.bundle/stage.runs);
          const wave=Math.max(0,Math.ceil(fraction*prev.rounds-1e-8)-1);
          const ready=prev.first+(prev.end-prev.first)*wave/Math.max(1,prev.rounds-1);
          firstInput=Math.max(firstInput,ready);
          lastInput=Math.max(lastInput,prev.end);
        }
      }
      stage.start=firstInput;
      stage.first=firstInput+stage.seconds;
      stage.end=Math.max(firstInput+stage.span,lastInput+stage.seconds);
      if(stage.type==='pass'&&!stage.seconds){
        stage.first=firstInput;
        stage.end=lastInput;
      }
      if(stage.span>(bottleneck?.span||0))bottleneck=stage;
      rows.set(n.id,stage);
    }
    const last=rows.get(goal.node.id);
    const total=stopped?null:last.end;
    return {total,rows:[...rows.values()],bottleneck,stopped,perMinute:total>0?60*goal.port.amount/total:null,
      uncertain:chain.some(n=>n.outputs.some(p=>p.expected||p.chance<1))};
  }catch(e){return {total:null,rows:[],error:e.message};}
}

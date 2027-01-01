import {batchOptions,goalOf,demandRows,roleOf,timingOptions,standby,isJoin,runningFlow} from '../planning/batch-data.js';
import {recalculate,editChance} from '../planning/recalculate.js';
import {defaults,estimate,prettyTime,stageTime} from '../planning/duration.js';
import {achievable,searchRecipes} from '../planning/optimizer.js';
import {quantity,readFlows} from '../planning/flows.js';

const el=(tag,cls,label)=>{
  const e=document.createElement(tag);if(cls)e.className=cls;
  if(label!=null)e.textContent=label;
  return e;
};
const btn=(text,action,cls='text-button')=>{
  const e=el('button',cls,text);e.type='button';e.onclick=action;return e;
};
const fmt=v=>v.toLocaleString('ru',{maximumFractionDigits:4});
const name=id=>globalThis.StudioRecipeUI.names(id);
const readNetwork=()=>globalThis.StudioFlowUI?.network();
const get=id=>document.getElementById(id);
const help=label=>el('p','flow-help',label);
const timeText=time=>time?.stopped?'Нет вращения':time?.total!=null?'≈ '+prettyTime(time.total):'Нет оценки';
const rateText=(time,goal)=>time?.perMinute==null?'—':(time.perMinute<.001?'< 0,001':fmt(time.perMinute))+(goal.port.fluid?' мБ/мин':' шт/мин');
const tile=id=>{
  const box=el('span','recipe-icon');
  if(id?.includes(':')&&!id.startsWith('#'))globalThis.StudioItems.icon(box,id);
  else box.textContent='◇';
  return box;
};
function numberBox(title,value,min,max,step='any',placeholder=''){
  const wrap=el('label','batch-number'),input=el('input');input.type='number';input.min=min;input.max=max;
  input.step=step;input.value=value??'';input.placeholder=placeholder;input.setAttribute('aria-label',title);
  wrap.append(el('span','',title),input);
  return {wrap,input};
}
function activeTarget(d,n,p,side){
  const goal=goalOf(d);
  if(!goal||p.item!==goal.port.item||!!p.fluid!==!!goal.port.fluid)return false;
  if(n===goal.node)return p===goal.port;
  // A delivery line has the same requested count at either end. Do not
  // confuse a by-product or an earlier ingredient with the goal.
  let target=goal.node,port=goal.port;
  const seen=new Set();
  while(!seen.has(target.id)){
    seen.add(target.id);
    const incoming=d.edges.filter(e=>e.to===target.id&&e.input===port.id);
    if(incoming.length!==1)return false;
    const link=incoming[0],source=d.nodes.find(node=>node.id===link.from);
    if(!source)return false;
    if(n===source&&side==='outputs'&&p.id===link.out)return true;
    if(!['transport','storage'].includes(source.type)||source.inputs.length!==1||source.outputs.length!==1||source.inputs[0].item!==p.item)return false;
    if(source===n&&side==='inputs'&&source.inputs[0]===p)return true;
    target=source;port=source.inputs[0];
  }
  return false;
}
function editAmount(d,n,p,side,value){
  if(!d.kinetic&&d.batch?.auto!==false){
    if(activeTarget(d,n,p,side))return recalculate(d,value);
    if(isJoin(n)&&side==='inputs'){
      const total=goalOf(d)?.port.amount;
      if(!Number.isSafeInteger(total)||total<2)throw Error('Для двух линий задай на складе хотя бы 2 изделия.');
      if(!Number.isInteger(value)||value<1||value>=total)throw Error('На каждую линию нужно хотя бы одно изделие. Укажи от 1 до '+(total-1)+'.');
      const draft=structuredClone(d);
      draft.nodes.find(v=>v.id===n.id).mix=n.inputs[0]===p?[value,total-value]:[total-value,value];
      return recalculate(draft,total);
    }
    if(side==='inputs'&&!['extra','side'].includes(roleOf(n))&&d.edges.some(e=>e.to===n.id&&e.input===p.id))
      return recalculate(d,value,{nodeId:n.id,portId:p.id});
  }
  p.amount=value;
  const goal=goalOf(d);
  if(d.plan&&goal?.port===p){
    if(!Number.isInteger(value)||value<1||value>100000)throw Error('Размер партии — от 1 до 100 000.');
    d.plan.amount=value;
  }
  return d;
}
function facts(d){
  const goal=goalOf(d);
  if(!goal)return null;
  const pause=standby(d),join=d.nodes.find(isJoin);
  const rows=demandRows(d),missing=rows.filter(r=>r.missing>0);
  const split=join?join.inputs.map(p=>pause.ports.has(p)?0:p.amount):null;
  return {goal,rows,missing,pause,split,short:new Set(missing.flatMap(r=>r.ids)),time:estimate(d,readNetwork())};
}
function inspector(ctx,host){
  const d=ctx.current(),data=facts(d);
  if(!data)return;
  host.classList.add('batch-panel');
  const {goal}=data;
  const head=el('div','batch-goal');
  head.append(tile(goal.port.item),el('b','',name(goal.port.item)));
  host.append(head);
  const {wrap,input}=numberBox('Нужно на выходе',goal.port.amount,1,100000,1);
  input.id='batch-amount';input.required=true;
  const controls=el('div','batch-stepper'),line=el('div','batch-meta');
  const adjust=(amount)=>{
    const value=Math.max(1,Math.min(100000,(Number(input.value)||goal.port.amount)+amount));
    input.value=value;apply();
  };
  const less=btn('−',()=>adjust(-1),'step-amount'),more=btn('+',()=>adjust(1),'step-amount');
  less.setAttribute('aria-label','Уменьшить партию');more.setAttribute('aria-label','Увеличить партию');
  controls.append(less,input,more);
  if(d.batch?.auto===false)input.disabled=less.disabled=more.disabled=true;
  wrap.querySelector('span').id='batch-amount-label';
  const title=wrap.querySelector('span');
  const field=el('div','batch-number');field.append(title,controls);host.append(field);
  const warning=el('p','batch-error');warning.hidden=true;
  const check=el('input');check.type='checkbox';check.checked=d.batch?.auto!==false;
  const auto=el('label','batch-auto');auto.append(check,' Связанный пересчёт');
  check.onchange=()=>ctx.change(doc=>{
    doc.batch=batchOptions({...doc.batch,auto:check.checked});
    if(check.checked)Object.assign(doc,recalculate(doc,goalOf(doc).port.amount));
  });
  auto.title='Изменение количества на складе или на конечном выходе пересчитает все связанные входы.';
  host.append(warning,auto);
  if(!check.checked)host.append(help('Ручной режим. Меняй количества на отдельных карточках или включи пересчёт всей цепочки.'));
  host.append(line);
  function details(result){
    const {rows,missing,time}=result;
    line.replaceChildren();
    const clock=btn('',()=>openDialog(ctx,'time'),'batch-clock');
    const duration=el('div','');
    duration.append(el('small','','Время партии'),el('strong','',timeText(time)));
    clock.append(duration,el('span','','›'));line.append(clock);
    if(time?.error)line.append(help(time.error));
    else if(time?.stopped)line.append(btn('Остановлен · '+time.stopped.title,()=>ctx.focus(time.stopped.id),'issue-row'));
    else if(time?.bottleneck){
      const slow=btn('Узкое место · '+time.bottleneck.title,()=>ctx.focus(time.bottleneck.id),'batch-limiting');
      line.append(slow,help(rateText(time,result.goal)+' · '+(d.batch?.rpm??defaults.rpm)+' RPM'));
    }
    if(result.split){
      const join=ctx.current().nodes.find(isJoin);
      line.append(btn('Распределение · '+result.split.map(fmt).join(' + ')+' ↗',()=>ctx.focus(join.id),'batch-limiting'));
      if(!result.split[1])line.append(help('Вторая линия в резерве. Для одной единицы работает первая.'));
    }
    const label=el('div','batch-sub','Сырьё');line.append(label);
    for(const row of rows.slice(0,6)){
      const material=btn('',()=>ctx.focus(row.ids[0]),'batch-raw'+(row.missing?' short':''));
      material.append(el('span','',row.entity||name(row.item)),el('b','',quantity(row)));
      material.title='Перейти к источнику · '+row.item;line.append(material);
    }
    if(rows.length>6)line.append(help('Ещё позиций · '+(rows.length-6)));
    if(missing.length){
      const lack=missing[0];
      line.append(btn('Не хватает · '+(lack.entity||name(lack.item))+' × '+quantity({...lack,amount:lack.missing}),()=>openDialog(ctx,'stock'),'issue-row'));
    }
    line.append(btn('Запасы и время',()=>openDialog(ctx,'stock'),'secondary-button'),
      btn('Оптимизировать',()=>openDialog(ctx,'optimize'),'primary-button'));
    if(time?.uncertain)line.append(help('≈ — среднее значение. Выход случайной партии может отличаться.'));
  }
  let token=null;
  function apply(){
    if(!input.checkValidity()||!Number.isSafeInteger(input.valueAsNumber)){
      warning.textContent='От 1 до 100 000 целых единиц.';warning.hidden=false;return;
    }
    if(input.valueAsNumber===goalOf(ctx.current()).port.amount){warning.hidden=true;return;}
    try{
      const next=recalculate(ctx.current(),input.valueAsNumber);
      ctx.replace(next,false,token);
      warning.hidden=true;details(facts(ctx.current()));
    }catch(error){warning.textContent=error.message;warning.hidden=false;}
  }
  input.onfocus=()=>{token={};};
  input.oninput=apply;
  input.onkeydown=e=>{
    if(e.key==='Escape'){input.value=goalOf(ctx.current()).port.amount;warning.hidden=true;input.blur();}
    if(e.key==='Enter'){apply();input.blur();}
  };
  input.onblur=()=>{token=null;if(!warning.hidden)input.value=goalOf(ctx.current()).port.amount;};
  details(data);
  if(d.plan)host.append(btn('Другой рецепт на новом листе',()=>globalThis.StudioRecipeUI.plan(d.plan)));
}
function warehouse(transport){
  const result={};
  // Each underlying inventory is included once, even inside a vault or a
  // paired chest. Stock on a moving belt or inside a saw is not on hand.
  for(const [id,inventory]of transport.inventories){
    const b=transport.blocks.get(id),item=b&&(transport.definitions[b.key]?.id||b.key);
    if(!item||!/(?:^|:)(?:chest|trapped_chest|barrel|item_vault|(?:[a-z_]+_)?shulker_box)$/.test(item))continue;
    for(const [key,count]of inventory)result[key]=(result[key]||0)+count;
  }
  return result;
}

function openDialog(ctx,tab='stock',nodeId=null){
  const original=ctx.current();
  if(!original||!goalOf(original))return;
  const draft=structuredClone(original);
  draft.batch=batchOptions(draft.batch);draft.batch.stock??={};
  const prefs=draft.batch,goal=goalOf(draft);
  const known=new Map(demandRows(draft).map(r=>[r.item,r]));
  const extras=new Set(Object.keys(prefs.stock).filter(id=>!known.has(id)));
  ctx.show('Расчёт партии',
    '<div class="batch-dashboard"><div id="batch-summary"></div><div class="batch-tabs" id="batch-tabs"></div>'+
    '<div id="batch-content"></div></div><div class="modal-actions"><span id="batch-info" role="status"></span>'+
    '<button class="secondary-button" id="batch-close">Отмена</button><button class="primary-button" id="batch-save">Сохранить параметры</button></div>',
    'ПРОИЗВОДСТВО · '+name(goal.port.item).toLocaleUpperCase('ru')+' × '+fmt(goal.port.amount));
  const dialog=get('modal'),host=get('batch-content'),tabs=get('batch-tabs'),save=get('batch-save'),info=get('batch-info');
  dialog.classList.add('batch-dialog');
  let ticket=0,searching=false;
  get('batch-close').onclick=ctx.close;
  save.onclick=()=>{
    if(!valid())return;
    if(tab==='optimize'&&searching)return;
    try{
      const data=readFlows([draft])[0];ctx.close();ctx.replace(data);
    }catch(error){info.textContent=error.message;}
  };
  function valid(){
    const bad=host.querySelector('input:invalid');
    if(!bad)return true;
    bad.reportValidity();return false;
  }
  function summary(){
    const {missing,time}=facts(draft),target=get('batch-summary');
    target.replaceChildren();
    function metric(label,value,cls=''){
      const box=el('div','batch-metric '+cls);
      const note=el('strong','',value);note.title=value;box.append(el('small','',label),note);target.append(box);
    }
    metric('Оценка времени',timeText(time),'gold');
    metric('Средний выпуск',rateText(time,goal));
    metric('Узкое место',time?.stopped?.title||time?.bottleneck?.title||'—');
    metric('По запасам',missing.length?'Дефицит · '+missing.length:prefs.strict||Object.keys(prefs.stock).length?'Хватает':'Без лимитов',missing.length?'short':'ok');
    return time;
  }
  function display(next){
    if(!valid())return;
    tab=next;ticket++;searching=false;save.disabled=false;
    for(const key of tabs.children)key.classList.toggle('chosen',key.dataset.tab===next);
    host.replaceChildren();host.scrollTop=0;info.textContent='';
    if(tab==='stock')stockPanel();
    if(tab==='time')timePanel();
    if(tab==='optimize')optimizePanel();
    summary();
  }
  for(const [key,label]of [['stock','Запасы'],['time','Время и машины'],['optimize','Оптимизировать']]){
    const b=btn(label,()=>display(key),'batch-tab');b.dataset.tab=key;tabs.append(b);
  }
  function stockPanel(){
    const top=el('div','stock-heading'),strict=el('label','batch-auto'),toggle=el('input');
    toggle.type='checkbox';toggle.checked=!!prefs.strict;
    toggle.onchange=()=>{prefs.strict=toggle.checked;display('stock');};
    strict.append(toggle,' Только указанные запасы');
    const sync=btn('Взять из 3D',()=>{
      const values=warehouse(ctx.transport());
      if(!Object.keys(values).length){info.textContent='В сундуках и хранилищах 3D-модели пусто.';return;}
      if(Object.keys(values).length>4096){info.textContent='В 3D больше 4 096 разных предметов.';return;}
      prefs.stock=values;extras.clear();prefs.strict=true;
      for(const id of Object.keys(values))if(!known.has(id))extras.add(id);
      display('stock');info.textContent='Снимок складов загружен. Сами предметы остались в 3D.';
    },'secondary-button');
    sync.title='Заменить значения в этом окне снимком сундуков, бочек, шалкеров и хранилищ';
    const clear=btn('Сбросить',()=>{prefs.stock={};extras.clear();prefs.strict=false;display('stock');});
    top.append(strict,sync,clear);
    host.append(top,help(prefs.strict?'Пустое поле означает ноль. Сначала будут учтены запасы всех источников на листе.':
      'Пустое поле не ограничивает текущую поставку. Введи 0, если материала нет. Для замены добавь доступное сырьё ниже.'));
    const table=el('div','stock-table');
    const names=el('div','stock-line stock-caption');
    for(const title of ['Материал','На партию','В наличии','Остаток',''])names.append(el('span','',title));
    table.append(names);host.append(table);
    const results=new Map();
    function drawResults(){
      const rows=new Map(demandRows(draft).map(r=>[r.item,r]));
      for(const [id,t]of results){
        const row=rows.get(id),amount=row?.amount||0,stock=prefs.stock[id]??(prefs.strict?0:null);
        const difference=stock==null?null:stock-amount;
        t.textContent=difference==null?'—':(difference>0?'+':'')+fmt(difference);
        t.classList.toggle('short',difference<0);t.classList.toggle('ok',difference!=null&&difference>=0);
      }
      summary();
      const available=achievable(draft);
      info.textContent=available==null?'':available<goal.port.amount?'Доступно по расчёту · '+fmt(available)+' из '+fmt(goal.port.amount):'Запасов на партию достаточно при указанных условиях.';
    }
    function add(id){
      const row=known.get(id),label=row?.entity||name(id);
      const line=el('div','stock-line'),title=el('div','stock-title');
      title.append(tile(id),el('b','',label));title.title=id;
      const {input}=numberBox('В наличии · '+label,prefs.stock[id],0,1e12,'any',prefs.strict?'0':'∞');
      const balance=el('b','');results.set(id,balance);
      input.oninput=()=>{
        if(!input.checkValidity())return;
        if(!input.value)delete prefs.stock[id];else prefs.stock[id]=input.valueAsNumber;
        drawResults();
      };
      const reset=btn('×',()=>{
        delete prefs.stock[id];
        if(row){input.value='';drawResults();}
        else{extras.delete(id);results.delete(id);line.remove();drawResults();}
      },'port-remove');
      reset.title=row?'Очистить лимит':'Убрать дополнительный материал';
      line.append(title,el('span','',row?quantity(row):'—'),input,balance,reset);table.append(line);
      return input;
    }
    for(const id of [...known.keys(),...extras])add(id);
    const extra=el('div','stock-extra'),find=el('input'),hits=el('div','stock-hits');
    find.type='search';find.placeholder='Например, рудное золото';find.setAttribute('aria-label','Найти дополнительное сырьё');
    const choices=globalThis.StudioItems.items();
    const norm=s=>s.toLocaleLowerCase('ru').replaceAll('ё','е').replace(/[_-]/g,' ');
    const choose=id=>{
      if(!known.has(id)&&!extras.has(id)){
        if(extras.size+known.size>=4096){info.textContent='Не больше 4 096 видов сырья.';return;}
        extras.add(id);prefs.stock[id]=0;
        const input=add(id);input.select();
      }else{
        const input=results.get(id)?.previousElementSibling;input?.select();
      }
      hits.replaceChildren();find.value='';drawResults();
    };
    find.oninput=()=>{
      const words=norm(find.value.trim()).split(/\s+/);hits.replaceChildren();
      if(!words[0])return;
      for(const v of choices){
        if(!words.every(w=>v.query.includes(w)))continue;
        const b=btn('',()=>choose(v.id),'stock-option');
        b.append(tile(v.id),el('b','',v.name),el('small','',v.id));hits.append(b);
        if(hits.children.length>=6)break;
      }
      if(!hits.children.length&&/^#?[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(find.value.trim())&&find.value.length<201){
        const id=find.value.trim();hits.append(btn('Добавить '+id,()=>choose(id),'stock-option'));
      }
      if(!hits.children.length)hits.append(help('Введи полный ID или другое название.'));
    };
    find.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();hits.querySelector('button')?.click();}};
    extra.append(el('b','batch-sub','Добавить сырьё для другого рецепта'),find,hits);host.append(extra);
    const tools=el('div','stock-foot');
    tools.append(help('Оптимизатор учитывает исходное сырьё и добавленные позиции. Запасы не расходуются автоматически.'),
      btn('Оптимизировать →',()=>display('optimize'),'secondary-button'));host.append(tools);
    drawResults();
  }
  function timePanel(){
    const config=el('div','clock-config');
    const chart=el('div','duration-chart'),detail=el('div','duration-detail');
    let active=nodeId;
    function control(target,key,label,lo,hi,step,placeholder,extra=''){
      const {wrap,input}=numberBox(label,target[key],lo,hi,step,String(placeholder));
      if(extra)input.title=extra;
      input.oninput=()=>{
        if(!input.checkValidity())return;
        if(!input.value)delete target[key];else target[key]=input.valueAsNumber;
        bars();
      };
      return wrap;
    }
    config.append(control(prefs,'rpm','Общие RPM',1,256,1,defaults.rpm,'Применяется к механизмам без своей скорости'),
      control(prefs,'feed','Подача, шт/мин',.001,1e9,'any',defaults.feed,'На один источник. Для жидкости указано в вёдрах в минуту.'),
      control(prefs,'length','Длина ленты, бл.',0,4096,1,defaults.length),
      btn('По умолчанию',()=>{
        for(const n of draft.nodes)delete n.timing;
        for(const key of ['rpm','length','feed'])delete prefs[key];display('time');
      }));
    const layout=el('div','clock-layout');
    layout.append(chart,detail);host.append(config,layout);
    function editStage(){
      const node=draft.nodes.find(v=>v.id===active);if(!node)return;
      const state=stageTime(node,prefs,readNetwork());
      const timing=node.timing??={};
      detail.replaceChildren();
      detail.append(el('div','batch-sub','Параметры этапа'),el('b','',node.title));
      const note=help('');note.className+=' stage-detail-note';detail.append(note);
      if(state.type==='feed'){
        const units=node.outputs[0]?.fluid?'мБ/мин':'шт/мин';
        detail.append(control(timing,'feed','Подача, '+units,.001,1e9,'any',
          (prefs.feed??defaults.feed)*(node.outputs[0]?.fluid?1000:1)));
      }else if(state.type==='travel'){
        detail.append(control(timing,'length','Расстояние, бл.',0,4096,1,prefs.length??defaults.length));
      }
      const raw=stageTime({...node,timing:{}},prefs,readNetwork());
      if(raw.mechanical)detail.append(control(timing,'rpm','Скорость, RPM',1,256,1,raw.rpm,'Пустое поле берёт обороты из 3D или общих параметров'));
      if(state.type!=='pass')detail.append(control(timing,'machines',state.type==='feed'?'Источников':'Параллельных линий',1,10000,1,1));
      if(state.type==='stream')detail.append(control(timing,'bundle','За один обдув, шт.',1,10000,1,16));
      detail.append(control(timing,'seconds',state.type==='mob'?'Один моб, с':state.type==='travel'?'Доставка, с':'Время операции, с',0,86400,'any','Авто',
        'Явное время имеет приоритет над автоматической оценкой этапа'));
      detail.append(btn('Сбросить этап',()=>{delete node.timing;editStage();bars();}));
    }
    function bars(){
      const time=summary();chart.replaceChildren();
      if(time?.error){chart.append(help(time.error));return;}
      if(!time?.rows?.length)return;
      const scale=Math.max(...time.rows.map(r=>r.end),.01);
      const selected=time.rows.find(r=>r.id===active);
      const note=detail.querySelector('.stage-detail-note');
      if(selected&&note)note.textContent=selected.detail+' · '+fmt(selected.rounds)+' '+(selected.rounds===1?'проход':'прох.')+' × '+fmt(selected.seconds)+' с';
      for(const row of time.rows){
        if(row.type==='pass'&&!row.span&&row.id!==active)continue;
        const slow=row.id===time.bottleneck?.id;
        const b=btn('',()=>{active=row.id;editStage();bars();},'time-stage'+(active===row.id?' chosen':'')+(slow?' slow':''));
        b.title=row.detail+' · с '+prettyTime(row.start)+' до '+prettyTime(row.end);
        const title=el('span','stage-time-name',row.title);
        const track=el('span','time-track'),bar=el('i');
        bar.style.left=(row.start/scale*100)+'%';bar.style.width=(Math.max(.006,(row.end-row.start)/scale)*100)+'%';
        track.append(bar);
        b.append(title,track,el('b','',row.stopped?'Стоп':prettyTime(row.span)));
        chart.append(b);
      }
    }
    const first=estimate(draft,readNetwork());
    if(!first?.rows.some(row=>row.id===active))active=first?.bottleneck?.id;
    editStage();bars();
    host.append(help('Длина полосы показывает интервал работы с ожиданием подачи. Справа указано время обработки без ожидания. Золотом отмечено узкое место. Нажми этап, чтобы настроить его.'));
    const note=el('details','clock-rules');
    note.append(el('summary','','Как рассчитано время'),help('Приближённый поток при 20 тиках/с. Независимые ветки работают одновременно. Учитываются задержка первого выпуска, поступление последней партии и занятость оборудования. Длительности берутся из рецептов или модели механизма. Время в секундах заменяет расчёт для выбранного этапа.'),
      help('Скорость связанного блока берётся из 3D, пока не задана вручную. Пустое поле означает автоматическую оценку. Для уже готового сырья поставь время операции 0. Запас — лимит доступности, подача — скорость поступления.'),
      help('Для рецептов с шансом показан средний расход. Фактическое ожидание зависит от размера пачек, работы сервера и выгрузки чанков. Простой из-за нехватки сырья или топлива в оценку не входит.'));
    host.append(note);
  }
  async function optimizePanel(){
    const seq=++ticket;
    const active=()=>ticket===seq&&dialog.open&&get('batch-content')===host;
    const rules=el('div','stock-heading'),priority=el('select');
    priority.setAttribute('aria-label','Цель оптимизации');
    priority.add(new Option('Быстрее завершить партию','time'));
    priority.add(new Option('Меньше сырья','material'));
    priority.value=prefs.priority||'time';
    priority.onchange=()=>{prefs.priority=priority.value;display('optimize');};
    rules.append(priority,btn('Настроить запасы',()=>display('stock'),'secondary-button'));
    const output=el('div','optim-result');host.append(rules,output);
    output.append(help('Сравниваем доступные рецепты и варианты ингредиентов…'));
    save.disabled=true;searching=true;
    try{
      await new Promise(resolve=>requestAnimationFrame(resolve));if(!active())return;
      const job=searchRecipes(draft,globalThis.StudioRecipeUI.planner(),{name,network:readNetwork()});
      let action,start=performance.now();
      do{
        action=job.next();
        if(!action.done&&performance.now()-start>14){
          info.textContent='Проверено вариантов · '+action.value.attempts;
          await new Promise(resolve=>requestAnimationFrame(resolve));if(!active())return;
          start=performance.now();
        }
      }while(!action.done);
      const {original:base,best,checked,combinations,suggestions,truncated}=action.value;
      output.replaceChildren();
      info.textContent='Сравнено маршрутов · '+checked+(combinations?' · пар линий '+combinations:'')+(truncated?' · поиск ограничен':'');
      if(best){
        const cards=el('div','route-comparison');
        for(const [caption,entry,doc]of [['Сейчас',base,draft],['Предложение',best,best.flow]]){
          const card=el('section','route-choice');
          const steps=doc.nodes.filter(n=>n.recipe);
          card.append(el('b','batch-sub',caption),el('strong','',timeText(entry.time)));
          if(entry.lines){
            for(const [i,l] of entry.lines.entries()){
              card.append(el('b','mix-line','Линия '+(i+1)+' · '+fmt(l.amount)+' шт.'),help(l.steps.join(' → ')));
            }
          }else card.append(help(steps.map(n=>n.title).join(' → ')||'Прямая поставка'));
          for(const row of entry.rows){
            const r=el('div','batch-raw'+(row.missing?' short':''));
            r.append(el('span','',row.entity||name(row.item)),el('b','',quantity(row)));card.append(r);
            if(row.missing)card.append(el('small','short','Не хватает · '+fmt(row.missing)));
          }
          cards.append(card);
        }
        output.append(cards);
        const reasons=[];
        if(base.missing.length)reasons.push('Дефицит устранён');
        if(best.lines)reasons.push('Параллельный выпуск '+best.lines.map(l=>fmt(l.amount)).join(' + '));
        const diff=base.time?.total!=null?base.time.total-best.time.total:null;
        if(diff==null&&!base.missing.length)reasons.push('Рассчитано время нового маршрута');
        if(diff>0)reasons.push('Экономия времени ≈ '+prettyTime(diff));
        if(diff<0)reasons.push('Дополнительное время ≈ '+prettyTime(-diff));
        if(base.material>best.material)reasons.push('Меньше сырья на '+fmt(base.material-best.material));
        output.append(el('b','optim-benefit',reasons.join(' · ')));
        if(best.lines)output.append(help('Две линии работают параллельно и используют общий запас. При изменении цели выпуск распределится в этой же пропорции с округлением до целых изделий.'));
        const actions=el('div','optim-actions');
        const reset=btn('Применить к листу',()=>{
          const next=readFlows([best.flow])[0];ctx.close();ctx.applyRoute(next);
        },'primary-button');
        const copy=btn('На новый лист',()=>{
          try{
            const next=readFlows([best.flow])[0];next.name=next.name.slice(0,81)+' · Оптимизация';
            ctx.append(next);
          }catch(error){info.textContent=error.message;}
        },'secondary-button');
        actions.append(copy,reset);
        output.append(help('Применение заменит маршрут по рецептам. Ручные ветки могут исчезнуть. Ctrl+Z вернёт исходный лист. Для сравнения сохрани вариант отдельно.'),actions);
      }else{
        output.append(el('strong','',base.missing.length?'Полной замены из этих запасов не найдено':'Среди проверенных вариантов улучшений нет'));
        if(base.missing.length){
          const maximum=achievable(draft);
          for(const r of base.missing)output.append(help('Не хватает · '+(r.entity||name(r.item))+' × '+quantity({...r,amount:r.missing})));
          if(maximum!=null){
            output.append(help('Текущий маршрут позволит получить около '+fmt(maximum)+' из '+fmt(goal.port.amount)+'.'));
            if(maximum>0)output.append(btn('Уменьшить партию до '+fmt(maximum),()=>{
              const next=recalculate(draft,maximum);ctx.close();ctx.replace(next);
            },'secondary-button'));
          }
        }
        if(suggestions.length){
          output.append(help('Если на складе есть другое сырьё, укажи количество. Можно проверить такие материалы.'));
          const variants=el('div','stock-alternatives');
          for(const id of suggestions){
            const b=btn(name(id),()=>{prefs.stock[id]=0;extras.add(id);display('stock');
              const input=[...host.querySelectorAll('.stock-line input')].at(-1);input?.focus();input?.select();},'secondary-button');
            b.title=id;variants.append(b);
          }
          output.append(variants);
        }
      }
      output.append(help('Сравнение учитывает доступность входов. Новый вид сырья должен быть указан в запасах. Без явного лимита текущие входы считаются доступными. В приоритете сырья 1 000 мБ приравниваются к ведру. Поиск ограничен и не гарантирует идеальный маршрут.'));
    }catch(error){if(active())output.replaceChildren(help(error.message));}
    finally{if(active()){searching=false;save.disabled=false;}}
  }
  display(tab);
}
globalThis.StudioBatch={isJoin,runningFlow,facts,inspector,openDialog,editAmount,editChance,activeTarget,goalOf,prettyTime,timeText,warehouse};

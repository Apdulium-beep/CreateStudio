// Kinetic inspector and export preflight. Values are always read from the
// solved model. The report never edits the structure or probe inventories.
(()=>{
  const {formatSU:su,parseStressConfig,reviewModel}=window.StudioStress;
  const control=$('#generator-direction'),sails=$('#generator-sails'),button=$('#review-open');
  const label={conflict:'Конфликт',overspeed:'Превышение RPM',overloaded:'Перегрузка',idle:'Без вращения',powered:'В работе'};
  const mode={wheel:'Поток воды',largeWheel:'Поток воды',crank:'Вращение',windmill:'Ветряк'};
  const note={
    wheel:'Пробный поток даёт 8 RPM. В мире вода должна вращать колесо.',
    largeWheel:'Пробный поток даёт 4 RPM. В мире вода должна вращать колесо.',
    crank:'Пробное вращение даёт 32 RPM. В игре рукоятку нужно вращать вручную.',
    windmill:'В расчёте каждые 8 парусов дают 1 RPM, максимум 16. Собери паруса в игре.'
  };
  const nfmt=value=>value.toLocaleString('ru',{maximumFractionDigits:2});
  const el=(tag,cls='',text='')=>{
    const v=document.createElement(tag);if(cls)v.className=cls;v.textContent=text;return v;
  };
  const action=(title,fn,cls='secondary-button')=>{
    const b=el('button',cls,title);b.type='button';b.onclick=fn;return b;
  };
  const blockName=b=>byKey[b.key]?.name||b.key;
  const pos=b=>[b.x,b.y,b.z].join(' · ');
  function ruleStatus(){
    return profile.stress?.disabled?'Лимит SU отключён':profile.stress?'Параметры из TOML':'Базовые параметры Create';
  }
  function report(){return reviewModel(blocks,byKey,profile,kineticNetwork);}
  function update(){
    const badge=$('#review-badge'),r=report();
    const count=r.problems.length+r.missing.length+r.disabled.length;
    badge.textContent=String(count);badge.hidden=!count;
    button.classList.toggle('has-alert',count>0);
  }
  function jump(id){
    const block=transportPreview.blocks.get(id);
    if(!block)return;
    closeModal();window.StudioFlowUI?.model();focusBlock(block);
    $('#scene').focus({preventScroll:true});
    if(kineticNetwork.blocks.has(id))$('#kinetic-section').scrollIntoView({block:'nearest'});
  }
  function generatorChange(key,value){
    const info=kineticNetwork.blocks.get(selectedId);
    if(!info?.generator)return;
    const block=info.block;
    if((block.kinetics?.[key]??(key==='sails'?8:0))===value)return;
    snapshot();block.kinetics={...block.kinetics,[key]:value};refresh();
  }
  control.onchange=()=>generatorChange('direction',Number(control.value));
  sails.onchange=()=>{
    if(sails.value===''||!sails.validity.valid){
      sails.value=kineticNetwork.blocks.get(selectedId)?.block.kinetics?.sails??8;
      return toast('Введи целое число парусов от 0 до 128');
    }
    generatorChange('sails',Number(sails.value));
  };
  function meter(net){
    const group=el('div','load-meter'),track=el('div','load-track'),fill=el('i'),caption=el('div','load-caption');
    const danger=net.status==='overloaded';
    const pct=net.capacity?net.impact/net.capacity*100:net.impact?Infinity:0;
    track.classList.toggle('danger',danger);fill.style.width=Math.min(100,pct)+'%';
    if(pct>0)fill.style.minWidth='3px';
    const title=net.stressDisabled?'Без лимита':net.capacity?nfmt(pct)+'%':'Нет мощности';
    caption.append(el('span','',su(net.impact)+' / '+su(net.capacity)),el('strong','',title));
    track.append(fill);group.append(caption,track);
    if(net.stressDisabled||net.status==='conflict')return group;
    if(!net.capacity&&!net.impact)return group;
    group.append(el('small',danger?'is-bad':'',danger?'Не хватает '+su(-net.reserve):'Резерв '+su(Math.max(0,net.reserve))));
    return group;
  }
  function inspect(block,info){
    const host=$('#network-detail'),hint=$('#kinetic-drive-hint');
    const net=info&&kineticNetwork.networks[info.network-1];
    $('#generator-controls').hidden=!block||!info?.generator;
    host.replaceChildren();host.hidden=!block||!net;
    if(host.hidden)return;
    if(info.generator){
      $('#generator-label').textContent=mode[info.generator];
      control.value=String(block.kinetics?.direction??0);
      $('#sail-row').hidden=info.generator!=='windmill';
      sails.value=block.kinetics?.sails??8;
      hint.textContent=note[info.generator]+' Условие сохраняется только в проекте.';
    }else if(info.resource==='create:creative_motor'){
      const value=window.StudioBlockControls.motorRpm(info.driveRpm,window.StudioBehavior.blockState(block,byKey[block.key]).facing);
      hint.textContent='Знак в редакторе задаёт вращение относительно мировой оси. На шкале Create при таком направлении будет '+value+' RPM.';
    }
    const card=action('',()=>open(net.id),'load-card');
    card.append(el('span','load-title','Сеть '+net.id+' · Нагрузка ↗'),meter(net));
    if(info.capacity)card.append(el('small','', 'Даёт '+su(info.capacity)));
    if(info.impactRate)card.append(el('small','',info.impact?'На блок '+su(info.impact):su(info.impactRate)+' за 1 RPM'));
    if(!info.rpm&&info.calculatedRpm)card.append(el('small','', 'Расчёт · '+nfmt(info.calculatedRpm)+' RPM'));
    host.append(card);
  }
  function warnings(r){
    const rows=[];
    if(r.problems.length)rows.push(['Остановлено сетей из-за ошибок',r.problems.length,null,true]);
    if(r.idle.length)rows.push(['Сети с механизмами без вращения',r.idle.length]);
    if(r.missing.length)rows.push(['Блоки, для которых нет ресурсов',r.missing.length,r.missing[0],true]);
    if(r.disabled.length)rows.push(['Блоки из отключённых модов',r.disabled.length,r.disabled[0],true]);
    if(r.external.length)rows.push(['Внешние приводы останутся в редакторе',r.external.length,r.external[0]]);
    if(r.virtual.length)rows.push(['Условия для приводов нужно создать в игре',r.virtual.length,r.virtual[0]]);
    return rows;
  }
  function preflight(){
    const format=$('#export-format'),box=el('div','export-check'),rows=warnings(report());
    const detail=action('Диагностика ↗',()=>open(null,true),'text-button');
    box.append(el('b','',rows.length?'Перед переносом в игру':'Кинематика'),detail);
    for(const [text,n,,bad]of rows)box.append(el('p',bad?'is-bad':'',text+' · '+n));
    if(!rows.length)box.append(el('p','',kineticNetwork.networks.length?'В расчётных сетях нет конфликтов и перегрузки.':'В модели нет распознанных кинематических сетей.'));
    format.closest('label').after(box);
    const toggle=()=>{box.hidden=format.value==='project';};toggle();format.onchange=toggle;
  }
  function details(host,net){
    host.replaceChildren();
    const head=el('div','review-head');
    head.append(el('strong','','Сеть '+net.id),el('span','review-state '+net.status,label[net.status]));
    const items=net.members.map(id=>kineticNetwork.blocks.get(id)).sort((a,b)=>b.capacity-a.capacity||b.impact-a.impact||a.id-b.id);
    host.append(head,meter(net));
    let reason=net.reason;
    if(net.status==='idle'){
      const drive=items.find(r=>r.intrinsic);
      if(drive?.generator)reason='Задай условие вращения в свойствах привода.';
      else if(drive)reason='У двигателя нулевая скорость.';
      else reason='Соедини вал или шестерню с приводом.';
    }else if(net.status==='overloaded')reason+=' · добавь привод или уменьши передаточное отношение для потребителей.';
    else if(net.status==='powered')reason='Максимум '+nfmt(net.maximumRpm)+' RPM'+(simulationRunning?'':' · анимация на паузе');
    const line=el('div','network-message');
    line.append(el('span','',reason));
    const target=net.status==='overloaded'?net.heaviestBlock:net.status==='overspeed'?net.limitingBlock:
      net.status==='idle'?items.find(r=>r.intrinsic)?.id:net.status==='conflict'?net.sources[0]:null;
    if(target!=null)line.append(action('Показать блок',()=>jump(target),'text-button'));
    host.append(line);
    const table=el('div','network-members'),header=el('div','member-row member-head');
    header.append(el('span','','Блок и координаты'),el('span','',net.status==='powered'?'RPM':'Расчёт, RPM'),el('span','','Мощность'),el('span','','Нагрузка'));
    table.append(header);
    let at=0;
    const more=action('Показать ещё',page);
    function page(){
      more.remove();
      for(const row of items.slice(at,at+80)){
        const block=row.block,name=blockName(block);
        const b=action('',()=>jump(row.id),'member-row');
        b.title='Перейти в 3D · '+name+' · '+pos(block);
        b.classList.toggle('highlight',row.id===target);
        const text=el('span','member-title');
        text.append(el('strong','',name),el('small','',pos(block)+(row.externalDrive?' · Внешний привод':'')));
        b.append(text,el('span','',nfmt(row.calculatedRpm)),el('span','member-source',row.capacity?su(row.capacity):'—'),el('span','',row.impact?su(row.impact):'—'));
        table.append(b);
      }
      at+=80;if(at<items.length)table.append(more);
    }
    page();host.append(table);
  }
  function open(id,back=false){
    const r=report(),flags=warnings(r);
    const priority={conflict:0,overspeed:1,overloaded:2,idle:3,powered:4};
    const nets=[...kineticNetwork.networks].sort((a,b)=>priority[a.status]-priority[b.status]||b.impact-a.impact||a.id-b.id);
    const initial=nets.find(n=>n.id===id)||nets[0];
    showModal('Диагностика модели','<div id="review-body"></div>','ИНЖЕНЕРНАЯ ПРОВЕРКА · 3D');
    $('#modal').classList.add('review-dialog');
    const body=$('#review-body'),summary=el('div','review-summary');
    const stat=(title,value,cls='')=>{
      const cell=el('div',cls);cell.append(el('small','',title),el('strong','',String(value)));summary.append(cell);
    };
    stat('Сетей',nets.length);stat('С вращением',nets.filter(n=>n.status==='powered').length,'is-ok');
    stat('Без вращения',nets.filter(n=>n.status==='idle').length);stat('С ошибками',r.problems.length,r.problems.length?'is-bad':'');
    body.append(summary);
    if(flags.length){
      const alerts=el('div','review-alerts');
      for(const [text,n,target,bad]of flags){
        const copy=text+' · '+n;
        const row=target==null?el('span','',copy):action(copy+' ↗',()=>jump(target),'');
        if(bad)row.classList.add('is-bad');
        alerts.append(row);
      }
      body.append(alerts);
    }
    if(nets.length){
      const split=el('div','review-split'),list=el('div','review-list'),info=el('div','review-detail');
      const items=new Map();
      function choose(net){
        items.get(id)?.classList.remove('current');
        id=net.id;items.get(id).classList.add('current');
        details(info,net);info.scrollTop=0;
      }
      const showPage=()=>{
        more.remove();
        for(const net of nets.slice(items.size,items.size+60)){
          const b=action('',()=>choose(net),'review-net');
          b.append(el('b','','Сеть '+net.id),el('span','review-state '+net.status,label[net.status]),el('small','',countLabel(net.members.length,'блок','блока','блоков')+' · '+su(net.impact)));
          items.set(net.id,b);list.append(b);
        }
        if(items.size<nets.length)list.append(more);
      };
      if(nets.indexOf(initial)>=60){nets.splice(nets.indexOf(initial),1);nets.unshift(initial);}
      const more=action('Ещё сети',showPage);
      showPage();split.append(list,info);body.append(split);choose(initial);
      items.get(initial.id).scrollIntoView({block:'nearest'});
    }else body.append(el('p','modal-description','В модели пока нет поддерживаемых кинематических блоков. Добавь источник вращения и соедини его с механизмами.'));
    const footer=el('div','review-config'),notice=el('div','review-file-note');
    const input=el('input');input.type='file';input.accept='.toml';input.hidden=true;
    const config=(rules)=>{
      if(!body.isConnected||!$('#modal').open)return;
      snapshot();profile.stress=rules;refresh();open(id,back);
    };
    input.onchange=async()=>{
      const file=input.files[0];if(!file)return;
      try{
        if(file.size>2*1024*1024)throw Error('Размер файла превышает 2 МБ.');
        config(parseStressConfig(await file.text()));
      }catch(error){notice.classList.add('is-bad');notice.textContent=error.message;input.value='';}
    };
    footer.append(el('b','',ruleStatus()),input,action('Загрузить create-server.toml',()=>input.click()));
    if(profile.stress)footer.append(action('Сбросить',()=>config(undefined),'text-button'));
    footer.append(action(back?'К экспорту':'Готово',()=>back?$('#export').click():closeModal(),'primary-button'));
    notice.textContent='Выбери блок для перехода в 3D. В расчёт входят поддерживаемые механизмы. Из TOML в проект записываются только коэффициенты SU и отключение лимита.';
    body.append(footer,notice);
  }
  window.StudioReview={update,inspect,preflight,open};
  button.onclick=()=>open();update();
  if(selectedId!=null)updateSelection();
})();

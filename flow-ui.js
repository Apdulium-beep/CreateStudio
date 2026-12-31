// The diagram lives in the same project as the model, with independent undo and selection.
(()=>{
  const F=window.StudioFlows,items=window.StudioItems,B=window.StudioBatch;
  let batchView=null,batchEdit=null;
  const surface=$('#flow-surface'),world=$('#flow-world'),cards=$('#flow-cards'),lines=$('#flow-edges');
  const inspector=$('#flow-inspector'),board=$('#flow-board');
  const modelTitle=$('#project-name'),tip=$('#project-tip');
  const backups=new Map(),positions=new Map(),cardMap=new Map(),lineMap=new Map();
  let activeId=null,lastSheet=null,selected=null,edgeId=null,wire=null,gesture=null,view=null;
  let diagnostics=[],lastLive=0,previousSize=null,liveRows=[],currentLibrary=null;
  const current=()=>flows.find(d=>d.id===activeId);
  const active=()=>!!current();
  const node=()=>current()?.nodes.find(n=>n.id===selected);
  const edge=()=>current()?.edges.find(e=>e.id===edgeId);
  const readBlock=id=>transportPreview.blocks.get(id);
  const create=(tag,cls,label)=>{
    const el=document.createElement(tag);if(cls)el.className=cls;if(label!=null)el.textContent=label;return el;
  };
  const button=(label,fn,cls='',title='')=>{
    const el=create('button',cls,label);el.type='button';el.onclick=fn;
    if(title){el.title=title;el.setAttribute('aria-label',title);}return el;
  };
  const svg=(tag,props={})=>{
    const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [k,v]of Object.entries(props))el.setAttribute(k,v);return el;
  };
  const icon=id=>{const el=svg('svg');el.append(svg('use',{href:'#i-'+id}));return el;};
  const itemName=id=>id?(window.StudioRecipeUI?.names(id)||items.itemName(id)):'Предмет';
  const displayBlock=b=>(byKey[b.key]?.name||b.key)+' · '+[b.x,b.y,b.z].join(', ');
  const cap=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
  const pct=p=>Number((p*100).toFixed(3)).toLocaleString('ru')+'%';
  const protect=fn=>{try{return fn();}catch(e){showError(e);}};
  const delaySave=()=>{scheduleSave();sync();};
  const tree=()=>{if(panel==='files')renderAlternatePanel();};
  const treeTab=()=>$('[data-panel="files"]').click();
  const list=()=>{if(!backups.has(activeId))backups.set(activeId,{undo:[],redo:[]});return backups.get(activeId);};
  // This is a visual walkthrough of the document. The motor controls still
  // operate only the 3D preview, and never manufacture items from a plan.
  const walk=$('#walk-controls'),play=$('#walk-play'),underway=$('#walk-state');
  const duration=1750,motionReduced=matchMedia('(prefers-reduced-motion: reduce)');
  let player=null,walkFrame=0;
  function showControls(){
    const linked=!!current()?.nodes.some(n=>n.blockId&&readBlock(n.blockId));
    document.body.classList.toggle('flow-linked',linked);
    walk.hidden=!active()||linked;
    play.disabled=!current()?.nodes.length;
  }
  function clearWave(){
    cancelAnimationFrame(walkFrame);
    for(const el of world.querySelectorAll('.flow-pulse'))el.remove();
    for(const el of world.querySelectorAll('.in-wave'))el.classList.remove('in-wave');
  }
  function stopWalk(){
    clearWave();player=null;walk.classList.remove('in-progress');
    play.textContent='▶ Проследить путь';play.title='Показать движение по схеме';underway.textContent='';
    if(!wire)$('#wire-hint').textContent='От выхода к входу · ЛКМ на фоне — перенос · F — вписать';
  }
  function animateWalk(now){
    if(!player)return;
    const w=player;
    if(!document.hidden&&!w.paused&&!$('#modal').open)w.elapsed+=Math.min(70,Math.max(0,now-w.last));
    w.last=now;
    const k=cap((w.elapsed/duration-.15)/.73,0,1);
    for(const {path,marker,length}of w.pulses){
      const p=path.getPointAtLength(length*k);marker.setAttribute('cx',p.x);marker.setAttribute('cy',p.y);
      marker.style.opacity=k===0||k===1?'0':'1';
    }
    if(w.elapsed>=duration){
      if(w.index+1===w.waves.length){stopWalk();return;}
      return wave(w.index+1);
    }
    if(!w.paused)walkFrame=requestAnimationFrame(animateWalk);
  }
  function wave(index){
    clearWave();const w=player;
    if(!w)return;
    w.index=cap(index,0,w.waves.length-1);w.elapsed=0;w.last=performance.now();w.pulses=[];
    const step=w.waves[w.index];
    const titles=[];
    for(const id of step.nodes){
      const card=cardMap.get(id);card.classList.add('in-wave');
      titles.push(card.querySelector('h3').textContent);
    }
    for(const id of step.edges){
      const route=lineMap.get(id);if(!route)continue;
      route.group.classList.add('in-wave');
      if(!motionReduced.matches){
        const marker=svg('circle',{r:5.5,class:'flow-pulse'});
        route.group.append(marker);
        w.pulses.push({path:route.path,marker,length:route.path.getTotalLength()});
      }
    }
    $('#wire-hint').textContent='Маршрут · '+titles.join('  /  ');
    underway.textContent=(w.index+1)+' / '+w.waves.length;
    $('#walk-prev').disabled=w.index===0;$('#walk-next').disabled=w.index===w.waves.length-1;
    play.textContent=w.paused?'▶':'Ⅱ';
    play.title=w.paused?'Продолжить показ':'Поставить показ на паузу';
    animateWalk(w.last);
  }
  function toggleWalk(){
    if(!current()?.nodes.length)return;
    if(!player){
      player={waves:F.routeWaves(B.runningFlow(current())),index:0,paused:motionReduced.matches};
      walk.classList.add('in-progress');wave(0);return;
    }
    cancelAnimationFrame(walkFrame);player.paused=!player.paused;
    play.textContent=player.paused?'▶':'Ⅱ';
    play.title=player.paused?'Продолжить показ':'Поставить показ на паузу';
    player.last=performance.now();animateWalk(player.last);
  }
  function stepWalk(dir){
    if(!player)return;
    player.paused=true;wave(player.index+dir);
  }
  play.onclick=toggleWalk;
  $('#walk-stop').onclick=stopWalk;
  $('#walk-next').onclick=()=>stepWalk(1);
  $('#walk-prev').onclick=()=>stepWalk(-1);
  function stageIndex(){
    const d=current(),byId=new Map(d.nodes.map(n=>[n.id,n]));
    showModal('Этапы производства','<label class="modal-field">Поиск по названию, предмету или рецепту<input id="stage-query" placeholder="Например, промывка"></label><div id="binding-list"></div>','НАВИГАЦИЯ ПО СХЕМЕ');
    const order=F.routeWaves(d).flatMap((step,i)=>step.nodes.map(id=>({n:byId.get(id),i})));
    const holder=$('#binding-list'),query=$('#stage-query');
    function listStages(){
      const words=query.value.trim().toLowerCase().split(/\s+/);
      holder.replaceChildren();
      for(const {n,i}of order){
        const goods=[...n.inputs,...n.outputs].map(p=>p.item);
        const keys=[n.title,n.recipe,n.notes,...goods,...goods.map(itemName)].join(' ').toLowerCase();
        if(!words.every(w=>keys.includes(w)))continue;
        const row=button('',()=>{closeModal();focus(n.id);},'project-item');
        row.append(create('strong','',(i+1)+' · '+n.title),create('small','',goods.map(itemName).join(' → ')));
        holder.append(row);
      }
      if(!holder.children.length)holder.append(help('Подходящих этапов нет.'));
    }
    query.oninput=listStages;listStages();query.focus();
  }
  $('#flow-stats').onclick=stageIndex;
  function sync(){
    $('#sheet-count').textContent=flows.length;
    $('#model-tab').classList.toggle('active',!active());
    $('#flow-tab').classList.toggle('active',active());
    showControls();if(!active())return;
    modelTitle.textContent=current().name;modelTitle.title='Переименовать блок-схему';
    tip.textContent=current().plan?'Расчёт по рецептам · значения с ≈ показаны в среднем':current().kinetic?'Механическая сеть · обороты в минуту':
      current().origin==='model'?'Снимок маршрутов 3D-модели':'Рабочий лист · '+current().id+'.flow.json';
    const lib=window.StudioLibraryUI?.summary(profile.minecraft);
    if(lib!==currentLibrary){currentLibrary=lib;render();}
  }
  function model(){
    if(!activeId)return;
    stopWalk();cancelGesture();activeId=null;selected=edgeId=null;liveRows=[];
    board.hidden=true;inspector.hidden=true;document.body.classList.remove('flow-active');
    modelTitle.textContent=projectName;modelTitle.removeAttribute('title');
    $('.breadcrumb strong').textContent='Конструктор';
    cards.replaceChildren();lines.replaceChildren();cardMap.clear();lineMap.clear();
    sync();tree();updateSelection();invalidate();
  }
  function reset(){
    exported=null;collapsed.clear();model();backups.clear();positions.clear();lastSheet=null;previousSize=null;
  }
  function open(id,autoFit=false){
    const d=flows.find(v=>v.id===id);if(!d)return;
    closeModal();clearGesture();window.StudioControlUI?.close?.();cancelGesture();
    activeId=lastSheet=id;selected=edgeId=null;view=positions.get(id)||d.view||{x:0,y:0,zoom:1};
    board.hidden=false;inspector.hidden=false;inspector.parentElement.scrollTop=0;
    document.body.classList.add('flow-active');$('.breadcrumb strong').textContent='Блок-схемы';
    treeTab();currentLibrary=window.StudioLibraryUI?.summary(profile.minecraft);
    sync();render();if(autoFit||!positions.has(id)&&!d.view)fit();else transform();
    surface.focus({preventScroll:true});
  }
  function append(d){
    if(flows.length>=F.MAX_FLOWS)throw Error('На проект отведено 60 листов.');
    if(flows.some(v=>v.id===d.id))d.id=F.nextKey(flows,'flow-');
    const [valid]=F.readFlows([d]);
    collapsed.delete('flows');flows.push(valid);open(valid.id,true);delaySave();tree();
  }
  function askName(copy=false,renaming=false){
    const d=current();
    showModal(renaming?'Переименовать лист':copy?'Копия блок-схемы':'Новая блок-схема',
      '<label class="modal-field">Название листа<input id="sheet-name" maxlength="100" placeholder="Например, Промывка и сортировка"></label><div class="modal-actions"><button class="secondary-button" id="sheet-cancel">Отмена</button><button class="primary-button" id="sheet-accept"></button></div>','ДОКУМЕНТЫ ПРОЕКТА');
    const input=$('#sheet-name'),ok=$('#sheet-accept');
    input.value=renaming?d.name:copy?d.name.slice(0,91)+' — копия':'Блок-схема '+(flows.length+1);
    input.select();ok.textContent=renaming?'Сохранить':'Создать';
    $('#sheet-cancel').onclick=closeModal;input.onkeydown=e=>{if(e.key==='Enter')ok.click();};
    ok.onclick=()=>protect(()=>{
      const name=input.value.trim();if(!name)throw Error('Укажи название листа.');
      if(renaming){change(()=>{d.name=name;});closeModal();return;}
      const fresh=F.emptyFlow(name,flows);
      append(copy?{...structuredClone(d),id:fresh.id,name}:fresh);
    });
  }
  function removeSheet(){
    const d=current();
    showModal('Удалить блок-схему?','<p class="modal-description" id="remove-sheet-name"></p><p class="modal-note">3D-модель и экспортированные файлы сохранятся. Отменить удаление листа нельзя.</p><div class="modal-actions"><button class="secondary-button" id="keep-sheet">Отмена</button><button class="primary-button" id="discard-sheet">Удалить лист</button></div>');
    $('#remove-sheet-name').textContent=d.name;$('#keep-sheet').onclick=closeModal;
    $('#discard-sheet').onclick=()=>{
      const index=flows.indexOf(d);if(index<0)return;
      model();flows.splice(index,1);positions.delete(d.id);backups.delete(d.id);lastSheet=null;
      closeModal();if(flows.length)open(flows[Math.min(index,flows.length-1)].id);
      delaySave();tree();
    };
  }
  function sheetMenu(){
    showModal('Блок-схема','<div id="sheet-actions"></div>','РАБОЧИЙ ЛИСТ');
    const target=$('#sheet-actions');
    const row=(text,action)=>target.append(button(text,action,'project-item'));
    row('Переименовать',()=>askName(false,true));row('Создать копию',()=>askName(true));
    if(current().plan)row('Пересчитать в новом листе',()=>window.StudioRecipeUI.plan(current().plan));
    if(current().origin==='model')row('Снять новый снимок 3D-модели',traceModel);
    row('Экспорт в SVG',exportSheet);row('Удалить лист',removeSheet);
  }
  function editMenu(){
    const d=current();
    showModal('Правка листа','<div id="sheet-edit"></div>','БЛОК-СХЕМА');
    const row=(text,fn,disabled=false)=>{
      const b=button(text,()=>{closeModal();fn();},'project-item');b.disabled=disabled;$('#sheet-edit').append(b);
    };
    row('Отменить · Ctrl + Z',()=>undo(),!list().undo.length);
    row('Повторить · Ctrl + Y',()=>undo(true),!list().redo.length);
    row('Добавить этап',()=>stageDialog());row('Удалить выбранное',removeSelection,!node()&&!edge());
    row('Разложить этапы',layout,!d.nodes.length);row('Действия с листом',sheetMenu);
  }
  const collapsed=new Set();
  let exported=null;
  function refreshExports(){
    exported=null;
    tree();
  }
  async function renderExports(host,row){
    const folder=projectFolder,service=window.studioDesktop;
    if(!service?.projectFolder||!folder)return;
    const reveal=async name=>{
      try{await service.projectFolder({action:'reveal-export',folder,name});}
      catch(e){showError(e);refreshExports();}
    };
    if(exported?.key!==folder.key||Date.now()-exported.time>5000){
      exported={key:folder.key,time:Date.now(),files:service.projectFolder({action:'list-exports',folder})};
    }
    const request=exported;
    try{
      const names=await request.files;
      if(exported!==request||!host.isConnected)return;
      $('#total-count').textContent=flows.length+1+names.length;
      const show=(start=0)=>{
        for(const name of names.slice(start,start+12)){
          const entry=row(host,'file',name,()=>reveal(name));
          entry.title='Показать в Проводнике · '+name;
        }
        const rest=names.length-start-12;
        if(rest>0){
          const more=button('Ещё файлов · '+rest,()=>{more.remove();show(start+12);},'tree-empty');
          host.append(more);
        }
      };
      show();
    }catch(error){
      if(exported===request&&host.isConnected)host.append(button('Обновить список файлов',refreshExports,'tree-empty',errorText(error)));
    }
  }
  function renderTree(target){
    $('#total-count').textContent=flows.length+1;
    const root=create('div','file-tree');
    const title=create('div','tree-title');title.append(icon('folder'),create('strong','',projectFolder?.label||projectName));title.title=projectName;
    const row=(host,glyph,label,fn,sub='',isActive=false)=>{
      const b=button('',fn,'tree-entry'+(isActive?' selected':''));
      const content=create('span');content.append(create('b','',label));
      if(sub)content.append(create('small','',sub));b.title=sub?label+' · '+sub:label;
      b.append(icon(glyph),content);host.append(b);return b;
    };
    const dir=(label,plus)=>{
      const group=create('section','tree-group'),head=create('div','tree-branch');
      const toggle=button('',()=>{
        if(collapsed.has(label))collapsed.delete(label);else collapsed.add(label);
        fold();
      },'folder-toggle');
      const fold=()=>{
        group.classList.toggle('collapsed',collapsed.has(label));
        toggle.setAttribute('aria-expanded',String(!collapsed.has(label)));
      };
      fold();toggle.append(icon('folder'),create('b','',label));head.append(toggle);
      if(plus)head.append(button('+',plus,'tree-plus','Новый лист'));
      group.append(head);root.append(group);return group;
    };
    root.append(title);
    row(root,'gear','project.json',showProjectMenu,profile.minecraft+' · '+profile.loader);
    row(dir('models'),'cube','main.model.json',model,blocks.length+' '+plural(blocks.length),!active());
    const sheets=dir('flows',()=>askName());
    for(const d of flows){
      const entry=row(sheets,d.kinetic?'gear':'flow',d.name,()=>open(d.id),d.id+'.flow.json',d.id===activeId);
      if(d.id===activeId)entry.append(create('em','','•••'));
      const dots=entry.querySelector('em');if(dots)dots.onclick=e=>{e.stopPropagation();sheetMenu();};
    }
    if(!flows.length)sheets.append(button('Создать пустой лист',()=>askName(),'tree-empty'));
    const output=dir('exports');
    row(output,'export','Схематика .nbt',()=>$('#export').click());
    if(flows.length)row(output,'export','Блок-схема .svg',()=>{if(!active())open(flows[0].id);exportSheet();});
    if(projectFolder){
      output.querySelector('.tree-branch').append(button('↻',refreshExports,'tree-plus','Обновить список файлов'));
      renderExports(output,row);
    }
    const add=create('div','tree-new');
    add.append(button('По рецепту',()=>window.StudioRecipeUI.plan(),'primary-button'),
      button('Из 3D-модели',traceModel,'secondary-button'),button('+ Пустой лист',()=>askName(),'text-button'));
    const actions=create('div','tree-folder');
    if(window.studioDesktop?.projectFolder){
      actions.append(create('small','',projectFolder?'Автосохранение хранит черновик. Ctrl + S обновляет файлы.':'Сохрани модель и каждый лист отдельными файлами.'));
      actions.append(button(projectFolder?'Сохранить в папку':'Создать папку проекта',()=>folderAction(projectFolder?'save':'create'),'secondary-button'));
      if(projectFolder)actions.append(button('Показать в Проводнике',()=>folderAction('reveal'),'text-button'));
      actions.append(button('Открыть папку проекта',()=>folderAction('open'),'text-button'));
    }else actions.append(button('Проект одним файлом',downloadProject,'secondary-button'));
    target.append(root,add,actions);
  }
  function tab(){
    if(active())return treeTab();
    if(flows.length)return open(flows.some(v=>v.id===lastSheet)?lastSheet:flows[0].id);
    treeTab();
    showModal('Создать блок-схему','<button class="project-item" id="start-auto"><strong>По рецепту</strong><small>Расчёт от нужного предмета до сырья, транспортировки и склада</small></button><button class="project-item" id="start-model"><strong>Из 3D-модели</strong><small>Считать маршруты предметов или передачу вращения</small></button><button class="project-item" id="start-manual"><strong>Пустой лист</strong><small>Добавлять этапы и соединять их вручную</small></button>','ДОКУМЕНТЫ ПРОЕКТА');
    $('#start-auto').onclick=()=>window.StudioRecipeUI.plan();$('#start-model').onclick=traceModel;$('#start-manual').onclick=()=>askName();
  }
  function traceModel(){
    const sample=window.StudioBlockUI?.trial();
    showModal('Блок-схема из 3D-модели',
      '<p class="modal-description">Снимок текущей конструкции сохранится на новом листе. К каждому этапу можно вернуться в модели.</p><div class="trace-options"><button id="trace-items">Поток предметов</button><button id="trace-spin">Вращение</button></div><label id="trace-trial" class="trace-trial"><input type="checkbox" checked> Подставить пробную партию для пустого входа</label><div id="trace-body"></div><div class="modal-actions"><button class="secondary-button" id="trace-cancel">Отмена</button><button id="trace-ok" class="primary-button">Создать лист</button></div>','АНАЛИЗ КОНСТРУКЦИИ');
    const host=$('#trace-body'),ok=$('#trace-ok'),input=$('#trace-trial input');
    let preview=null;
    function inspect(spin=false){
      $('#trace-spin').classList.toggle('chosen',spin);$('#trace-items').classList.toggle('chosen',!spin);
      $('#trace-trial').hidden=spin||!sample;
      host.replaceChildren();ok.disabled=true;preview=null;
      try{
        const fn=spin?window.StudioModelFlow.kineticFlow:window.StudioModelFlow.modelFlow;
        preview=fn(transportPreview,{existing:flows,feed:input.checked?sample:null});
        const {flow,notices}=preview;
        host.append(create('strong','trace-total','Этапов '+flow.nodes.length+'  ·  Связей '+flow.edges.length+'  ·  Замечаний '+notices.length));
        const path=create('div','trace-path');
        for(const n of [...flow.nodes].sort((a,b)=>a.y-b.y||(a.reverse?b.x-a.x:a.x-b.x)).slice(0,12)){
          const row=create('div');
          row.append(create('span','',n.title),create('span','',spin?n.outputs[0]?.item||'Приёмник':itemName(n.outputs[0]?.item||n.inputs[0]?.item||'—')));
          path.append(row);
        }
        host.append(path);
        if(flow.nodes.length>12)host.append(create('small','', 'Ещё '+countLabel(flow.nodes.length-12,'этап','этапа','этапов')+' на листе.'));
        if(notices.length)host.append(create('p','trace-note',notices.slice(0,3).join('. ')+'.'));
        host.append(create('p','modal-note',spin?'Направление отсчитывается от приводов. Для неподключённых сетей показаны только механические связи.':
          'Учитываются ленты, шлюзы, жёлоба, хранилища и поддерживаемые обработчики. Проверь отмеченные места. Если размер партии неизвестен, на входе будет 1 шт.'));
        ok.disabled=false;
      }catch(error){host.append(create('p','trace-note',errorText(error)));}
    }
    $('#trace-items').onclick=()=>inspect();$('#trace-spin').onclick=()=>inspect(true);
    input.onchange=()=>inspect();$('#trace-cancel').onclick=closeModal;
    ok.onclick=()=>protect(()=>{if(preview)append(preview.flow);});
    inspect(!!current()?.kinetic||!transportPreview.chains.size&&!transportPreview.inventories.size&&kineticNetwork.blocks.size>0);
  }
  async function exportSheet(){
    const d=current();if(!d?.nodes.length)return toast('Добавь этапы на лист.');
    const data=F.diagramSVG(d,itemName,batchView?.time?.total!=null?B.timeText(batchView.time):'');
    const separate=async()=>{if(await saveText(d.name,'diagram',data)){closeModal();toast('Блок-схема сохранена в SVG');}};
    if(!projectFolder)return separate();
    showModal('Экспорт блок-схемы','<button class="project-item" id="to-exports"><strong>В папку проекта</strong><small>Новый файл в exports / .svg</small></button><button class="project-item" id="to-other"><strong>Выбрать другой путь</strong></button>');
    $('#to-exports').onclick=async()=>{try{await exportToFolder(d.name,'svg',data);closeModal();}catch(e){showError(e);}};
    $('#to-other').onclick=separate;
  }
  function record(before){
    batchEdit=null;
    const stack=list();stack.undo.push(before);stack.redo=[];
    if(stack.undo.length>45)stack.undo.shift();delaySave();
  }
  function change(fn,rebuild=true,token=null){
    const d=current();if(!d)return;
    const before=JSON.stringify(d),oldName=d.name;
    try{
      fn(d);
      if(before!==JSON.stringify(d)){
        if(token&&batchEdit===token)delaySave();else record(before);
        batchEdit=token;
      }
      render(rebuild);if(d.name!==oldName)tree();
    }catch(error){
      flows[flows.indexOf(d)]=JSON.parse(before);render();showError(error);
    }
  }
  const batchContext={
    current,change,focus,append,show:showModal,close:closeModal,transport:()=>transportPreview,
    replace(next,rebuild=true,token=null){change(d=>Object.assign(d,next),rebuild,token);},
    applyRoute(next){
      selected=edgeId=null;
      change(d=>{for(const key of Object.keys(d))delete d[key];Object.assign(d,next);});
      fit();surface.focus({preventScroll:true});toast('Маршрут обновлён. Ctrl+Z вернёт исходный лист.');
    }
  };
  $('#batch-open').onclick=()=>B.openDialog(batchContext);
  function undo(redo=false){
    batchEdit=null;
    const d=current(),stack=list(),source=redo?stack.redo:stack.undo,target=redo?stack.undo:stack.redo;
    if(!d||!source.length)return;
    cancelGesture();target.push(JSON.stringify(d));flows[flows.indexOf(d)]=JSON.parse(source.pop());
    selected=edgeId=null;delaySave();render();tree();
    if(current().nodes.length!==d.nodes.length)fit();
  }
  function transform(){
    world.style.transform='translate('+view.x+'px,'+view.y+'px) scale('+view.zoom+')';
    surface.style.backgroundPosition=view.x+'px '+view.y+'px';const gap=24*view.zoom*(view.zoom<.4?4:1);
    surface.style.backgroundSize=gap+'px '+gap+'px';
    $('#flow-scale').textContent=Math.round(view.zoom*100)+'%';
    positions.set(activeId,view);
  }
  function fit(){
    if(!active()||!surface.clientWidth)return;const b=F.bounds(current());
    const w=surface.clientWidth,h=surface.clientHeight;
    const zoom=cap(Math.min((w-18)/b.width,(h-57)/b.height),.015,1.15);
    view={zoom,x:(w-b.width*zoom)/2-b.x*zoom,y:(h-27-b.height*zoom)/2-b.y*zoom};
    transform();
  }
  function zoomAt(scale,x=surface.clientWidth/2,y=surface.clientHeight/2){
    const z=cap(view.zoom*scale,.015,2);
    view={x:x-(x-view.x)*z/view.zoom,y:y-(y-view.y)*z/view.zoom,zoom:z};transform();
  }
  new ResizeObserver(()=>{
    const w=surface.clientWidth,h=surface.clientHeight;if(!w||!h||!active())return;
    if(previousSize&&previousSize.id===activeId&&(w!==previousSize.w||h!==previousSize.h))fit();
    previousSize={id:activeId,w,h};
  }).observe(surface);
  function stageDialog(predecessor=null){
    if(!active())return;
    const prev=predecessor&&current().nodes.find(n=>n.id===predecessor);
    showModal(prev?'Следующий этап':'Добавить этап','<div class="stage-grid"></div><label class="modal-field">Название<input id="stage-title" maxlength="100" placeholder="По типу этапа"></label><label class="trace-trial" id="use-selected"><input type="checkbox"> Привязать выбранный блок модели</label><div class="modal-actions"><button class="secondary-button" id="stage-cancel">Отмена</button><button id="stage-accept" class="primary-button">Добавить</button></div>','БЛОК-СХЕМА');
    let type=prev||current().nodes.length?'process':'source';
    for(const [key,value]of Object.entries(F.TYPES)){
      if(prev&&key==='source')continue;
      const b=button(value.name,()=>{
        type=key;for(const btn of $$('.stage-grid button'))btn.classList.toggle('chosen',btn===b);
      });
      const sym=create('span','',value.symbol);sym.style.color=value.color;
      b.prepend(sym);b.classList.toggle('chosen',key===type);$('.stage-grid').append(b);
    }
    const block=readBlock(selectedId);
    $('#use-selected').hidden=!block;
    if(block)$('#use-selected').append(create('small','',displayBlock(block)));
    $('#stage-cancel').onclick=closeModal;
    $('#stage-title').onkeydown=e=>{if(e.key==='Enter')$('#stage-accept').click();};
    $('#stage-accept').onclick=()=>{
      const title=$('#stage-title').value.trim()||F.TYPES[type].name,bind=$('#use-selected input').checked;
      let added;
      change(d=>{
        const anchor=prev||d.nodes.at(-1),sign=anchor?.reverse?-1:1;
        const x=anchor?anchor.x+sign*F.STEP:0;
        let y=anchor?.y||0;
        while(d.nodes.some(n=>Math.abs(n.x-x)<F.WIDTH+10&&y<n.y+F.nodeHeight(n)+25&&y+170>n.y))y+=180;
        if(Math.abs(x)>100000||Math.abs(y)>100000)throw Error('Сначала разложи этапы на листе.');
        const n=added=F.newNode(d,type,x,y,{title,blockId:bind?block?.id:null});
        if(anchor?.reverse)n.reverse=true;
        if(prev){
          if(!prev.outputs.length)prev.outputs.push(F.newPort(prev.outputs));
          const output=prev.outputs.find(p=>!d.edges.some(e=>e.from===prev.id&&e.out===p.id))||prev.outputs[0];
          F.connect(d,prev.id,output.id,n.id,n.inputs[0].id);
        }
        selected=n.id;edgeId=null;
      });
      if(added&&node()){closeModal();fit();}
    };
  }
  function removeSelection(){
    if(!node()&&!edge())return;
    change(d=>{
      if(node()){d.nodes=d.nodes.filter(n=>n.id!==selected);F.pruneEdges(d);}
      else d.edges=d.edges.filter(e=>e.id!==edgeId);
      selected=edgeId=null;
    });
  }
  function layout(){change(d=>F.arrange(d));fit();}
  function select(id=null,eid=null){
    selected=id;edgeId=eid;
    for(const [key,el]of cardMap)el.classList.toggle('chosen',key===selected);
    for(const [key,line]of lineMap)line.group.classList.toggle('chosen',key===edgeId);
    updateActions();inspect();
  }
  function focus(id){
    const n=current().nodes.find(n=>n.id===id);if(!n)return;
    select(n.id);
    const zoom=Math.max(.84,view.zoom);
    view={zoom,x:surface.clientWidth/2-(n.x+F.WIDTH/2)*zoom,y:surface.clientHeight/2-(n.y+F.nodeHeight(n)/2)*zoom};transform();
  }
  function updateActions(){
    $('#undo-flow').disabled=!list().undo.length;$('#redo-flow').disabled=!list().redo.length;
    $('#delete-flow-part').disabled=!node()&&!edge();$('#arrange-flow').disabled=!current().nodes.length;
    $('#diagram-export').disabled=!current().nodes.length;
  }
  function position(n,el){
    el.style.transform='translate('+n.x+'px,'+n.y+'px)';
  }
  function card(n,d,warning){
    const type=F.TYPES[n.type],el=create('article','flow-card');
    el.style.setProperty('--tone',type.color);el.style.width=F.WIDTH+'px';el.style.height=F.nodeHeight(n)+'px';
    el.dataset.node=n.id;el.classList.toggle('chosen',n.id===selected);position(n,el);
    const shortage=batchView?.short.has(n.id),slow=batchView?.time?.bottleneck?.id===n.id;
    const spare=batchView?.pause.nodes.has(n.id);
    el.classList.toggle('reserved',!!spare);
    el.classList.toggle('shortfall',!!shortage);el.classList.toggle('slow-stage',!!slow);
    const head=create('div','node-caption');
    const glyph=create('span','node-symbol',type.symbol);
    head.append(glyph,create('b','',type.name),create('span','node-ref',n.blockId?'3D · '+n.blockId:n.id.toUpperCase()));
    if(warning){const mark=create('span','node-alert','!');mark.title=warning;head.append(mark);}
    const label=create('h3','',n.title);label.title=n.title;el.append(head,label);
    for(const side of ['inputs','outputs']){
      const output=side==='outputs';
      for(const p of n[side]){
        const right=output!==!!n.reverse,role=output?'Выход':'Вход',what=itemName(p.item);
        const row=create('div','flow-item '+(output?'output':'input'));
        row.title=role+' · '+what+(p.item&&p.item!==what?' · '+p.item:'')+(p.chance<1?' · шанс '+pct(p.chance):'');
        const plug=button('',null,'flow-plug '+(right?'east':'west'),role+' · '+what+' · '+n.title);
        plug.dataset.side=side;plug.dataset.port=p.id;plug.dataset.owner=n.id;
        const arrow=create('span','flow-dir',output?'Вых':'Вх');
        row.append(plug,arrow);
        if(!d.kinetic){
          const tile=create('span','flow-item-icon');
          if(p.item?.includes(':')&&!p.item.startsWith('#'))items.icon(tile,p.item);else tile.textContent=p.fluid?'◈':'·';
          row.append(tile);
        }
        row.append(create('b','',what));
        if(!d.kinetic){
          const amount=create('strong','',spare||batchView?.pause.ports.has(p)?'0':F.quantity(p));
          if(p.chance<1){amount.append(create('small','chance',pct(p.chance)));row.classList.add('has-chance');}
          if(batchView?.goal.port===p){amount.classList.add('result-amount');amount.title='Нажми, чтобы изменить партию';}
          row.append(amount);
        }
        el.append(row);
      }
    }
    const foot=create('div','node-caption-bottom');
    const b=readBlock(n.blockId);
    if(b&&!shortage&&!spare)liveRows.push({b,foot});
    else if(n.blockId)foot.textContent='Связанный блок удалён';
    else if(n.entity)foot.textContent=n.entity.name+' × '+n.entity.count+' · без чар';
    else if(n.recipe)foot.textContent=n.notes.split('. ').at(0)||n.recipe;
    else foot.textContent=n.notes|| (n.type==='sink'?'Приём предметов':n.type==='source'?'Сырьё':'Настроить этап');
    foot.title=n.recipe||n.notes;
    if(spare)foot.textContent='Резерв · нет расхода';
    else if(shortage){const missing=batchView.missing.find(r=>r.ids.includes(n.id));foot.textContent='Не хватает · '+F.quantity({...missing,amount:missing.missing});}
    else if(slow&&!b){foot.textContent='Узкое место · '+B.prettyTime(batchView.time.bottleneck.span);}
    el.append(foot);
    return el;
  }
  function update(timestamp=performance.now(),force=false){
    if(!active()||!force&&timestamp-lastLive<240)return;lastLive=timestamp;
    for(const {b,foot} of liveRows){
      const inv=transportPreview.inventories.has(b.id)?transportPreview.inspect(b.id):null;
      const kinetic=kineticNetwork.blocks.get(b.id),job=transportPreview.processing.machines.get(b.id)?.job||transportPreview.saws.get(b.id)?.job;
      const next=job?'Обработка · '+Math.round(job.progress*100)+'%':inv?'Внутри '+inv.total+' шт.  ·  Получено '+inv.received:
        kinetic?kinetic.status==='powered'?Number(kinetic.rpm.toFixed(2))+' об/мин':'Нет вращения':displayBlock(b);
      if(foot.textContent!==next)foot.textContent=next;
      foot.classList.toggle('working',!!(job||inv?.total||kinetic?.rpm));
    }
  }
  function positionEdge(l){
    const {a,b,e,path,area,label}=l;
    const points=F.linkShape(F.portPoint(a,'outputs',e.out),F.portPoint(b,'inputs',e.input));
    path.setAttribute('d',points.path);area.setAttribute('d',points.path);
    if(label)label.setAttribute('transform','translate('+points.x+' '+points.y+')');
  }
  function render(rebuild=true){
    const d=current();if(!d)return;
    stopWalk();showControls();cancelGesture();
    batchView=B.facts(d);const batchButton=$('#batch-open');batchButton.hidden=!batchView;
    if(batchView){batchButton.querySelector('span').textContent=B.timeText(batchView.time);batchButton.classList.toggle('short',!!batchView.missing.length);}
    const byId=new Map(d.nodes.map(n=>[n.id,n]));
    if(selected&&!byId.has(selected))selected=null;if(edgeId&&!edge())edgeId=null;
    diagnostics=F.issues(d,new Set(transportPreview.blocks.keys()));
    const warnings=new Map(diagnostics.map(v=>[v.node,v.message])),badEdges=new Set(diagnostics.map(v=>v.edge));
    cardMap.clear();lineMap.clear();cards.replaceChildren();lines.replaceChildren();liveRows=[];
    for(const e of d.edges){
      const a=byId.get(e.from),b=byId.get(e.to);
      const group=svg('g',{'data-edge':e.id,class:'route'+(e.id===edgeId?' chosen':'')+(badEdges.has(e.id)?' bad':'')});
      if(batchView?.pause.nodes.has(a.id))group.classList.add('reserved');
      const area=svg('path',{class:'hit'}),path=svg('path',{class:'line','marker-end':'url(#flow-tip)'});
      group.append(area,path);let label=null;
      if(e.via){
        const text=e.via.length>13?e.via.slice(0,12)+'…':e.via,w=Math.min(94,Math.max(45,text.length*6.6+12));
        label=svg('g',{class:'route-tag'});
        const textEl=svg('text',{'text-anchor':'middle',y:'3.8'});textEl.textContent=text;
        label.append(svg('rect',{x:-w/2,y:-10,width:w,height:20,rx:5}),textEl);
        group.append(label);
      }
      const line={e,a,b,area,path,group,label};positionEdge(line);
      lineMap.set(e.id,line);lines.append(group);
    }
    for(const n of d.nodes){
      const el=card(n,d,warnings.get(n.id));cardMap.set(n.id,el);cards.append(el);
    }
    $('#flow-stats').textContent='Этапов '+d.nodes.length+' · Связей '+d.edges.length;
    $('#flow-checks').hidden=!diagnostics.length;$('#flow-checks').textContent='!  Проверить · '+diagnostics.length;
    $('#empty-sheet').hidden=!!d.nodes.length;updateActions();update(performance.now(),true);
    if(rebuild)inspect();
  }
  const pointer=e=>{const box=surface.getBoundingClientRect();return {x:e.clientX-box.left,y:e.clientY-box.top};};
  const where=e=>{const p=pointer(e);return {x:(p.x-view.x)/view.zoom,y:(p.y-view.y)/view.zoom};};
  const plugAt=(x,y)=>document.elementFromPoint(x,y)?.closest('.flow-plug');
  function cancelGesture(){
    if(gesture?.action==='move'&&gesture.moved){
      const {n,ox,oy}=gesture;n.x=ox;n.y=oy;
      if(cardMap.get(n.id)){position(n,cardMap.get(n.id));for(const l of lineMap.values())if(l.a===n||l.b===n)positionEdge(l);}
    }
    gesture=null;wire=null;surface.classList.remove('dragging','linking');
    for(const p of surface.querySelectorAll('.flow-plug.hot,.flow-plug.start'))p.classList.remove('hot','start');
    $('#flow-wire').removeAttribute('d');$('#wire-hint').textContent='От выхода к входу · ЛКМ на фоне — перенос · F — вписать';
  }
  function linkTo(target){
    const src=wire,other=target.dataset;
    if(!src||other.side===src.side){cancelGesture();return toast('Выбери один вход и один выход.');}
    cancelGesture();const [a,b]=src.side==='outputs'?[src,other]:[other,src];
    change(d=>{const e=F.connect(d,a.owner,a.port,b.owner,b.port);selected=null;edgeId=e.id;});
  }
  function showWire(e){
    if(!wire)return;
    const plug=plugAt(e.clientX,e.clientY),n=current().nodes.find(n=>n.id===wire.owner);
    if(!n)return cancelGesture();
    const p0=F.portPoint(n,wire.side,wire.port),p1=where(e);
    const control=cap(Math.abs(p0.x-p1.x)*.5,35,135)*p0.dir;
    $('#flow-wire').setAttribute('d','M '+p0.x+' '+p0.y+' C '+(p0.x+control)+' '+p0.y+' '+(p1.x-control)+' '+p1.y+' '+p1.x+' '+p1.y);
    surface.querySelector('.flow-plug.hot')?.classList.remove('hot');
    if(plug&&plug.dataset.side!==wire.side&&plug.dataset.owner!==wire.owner)plug.classList.add('hot');
  }
  function beginWire(plug,e){
    if(wire)return linkTo(plug);
    wire={...plug.dataset};plug.classList.add('start');surface.classList.add('linking');
    $('#wire-hint').textContent='Выбери '+(wire.side==='outputs'?'вход':'выход')+' на другой карточке · Esc — отменить';
    if(e)showWire(e);
  }
  surface.onpointerdown=e=>{
    if(!active()||e.button>2||e.target.closest('.flow-zoom,#empty-sheet,#flow-checks'))return;
    if(e.button===2&&wire){cancelGesture();return;}
    e.preventDefault();surface.focus({preventScroll:true});
    if(e.button===0&&e.target.closest('.result-amount')){select();$('#batch-amount')?.select();return;}
    const p=pointer(e),plug=e.target.closest('.flow-plug'),card=e.target.closest('[data-node]'),line=e.target.closest('[data-edge]');
    if(plug&&e.button===0){
      if(wire){linkTo(plug);return;}
      gesture={action:'wire',id:e.pointerId,p};beginWire(plug,e);
    }else{
      cancelGesture();
      if(line&&e.button===0){select(null,line.dataset.edge);return;}
      if(card&&e.button===0){
        select(card.dataset.node);
        const n=node();gesture={action:'move',id:e.pointerId,p,n,ox:n.x,oy:n.y,before:JSON.stringify(current())};
      }else gesture={action:'pan',id:e.pointerId,p,ox:view.x,oy:view.y};
    }
    surface.setPointerCapture(e.pointerId);
  };
  surface.onpointermove=e=>{
    if(!active())return;if(wire)showWire(e);
    if(!gesture||gesture.id!==e.pointerId)return;
    const g=gesture,p=pointer(e),dx=p.x-g.p.x,dy=p.y-g.p.y;
    if(!g.moved&&Math.hypot(dx,dy)<3)return;g.moved=true;
    if(g.action==='pan'){surface.classList.add('dragging');view.x=g.ox+dx;view.y=g.oy+dy;transform();}
    if(g.action==='move'){
      const snap=e.altKey?1:4,move=n=>cap(Math.round(n/snap)*snap,-100000,100000);
      const n=g.n;n.x=move(g.ox+dx/view.zoom);n.y=move(g.oy+dy/view.zoom);
      position(n,cardMap.get(n.id));
      for(const l of lineMap.values())if(l.a===n||l.b===n)positionEdge(l);
    }
  };
  surface.onpointerup=e=>{
    const g=gesture;if(!g||g.id!==e.pointerId)return;
    gesture=null;surface.classList.remove('dragging');
    if(g.action==='move'&&g.moved){if(g.before!==JSON.stringify(current()))record(g.before);updateActions();}
    if(g.action==='pan'&&!g.moved&&e.button===0)select();
    if(g.action==='wire'&&g.moved){
      const end=plugAt(e.clientX,e.clientY);
      if(end)linkTo(end);else cancelGesture();
    }
  };
  surface.onpointercancel=cancelGesture;surface.oncontextmenu=e=>e.preventDefault();
  surface.ondblclick=e=>{
    if(e.target.closest('button'))return;
    const card=e.target.closest('[data-node]');
    if(card){const b=readBlock(node()?.blockId);if(b){model();focusBlock(b);}else inspector.querySelector('input')?.select();return;}
    if(!e.target.closest('[data-edge]'))fit();
  };
  surface.addEventListener('wheel',e=>{
    if(!active())return;e.preventDefault();if(gesture)return;
    const p=pointer(e);zoomAt(Math.exp(-cap(e.deltaY,-200,200)*.00165),p.x,p.y);
  },{passive:false});
  function help(text){return create('p','flow-help',text);}
  function section(title,fn){
    const row=create('div','edit-group'),head=create('div','edit-name',title);
    if(fn)head.append(button('+',fn,'tree-plus','Добавить · '+title));row.append(head);inspector.append(row);return row;
  }
  function field(parent,label,value,onChange,{max=100,area=false,numeric=false,placeholder=''}={}){
    const wrap=create('label','flow-field'),input=create(area?'textarea':'input');
    input.value=value??'';input.placeholder=placeholder;input.setAttribute('aria-label',label);
    if(numeric){input.type='number';input.min='0.00000001';input.max='1000000000000';input.step='any';}
    else input.maxLength=max;
    if(area)input.rows=3;
    input.onkeydown=e=>{if(e.key==='Enter'&&!area)input.blur();};
    input.onchange=()=>{
      if(numeric&&(!input.checkValidity()||!Number.isFinite(input.valueAsNumber))){input.value=value;return toast('Введи положительное количество.');}
      onChange(numeric?input.valueAsNumber:input.value.trim());value=input.value;
    };
    wrap.append(create('span','',label),input);parent.append(wrap);return input;
  }
  function drop(parent,label,options,selected,onChange){
    const wrap=create('label','flow-field'),select=create('select');
    for(const [id,title]of options)select.add(new Option(title,id));
    select.value=selected;select.onchange=()=>onChange(select.value);
    wrap.append(create('span','',label),select);parent.append(wrap);
    return select;
  }
  function listIssues(issues){
    if(!issues.length)return;
    const host=section('Проверить · '+issues.length);
    for(const i of issues.slice(0,20)){
      const n=current().nodes.find(n=>n.id===i.node);
      const b=button(i.message,()=>{focus(n.id);if(i.edge)select(null,i.edge);},'issue-row');
      b.prepend(create('b','',n.title));host.append(b);
    }
    if(issues.length>20)host.append(help('Остальные замечания видны на карточках.'));
  }
  function endpoint(host,n,side,p){
    const row=create('div','port-edit'),top=create('div','port-head');
    const which=side==='inputs'?'Вход':'Выход';
    const choose=button('',()=>window.StudioRecipeUI.pickItem(p.item,id=>change(()=>{p.item=id;})),'port-pick','Выбрать предмет · '+which);
    if(p.item?.includes(':')&&!p.item.startsWith('#'))items.icon(choose,p.item);else choose.textContent='+';
    const text=button(itemName(p.item),choose.onclick,'port-title');text.title=p.item;
    const remove=button('×',()=>change(d=>{n[side]=n[side].filter(a=>a!==p);F.pruneEdges(d);}), 'port-remove','Удалить позицию со связями');
    top.append(choose,text,remove);row.append(top);
    const grid=create('div','port-fields');row.append(grid);
    const id=field(grid,'Предмет',p.item,v=>change(()=>{p.item=v;}),{max:200,placeholder:'ID или название'});
    id.title=p.item;
    const linked=B.activeTarget(current(),n,p,side);
    field(grid,B.isJoin(n)&&side==='inputs'?'Линия '+(n.inputs.indexOf(p)+1):linked?'На выходе':p.fluid?'мБ':'Кол-во',p.amount,v=>change(d=>{
      const next=B.editAmount(d,n,p,side,v);if(next!==d)Object.assign(d,next);
    }),{numeric:true});
    const options=create('div','port-options'),fluid=create('label'),check=create('input');
    check.type='checkbox';check.checked=!!p.fluid;
    check.onchange=()=>change(()=>{if(check.checked)p.fluid=true;else delete p.fluid;});
    fluid.append(check,' Жидкость');options.append(fluid);
    if(side==='outputs'){
      const chance=create('input');chance.type='number';chance.min='.000001';chance.max='100';chance.step='any';
      chance.value=Number(((p.chance||1)*100).toFixed(6));chance.title='Шанс выхода, %';
      chance.setAttribute('aria-label','Шанс выхода, %');
      chance.onchange=()=>{
        if(!chance.checkValidity()||!chance.valueAsNumber){chance.value=(p.chance||1)*100;return toast('Шанс должен быть больше нуля и не выше 100%.');}
        change(d=>Object.assign(d,B.editChance(d,n.id,p.id,chance.valueAsNumber/100)));
      };
      const label=create('label');label.append('Шанс ',chance,'%');options.append(label);
    }
    row.append(options);host.append(row);
  }
  function attachBlock(n){
    const host=section('Блок 3D-модели'),b=readBlock(n.blockId);
    if(b)host.append(help(displayBlock(b)));
    else if(n.blockId)host.append(help('Привязанный блок был удалён.'));
    const selectBlock=()=>{
      showModal('Привязать к этапу','<label class="modal-field">Блок, ID или координаты<input id="binding-search" placeholder="Например, пресс"></label><div id="binding-list"></div>','3D-МОДЕЛЬ');
      const search=$('#binding-search'),options=$('#binding-list');
      const index=blocks.map(b=>({b,label:displayBlock(b),query:(displayBlock(b)+' '+byKey[b.key]?.id+' #'+b.id).toLowerCase()}));
      const render=()=>{
        const words=search.value.toLowerCase().split(/[, ]+/).filter(Boolean);
        options.replaceChildren();
        const results=index.filter(it=>words.every(w=>it.query.includes(w)));
        for(const it of results.slice(0,100))options.append(button(it.label,()=>{change(()=>{n.blockId=it.b.id;});closeModal();},'project-item'));
        if(!results.length)options.append(help('Ничего не найдено.'));
        if(results.length>100)options.append(help('Первые 100 совпадений. Уточни координаты или название.'));
      };
      search.oninput=render;render();search.focus();
    };
    if(b){
      host.append(button('Показать в 3D',()=>{model();focusBlock(b);},'secondary-button'));
      if(transportPreview.inventories.has(b.id))host.append(button('Заглянуть внутрь',()=>window.StudioBlockUI.open(b),'text-button'));
      host.append(button('Отвязать',()=>change(()=>{n.blockId=null;}),'text-button'));
    }
    if(blocks.length)host.append(button(b?'Выбрать другой блок':'Выбрать блок',selectBlock,'text-button'));
    else host.append(help('Пока нет блоков в модели.'));
  }
  function inspect(){
    const d=current();if(!d)return;
    const n=node(),e=edge();
    const key=[d.id,n?.id,e?.id].join('|');
    if(inspector.dataset.subject!==key)inspector.parentElement.scrollTop=0;
    inspector.dataset.subject=key;
    inspector.replaceChildren();
    const header=create('div','flow-inspector-head');
    if(n||e)header.append(button('‹',()=>select(),'back-list','К свойствам листа'));
    header.append(create('strong','',n?'Этап':e?'Связь':'Блок-схема'),button('•••',sheetMenu,'sheet-more','Действия с листом'));
    inspector.append(header);
    if(e){
      const a=d.nodes.find(v=>v.id===e.from),b=d.nodes.find(v=>v.id===e.to),p=a.outputs.find(v=>v.id===e.out),q=b.inputs.find(v=>v.id===e.input);
      const host=section('Маршрут');
      for(const [what,k,v]of [['Откуда',a,p],['Куда',b,q]]){
        const row=button(k.title,()=>focus(k.id),'link-end');row.prepend(create('small','',what));host.append(row,help(itemName(v.item)+(d.kinetic?'':' × '+F.quantity(v))));
      }
      field(host,'Способ передачи',e.via,value=>change(()=>{e.via=value;},false),{max:60,placeholder:'Лента, жёлоб, труба…'});
      if(!d.kinetic)host.append(button('Скопировать выход на вход',()=>change(()=>{q.item=p.item;q.amount=p.amount;q.fluid=!!p.fluid;}),'secondary-button'));
      host.append(button('Удалить связь',removeSelection,'text-button danger'));listIssues(diagnostics.filter(i=>i.edge===e.id));return;
    }
    if(!n){
      const host=section('Лист');
      const title=button(d.name,()=>askName(false,true),'sheet-label','Переименовать лист');host.append(title);
      host.append(help(flowCounts(d)));
      if(d.nodes.length>8)host.append(button('Найти этап',stageIndex,'secondary-button'));
      if(batchView)B.inspector(batchContext,section('Расчёт партии'));
      if(d.origin==='model'){
        host.append(help('Связи — снимок модели. Данные оборотов и хранилищ под карточками обновляются при запуске.'));
        host.append(button('Новый снимок модели',traceModel,'secondary-button'));
      }
      listIssues(diagnostics);
      if(!diagnostics.length&&d.nodes.length)host.append(create('div','checked-ok','✓ Связи проверены'));
      const helpBox=section('Управление');
      for(const line of ['Двигай карточки мышью. Перетяни выход к входу или нажми на оба кружка по очереди.',
        'Щелчок по линии открывает свойства связи. Двойной щелчок по связанному этапу откроет блок в 3D.',
        'Колесо меняет масштаб. F вписывает весь лист. Ctrl + Z отменяет действие.'])helpBox.append(help(line));
      return;
    }
    const host=section('Свойства');
    field(host,'Название',n.title,v=>change(()=>{n.title=v||F.TYPES[n.type].name;}));
    drop(host,'Тип',Object.entries(F.TYPES).map(([v,t])=>[v,t.name]),n.type,v=>change(()=>{n.type=v;}));
    if(n.warning){
      host.append(create('p','trace-note',n.warning),button('Отметить проверенным',()=>change(()=>{delete n.warning;}),'text-button'));
    }
    if(B.isJoin(n)&&d.batch?.auto!==false)host.append(help('Измени количество на одном входе. Вторая линия получит остаток заказа. При заказе из одного изделия работает только первая линия.'));
    if(n.recipe)host.append(create('p','recipe-source',n.recipe));
    const duration=batchView?.time?.rows?.find(r=>r.id===n.id);
    if(duration&&duration.type!=='pass')host.append(button((duration.stopped?'Нет вращения':B.prettyTime(duration.span))+' · Настроить время',()=>B.openDialog(batchContext,'time',n.id),'secondary-button'));
    if(n.type==='process'&&!d.kinetic)host.append(button('Заполнить по рецепту',()=>window.StudioRecipeUI.stage(n,change),'secondary-button'));
    if(!d.kinetic){
      for(const [side,label]of [['inputs','Входы'],['outputs','Выходы']]){
        const group=section(label,()=>change(()=>{n[side].push(F.newPort(n[side]));}));
        for(const p of n[side])endpoint(group,n,side,p);
        if(!n[side].length)group.append(help('Нет позиций'));
      }
      host.append(button('+ Следующий этап',()=>stageDialog(n.id),'text-button'));
    }
    attachBlock(n);
    const notes=section('Описание');
    field(notes,'Заметки',n.notes,v=>change(()=>{n.notes=v;},false),{area:true,max:2000});
    notes.append(button('Развернуть входы и выходы',()=>change(()=>{n.reverse=!n.reverse;}),'text-button'));
    notes.append(button('Удалить этап',removeSelection,'text-button danger'));
    listIssues(diagnostics.filter(i=>i.node===n.id&&!n.warning));
  }
  document.addEventListener('keydown',e=>{
    if(!active()||$('#modal').open||window.StudioLoading?.busy()||window.StudioControlUI?.isOpen())return;
    const key=e.code?.startsWith('Key')?e.code.slice(3).toLowerCase():e.key.toLowerCase();
    if((e.ctrlKey||e.metaKey)&&key==='s'){
      e.preventDefault();e.target.blur();e.shiftKey?downloadProject():saveCurrent();return;
    }
    if(['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName))return;
    if(e.ctrlKey||e.metaKey){
      if(['z','y','я','н'].includes(key)){e.preventDefault();undo(key==='y'||key==='н'||e.shiftKey);}
      return;
    }
    if(e.code==='Escape'){stopWalk();cancelGesture();select();}
    else if(e.code==='KeyF')fit();
    else if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();removeSelection();}
    else if(e.code==='Space'&&e.target.tagName!=='BUTTON'){e.preventDefault();if(walk.hidden)setSimulationRunning(!simulationRunning);else toggleWalk();}
    else if(e.code==='Enter'&&e.target.closest('.flow-plug')){e.preventDefault();beginWire(e.target.closest('.flow-plug'));}
  });
  $('#tree-toggle').onclick=treeTab;
  $('#model-tab').onclick=()=>{model();if(panel==='files')$('[data-panel="library"]').click();};
  $('#flow-tab').onclick=tab;$('#plan-tab').onclick=()=>window.StudioRecipeUI.plan();
  $('#trace-model').onclick=traceModel;$('#empty-model').onclick=traceModel;
  $('#empty-recipe').onclick=()=>window.StudioRecipeUI.plan();
  $('#add-node').onclick=$('#empty-add').onclick=()=>stageDialog();
  $('#arrange-flow').onclick=layout;$('#undo-flow').onclick=()=>undo();$('#redo-flow').onclick=()=>undo(true);
  $('#delete-flow-part').onclick=removeSelection;
  $('#flow-minus').onclick=()=>zoomAt(1/1.2);$('#flow-plus').onclick=()=>zoomAt(1.2);
  $('#fit-flow').onclick=fit;$('#diagram-export').onclick=exportSheet;
  $('#flow-checks').onclick=()=>{select();inspector.querySelector('.issue-row')?.scrollIntoView({block:'nearest'});};
  modelTitle.onclick=()=>{if(active())askName(false,true);};
  window.StudioFlowUI={active,network:()=>kineticNetwork,reset,model,open,append,renderTree,refreshExports,sync,update,editMenu,fit};
  sync();
})();

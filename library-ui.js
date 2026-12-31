/* Resource library UI. The web preview retains its bundled starter catalog. */
(()=>{
  const loading=window.StudioLoading;
  let resourceJob=null;
  let library=null,pendingVersion=null,failedVersion=null,epoch=0,lastFilter='',page=48;
  const statuses={unloaded:'Загрузка',ready:'Модель готова',partial:'Частично',unsupported:'Нет модели',missing:'Нет мода'};
  const names={axis_along_first:'Первая ось',flipped:'Отразить',target:'Крепление',facing:'Направление',horizontal_facing:'Направление',axis:'Ось',half:'Половина',shape:'Форма',type:'Тип',waterlogged:'В воде',powered:'Питание',open:'Открыт',lit:'Освещение',part:'Часть',slope:'Наклон',casing:'Корпус',mode:'Режим',attachment:'Крепление',east:'Соединение: восток',west:'Соединение: запад',north:'Соединение: север',south:'Соединение: юг',up:'Соединение: верх',down:'Соединение: низ'};
  const values={left:'Левая половина',right:'Правая половина',floor:'Пол',wall:'Стена',ceiling:'Потолок',north:'Север',south:'Юг',east:'Восток',west:'Запад',up:'Вверх',down:'Вниз',true:'Да',false:'Нет',bottom:'Низ',top:'Верх',single:'Одиночный',straight:'Прямой',horizontal:'Горизонтально',vertical:'Вертикально',middle:'Середина',start:'Начало',end:'Конец',pulley:'Шкив',upward:'Вверх под 45°',downward:'Вниз под 45°',sideways:'Боковой',pulling:'Приём',pushing:'Выдача',retracted:'Убран',extended:'Выдвинут'};
  function element(tag,className,text){const node=document.createElement(tag);if(className)node.className=className;if(text!=null)node.textContent=text;return node;}
  const modNames=['аддон','аддона','аддонов'];
  const normalize=value=>value.trim().toLocaleLowerCase('ru').replaceAll('ё','е').replace(/[_-]/g,' ');
  const actualCount=(n,forms)=>forms[n%10===1&&n%100!==11?0:n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?1:2];
  const versionFor=data=>data?.mods.find(m=>m.id==='create')?.version?.replace(/\$\{.*?\}/g,'')||'';
  function resetDefinitions(rows){
    for(const key of Object.keys(byKey))delete byKey[key];
    AXIAL_BLOCKS.clear();for(const key of ['gear','largegear','shaft'])AXIAL_BLOCKS.add(key);
    for(const def of Object.values(builtinBlocks))byKey[def.key]={...def,status:'missing'};
    catalog.splice(0,catalog.length,...rows);
    for(const def of catalog){
      byKey[def.key]=def;
      if(def.properties?.axis?.some(a=>['x','y','z'].includes(a)))AXIAL_BLOCKS.add(def.key);
    }
    registerMissingBlocks();
    if(!byKey[activeBlock]||byKey[activeBlock].status==='missing'&&selectedId==null){
      activeBlock=byKey.press.status!=='missing'?'press':catalog[0]?.key||'press';setTool('select');
    }
    placementProperties={...byKey[activeBlock]?.defaultState};placementManualProperties=[];placementAxisOverride=null;placementAutoConnect=true;
    for(const b of blocks){
      const def=byKey[b.key];if(!def)continue;
      if(AXIAL_BLOCKS.has(b.key))b.axis=b.axis||b.properties?.axis||def.defaultState?.axis||'y';
      const facing=def.properties?.facing?'facing':def.properties?.horizontal_facing?'horizontal_facing':null;
      if(facing&&b.rotation&&!b.properties?.[facing]){
        b.properties={...b.properties,[facing]:['north','east','south','west'][b.rotation]};b.rotation=0;
      }
    }
    lastFilter='';modFilter='all';$('#mod-filter').value='all';
    $$('#library-content [data-mod]').forEach(button=>button.classList.toggle('active',button.dataset.mod==='all'));
  }
  function prepareProfile(version){
    if(library?.version===version)return;
    if(!library&&!pendingVersion)return;
    ++epoch;pendingVersion=null;library=null;failedVersion=null;
    renderer3d?.useLibrary(null);resetDefinitions(Object.values(builtinBlocks).map(b=>({...b})));
    const select=$('#mod-filter');select.replaceChildren(new Option('Все моды','all'),new Option('Minecraft','minecraft'),new Option('Create','create'));
    $('#import-report').hidden=true;
  }
  function apply(summary,enableAll=false,mark=true){
    if(summary.version!==profile.minecraft)return;
    library=summary;pendingVersion=null;failedVersion=null;
    const rows=summary.catalog.filter(b=>!['minecraft:air','minecraft:cave_air','minecraft:void_air'].includes(b.id));
    resetDefinitions(rows);
    if(enableAll)profile.enabledMods=undefined;
    profile.create=versionFor(summary);
    profile.addons=summary.mods.filter(m=>!['create','minecraft'].includes(m.id)&&(!profile.enabledMods||profile.enabledMods.includes(m.id))).map(m=>m.id);
    renderer3d?.useLibrary(summary,(id,properties)=>window.studioDesktop.resolveBlock({libraryId:summary.id,id,properties}));
    const select=$('#mod-filter');select.replaceChildren(new Option('Все моды','all'));
    for(const mod of summary.mods.filter(m=>m.count))select.add(new Option(mod.name+' ('+mod.count+')',mod.id));
    select.value=modFilter;
    $('#library-summary').textContent='Блоков: '+catalog.length.toLocaleString('ru')+' · Модов: '+summary.mods.length;
    const inferred=summary.production?.inferredTags?.length||0;
    $('#import-report').hidden=!summary.errors.length&&!inferred;
    $('#import-report').textContent=summary.errors.length?'Отчёт · '+summary.errors.length+' замечаний':'Общие теги · '+inferred;
    $('#resource-guide').hidden=summary.mods.some(m=>m.id==='create')&&summary.mods.some(m=>m.id==='minecraft');
    if(!$('#resource-guide').hidden)$('#resource-guide p').textContent='Для всех моделей нужны клиент Minecraft и Create выбранной версии.';
    $('#status-message').textContent='Библиотека готова';
    refresh(mark);renderCatalog();
  }
  async function ensureProfile(version){
    if(!window.studioDesktop?.openResources){$('#library-summary').textContent='Учебный набор · без JAR';return;}
    if(library?.version===version||pendingVersion===version||failedVersion===version)return;
    prepareProfile(version);
    const job=resourceJob=loading.begin('Загрузка сборки · '+version,{blocks});
    const request=++epoch;pendingVersion=version;$('#resource-guide').hidden=true;$('#library-summary').textContent='Читаю каталог сборки…';
    try{
      const summary=await window.studioDesktop.openResources(version);
      if(request===epoch&&profile.minecraft===version){apply(summary,false,false);await loading.ready(job,blocks);}
    }catch(error){
      job.cancel();if(request!==epoch)return;
      pendingVersion=null;failedVersion=version;
      $('#resource-guide').hidden=false;$('#resource-guide p').textContent='Доступны пробные линии пресса и пилы. '+errorText(error);
      $('#library-summary').textContent='Учебный набор · '+version;$('#status-message').textContent='Учебные модели и рецепты · без JAR';
      renderCatalog();
    }finally{job.finish();if(resourceJob===job)resourceJob=null;}
  }
  async function importResources(mode,version=profile.minecraft){
    if(!window.studioDesktop?.importResources)return showError('Импорт JAR доступен в Windows-приложении.');
    const button=$('#import-jars'),origin=projectId,menu=$('#choose-jars');
    let job;
    const start=()=>job=resourceJob=loading.begin('Импорт ресурсов · '+version,{blocks});
    const unsubscribe=window.studioDesktop.onSelectionConfirmed?.(action=>{if(action==='resources')start();});
    button.disabled=true;for(const b of $$('#modal-body button'))b.disabled=true;
    try{
      const summary=await window.studioDesktop.importResources({version,mode});
      if(!summary||origin!==projectId){job?.cancel();return;}
      if(!job)start();
      ++epoch;
      if(profile.minecraft!==version)profile=Projects.projectProfile({minecraft:version});
      apply(summary,true);await loading.ready(job,blocks);
      if(menu?.isConnected)closeModal();
      toast('Импортировано '+catalog.length.toLocaleString('ru')+' '+plural(catalog.length)+' · модов '+summary.mods.length);
    }catch(error){job?.cancel();showError(error);}
    finally{
      unsubscribe?.();job?.finish();if(resourceJob===job)resourceJob=null;
      button.disabled=false;
      if(menu?.isConnected)for(const b of $$('#modal-body button'))b.disabled=false;
      $('#library-summary').textContent=library?'Блоков: '+catalog.length.toLocaleString('ru')+' · Модов: '+library.mods.length:'Подключи JAR Minecraft и Create';
    }
  }
  function importMenu(version=profile.minecraft){
    if(typeof version!=='string')version=profile.minecraft;
    showModal('Ресурсы сборки',`<p class="modal-description">Выбери файлы для Minecraft <strong>${version}</strong>. Добавь клиентский JAR игры для базовых текстур и JAR Create для механизмов.</p>
      <button class="project-item" id="choose-jars"><strong>Добавить файлы .jar</strong><small>Клиент, Create и аддоны. Можно выбрать несколько файлов.</small></button>
      <button class="project-item" id="choose-mods"><strong>Подключить папку сборки или mods</strong><small>Заменит набор модов этой версии. Клиент игры сохранится.</small></button>
      <div class="modal-note">Редактор читает модели, текстуры, переводы и рецепты локально. Код модов не запускается. Не все игровые рендереры поддерживаются.</div>
      <p class="value-help" id="import-progress" aria-live="polite"></p>`,'БИБЛИОТЕКА · '+version);
    $('#choose-jars').onclick=()=>importResources('jars',version);$('#choose-mods').onclick=()=>importResources('folder',version);
  }
  const iconQueue=[];let iconFrame=false;
  function queueIcon(canvas,key,orientation){iconQueue.push({canvas,key,orientation});if(!iconFrame){iconFrame=true;requestAnimationFrame(drawQueuedIcons);}}
  function drawQueuedIcons(){let drawn=0;while(iconQueue.length&&drawn<3){const item=iconQueue.shift();if(!item.canvas.isConnected)continue;renderIcon(item.canvas,item.key,180,140,item.orientation);drawn++;}iconFrame=!!iconQueue.length;if(iconFrame)requestAnimationFrame(drawQueuedIcons);}
  function renderCatalog(){
    const query=$('#search').value.toLocaleLowerCase('ru'),signature=JSON.stringify([query,modFilter,categoryFilter,profile.enabledMods,library?.id]);if(signature!==lastFilter){page=48;lastFilter=signature;}
    const enabled=profile.enabledMods&&new Set(profile.enabledMods),words=normalize(query).split(/\s+/);
    const visible=catalog.filter(b=>!library||!enabled||enabled.has(b.mod));
    const items=visible.filter(b=>(modFilter==='all'||b.mod===modFilter)&&(categoryFilter==='all'||b.category===categoryFilter)&&words.every(part=>normalize(b.name+' '+b.id+' '+(b.modName||'')).includes(part)));
    $('.categories [data-category="all"] span').textContent=visible.length;
    if(panel==='library')$('#total-count').textContent=visible.length;
    if(query.trim())items.sort((a,b)=>Number(b.id.endsWith(':'+query)||normalize(b.name)===normalize(query))-Number(a.id.endsWith(':'+query)||normalize(a.name)===normalize(query)));
    const grid=$('#block-grid');renderer3d?.forgetIcons?.(grid);grid.replaceChildren();iconQueue.length=0;const fragment=document.createDocumentFragment();
    for(const def of items.slice(0,page)){
      const card=element('button','block-card'+(activeBlock===def.key?' active':''));card.dataset.blockKey=def.key;card.title=`${def.name}\n${def.id}\n${def.modName||def.mod}${def.status==='unsupported'?'\nНужен адаптер модели':''}`;
      const canvas=document.createElement('canvas');canvas.width=180;canvas.height=140;const label=element('span','block-name',def.name),mod=element('span','block-mod',def.modName||def.mod);card.append(canvas,label,mod);
      if(['unsupported','partial','missing'].includes(def.status))card.append(element('span','model-badge '+def.status,def.status==='partial'?'!':'?'));
      card.onclick=()=>{activeBlock=def.key;selectedId=null;placementAxisOverride=null;placementProperties={...def.defaultState};placementManualProperties=[];placementAutoConnect=true;setTool(def.id==='create:belt'?'belt':'build');$$('.block-card').forEach(el=>el.classList.toggle('active',el.dataset.blockKey===def.key));updateSelection();};fragment.append(card);queueIcon(canvas,def.key,{properties:def.defaultState});
    }
    if(!items.length)fragment.append(element('div','no-results','Блоки не найдены. Проверь фильтр модов и название.'));
    if(items.length>page){const more=element('button','catalog-more',`Показать ещё · ${Math.min(page,items.length)} / ${items.length}`);more.onclick=()=>{page+=48;renderCatalog();};fragment.append(more);}
    grid.append(fragment);$('#result-count').textContent=`${items.length.toLocaleString('ru')} ${plural(items.length)}`;$('#catalog-label').textContent=({all:'Все блоки',kinetics:'Кинетика',logistics:'Логистика',building:'Строительство'})[categoryFilter];$('#mod-filter').value=modFilter;
  }
  function updateProperties(selected,def){
    const options=def.properties||{},state={...def.defaultState,...(selected?.properties||placementProperties)},target=$('#block-state-fields');target.replaceChildren();
    const autoKeys=window.StudioBehavior.automaticKeys(def),manual=selected?.manualProperties||placementManualProperties,auto=selected?selected.autoConnect!==false:placementAutoConnect;
    $('#auto-connect').checked=auto;$('.auto-connect-row').hidden=!autoKeys.length;$('#reset-auto-state').hidden=!autoKeys.length;$('#auto-state-hint').hidden=!autoKeys.length;$('#auto-state-hint').textContent=auto?'Соседи обновляются при установке, переносе и удалении. Ручной выбор закрепляет отдельное соединение.':'Соединения задаются вручную.';
    $('#auto-connect').onchange=e=>{if(selected){snapshot();selected.autoConnect=e.target.checked;refresh();}else{placementAutoConnect=e.target.checked;updateSelection();invalidate();}};
    $('#reset-auto-state').onclick=()=>{if(selected){snapshot();selected.manualProperties=[];selected.autoConnect=true;refresh();}else{placementManualProperties=[];placementAutoConnect=true;placementProperties={...placementProperties,...Object.fromEntries(autoKeys.map(k=>[k,def.defaultState[k]]))};updateSelection();invalidate();}};
    $('#block-state-section').hidden=!Object.keys(options).some(key=>key!=='axis'||!AXIAL_BLOCKS.has(def.key));const facing=options.facing||options.horizontal_facing;$('#direction-row').hidden=!!library||AXIAL_BLOCKS.has(def.key)||!!facing;
    for(const [key,allowed]of Object.entries(options)){
      if(key==='axis'&&AXIAL_BLOCKS.has(def.key))continue;const row=element('label','property-row'),label=element('span',null,(names[key]||key)+(autoKeys.includes(key)&&manual.includes(key)?' · вручную':'')),select=document.createElement('select');select.setAttribute('aria-label','Состояние: '+key);select.disabled=!!selected?.settings?.belt&&['facing','slope','part'].includes(key);for(const value of allowed)select.add(new Option(values[value]||value,value));select.value=state[key]??allowed[0];
      select.onchange=()=>{if(selected){snapshot();selected.properties={...selected.properties,[key]:select.value};selected.manualProperties=[...new Set([...(selected.manualProperties||[]),key])];selected.rotation=0;refresh();}else{placementProperties={...placementProperties,[key]:select.value};placementManualProperties=[...new Set([...placementManualProperties,key])];updateSelection();invalidate();}};row.append(label,select);target.append(row);
    }
    const recipe=renderer3d?.externalRecipes?.get(renderer3d.recipeKey(def.key,renderer3d.externalState(selected||{key:def.key,axis:placementAxisOverride||def.defaultState?.axis,properties:placementProperties})));const status=recipe?.status||def.status||'ready';$('#model-support').textContent=library?(statuses[status]||'Ожидает загрузки'):(status==='missing'?'Нет модели':'Учебная модель');$('#model-support').className='support-status '+status;
    $('#model-warning').textContent=recipe?.warnings?.join('\n')||(['unsupported','missing'].includes(status)?'Этот блок требует отдельного адаптера или отсутствующих ресурсов. Условная модель в сцене сохраняет его положение.':'');$('#model-warning').hidden=!$('#model-warning').textContent;
  }
  function rotateState(block){const def=byKey[block.key],property=def.properties?.facing?'facing':def.properties?.horizontal_facing?'horizontal_facing':null;if(!property)return false;const allowed=def.properties[property],cycle=['north','east','south','west','up','down'].filter(v=>allowed.includes(v)),current=block.properties?.[property]||def.defaultState[property];block.properties={...block.properties,[property]:cycle[(cycle.indexOf(current)+1)%cycle.length]};block.rotation=0;return true;}
  function showProfile(){
    showModal('Профиль и моды',`<div class="modal-columns"><label class="modal-field">Minecraft<select id="library-mc"><option>1.20.1</option><option>1.21.1</option></select></label><label class="modal-field">Create<input id="library-create" readonly></label></div>
      <p class="modal-description">Выбери моды для каталога. Скрытые блоки остаются в конструкции и в экспорте.</p>
      <label class="modal-field"><input type="search" id="mods-search" placeholder="Поиск по названию или ID мода" aria-label="Найти мод"></label>
      <div class="mods-actions"><span id="mods-count"></span><button class="text-button" id="mods-all">Все</button><button class="text-button" id="mods-base">Игра и Create</button></div>
      <div id="profile-mods" class="profile-mods"></div><button class="secondary-button" id="profile-import">Добавить JAR / сборку</button>
      <div class="modal-actions"><button class="secondary-button" id="library-cancel">Отмена</button><button class="primary-button" id="library-apply">Применить</button></div>`,'РЕСУРСЫ ПРОЕКТА');
    $('#modal').classList.add('profile-dialog');
    const select=$('#library-mc'),search=$('#mods-search'),holder=$('#profile-mods'),ok=$('#library-apply'),count=$('#mods-count');
    select.value=profile.minecraft;let candidate=null,number=0,mods=[],enabled=new Set();const drafts=new Map();
    function counts(){
      count.textContent='Выбрано '+enabled.size+' из '+mods.length;
      ok.disabled=!enabled.size&&!!mods.length;
    }
    function render(){
      const q=normalize(search.value);holder.replaceChildren();
      for(const mod of mods.filter(m=>normalize(m.name+' '+m.id).includes(q))){
        const row=element('label','addon-option'),box=document.createElement('input');box.type='checkbox';box.value=mod.id;box.checked=enabled.has(mod.id);
        const text=element('span',null,mod.name);text.append(element('small',null,mod.id+' · '+mod.count+' '+plural(mod.count)+(mod.recipes?' · рецептов '+mod.recipes:'')+(mod.version&&!mod.version.includes('$')?' · '+mod.version:'')));
        box.onchange=()=>{box.checked?enabled.add(mod.id):enabled.delete(mod.id);counts();};
        row.append(box,text);holder.append(row);
      }
      if(!holder.children.length)holder.append(element('p','value-help',!mods.length?'Подключи локальные JAR для выбранной версии.':'Нет совпадений.'));
      counts();
    }
    async function load(){
      const token=++number,version=select.value;
      const job=resourceJob=loading.begin('Профиль · '+version,{blocks});
      ok.disabled=true;candidate=null;mods=[];count.textContent='';holder.textContent='Читаю ресурсы…';search.value='';$('#library-create').value='…';
      try{
        const result=version===library?.version?library:await window.studioDesktop?.openResources(version);
        if(token!==number||!holder.isConnected)return;
        candidate=result;mods=candidate?.mods||[];
      }catch(error){job.cancel();if(token!==number||!holder.isConnected)return;holder.textContent=errorText(error);}finally{job.finish();if(resourceJob===job)resourceJob=null;}
      const defaults=version===profile.minecraft?profile.enabledMods:undefined;
      enabled=drafts.get(version)||new Set(mods.filter(m=>!defaults||defaults.includes(m.id)).map(m=>m.id));drafts.set(version,enabled);
      $('#library-create').value=versionFor(candidate)||'Не подключён';render();
    }
    select.onchange=load;search.oninput=render;
    $('#mods-all').onclick=()=>{for(const m of mods)enabled.add(m.id);render();};
    $('#mods-base').onclick=()=>{enabled.clear();for(const m of mods)if(['minecraft','create'].includes(m.id))enabled.add(m.id);render();};
    $('#library-cancel').onclick=closeModal;$('#profile-import').onclick=()=>importMenu(select.value);
    ok.onclick=()=>{
      const version=select.value;
      if(!candidate){importMenu(version);return;}
      ++epoch;profile=Projects.projectProfile({minecraft:version,stress:version===profile.minecraft?profile.stress:undefined,enabledMods:enabled.size===mods.length?undefined:[...enabled]});
      closeModal();
      if(library?.id===candidate.id){
        profile.create=versionFor(candidate);profile.addons=mods.filter(m=>enabled.has(m.id)&&!['minecraft','create'].includes(m.id)).map(m=>m.id);
        modFilter='all';$('#reset-filter').click();refresh();
      }else{apply(candidate);loading.scene('Смена сборки',blocks);}
    };
    load();
  }
  window.StudioLibraryUI={ensureProfile,prepareProfile,renderCatalog,showProfile,updateProperties,rotateState,summary:version=>library?.version===version?library:null};
  $('#resource-connect').onclick=importMenu;$('#import-jars').onclick=importMenu;$('#mod-filter').onchange=e=>{modFilter=e.target.value;$$('[data-mod]').forEach(b=>b.classList.toggle('active',b.dataset.mod===modFilter));renderCatalog();};
  $('#import-report').onclick=()=>{showModal('Отчёт импорта','<p class="modal-description">Сведения о подключённых ресурсах</p><pre class="resource-report" id="report-text"></pre>');const tags=library?.production?.inferredTags||[];
    const message=tags.length?'Без полного набора тегов загрузчика для этих групп выбраны базовые предметы Minecraft. Подключи JAR загрузчика с данными тегов, чтобы учесть другие варианты.\n\n'+tags.join('\n')+'\n\n':'';
    $('#report-text').textContent=message+(library?.errors.length?JSON.stringify(library.errors,null,2):'');};
  document.addEventListener('studio-library-model',event=>{const def=byKey[event.detail.key];if(!def)return;if(def){def.status=event.detail.status;def.warnings=event.detail.warnings;}const selected=blocks.find(b=>b.id===selectedId);if((selected?.key||activeBlock)===event.detail.key)updateProperties(selected,byKey[event.detail.key]);for(const card of $$('.block-card'))if(card.dataset.blockKey===event.detail.key){card.querySelector('.model-badge')?.remove();if(['partial','unsupported'].includes(event.detail.status))card.append(element('span','model-badge '+event.detail.status,event.detail.status==='partial'?'!':'?'));}});
  window.studioDesktop?.onResourceProgress(progress=>{
    if(progress.phase==='recipes'){resourceJob?.step(.68,'Читаем рецепты аддонов…');return;}
    if(progress.phase==='catalog'){resourceJob?.step(.5,'Собираем каталог блоков…');return;}
    resourceJob?.step(.05+.41*progress.current/progress.total,'Архивы '+progress.current+' / '+progress.total+' · '+progress.file);
    $('#library-summary').textContent=`Читаю архивы: ${progress.current} / ${progress.total}`;$('#status-message').textContent=progress.file;if($('#import-progress'))$('#import-progress').textContent='Читаю '+progress.current+' из '+progress.total+' · '+progress.file;});
  renderCatalog();ensureProfile(profile.minecraft);
})();

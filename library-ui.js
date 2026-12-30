/* Resource library UI. The web preview retains its bundled starter catalog. */
(()=>{
  let library=null,pendingVersion=null,failedVersion=null,epoch=0,lastFilter='',page=48;
  const statuses={unloaded:'Загрузка',ready:'Модель готова',partial:'Частично',unsupported:'Нет модели',missing:'Нет мода'};
  const names={facing:'Направление',horizontal_facing:'Направление',axis:'Ось',half:'Половина',shape:'Форма',type:'Тип',waterlogged:'В воде',powered:'Питание',open:'Открыт',lit:'Освещение',part:'Часть',slope:'Наклон',casing:'Корпус',mode:'Режим',attachment:'Крепление',east:'Соединение: восток',west:'Соединение: запад',north:'Соединение: север',south:'Соединение: юг',up:'Соединение: верх',down:'Соединение: низ'};
  const values={north:'Север',south:'Юг',east:'Восток',west:'Запад',up:'Вверх',down:'Вниз',true:'Да',false:'Нет',bottom:'Низ',top:'Верх',single:'Одиночный',straight:'Прямой',horizontal:'Горизонтально',vertical:'Вертикально',middle:'Середина',start:'Начало',end:'Конец',pulley:'Шкив',upward:'Вверх под 45°',downward:'Вниз под 45°',sideways:'Боковой',pulling:'Приём',pushing:'Выдача',retracted:'Убран',extended:'Выдвинут'};
  function element(tag,className,text){const node=document.createElement(tag);if(className)node.className=className;if(text!=null)node.textContent=text;return node;}
  function apply(summary,enableAll=false){
    library=summary;pendingVersion=null;failedVersion=null;
    const rows=summary.catalog.filter(b=>!['minecraft:air','minecraft:cave_air','minecraft:void_air'].includes(b.id));catalog.splice(0,catalog.length,...rows);for(const def of catalog){byKey[def.key]=def;if(def.properties.axis?.some(a=>['x','y','z'].includes(a)))AXIAL_BLOCKS.add(def.key);}
    for(const block of blocks){const def=byKey[block.key];if(!def)continue;if(AXIAL_BLOCKS.has(block.key))block.axis=block.axis||block.properties?.axis||def.defaultState?.axis||'y';const facing=def.properties?.facing?'facing':def.properties?.horizontal_facing?'horizontal_facing':null;if(facing&&block.rotation&&!block.properties?.[facing]){block.properties={...block.properties,[facing]:['north','east','south','west'][block.rotation]};block.rotation=0;}}
    profile.addons=summary.mods.filter(m=>!['create','minecraft'].includes(m.id)).map(m=>m.id);if(enableAll)profile.enabledMods=summary.mods.map(m=>m.id);
    const create=summary.mods.find(m=>m.id==='create');if(create?.version&&!create.version.includes('${'))profile.create=create.version;
    renderer3d?.useLibrary(summary,(id,properties)=>window.studioDesktop.resolveBlock({libraryId:summary.id,id,properties}));
    const select=$('#mod-filter');select.replaceChildren(new Option('Все моды','all'));for(const mod of summary.mods)select.add(new Option(`${mod.name} (${mod.count})`,mod.id));if(!summary.mods.some(m=>m.id===modFilter))modFilter='all';select.value=modFilter;
    $('#library-summary').textContent=`Блоков: ${catalog.length.toLocaleString('ru')} · Модов: ${summary.mods.length}`;
    $('#import-report').hidden=!summary.errors.length;$('#import-report').textContent=`Отчёт: ${summary.errors.length} замечаний`;
    $('.categories [data-category="all"] span').textContent=catalog.length;
    $('#total-count').textContent=catalog.length;$('#model-source').textContent='Ресурсы из JAR · архивов: '+summary.files.length;
    $('#status-profile').textContent=`Minecraft ${profile.minecraft} · Create ${profile.create}`;lastFilter='';refresh();renderCatalog();
    $('#model-source').textContent='Ресурсы из JAR · архивов: '+summary.files.length;
  }
  async function ensureProfile(version){
    if(!window.studioDesktop?.openResources||library?.version===version||pendingVersion===version||failedVersion===version)return;
    const request=++epoch;pendingVersion=version;library=null;renderer3d?.useLibrary(null);$('#library-summary').textContent='Читаю каталог сборки…';
    try{const summary=await window.studioDesktop.openResources(version);if(request===epoch)apply(summary);}catch(error){if(request!==epoch)return;pendingVersion=null;failedVersion=version;$('#library-summary').textContent='Импортируй JAR или папку сборки';$('#status-message').textContent=error.message;}
  }
  async function importResources(mode){
    if(!window.studioDesktop?.importResources)return toast('Импорт JAR доступен в Windows-приложении');
    const button=$('#import-jars');button.disabled=true;
    try{const summary=await window.studioDesktop.importResources({version:profile.minecraft,mode});if(summary){++epoch;apply(summary,true);closeModal();toast(`Импортировано: ${summary.catalog.length.toLocaleString('ru')} блоков из ${summary.mods.length} модов`);}}
    catch(error){toast(error.message);}finally{button.disabled=false;}
  }
  function importMenu(){showModal('Ресурсы сборки','<p class="modal-description">Добавь JAR аддонов Create и любых других модов. Для общих моделей и текстур нужен также клиентский JAR Minecraft.</p><button class="project-item" id="choose-jars"><strong>Добавить файлы .jar</strong><small>Можно выбрать сразу несколько модов</small></button><button class="project-item" id="choose-mods"><strong>Импортировать папку сборки / mods</strong><small>Прочитать все моды выбранной сборки</small></button><div class="modal-note">Обычные JSON-модели, составные блоки и OBJ читаются автоматически. Блоки с отдельным игровым рендерером отмечаются в каталоге. Установка мода в игру не требуется.</div>','БИБЛИОТЕКА РЕСУРСОВ');$('#choose-jars').onclick=()=>importResources('jars');$('#choose-mods').onclick=()=>importResources('folder');}
  const iconQueue=[];let iconFrame=false;
  function queueIcon(canvas,key,orientation){iconQueue.push({canvas,key,orientation});if(!iconFrame){iconFrame=true;requestAnimationFrame(drawQueuedIcons);}}
  function drawQueuedIcons(){let drawn=0;while(iconQueue.length&&drawn<3){const item=iconQueue.shift();if(!item.canvas.isConnected)continue;renderIcon(item.canvas,item.key,180,140,item.orientation);drawn++;}iconFrame=!!iconQueue.length;if(iconFrame)requestAnimationFrame(drawQueuedIcons);}
  function renderCatalog(){
    const query=$('#search').value.toLocaleLowerCase('ru'),signature=JSON.stringify([query,modFilter,categoryFilter,profile.enabledMods,library?.id]);if(signature!==lastFilter){page=48;lastFilter=signature;}
    const enabled=profile.enabledMods;const items=catalog.filter(b=>(!enabled||enabled.includes(b.mod))&&(modFilter==='all'||b.mod===modFilter)&&(categoryFilter==='all'||b.category===categoryFilter)&&`${b.name} ${b.id} ${b.modName||''}`.toLocaleLowerCase('ru').includes(query));
    const grid=$('#block-grid');grid.replaceChildren();iconQueue.length=0;const fragment=document.createDocumentFragment();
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
    $('#block-state-section').hidden=!Object.keys(options).some(key=>key!=='axis'||!AXIAL_BLOCKS.has(def.key));const facing=options.facing||options.horizontal_facing;$('#direction-row').hidden=AXIAL_BLOCKS.has(def.key)||!!facing;
    for(const [key,allowed]of Object.entries(options)){
      if(key==='axis'&&AXIAL_BLOCKS.has(def.key))continue;const row=element('label','property-row'),label=element('span',null,(names[key]||key)+(autoKeys.includes(key)&&manual.includes(key)?' · вручную':'')),select=document.createElement('select');select.setAttribute('aria-label','Состояние: '+key);select.disabled=!!selected?.settings?.belt&&['facing','slope','part'].includes(key);for(const value of allowed)select.add(new Option(values[value]||value,value));select.value=state[key]??allowed[0];
      select.onchange=()=>{if(selected){snapshot();selected.properties={...selected.properties,[key]:select.value};selected.manualProperties=[...new Set([...(selected.manualProperties||[]),key])];selected.rotation=0;refresh();}else{placementProperties={...placementProperties,[key]:select.value};placementManualProperties=[...new Set([...placementManualProperties,key])];updateSelection();invalidate();}};row.append(label,select);target.append(row);
    }
    const recipe=renderer3d?.externalRecipes?.get(renderer3d.recipeKey(def.key,renderer3d.externalState(selected||{key:def.key,axis:placementAxisOverride||def.defaultState?.axis,properties:placementProperties})));const status=recipe?.status||def.status||'ready';$('#model-support').textContent=library?(statuses[status]||'Ожидает загрузки'):'Стартовый набор';$('#model-support').className='support-status '+status;
    $('#model-warning').textContent=recipe?.warnings?.join('\n')||(['unsupported','missing'].includes(status)?'Этот блок требует отдельного адаптера или отсутствующих ресурсов. Контур в сцене сохраняет его положение.':'');$('#model-warning').hidden=!$('#model-warning').textContent;
    window.updateKineticInspector?.(selected,def);
  }
  function rotateState(block){const def=byKey[block.key],property=def.properties?.facing?'facing':def.properties?.horizontal_facing?'horizontal_facing':null;if(!property)return false;const allowed=def.properties[property],cycle=['north','east','south','west','up','down'].filter(v=>allowed.includes(v)),current=block.properties?.[property]||def.defaultState[property];block.properties={...block.properties,[property]:cycle[(cycle.indexOf(current)+1)%cycle.length]};block.rotation=0;return true;}
  function showProfile(){
    showModal('Профиль и моды','<div class="modal-columns"><label class="modal-field">Minecraft<select id="library-mc"><option>1.20.1</option><option>1.21.1</option></select></label><label class="modal-field">Create<input id="library-create" readonly></label></div><p class="modal-description">Выбери моды, блоки которых будут видны в каталоге. Ресурсы зависимостей останутся доступны для моделей.</p><div id="profile-mods" class="profile-mods"></div><button class="secondary-button" id="profile-import">Добавить JAR / сборку</button><div class="modal-note">Отображаются статические состояния блоков. Рецепты, поведение механизмов и симуляция из кода модов не импортируются.</div><div class="modal-actions"><button class="secondary-button" id="library-cancel">Отмена</button><button class="primary-button" id="library-apply">Применить</button></div>','РЕСУРСЫ ПРОЕКТА');
    $('#library-mc').value=profile.minecraft;$('#library-create').value=profile.create;const holder=$('#profile-mods');
    for(const mod of library?.mods||[{id:'minecraft',name:'Minecraft',count:2},{id:'create',name:'Create',count:10}]){const label=element('label','addon-option'),check=document.createElement('input');check.type='checkbox';check.value=mod.id;check.checked=!profile.enabledMods||profile.enabledMods.includes(mod.id);const text=element('span',null,mod.name);text.append(element('small',null,`${mod.count} блоков${mod.version&&!mod.version.includes('${')?' · '+mod.version:''}`));label.append(check,text);holder.append(label);}
    $('#library-cancel').onclick=closeModal;$('#profile-import').onclick=importMenu;$('#library-apply').onclick=()=>{const version=$('#library-mc').value,enabled=version===profile.minecraft?$$('#profile-mods input:checked').map(i=>i.value):undefined;profile={...profile,minecraft:version,loader:version==='1.20.1'?'Forge':'NeoForge',enabledMods:enabled};closeModal();refresh();renderCatalog();};
  }
  window.StudioLibraryUI={ensureProfile,renderCatalog,showProfile,updateProperties,rotateState,summary:version=>library?.version===version?library:null};
  $('#import-jars').onclick=importMenu;$('#mod-filter').onchange=e=>{modFilter=e.target.value;$$('[data-mod]').forEach(b=>b.classList.toggle('active',b.dataset.mod===modFilter));renderCatalog();};
  $('#import-report').onclick=()=>{showModal('Отчёт импорта','<p class="modal-description">Проблемы чтения архивов и описаний ресурсов:</p><pre class="resource-report" id="report-text"></pre>');$('#report-text').textContent=JSON.stringify(library?.errors||[],null,2);};
  document.addEventListener('studio-library-model',event=>{const def=byKey[event.detail.key];if(def){def.status=event.detail.status;def.warnings=event.detail.warnings;}const selected=blocks.find(b=>b.id===selectedId);if((selected?.key||activeBlock)===event.detail.key)updateProperties(selected,byKey[event.detail.key]);for(const card of $$('.block-card'))if(card.dataset.blockKey===event.detail.key){card.querySelector('.model-badge')?.remove();if(['partial','unsupported'].includes(event.detail.status))card.append(element('span','model-badge '+event.detail.status,event.detail.status==='partial'?'!':'?'));}});
  window.studioDesktop?.onResourceProgress(progress=>{$('#library-summary').textContent=`Читаю архивы: ${progress.current} / ${progress.total}`;$('#status-message').textContent=progress.file;});
  renderCatalog();ensureProfile(profile.minecraft);
})();

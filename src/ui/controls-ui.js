/* In-world value and filter editors; edits are committed only by Apply. */
(()=>{
  const api=window.StudioBlockControls,itemCache=new Map();let generation=0;
  const library=()=>window.StudioLibraryUI?.summary(profile.minecraft);
  async function itemIcon(target,id,token){
    const block=catalog.find(b=>b.id===id);if(block){const canvas=document.createElement('canvas');canvas.width=96;canvas.height=80;target.replaceChildren(canvas);renderIcon(canvas,block.key,96,80,{properties:block.defaultState});return;}
    const summary=library();
    if(!summary){
      const canvas=document.createElement('canvas');canvas.width=canvas.height=64;
      const ctx=canvas.getContext?.('2d');
      if(!ctx||!window.StudioStarter)return;
      ctx.scale(2,2);
      if(window.StudioStarter.drawSampleItem(ctx,id))target.replaceChildren(canvas);
      return;
    }
    if(!window.studioDesktop?.resolveItem)return;const key=summary.id+'|'+id;if(!itemCache.has(key))itemCache.set(key,window.studioDesktop.resolveItem({libraryId:summary.id,id}).catch(()=>null));const result=await itemCache.get(key);if((token==null?target.dataset.item!==id:token!==generation)||!target.isConnected||!result?.texture)return;const img=new Image();img.alt='';img.src=result.texture.uri;target.replaceChildren(img);
  }
  let lastLibrary,lastMods,itemsById=new Map(),items=[],iconFrame=0;
  const iconQueue=[];
  const normalized=s=>s.toLocaleLowerCase('ru').replaceAll('ё','е').replace(/[_-]/g,' ');
  function itemList(){
    const source=library()||catalog;
    if(lastLibrary===source&&lastMods===profile.enabledMods)return items;
    lastLibrary=source;lastMods=profile.enabledMods;itemCache.clear();
    const values=source.items||[...catalog.map(b=>({id:b.id,name:b.name,blockKey:b.key})),
      ...Object.entries(window.StudioStarter.sampleItems).map(([id,name])=>({id,name}))];
    const enabled=source.items&&lastMods?new Set(lastMods):null;
    items=values.filter(v=>!enabled||enabled.has(v.mod)).map(v=>{
      const fallback=window.StudioStarter.sampleItems[v.id];
      const name=fallback&&!/[а-яё]/i.test(v.name)?fallback:v.name;
      return {...v,name,query:normalized(v.name+' '+v.id+' '+(fallback||''))};
    });
    itemsById=new Map(items.map(item=>[item.id,item]));return items;
  }
  function itemName(id){itemList();return itemsById.get(id)?.name||id;}
  function icon(target,id){
    target.dataset.item=id;target.textContent=(itemName(id).split(':').at(-1)||'?').slice(0,1).toUpperCase();
    target.title=itemName(id)+' · '+id;
    iconQueue.push([target,id]);if(!iconFrame)iconFrame=requestAnimationFrame(drawQueued);
  }
  function drawQueued(){
    let drawn=0;
    while(iconQueue.length&&drawn<4){
      const [target,id]=iconQueue.shift();
      if(!target.isConnected||target.dataset.item!==id)continue;
      itemIcon(target,id,null).catch(()=>{});drawn++;
    }
    iconFrame=iconQueue.length?requestAnimationFrame(drawQueued):0;
  }
  function picker({grid,query,more,choose,selected=()=>false,preferred=[],limit=45,accept=()=>true}){
    let page=limit;
    const source=itemList().filter(accept),priority=new Set(preferred);
    const values=[...preferred.map(id=>itemsById.get(id)||{id,name:id,query:normalized(id)}).filter(accept),...source.filter(v=>!priority.has(v.id))];
    function mark(){
      for(const button of grid.querySelectorAll('[data-id]')){
        const active=selected(button.dataset.id);button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));
      }
    }
    function render(){
      const words=normalized(query.value.trim()).split(/\s+/);
      const matches=values.filter(item=>words.every(word=>item.query.includes(word)));
      grid.replaceChildren();
      for(const item of matches.slice(0,page)){
        const button=document.createElement('button');button.className='filter-item-slot';button.type='button';
        button.dataset.id=item.id;button.title=item.name+' · '+item.id;button.setAttribute('aria-label',button.title);
        const tile=document.createElement('span');button.append(tile);icon(tile,item.id);
        button.onclick=()=>{choose(item.id);mark();};grid.append(button);
      }
      if(!matches.length){
        const note=document.createElement('p');note.className='value-help';note.textContent='Ничего не найдено. Можно ввести ID предмета вручную.';grid.append(note);
      }
      more.hidden=matches.length<=page;mark();
    }
    query.oninput=()=>{page=limit;grid.scrollTop=0;render();};
    query.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();grid.querySelector('button')?.click();}};
    more.onclick=()=>{const scroll=grid.scrollTop;page+=limit;render();grid.scrollTop=scroll;};
    render();return {mark,render};
  }
  window.StudioItems={icon,itemName,picker,items:itemList};
  function context(control){const block=blocks.find(b=>b.id===control.id);return block?{block,def:byKey[block.key]}:null;}
  const boardAPI=window.StudioValueBoard;let sheet=null,sheetAbort=null,wheelEdit=null;
  const texture=()=>library()?`studio://app/library-texture/${encodeURIComponent(library().id)}/${encodeURIComponent('create:gui/value_settings')}`:null;
  const countSupported=def=>api.filterSpec(def.id)?.count;
  function closeSheet(){sheetAbort?.abort();sheetAbort=null;sheet?.remove();sheet=null;}
  function open(control,anchor){const ctx=context(control);if(!ctx)return;closeSheet();setTool('select');selectBlock(ctx.block);if(control.kind==='filter'&&!countSupported(ctx.def))return openFilter({...ctx,side:control.side});openSheet(ctx,control.kind,anchor);}
  function openSheet({block,def},kind,anchor={x:innerWidth/2-160,y:innerHeight/2-80}){
    const token=++generation,isSpeed=kind==='speed',hasCount=!isSpeed&&countSupported(def);let rpm=block.kinetics?.rpm??32,filter=api.normalizeFilter(block.settings?.filter),safe=null,board=null;
    sheet=document.createElement('div');sheet.className='create-value-popover';sheet.setAttribute('role','dialog');sheet.setAttribute('aria-label',isSpeed?'Регулятор скорости Create':'Регулятор фильтра Create');sheet.innerHTML='<header><strong id="value-title"></strong><button id="value-close" aria-label="Закрыть регулятор">×</button></header><div class="create-value-top"><button class="filter-large-slot" id="value-item-slot" aria-label="Выбрать предмет фильтра"></button><div><output id="value-readout" aria-live="polite"></output><small id="value-subtitle"></small></div></div><div id="value-board-host"></div><div class="create-direct-row" id="value-direct-row"><span>Точное значение</span><input id="value-direct" type="number" aria-label="Точное значение регулятора"></div><p id="value-report" class="create-value-report"></p><button class="text-button" id="value-safe" hidden></button><footer><span>Колесо — значение · Shift — крупный шаг<br>Отпусти шкалу — сохранить · для колеса нажми ✓</span><button id="value-stop" aria-label="Остановить двигатель">■</button><button id="value-pick-item">Предмет…</button><button id="value-confirm" aria-label="Применить регулятор">✓</button></footer>';document.body.append(sheet);sheet.style.left=Math.max(12,Math.min(anchor.x+18,innerWidth-sheet.offsetWidth-12))+'px';sheet.style.top=Math.max(45,Math.min(anchor.y-70,innerHeight-sheet.offsetHeight-16))+'px';
    const $v=id=>sheet?.querySelector('#'+id);$v('value-title').textContent=isSpeed?'Скорость вращения':'Количество предметов';$v('value-item-slot').hidden=isSpeed;$v('value-pick-item').hidden=isSpeed;$v('value-stop').hidden=!isSpeed;$v('value-board-host').hidden=!isSpeed&&!hasCount;$v('value-direct-row').hidden=!isSpeed&&!hasCount;const input=$v('value-direct');input.min=isSpeed?-256:0;input.max=isSpeed?256:64;
    function paint(){if(!sheet)return;input.value=isSpeed?rpm:filter.count;$v('value-readout').textContent=isSpeed?rpm+' RPM':filter.mode==='any'?'Любое количество':(filter.mode==='exactly'?'Ровно ':'До ')+filter.count;$v('value-subtitle').textContent=isSpeed?(rpm<0?'↶ Отрицательное направление':rpm>0?'↷ Положительное направление':'Двигатель остановлен'):filter.items?api.describeFilter(filter):filter.item||'Любой предмет';const report=$v('value-report');safe=null;if(isSpeed){const draft=blocks.map(b=>b.id===block.id?{...b,kinetics:{...b.kinetics,rpm}}:b),info=window.StudioKinetics.solveKinetics(draft,byKey,profile.stress).blocks.get(block.id);safe=info?.safeRpm;report.textContent=['overspeed','conflict','overloaded'].includes(info?.status)?info.reason:'';}else report.textContent=hasCount?'Верхняя строка — до указанного количества; нижняя — ровно указанное.':'Этот фильтр выбирает тип предмета без настройки количества.';$v('value-safe').hidden=safe==null;$v('value-safe').textContent='Безопасная скорость: '+safe+' RPM';board?.set(isSpeed?boardAPI.motorSetting(rpm):boardAPI.filterSetting(filter),false);}
    function commit(){const target=blocks.find(b=>b.id===block.id);if(!target)return closeSheet();if(isSpeed){if(target.kinetics?.rpm!==rpm){snapshot();target.kinetics={...target.kinetics,rpm};refresh();}}else if(hasCount&&JSON.stringify(target.settings?.filter)!==JSON.stringify(filter)){snapshot();target.settings={...target.settings,filter};refresh();}closeSheet();if(isSpeed)setSimulationRunning(true);invalidate();}
    if(isSpeed||hasCount)board=new boardAPI.ValueBoard($v('value-board-host'),{rows:isSpeed?['↶','↷']:['До','Ровно'],min:isSpeed?1:0,max:isSpeed?256:64,milestone:isSpeed?32:16,setting:isSpeed?boardAPI.motorSetting(rpm):boardAPI.filterSetting(filter),autoCommit:true,texture:texture(),onChange:setting=>{if(isSpeed)rpm=boardAPI.motorValue(setting);else filter={...filter,...boardAPI.filterValue(setting)};paint();},onCommit:commit});
    input.oninput=()=>{const value=Number(input.value),ok=Number.isInteger(value)&&Math.abs(value)<=(isSpeed?256:64)&&(isSpeed||value>=0);$v('value-confirm').disabled=!ok;if(!ok)return;if(isSpeed)rpm=value;else filter={...filter,...boardAPI.filterValue({row:filter.mode==='exactly'?1:0,value})};paint();};$v('value-stop').onclick=()=>{rpm=0;paint();};$v('value-safe').onclick=()=>{rpm=safe;paint();};$v('value-confirm').onclick=commit;$v('value-close').onclick=closeSheet;
    const pick=()=>{const initialFilter=filter;closeSheet();openFilter({block,def,initialFilter});};$v('value-pick-item').onclick=pick;$v('value-item-slot').onclick=pick;if(!isSpeed&&(filter.item||filter.items))itemIcon($v('value-item-slot'),filter.items?'create:filter':filter.item,token);else if(!isSpeed)$v('value-item-slot').textContent='+';
    sheetAbort=new AbortController();document.addEventListener('pointerdown',e=>{if(sheet&&!sheet.contains(e.target))closeSheet();},{capture:true,signal:sheetAbort.signal});document.addEventListener('keydown',e=>{if(!sheet)return;if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();closeSheet();}else if(e.key==='Enter'&&e.target===input){e.preventDefault();e.stopImmediatePropagation();commit();}},{capture:true,signal:sheetAbort.signal});paint();board?.tracks[isSpeed?(rpm<0?0:1):filter.mode==='exactly'?1:0].track.focus();
  }
  function scroll(control,event){const ctx=context(control);if(!ctx||!event.deltaY)return false;const {block,def}=ctx,isSpeed=control.kind==='speed';if(!isSpeed&&!countSupported(def))return false;const filter=api.normalizeFilter(block.settings?.filter);closeSheet();const now=performance.now(),key=block.id+'|'+control.kind;if(!wheelEdit||wheelEdit.key!==key||now-wheelEdit.time>450||wheelEdit.historyLength!==history.length)snapshot();wheelEdit={key,time:now,historyLength:history.length};const step=event.shiftKey?(isSpeed?32:16):1,delta=event.deltaY<0?step:-step;if(isSpeed){const setting=boardAPI.motorSetting(block.kinetics?.rpm??32);setting.value=Math.max(1,Math.min(256,setting.value+delta));block.kinetics={...block.kinetics,rpm:boardAPI.motorValue(setting)};}else{const setting=boardAPI.filterSetting(filter);setting.value=Math.max(0,Math.min(64,setting.value+delta));block.settings={...block.settings,filter:{...filter,...boardAPI.filterValue(setting)}};}refresh();invalidate();requestAnimationFrame(()=>{const rect=scene.getBoundingClientRect();renderer3d?.hoverControl(event.clientX-rect.left,event.clientY-rect.top);showControlHint(control,event);});return true;
  }
  const compass={north:'север',south:'юг',east:'восток',west:'запад'};
  const help={
    'create:mechanical_saw':'Выбери результат распила. Сырьё поступает на пилу лезвием вверх. Сначала показаны доступные результаты из JAR.',
    'create:deployer':'Фильтр ограничивает предмет в руке активатора. Запас для пробы задаётся отдельно.',
    'create:basin':'Фильтр выбирает результат рецепта в чаше. Смешивание и нагрев в пробе не рассчитываются.',
    'create:smart_chute':'Жёлоб забирает выбранные предметы сверху. Режим «Ровно» ждёт полную партию.',
    'create:brass_tunnel':'Каждая сторона хранит собственный фильтр. Нажми на нужную сторону тоннеля, чтобы настроить её отдельно.',
    'create:smart_fluid_pipe':'Выбери ёмкость с жидкостью. Фильтр попадёт в схему, течение жидкости не моделируется.',
    'create:creative_crate':'Ящик выдаёт выбранный предмет без расходования запасов.',
    'create:content_observer':'Наблюдатель проверяет наличие подходящего предмета перед собой.',
    'create:stockpile_switch':'Для подсчёта учитываются только подходящие предметы в соседнем хранилище.',
    'create:mechanical_roller':'Выбери блок для укладки покрытия.',
  };
  function openFilter({block,def,initialFilter,side}){
    closeSheet();++generation;
    const spec=api.filterSpec(def.id);if(!spec)return;
    const directional=spec.sided?side:null;
    const existing=api.normalizeFilter(initialFilter??api.readFilter(block,directional));
    let mode=existing.items?existing.policy:'one',list=existing.items?[...existing.items]:[],item=existing.item;
    let count={mode:existing.mode,count:existing.count};
    showModal(spec.label+(directional?' · '+compass[directional]:''),`
      <div class="filter-board">
        <p id="filter-info" class="value-help"></p>
        <div class="filter-mode" id="filter-mode"><button data-mode="one">Один предмет</button><button data-mode="allow">Разрешить список</button><button data-mode="deny">Исключить список</button></div>
        <div class="filter-board-top"><button class="filter-large-slot" id="filter-selected-slot" aria-label="Выбранный предмет фильтра"></button><div><strong id="filter-selected-name"></strong><small id="filter-selected-id"></small><button class="text-button" id="filter-clear">Очистить выбор</button></div></div>
        <div id="filter-list-slots" class="slot-grid filter-list-slots"></div>
        <label class="modal-field"><input id="filter-item-search" placeholder="Поиск по названию или ID" aria-label="Найти предмет фильтра"></label>
        <div class="filter-item-grid" id="filter-item-grid"></div><button class="text-button" id="filter-more" hidden>Показать ещё</button>
        <div class="inline-id"><input id="filter-custom-id" placeholder="minecraft:iron_ingot" aria-label="ID предмета фильтра"><button class="secondary-button" id="filter-add-id">В список</button></div>
        <div id="filter-count-options"><div id="filter-value-board"></div><p class="value-help" id="filter-amount-hint"></p></div>
        <p class="value-help warning" id="filter-error" hidden></p>
      </div>
      <div class="modal-actions"><button class="secondary-button" id="filter-cancel">Отмена</button><button class="primary-button" id="filter-apply">Применить</button></div>
    `,'ФИЛЬТР · '+def.name);
    $('#modal').classList.add('item-dialog');$('#filter-mode').hidden=spec.single;
    $('#filter-info').textContent=help[def.id]||'Пустая ячейка пропускает любой предмет. Настройка сохраняется в проекте и при экспорте схемы.';
    const error=message=>{$('#filter-error').textContent=message;$('#filter-error').hidden=!message;};
    $('#filter-count-options').hidden=!spec.count;
    function amountHint(){$('#filter-amount-hint').textContent=count.mode==='any'?'Любое количество':(count.mode==='exactly'?'Ровно ':'До ')+count.count+' шт.';}
    if(spec.count)new boardAPI.ValueBoard($('#filter-value-board'),{rows:['До','Ровно'],max:64,milestone:16,setting:boardAPI.filterSetting(existing),texture:texture(),onChange:setting=>{count=boardAPI.filterValue(setting);amountHint();}});
    amountHint();
    const custom=$('#filter-custom-id'),query=$('#filter-item-search');let selection;
    function display(){
      const single=mode==='one',slot=$('#filter-selected-slot'),slots=$('#filter-list-slots');
      for(const b of $$('#filter-mode button')){b.classList.toggle('active',b.dataset.mode===mode);b.setAttribute('aria-pressed',String(b.dataset.mode===mode));}
      $('#filter-selected-name').textContent=single?(item?itemName(item):'Любой предмет'):(mode==='deny'?'Исключить':'Разрешить')+' · '+list.length+' / 18';
      $('#filter-selected-id').textContent=single?item||'Фильтр пуст':'Нажми на предмет, чтобы убрать его из списка';
      slot.dataset.item='';slot.textContent='+';
      if(single&&item)icon(slot,item);else if(!single)icon(slot,'create:filter');
      slots.hidden=single;slots.replaceChildren();$('#filter-add-id').hidden=single;custom.value=single?item||'':'';
      if(!single)for(let i=0;i<18;i++){
        const button=document.createElement('button');button.className='inventory-slot';button.disabled=!list[i];
        if(list[i]){const value=list[i];icon(button,value);button.setAttribute('aria-label','Убрать '+itemName(value));button.onclick=()=>choose(value);}
        slots.append(button);
      }
      selection?.mark();
    }
    function choose(id){
      error('');
      if(!api.validItemId(id)){error('Укажи ID вида minecraft:iron_ingot');return false;}
      if(mode==='one')item=id;
      else if(list.includes(id))list=list.filter(n=>n!==id);
      else if(list.length<18)list.push(id);
      else{error('В списке уже 18 предметов. Убери один, чтобы добавить новый.');return false;}
      display();return true;
    }
    const preferred=[...new Set(transportPreview.processing.recipes.flatMap(recipe=>def.id==='create:mechanical_saw'&&recipe.type==='cutting'?[recipe.result.item]:def.id==='create:deployer'&&recipe.type==='deploying'?recipe.held:[]))];
    selection=picker({query,grid:$('#filter-item-grid'),more:$('#filter-more'),choose,preferred,selected:id=>mode==='one'?item===id:list.includes(id)});
    for(const button of $$('#filter-mode button'))button.onclick=()=>{
      if(mode==='one'&&item&&!list.includes(item)&&list.length<18)list.unshift(item);
      if(button.dataset.mode==='one'&&mode!=='one')item=list[0]||null;
      mode=button.dataset.mode;error('');display();
    };
    $('#filter-add-id').onclick=()=>choose(custom.value.trim());
    custom.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(mode==='one')$('#filter-apply').click();else choose(custom.value.trim());}};
    custom.oninput=()=>{if(mode==='one'){item=custom.value.trim()||null;selection.mark();}};
    $('#filter-clear').onclick=()=>{list=[];item=null;error('');display();};
    $('#filter-selected-slot').onclick=()=>query.focus();
    $('#filter-cancel').onclick=closeModal;
    $('#filter-apply').onclick=()=>{
      const target=blocks.find(b=>b.id===block.id);if(!target)return closeModal();
      try{
        if(mode!=='one'&&custom.value.trim()&&!list.includes(custom.value.trim())&&!choose(custom.value.trim()))return;
        if(mode!=='one'&&!list.length)mode='one',item=null;
        const filter=api.normalizeFilter({...spec.count?count:{mode:'any',count:0},...mode==='one'?{item}:{items:list,policy:mode}});
        if(JSON.stringify(api.readFilter(target,directional))!==JSON.stringify(filter)){
          snapshot();api.setFilter(target,filter,directional);refresh();
        }
        closeModal();toast(spec.label+' · '+api.describeFilter(filter));
      }catch(err){error(err.message);}
    };
    display();query.focus({preventScroll:true});
  }
  window.StudioControlUI={open,scroll,openFilter,isOpen:()=>!!sheet,close:closeSheet};
})();

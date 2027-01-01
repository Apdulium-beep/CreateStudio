/* Block interactions use the live TransportPreview. No sample item is saved to a blueprint. */
(()=>{
  const api=window.StudioBlockControls,items=window.StudioItems;
  const sides={north:'Север',south:'Юг',east:'Восток',west:'Запад'};
  const coordinates=b=>'X '+b.x+'   Y '+b.y+'   Z '+b.z;
  let active=null,trial=null,lidFrame=0;
  const lids=new Map();
  function animateLids(open){
    cancelAnimationFrame(lidFrame);
    const starts=new Map(lids),started=performance.now(),duration=matchMedia('(prefers-reduced-motion: reduce)').matches?0:260;
    function step(time){
      const p=duration?Math.min(1,Math.max(0,(time-started)/duration)):1;
      for(const [id,value]of starts){
        if(p===1&&!open)lids.delete(id);
        else lids.set(id,value+((open?1:0)-value)*(1-Math.pow(1-p,3)));
      }
      invalidate();if(p<1)lidFrame=requestAnimationFrame(step);
    }
    if(starts.size)step(started);
  }
  function showInventory(block,anchor){
    const id=block.id,def=byKey[block.key],state=transportPreview.inspect(id);if(!state)return;
    const vault=def.id==='create:item_vault',saw=def.id==='create:mechanical_saw';
    const title=state.members>1?(vault?'Хранилище · '+state.members+' '+plural(state.members):'Двойной сундук'):def.name;
    const spec=api.filterSpec(def.id);
    showModal(title,`
      <div class="inventory-toolbar"><span class="inventory-status"><i></i><span id="inv-status"></span></span><span id="inv-capacity"></span><button class="secondary-button" id="inv-play"></button></div>
      <div class="inventory-signals">
        <div><small>Сейчас внутри</small><strong id="inv-total">0</strong></div>
        <div><small>Поступило</small><strong id="inv-in">0</strong></div>
        <div><small>Отправлено</small><strong id="inv-out">0</strong></div>
      </div>
      <div class="inventory-machine" id="inv-machine" hidden><span id="inv-setting"></span><button id="inv-configure" class="text-button">Настроить фильтр</button></div>
      <div id="inv-slots" class="slot-grid inventory-grid" role="group" aria-label="Содержимое хранилища"></div>
      <div class="inventory-detail"><div><strong id="inv-selected">Пусто</strong><small id="inv-latest"></small></div>
        <button id="inv-take-one" class="secondary-button" disabled>Взять 1</button><button id="inv-take" class="secondary-button" disabled>Взять стопку</button>
      </div>
      <p class="value-help" id="inv-feedback" role="status"></p>
      <details class="inventory-insert" id="inv-insert">
        <summary>Добавить предметы для пробы</summary>
        <div class="add-row"><label>Предмет<input id="inv-id" aria-label="ID пробного предмета" placeholder="minecraft:iron_ingot"></label>
          <label>Кол-во<input id="inv-count" aria-label="Количество" type="number" min="1" max="64" step="1" value="8"></label>
          <button class="primary-button" id="inv-add">Положить</button>
        </div>
        <label class="modal-field"><input id="inv-search" placeholder="Найти по названию или ID" aria-label="Поиск пробного предмета"></label>
        <div class="filter-item-grid" id="inv-choices"></div>
        <button class="text-button" id="inv-more" hidden>Показать ещё</button>
        <p class="value-help warning" id="inv-error" role="alert" hidden></p>
      </details>
      <div class="inventory-foot"><small>Пробные запасы очищаются при сбросе и не попадают в схему.</small><button class="secondary-button" id="inv-close">Готово</button></div>`,
      'ПРОБА   /   '+coordinates(block));
    $('#modal').classList.add('item-dialog','inventory-dialog');invalidate();
    if(anchor&&innerWidth>1150)$('#modal').classList.add(anchor.x<innerWidth/2?'inventory-east':'inventory-west');
    if(/^minecraft:(trapped_)?chest$/.test(def.id)){
      for(const member of transportPreview.members(id))lids.set(member,0);
      animateLids(true);
    }
    active={id,root:$('#inv-slots'),selected:null,version:-1,slots:[],running:null};
    if(spec){
      $('#inv-machine').hidden=false;
      $('#inv-configure').onclick=()=>api.controlSlots(block,def).length&&window.StudioControlUI.openFilter({block,def});
    }
    const input=$('#inv-id'),count=$('#inv-count');
    const preferred=saw?['minecraft:oak_log','minecraft:stone','minecraft:andesite']:['minecraft:iron_ingot','minecraft:gold_ingot','minecraft:copper_ingot','minecraft:oak_log','create:iron_sheet','minecraft:stone'];
    input.value=api.readFilter(block).item&&!saw?api.readFilter(block).item:preferred[0];
    let picker;
    const insert=$('#inv-insert');
    function buildPicker(){
      if(!insert.open||picker)return;
      picker=items.picker({grid:$('#inv-choices'),query:$('#inv-search'),more:$('#inv-more'),preferred,limit:18,
        selected:value=>value===input.value,choose:value=>{input.value=value;$('#inv-error').hidden=true;}});
    }
    insert.ontoggle=buildPicker;
    if(!state.total&&state.members<3){insert.open=true;buildPicker();}
    input.oninput=()=>picker?.mark();
    $('#inv-play').onclick=()=>{setSimulationRunning(!simulationRunning);update(true);};
    $('#inv-close').onclick=closeModal;
    $('#inv-add').onclick=()=>{
      try{
        const item=input.value.trim(),n=Number(count.value);
        transportPreview.add(id,item,n);
        $('#inv-error').hidden=true;active.selected=item;
        $('#inv-feedback').textContent='Добавлено вручную · '+items.itemName(item)+' × '+n;
        if(!simulationRunning)setSimulationRunning(true);
        update(true);window.StudioTransportUI.update(true);invalidate();
      }catch(error){$('#inv-error').hidden=false;$('#inv-error').textContent=error.message;}
    };
    for(const field of [input,count])field.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('#inv-add').click();}};
    $('#inv-take-one').onclick=()=>take(1);$('#inv-take').onclick=()=>take(64);
    update(true);
  }
  function take(n){
    if(!active?.selected)return;
    const item=active.selected,taken=transportPreview.withdraw(active.id,item,n,'taken');
    if(taken)$('#inv-feedback').textContent='Взято вручную · '+items.itemName(item)+' × '+taken;
    update(true);window.StudioTransportUI.update(true);invalidate();
  }
  function update(force=false){
    if(!active)return;
    if(!active.root.isConnected||!$('#modal').open){active=null;animateLids(false);return;}
    if(!force&&active.version===transportPreview.revision&&active.running===simulationRunning)return;
    const view=transportPreview.inspect(active.id);if(!view){active=null;closeModal();return;}
    const block=transportPreview.blocks.get(active.id),def=byKey[block.key],spec=api.filterSpec(def.id);
    active.version=transportPreview.revision;active.running=simulationRunning;
    $('#inv-status').textContent=simulationRunning?'Линия запущена':'На паузе';
    $('#inv-status').parentElement.classList.toggle('running',simulationRunning);
    $('#inv-play').textContent=simulationRunning?'Ⅱ Пауза':'▶ Запустить';
    $('#inv-capacity').textContent='Ячейки '+view.slots.length+' / '+view.capacity;
    $('#inv-total').textContent=view.total;$('#inv-in').textContent=view.received;$('#inv-out').textContent=view.sent;
    if(spec)$('#inv-setting').textContent=spec.label+' · '+api.describeFilter(api.readFilter(block));
    const grid=active.root;
    const visible=Math.min(Math.max(view.capacity,view.slots.length),Math.max(54,Math.ceil((view.slots.length+1)/9)*9));
    grid.classList.toggle('small',visible<9);
    while(grid.children.length>visible)grid.lastElementChild.remove();
    for(let i=0;i<visible;i++){
      const slot=view.slots[i],previous=active.slots[i];let button=grid.children[i];
      if(!button){
        button=document.createElement('button');button.className='inventory-slot';button.type='button';
        button.onclick=event=>{const current=active?.slots[i];if(!current)return;active.selected=current.item;if(event.shiftKey)take(current.count);else update(true);};
        button.oncontextmenu=event=>{event.preventDefault();const current=active?.slots[i];if(current){active.selected=current.item;take(1);}};
        grid.append(button);
      }
      button.disabled=!slot;
      if(slot?.item!==previous?.item||slot?.count!==previous?.count){
        if(!slot)button.replaceChildren();
        else{
          if(!previous||previous.item!==slot.item){
            const tile=document.createElement('span'),count=document.createElement('b');
            button.replaceChildren(tile,count);items.icon(tile,slot.item);
          }
          button.lastElementChild.textContent=slot.count;
          button.title=items.itemName(slot.item)+' × '+slot.count+'\n'+slot.item+'\nПКМ — взять один · Shift + ЛКМ — стопку';
          if(previous&&slot.count>previous.count)button.animate?.([{backgroundColor:'#976532'},{backgroundColor:'#37312b'}],{duration:450});
        }
      }
      if(!slot)button.title='';
      button.setAttribute('aria-label',slot?button.title:'Пустая ячейка '+(i+1));
    }
    active.slots=view.slots;
    if(!view.slots.some(s=>s.item===active.selected))active.selected=view.slots[0]?.item||null;
    const selected=active.selected;
    for(const [i,button] of [...grid.children].entries())button.classList.toggle('active',!!selected&&view.slots[i]?.item===selected);
    const total=view.slots.reduce((n,s)=>n+(s.item===selected?s.count:0),0);
    $('#inv-selected').textContent=selected?items.itemName(selected)+' × '+total:'Пусто';
    $('#inv-selected').title=selected||'';
    $('#inv-take').disabled=$('#inv-take-one').disabled=!selected;
    const last=view.last;
    $('#inv-latest').textContent=last?({received:'Получено',sent:'Отправлено',placed:'Положено вручную',taken:'Взято вручную'})[last.field]+' · '+items.itemName(last.item)+' × '+last.amount:'Ожидает предметы с линии';
  }
  function hint(block){
    if(!block)return '';
    const def=byKey[block.key],target=transportPreview.target(block.id),spec=api.filterSpec(def.id);
    if(target?.kind==='inventory'){
      const total=transportPreview.stock(block.id).reduce((n,s)=>n+s.count,0);
      return 'ПКМ · '+def.name+' · '+(total?total+' шт.':'пусто');
    }
    if(spec){
      if(def.id==='create:mechanical_saw')return 'Для распила поверни пилу лезвием вверх';
      const detector=transportPreview.detect?.(block.id);
      if(detector)return 'ПКМ · '+spec.label+' · найдено '+detector.count;
      return 'ПКМ · '+spec.label;
    }
    if(def.id==='create:creative_motor')return 'ПКМ · Скорость '+(block.kinetics?.rpm??32)+' RPM';
    if(target?.kind==='belt')return 'ПКМ · Положить предметы на ленту';
    if(target?.kind==='funnel'&&target.id!=null)return 'ПКМ · Открыть хранилище';
    if(transportPreview.processing.machines.has(block.id))return 'ПКМ · Рецепты обработки';
    return '';
  }
  function open(block,pick,anchor){
    if(!block||!hint(block))return false;
    const def=byKey[block.key],target=transportPreview.target(block.id),spec=api.filterSpec(def.id);
    clearGesture();setTool('select');selectBlock(block);
    if(target?.kind==='inventory'){showInventory(block,anchor);return true;}
    if(def.id==='create:creative_motor'){window.StudioControlUI.open({id:block.id,kind:'speed'},anchor);return true;}
    if(spec){
      const slots=api.controlSlots(block,def);
      if(!slots.length){toast('Для распила поверни пилу лезвием вверх');return true;}
      if(spec.sided){
        const normal=pick?.normal;
        const face=normal&&slots.find(s=>s.normal[0]===normal.x&&s.normal[2]===normal.z);
        if(!face){
          showModal('Фильтры тоннеля','<div id="tunnel-sides"></div>','ВЫБЕРИ СТОРОНУ');
          for(const {side}of slots){
            const button=document.createElement('button');button.className='project-item';
            const name=document.createElement('strong'),value=document.createElement('small');name.textContent=sides[side];value.textContent=api.describeFilter(api.readFilter(block,side));
            button.append(name,value);button.onclick=()=>window.StudioControlUI.openFilter({block,def,side});$('#tunnel-sides').append(button);
          }
          return true;
        }
        window.StudioControlUI.openFilter({block,def,side:face.side});return true;
      }
      window.StudioControlUI.openFilter({block,def});return true;
    }
    if(target?.kind==='belt'){window.StudioTransportUI.open();return true;}
    if(target?.kind==='funnel'){showInventory(transportPreview.blocks.get(target.id),anchor);return true;}
    $('#processing-show-recipes').click();return true;
  }
  function updateTrial(){
    const button=$('#trial-run');if(!button)return;
    const feed=transportPreview.funnels.find(f=>f.storage&&transportPreview.funnelMode(f)==='push'&&api.filterAccepts(f.filter,'minecraft:iron_ingot'));
    const chain=feed&&transportPreview.chains.get(feed.belt.settings.belt.chain);
    const press=chain&&[...transportPreview.processing.machines.values()].find(m=>m.kind==='pressing'&&chain.some(b=>m.block.x===b.x&&m.block.z===b.z&&m.block.y===b.y+2));
    trial=press&&transportPreview.processing.recipe(press,'minecraft:iron_ingot',transportPreview)&&transportPreview.processing.rpm(press,transportPreview)?feed.storage:null;
    if(trial)trial={id:trial.id,item:'minecraft:iron_ingot',count:8,label:'+ 8 слитков',title:'Подать 8 пробных слитков железа'};
    if(!trial)for(const chute of transportPreview.chutes.values()){
      const saw=transportPreview.saws.get(chute.output?.id);
      if(!saw||!transportPreview.inventories.has(chute.input?.id)||!saw.recipes.some(r=>r.input.includes('minecraft:andesite'))||!api.filterAccepts(chute.filter,'minecraft:andesite'))continue;
      trial={id:chute.input.id,item:'minecraft:andesite',count:4,label:'+ 4 андезита',title:'Подать 4 блока андезита в жёлоб'};break;
    }
    button.hidden=!trial;if(trial){button.textContent=trial.label;button.title=trial.title;}
  }
  $('#trial-run').onclick=()=>{
    if(!trial)return;
    try{
      transportPreview.add(trial.id,trial.item,trial.count);setSimulationRunning(true);
      toast('Загружено '+trial.count+' шт. Открой выходной сундук щелчком ПКМ.');
    }catch(error){showError(error);}
  };
  $('#modal').addEventListener('close',()=>{active=null;animateLids(false);invalidate();});
  window.StudioBlockUI={open,update,hint,updateTrial,showInventory,lids,trial:()=>trial?{...trial}:null,isInspecting:()=>!!active?.root.isConnected&&$('#modal').open};updateTrial();
})();

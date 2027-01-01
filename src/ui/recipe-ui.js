// Recipe choices are a plan for a batch. They never add blocks to the 3D model.
(()=>{
  const {ProductionPlanner,methodName,sourceChoice}=window.StudioPlanner;
  const F=window.StudioFlows,items=window.StudioItems;
  const {sampleItems:fallback,tutorial}=window.StudioStarter;
  const names=id=>{const name=items.itemName(id);return name===id?fallback[id]||id:name;};
  const aliases={'minecraft:iron_ingot':'железо железка','minecraft:gold_ingot':'золото','minecraft:copper_ingot':'медь','minecraft:iron_nugget':'самородок железа','create:iron_sheet':'пластина железа'};
  const preferred=['minecraft:iron_ingot','minecraft:gold_ingot','create:iron_sheet','minecraft:iron_nugget','minecraft:gravel','create:andesite_alloy',
    'create:precision_mechanism','minecraft:oak_planks','minecraft:diamond','minecraft:bread'];
  const normalize=s=>s.toLocaleLowerCase('ru').replaceAll('ё','е').replace(/[_-]/g,' ');
  const make=(tag,cls,label)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(label!=null)e.textContent=label;return e;};
  const fmt=n=>n.toLocaleString('ru');
  let lastIndex,lastMods,engine;
  function planner(){
    const lib=window.StudioLibraryUI?.summary(profile.minecraft);
    const index=lib?.production||tutorial,mods=profile.enabledMods?.join('|')??'*';
    if(lastIndex!==index||lastMods!==mods){
      lastIndex=index;lastMods=mods;
      engine=new ProductionPlanner(index,index===tutorial?null:profile.enabledMods);
    }
    return engine;
  }
  function token(id){
    const tile=make('span','recipe-icon');
    if(id&&!id.startsWith('#'))items.icon(tile,id);else tile.textContent='#';
    return tile;
  }
  function searchList({source,input,host,choose,selected,mod}){
    let page=28,filtered=[],index=[];
    const priorities=preferred.filter(id=>source.has(id));
    for(const id of [...priorities,...[...source].filter(id=>!priorities.includes(id))]){
      const label=names(id),query=normalize(label+' '+id+' '+(aliases[id]||'')+' '+(fallback[id]||''));
      index.push({id,label,query});
    }
    if(mod){
      const ids=[...new Set(index.map(row=>row.id.split(':')[0]))].sort();
      for(const ns of ids)mod.add(new Option(ns,ns));
      mod.onchange=render;
    }
    function render(more=false){
      const query=normalize(input.value).trim(),words=query.split(/\s+/);
      if(more!==true){
        page=28;filtered=index.filter(row=>(!mod?.value||row.id.startsWith(mod.value+':'))&&words.every(w=>row.query.includes(w)));
        if(query)filtered.sort((a,b)=>Number(b.id===query||normalize(b.label)===query)-Number(a.id===query||normalize(a.label)===query));
        host.replaceChildren();host.scrollTop=0;
      }else{host.lastElementChild?.remove();page+=28;}
      for(const {id,label}of filtered.slice(page-28,page)){
        const row=make('button','recipe-option');row.dataset.choice=id;
        const text=make('span','recipe-result-text');
        text.append(make('strong','',label),make('small','',id));row.append(token(id),text);
        row.title=label+' · '+id;row.classList.toggle('chosen',selected()===id);
        row.onclick=()=>{
          choose(id);
          for(const old of host.querySelectorAll('.chosen'))old.classList.remove('chosen');
          row.classList.add('chosen');
        };
        host.append(row);
      }
      if(filtered.length>page){
        const more=make('button','text-button','Ещё результаты · '+fmt(filtered.length-page));
        more.onclick=()=>render(true);host.append(more);
      }
      if(!filtered.length)host.append(make('p','flow-help','Совпадений нет. Проверь название, ID и фильтр модов.'));
    }
    input.oninput=render;input.onkeydown=e=>{
      if(e.key==='Enter'){e.preventDefault();host.querySelector('button')?.click();}
    };
    render();
  }
  function pickItem(value,accept){
    const ids=new Set(items.items().map(i=>i.id));
    for(const id of planner().options.keys())ids.add(id);
    for(const recipe of planner().recipes)for(const slot of recipe.inputs)for(const id of slot.items)ids.add(id);
    showModal('Выбрать предмет','<label class="modal-field">Название или ID<input id="item-lookup" autocomplete="off"></label><div id="lookup-list"></div>','МАТЕРИАЛЫ СБОРКИ');
    searchList({source:ids,input:$('#item-lookup'),host:$('#lookup-list'),selected:()=>value,choose:id=>{accept(id);closeModal();}});
    $('#item-lookup').focus();
  }
  function stage(n,change){
    const p=planner(),known=n.outputs.find(r=>p.options.has(r.item))?.item;
    plan(known?{target:known,amount:Math.max(1,Math.min(100000,Math.ceil(n.outputs[0].amount))),overrides:n.recipe?{[known]:n.recipe}:{}}:null,
      incoming=>{
        const preserve=(before,after)=>after.map((row,i)=>({...row,id:before[i]?.id||F.nextKey(before,'r'+i+'-')}));
        change(d=>{
          n.inputs=preserve(n.inputs,incoming.inputs);n.outputs=preserve(n.outputs,incoming.outputs);
          if(incoming.entity){n.type='source';n.entity=incoming.entity;}else delete n.entity;
          if(incoming.cycle)n.cycle={...incoming.cycle};else delete n.cycle;
          n.recipe=incoming.recipe;n.notes=incoming.notes;n.title=incoming.title;delete n.warning;F.pruneEdges(d);
        });
      });
  }
  function optionTitle(c){
    const {recipe:r,selected}=c,kind=methodName(r);
    if(r.entity)return kind+' · '+r.owner+' · без чар';
    const what=selected.slice(0,2).map(p=>names(p.item)+(p.input.amount!==1?' ×'+p.input.amount:'')).join(' + ');
    return kind+' · '+what+(selected.length>2?' …':'')+' · '+r.owner+(r.conditional?' ?':'');
  }
  function plan(previous=null,applyNode=null){
    const p=planner(),offline=lastIndex===tutorial,one=!!applyNode;
    const draft=structuredClone(previous||{});
    let target=draft.target||preferred.find(id=>p.options.has(id))||p.options.keys().next().value;
    let overrides=draft.overrides||{},ingredients=draft.ingredients||{},result=null;
    const bases=new Set(draft.bases||[]);
    showModal(one?'Подобрать рецепт для этапа':'Построить производство',
      '<div class="recipe-workbench">'+
      '<section class="recipe-selector"><div class="lookup-caption">Что производим</div><input id="recipe-query" type="search" placeholder="Например, железо" aria-label="Найти результат" autocomplete="off">'+
      '<select id="recipe-mod" aria-label="Мод результата"><option value="">Все моды результата</option></select><div id="recipe-results"></div><small id="recipe-count"></small></section>'+
      '<section class="recipe-builder"><div class="recipe-top"><div id="recipe-target"></div><label>На партию<input id="recipe-amount" type="number" step="1" min="1" max="100000" aria-label="Количество на партию"></label></div>'+
      '<details id="recipe-settings"><summary>Сырьё и параметры линии</summary><div id="base-materials"></div><div class="material-search"><input type="search" id="base-query" placeholder="Добавить готовое сырьё" aria-label="Найти сырьё"><div id="base-choices" hidden></div></div>'+
      '<div class="recipe-switches"><label><input id="recipe-transport" type="checkbox"> Доставка на склад</label><label><input id="recipe-side" type="checkbox"> Отводы побочных продуктов</label>'+
      '<label><input id="recipe-sequence" type="checkbox" checked> Развернуть сборку</label><label>Глубина <input id="recipe-depth" type="number" min="1" max="12" step="1"></label></div></details>'+
      '<div id="recipe-summary"></div><div id="recipe-stages"></div><div id="recipe-notes"></div></section></div>'+
      '<div class="modal-actions"><button class="text-button" id="connect-recipes">Подключить JAR</button><button class="secondary-button" id="recipe-cancel">Отмена</button><button class="primary-button" id="recipe-apply"></button></div>',
      offline?'УЧЕБНЫЙ ПРИМЕР':'РЕЦЕПТЫ · MINECRAFT '+profile.minecraft);
    $('#modal').classList.add('recipe-dialog');
    const amount=$('#recipe-amount'),depth=$('#recipe-depth'),transport=$('#recipe-transport'),side=$('#recipe-side'),apply=$('#recipe-apply');
    amount.value=draft.amount||1;depth.value=draft.depth||8;transport.checked=draft.transport!==false;side.checked=draft.byproducts!==false;
    $('#recipe-settings').hidden=one;$('#recipe-sequence').checked=draft.expandAssembly!==false;
    $('#recipe-count').textContent=offline?'Учебные рецепты железа, золота и распила. Подключи JAR для расчёта по своей сборке.':
      countLabel(p.recipes.length,'способ','способа','способов')+' · '+countLabel(p.options.size,'результат','результата','результатов');
    $('#recipe-count').title=offline?'Без ресурсов сборки':countLabel(lastIndex.scanned,'файл','файла','файлов')+'. Нестандартных пропущено '+fmt(lastIndex.skipped)+', отключено '+fmt(lastIndex.disabled)+'.';
    $('#connect-recipes').hidden=!window.studioDesktop?.importResources;
    $('#connect-recipes').onclick=()=>$('#import-jars').click();
    $('#recipe-cancel').onclick=closeModal;apply.textContent=one?'Применить рецепт':'Создать блок-схему';
    function basesList(){
      const host=$('#base-materials');host.replaceChildren();
      if(!bases.size)host.append(make('small','','Авто · пробуем начать с генератора булыжника. Добавь своё сырьё, чтобы остановить расчёт на нём.'));
      for(const id of bases){
        const chip=make('button','base-chip',names(id)+'  ×');
        chip.onclick=()=>{bases.delete(id);basesList();refreshPlan();};host.append(chip);
      }
    }
    const source=$('#base-query'),choices=$('#base-choices');
    let allInputs=null;
    source.oninput=()=>{
      if(!allInputs){
        const ids=new Set();
        for(const r of p.recipes)for(const slot of r.inputs)for(const id of slot.items)ids.add(id);
        allInputs=[...ids].map(id=>({id,query:normalize(names(id)+' '+id+' '+(aliases[id]||''))}));
      }
      const q=normalize(source.value.trim());choices.hidden=!q;choices.replaceChildren();if(!q)return;
      for(const {id} of allInputs.filter(row=>row.query.includes(q)&&!bases.has(row.id)&&row.id!==target).slice(0,8)){
        const btn=make('button','',names(id)+' · '+id);
        btn.onclick=()=>{if(bases.size>=128)return showError('Можно выбрать до 128 материалов.');bases.add(id);source.value='';choices.hidden=true;basesList();refreshPlan();};
        choices.append(btn);
      }
      if(!choices.children.length)choices.append(make('small','','Нет совпадений.'));
    };
    source.onkeydown=e=>{if(e.key==='Enter')choices.querySelector('button')?.click();};
    function refreshPlan(){
      apply.disabled=true;result=null;
      const title=$('#recipe-target'),summary=$('#recipe-summary'),routes=$('#recipe-stages'),notes=$('#recipe-notes');
      if(!title)return;
      for(const el of [title,summary,routes,notes])el.replaceChildren();
      if(target){
        const caption=make('div');caption.append(make('strong','',names(target)),make('small','',target));title.append(token(target),caption);
      }
      try{
        if(!depth.checkValidity()||!depth.valueAsNumber)throw Error('Глубина — от 1 до 12 этапов.');
        if(!p.options.size)throw Error('Нет подходящих рецептов. Подключи клиент игры и моды или включи их в профиле.');
        result=p.plan({target,amount:amount.valueAsNumber,bases:[...bases],overrides,ingredients,depth:one?1:depth.valueAsNumber,
          transport:!one&&transport.checked,byproducts:one||side.checked,expandAssembly:!one&&$('#recipe-sequence').checked,name:names,existing:one?[]:flows});
        const {flow,sources,stages,warnings}=result;
        const main=flow.nodes.findLast(n=>(n.type==='process'||n.entity)&&n.outputs[0]?.item===target);
        if(!main)throw Error('Рецепт результата недоступен. Выбери другой способ.');
        result.main=main;
        const expected=result.stochastic?'В среднем':'Сырьё';
        const sourceList=sources.map(p=>names(p.item)+' × '+F.quantity(p));
        for(const entity of result.entities)sourceList.push(entity.name+' × '+entity.count);
        summary.append(make('b','',one?'На входе':expected+' на партию'));
        const cost=make('div','',sourceList.slice(0,5).join(' · ')+(sourceList.length>5?' … ещё '+(sourceList.length-5):''));
        cost.title=sourceList.join(' · ');summary.append(cost);
        if(!one)summary.append(make('small','',flowCounts(flow)+' · '+(transport.checked?'доставка на склад':'приём на склад')));
        const caption=make('div','stage-subtitle',one?'Способ обработки':'Способы получения');
        if(Object.keys(overrides).length||Object.keys(ingredients).length){
          const reset=make('button','text-button','Сбросить выбор');
          reset.onclick=()=>{overrides={};ingredients={};refreshPlan();};caption.append(reset);
        }
        routes.append(caption);
        for(const [step,s]of stages.entries()){
          const row=make('div','recipe-step');
          const label=make('div','recipe-step-name');
          label.append(token(s.item),make('strong','',names(s.item)),make('small','',fmt(s.candidates.length)+' вар.'));
          row.append(label);
          const select=make('select');select.setAttribute('aria-label','Способ получения · '+names(s.item));
          if(step)select.add(new Option('Подавать готовым сырьём',sourceChoice));
          for(const candidate of s.candidates){
            const option=new Option(optionTitle(candidate),candidate.recipe.id);
            option.title=candidate.recipe.id+' · '+candidate.recipe.type;select.add(option);
          }
          select.value=s.choice;select.onchange=()=>{overrides[s.item]=select.value;refreshPlan();};
          row.append(select);
          if(s.choice!==sourceChoice){
            const chosen=s.candidates.find(c=>c.recipe.id===s.choice);
            const hint=make('small','recipe-id',chosen.recipe.id);
            hint.title=chosen.recipe.type+' · '+chosen.recipe.id;row.append(hint);
            for(const choice of s.selected){
              if(choice.variants.length<2)continue;
              const slot=make('label','variant-slot','Ингредиент'),pick=make('select');
              for(const id of choice.variants)pick.add(new Option(names(id)+' · '+id,id));
              pick.value=choice.item;pick.onchange=()=>{ingredients[s.choice+'|'+choice.index]=pick.value;refreshPlan();};
              slot.append(pick);row.append(slot);
            }
            if(chosen.recipe.entity)row.append(make('small','probability','Без чар · '+chosen.recipe.outputs.map(p=>names(p.item)+' '+p.min+'–'+p.max).join(' · ')));
            for(const out of chosen.recipe.outputs.filter(p=>p.parts))row.append(make('small','probability',names(out.item)+' · '+out.parts.map(p=>fmt(p.amount)+(p.chance<1?' с шансом '+fmt(p.chance*100)+'%':'')).join(' + ')));
            const chances=chosen.recipe.outputs.filter(p=>p.chance<1);
            if(chances.length)row.append(make('small','probability',chances.map(v=>names(v.item)+' '+fmt(Number((100*v.chance).toFixed(3)))+'%').join(' · ')));
            if(chosen.recipe.steps)row.append(make('small','probability',chosen.recipe.loops+' × '+chosen.recipe.steps.map(type=>methodName({type})).join(' → ')));
          }
          routes.append(row);
        }
        for(const message of warnings.filter(v=>!one||!v.startsWith('Достигнут предел')).slice(0,8))notes.append(make('p','',message));
        if(one)notes.append(make('p','','Входы и выходы этого этапа будут заменены. Связи с удалёнными позициями исчезнут. Отмена — Ctrl + Z.'));
        if(!one&&previous)notes.append(make('p','','Результат сохранится отдельным листом. Исходная схема останется без изменений.'));
        apply.disabled=false;
      }catch(error){result=null;notes.append(make('p','trace-note',errorText(error)));}
    }
    searchList({source:new Set(p.options.keys()),input:$('#recipe-query'),mod:$('#recipe-mod'),host:$('#recipe-results'),selected:()=>target,
      choose:id=>{if(id===target&&result)return;target=id;overrides={};ingredients={};bases.delete(id);basesList();refreshPlan();$('.recipe-builder').scrollTop=0;}});
    for(const input of [transport,side,$('#recipe-sequence')])input.onchange=refreshPlan;
    for(const input of [amount,depth])input.oninput=refreshPlan;
    apply.onclick=()=>{
      if(!result)return;
      try{
        if(one){applyNode(result.main);closeModal();}
        else window.StudioFlowUI.append(result.flow);
      }catch(error){showError(error);}
    };
    basesList();refreshPlan();$('#recipe-query').focus();
  }
  window.StudioRecipeUI={plan,stage,pickItem,names,planner};
})();

'use strict';
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const {AXIAL_BLOCKS,axisOf,adjacentCell,placementAxis,nextAxis,pointerMode,handleClickStep}=window.StudioInteraction;
if(window.studioDesktop){document.documentElement.classList.add('has-desktop');const titlebar=document.createElement('div');titlebar.className='desktop-titlebar';titlebar.innerHTML='<img src="assets/app-icon.png" alt=""><span>Create Studio</span><span>ИНЖЕНЕРНАЯ МАСТЕРСКАЯ · 0.9.2</span>';document.body.prepend(titlebar);}
const catalog = [
  { key:'press', name:'Механический пресс', id:'create:mechanical_press', mod:'create', category:'kinetics', color:'#888e78' },
  { key:'gear', name:'Шестерня', id:'create:cogwheel', mod:'create', category:'kinetics', color:'#ac8f58' },
  { key:'shaft', name:'Вал', id:'create:shaft', mod:'create', category:'kinetics', color:'#9da18f' },
  { key:'belt', name:'Конвейер', id:'create:belt', mod:'create', category:'logistics', color:'#575a4e' },
  { key:'casing', name:'Андезитовый корпус', id:'create:andesite_casing', mod:'create', category:'building', color:'#928c70' },
  { key:'depot', name:'Депо', id:'create:depot', mod:'create', category:'logistics', color:'#9e9b86' },
  { key:'largegear', name:'Большая шестерня', id:'create:large_cogwheel', mod:'create', category:'kinetics', color:'#ac8f58' },
  { key:'funnel', name:'Андезитовая воронка', id:'create:andesite_funnel', mod:'create', category:'logistics', color:'#7f8a73' },
  { key:'chest', name:'Сундук', id:'minecraft:chest', mod:'minecraft', category:'logistics', color:'#b18c52' },
  { key:'stone', name:'Каменные кирпичи', id:'minecraft:stone_bricks', mod:'minecraft', category:'building', color:'#aaa997' },
  { key:'motor', name:'Творческий мотор', id:'create:creative_motor', mod:'create', category:'kinetics', color:'#8e829b' },
  { key:'glass', name:'Стекло в раме', id:'create:framed_glass', mod:'create', category:'building', color:'#b9c9b0' }
];
const byKey = Object.fromEntries(catalog.map(b => [b.key,b]));
let blocks = [], nextId = 1, selectedId = null, activeBlock = 'press';
let projectName = 'Линия обработки андезита';
let profile = { minecraft:'1.20.1', loader:'Forge', create:'6.0.8', addons:['railways','addition'] };
let tool = 'select', modFilter = 'all', categoryFilter = 'all', panel = 'library';
let history = [], future = [], toastTimer, saveTimer;
let camera = { yaw:-0.68, pitch:0.53, zoom:1,target:{x:0,y:1.35,z:0} }, gridVisible = true, outlineVisible = true;
let placementAxisOverride=null;
let placementProperties={};
let placementManualProperties=[],placementAutoConnect=true,transformMode='move';
const kineticClock=new window.StudioKinetics.KineticClock();
const transportPreview=new window.StudioTransport.TransportPreview();
let kineticNetwork=window.StudioKinetics.solveKinetics([],byKey),simulationRunning=false,simulationRate=1,lastAnimationTime=null,sceneRevision=0;
let beltStart=null,beltPreview=null;
let hiddenLayers = new Set(), hoverCell = null, framePending = false, sceneWidth = 0, sceneHeight = 0;
const scene = $('#scene');
let renderer3d=null;
try { renderer3d=new window.Studio3D(scene,{invalidate}); }
catch(error){console.error(error);const warning=document.createElement('div');warning.className='renderer-error';warning.textContent='Не удалось запустить 3D: '+error.message;$('#viewport').append(warning);}
document.addEventListener('studio-renderer-status',event=>{$('#status-message').textContent=event.detail;});
window.addEventListener('beforeunload',()=>persist());
const storageKey = 'create-studio-project-v1';
const addBlock = (key,x,y,z,axis='y') => {const b={id:nextId++,key,x,y,z,rotation:0};if(AXIAL_BLOCKS.has(key))b.axis=axis;blocks.push(b);return b;};
function demo(){
  blocks=[];nextId=1;
  for(let x=-4;x<=4;x++) for(let z=-2;z<=2;z++) addBlock('stone',x,0,z);
  for(let x=-3;x<=3;x++) addBlock('belt',x,1,0);
  addBlock('chest',-4,1,0);addBlock('chest',4,1,0);
  addBlock('funnel',-3,2,0);addBlock('funnel',3,2,0);
  for(let x of [-1,1]){addBlock('casing',x,1,1);addBlock('casing',x,2,1);addBlock('casing',x,3,1);}
  addBlock('shaft',0,3,1,'z');const press=addBlock('press',0,3,0);selectedId=press.id;
  addBlock('largegear',2,2,1,'z');addBlock('gear',3,3,1,'z');addBlock('motor',2,2,2);
  addBlock('depot',-2,1,-1);addBlock('depot',2,1,-1);
}
function projectData(){return {format:'create-studio',version:1,sceneRevision:2,name:projectName,profile,blocks,nextId,selectedId};}
function readProject(data){
  if(data?.format!=='create-studio'||data.version!==1||!Array.isArray(data.blocks)||data.blocks.length>15000)throw Error('Неподдерживаемый формат проекта');
  if(!data.blocks.every(b=>typeof b.key==='string'&&(Object.hasOwn(byKey,b.key)||/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(b.key))&&[b.x,b.y,b.z,b.id].every(Number.isFinite)))throw Error('Повреждены данные блоков');
  kineticClock.reset();transportPreview.reset();simulationRunning=false;lastAnimationTime=null;beltStart=null;beltPreview=null;
  for(const b of data.blocks)if(!Object.hasOwn(byKey,b.key))byKey[b.key]={key:b.key,id:b.key,name:b.key,mod:b.key.split(':')[0],category:'building',color:'#b58a61',status:'missing'};
  blocks=data.blocks.map(b=>({...b,rotation:((Number(b.rotation)||0)%4+4)%4,...(AXIAL_BLOCKS.has(b.key)?{axis:axisOf(b)}:{})}));nextId=Math.max(0,...blocks.map(b=>b.id))+1;
  if(data.sceneRevision!==2&&data.name==='Линия обработки андезита'){
    const at=(key,x,y,z)=>blocks.find(b=>b.key===key&&b.x===x&&b.y===y&&b.z===z),empty=(x,y,z)=>!blocks.some(b=>b.x===x&&b.y===y&&b.z===z);
    const big=at('largegear',2,2,1),small=at('gear',2,3,1),motor=at('motor',3,2,1);
    if(big&&small&&motor&&empty(3,3,1)&&empty(2,2,2)){small.x=3;motor.x=2;motor.z=2;big.axis=small.axis='z';const shaft=at('shaft',0,3,1);if(shaft)shaft.axis='z';}
  }
  selectedId=blocks.some(b=>b.id===data.selectedId)?data.selectedId:blocks[0]?.id??null;activeBlock=blocks.find(b=>b.id===selectedId)?.key||'press';
  projectName=String(data.name||'Новый проект').slice(0,100);
  if(data.profile&&['1.20.1','1.21.1'].includes(data.profile.minecraft))profile={minecraft:data.profile.minecraft,loader:data.profile.minecraft==='1.20.1'?'Forge':'NeoForge',create:globalThis.CREATE_ASSETS?.packs?.[data.profile.minecraft]?.createVersion||'6.0',addons:Array.isArray(data.profile.addons)?data.profile.addons.filter(a=>typeof a==='string'):[],enabledMods:Array.isArray(data.profile.enabledMods)?data.profile.enabledMods.filter(a=>typeof a==='string'&&/^[a-z0-9_.-]+$/.test(a)):undefined};
}
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),3500);}
function persist(announce=false){
  try{localStorage.setItem(storageKey,JSON.stringify(projectData()));$('#autosave').innerHTML='<svg><use href="#i-check"/></svg>Сохранено локально';if(announce)toast('Проект сохранён в этом браузере');}
  catch{$('#autosave').textContent='Не удалось сохранить';if(announce)toast('Хранилище браузера недоступно. Скачай файл проекта.');}
}
function scheduleSave(){ $('#autosave').textContent='Сохранение…';clearTimeout(saveTimer);saveTimer=setTimeout(()=>persist(),500); }
function snapshot(){history.push(JSON.stringify({blocks,selectedId}));if(history.length>60)history.shift();future=[];}
function undo(){if(!history.length)return toast('Пока нечего отменять');future.push(JSON.stringify({blocks,selectedId}));restore(history.pop());}
function redo(){if(!future.length)return toast('Пока нечего повторять');history.push(JSON.stringify({blocks,selectedId}));restore(future.pop());}
function restore(s){const data=JSON.parse(s);blocks=data.blocks;selectedId=data.selectedId;nextId=Math.max(nextId,...blocks.map(b=>b.id+1));refresh();}
function invalidate(){if(!framePending){framePending=true;requestAnimationFrame(frame);}}
function updateProfileUI(){
  const pack=globalThis.CREATE_ASSETS?.packs?.[profile.minecraft],library=window.StudioLibraryUI?.summary(profile.minecraft);if(pack&&!library)profile.create=pack.createVersion;
  if(renderer3d&&renderer3d.version!==profile.minecraft){renderer3d.setPack(profile.minecraft);renderer3d.redrawIcons();}
  $('#model-source').textContent=library?'Ресурсы из JAR · архивов: '+library.files.length:pack?'Модели из Create '+pack.createVersion:'Нет ресурсов сборки';
  $('#profile-title').textContent=`Create · ${profile.minecraft}`;$('#profile-subtitle').innerHTML=`<i></i>${profile.loader} · ${profile.addons.length} ${profile.addons.length===1?'аддон':'аддона'}`;
  $('#status-profile').textContent=`Minecraft ${profile.minecraft} · Create ${profile.create}`;
  window.StudioLibraryUI?.ensureProfile(profile.minecraft);
}
function refresh(){
  window.StudioBelts.migrateLegacyBelts(blocks,byKey);
  window.StudioBehavior.reconcileBlocks(blocks,byKey);
  sceneRevision++;kineticNetwork=window.StudioKinetics.solveKinetics(blocks,byKey);kineticClock.retain(blocks);transportPreview.sync(blocks,byKey,kineticNetwork,window.StudioLibraryUI?.summary(profile.minecraft)?.processingRecipes||[]);updateSimulationUI();
  $('#project-name').textContent=projectName;$('#project-tab-name').textContent=projectName;document.title=`${projectName} — Create Studio`;
  $('#scene-block-count').textContent=`${blocks.length} ${plural(blocks.length)}`;$('#summary-count').textContent=blocks.length;$('#summary-unit').textContent=plural(blocks.length);
  const dims=['x','y','z'].map(a=>blocks.length?Math.max(...blocks.map(b=>b[a]))-Math.min(...blocks.map(b=>b[a]))+1:0);
  $('#summary-size').textContent=dims.join(' × ');updateProfileUI();updateSelection();renderLayers();if(panel!=='library')renderAlternatePanel();invalidate();scheduleSave();
}
function plural(n){return n%10===1&&n%100!==11?'блок':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'блока':'блоков';}
function updateSelection(){
  const selected=blocks.find(b=>b.id===selectedId);const def=byKey[selected?.key||activeBlock];
  $('#selected-name').textContent=def.name;$('#selected-id').textContent=def.id;$('.mod-badge').textContent=def.modName||(def.mod==='create'?'Create':def.mod==='minecraft'?'Minecraft':def.mod);
  $('.selected-tag').textContent=selected?'ВЫБРАННЫЙ БЛОК':'БЛОК ДЛЯ ПОСТРОЙКИ';
  ['x','y','z'].forEach(a=>{$(`#pos-${a}`).value=selected?.[a]??0;$(`#pos-${a}`).disabled=!selected;});
  $('#direction').value=['north','east','south','west'][selected?.rotation||0];$('#direction').disabled=!selected;
  const axial=AXIAL_BLOCKS.has(def.key);$('#direction-row').hidden=axial;$('#axis-row').hidden=!axial;$('#axis-hint').hidden=!axial;
  $('#axis-auto').disabled=!!selected;$('#block-axis').value=selected?axisOf(selected)||'auto':placementAxisOverride||'auto';
  renderIcon($('#selected-preview'),def.key,180,140,selected||{axis:placementAxisOverride||hoverCell?.axis||'y',properties:placementProperties});
  window.StudioLibraryUI?.updateProperties(selected,def);
  updateKineticInspector(selected,def);
  window.StudioTransportUI?.update(true);window.StudioProcessingUI?.update();
}
function updateSimulationUI(){const button=$('#simulation-toggle');button.textContent=simulationRunning?'Ⅱ Пауза':'▶ Запустить';button.classList.toggle('active',simulationRunning);$('#simulation-summary').textContent=kineticNetwork.conflicts?`Проблемных сетей: ${kineticNetwork.conflicts}`:simulationRunning?`Вращается: ${kineticNetwork.powered}`:'Анимация на паузе';$('#simulation-summary').classList.toggle('warning',!!kineticNetwork.conflicts);}
function updateKineticInspector(selected,def){
  const info=selected?kineticNetwork.blocks.get(selected.id):window.StudioKinetics.kineticInfo({key:def.key,rotation:0,properties:def.defaultState||{}},def),section=$('#kinetic-section');section.hidden=!info&&def.category!=='kinetics';
  const displayRpm=info?.calculatedRpm??info?.rpm??0;$('#kinetic-rpm').textContent=selected&&info?Number(displayRpm.toFixed(2)):0;$('#kinetic-meter').style.width=`${Math.min(100,Math.abs(selected&&info?displayRpm:0)/256*100)}%`;
  const status=$('#kinetic-status');status.textContent=!info?'Для этого механизма ещё нет правил кинематики':!selected?'Поставь блок на сцену':info.reason+(info.status==='powered'&&!simulationRunning?' · на паузе':'');status.classList.toggle('warning',['conflict','overspeed'].includes(info?.status));
  const intrinsic=info&&info.type==='motor'||def.id==='createcasing:creative_cogwheel';$('#kinetic-test-row').hidden=!info||!!intrinsic;$('#kinetic-test-drive').checked=selected?.kinetics?.externalDrive===true;$('#kinetic-test-drive').disabled=!selected||!info;
  $('#kinetic-input-row').hidden=!info||!(intrinsic||selected?.kinetics?.externalDrive);$('#kinetic-drive-rpm').disabled=!selected;$('#kinetic-drive-rpm').value=selected?.kinetics?.rpm??32;
  $('#kinetic-drive-hint').textContent=selected?.kinetics?.externalDrive?'Внешний привод действует только в редакторе и не создаёт источник энергии в Minecraft.':info?'Знак RPM задаёт направление относительно мировой оси. Вращение требует соединения с приводом.':'';
  $('#kinetic-safe-speed').hidden=!selected||info?.safeRpm==null;$('#kinetic-safe-speed').textContent=`Установить безопасные ${info?.safeRpm} RPM`;$('#kinetic-safe-speed').onclick=()=>{if(!selected||info?.safeRpm==null)return;snapshot();selected.kinetics={...selected.kinetics,rpm:info.safeRpm};refresh();setSimulationRunning(true);};
}
window.updateKineticInspector=updateKineticInspector;
function setSimulationRunning(value){simulationRunning=value;lastAnimationTime=null;updateSimulationUI();updateSelection();invalidate();}
$('#simulation-toggle').onclick=()=>setSimulationRunning(!simulationRunning);
$('#simulation-reset').onclick=()=>{kineticClock.reset();transportPreview.reset();window.StudioTransportUI?.update(true);lastAnimationTime=null;invalidate();toast('Предпросмотр сброшен; пробные запасы очищены');};
$('#simulation-rate').onchange=e=>{simulationRate=Number(e.target.value)||1;lastAnimationTime=null;invalidate();};
$('#kinetic-drive-rpm').onchange=e=>{const selected=blocks.find(b=>b.id===selectedId),rpm=Number(e.target.value);if(!selected)return;if(!Number.isFinite(rpm)||Math.abs(rpm)>256){e.target.value=selected.kinetics?.rpm??32;return toast('Допустимо от −256 до +256 RPM');}snapshot();selected.kinetics={...selected.kinetics,rpm};refresh();};
$('#kinetic-test-drive').onchange=e=>{const selected=blocks.find(b=>b.id===selectedId);if(!selected)return;snapshot();selected.kinetics={...selected.kinetics,externalDrive:e.target.checked};refresh();};
function selectBlock(b){selectedId=b.id;activeBlock=b.key;updateSelection();$('#coordinates').innerHTML=`X ${b.x} <span>Y ${b.y}</span> Z ${b.z}`;invalidate();renderCatalog();}
function deleteSelected(){if(selectedId==null)return toast('Выбери блок на сцене');const b=blocks.find(b=>b.id===selectedId);snapshot();blocks=b&&window.StudioBelts.isBelt(b,byKey)?window.StudioBelts.removeBeltChain(b,blocks,byKey):blocks.filter(b=>b.id!==selectedId);selectedId=null;beltStart=null;beltPreview=null;refresh();toast(b?.settings?.belt?'Ремень снят, опорные валы сохранены':'Блок удалён');}
function rotateSelected(){const b=blocks.find(b=>b.id===selectedId);if(!b){if(tool==='build'&&AXIAL_BLOCKS.has(activeBlock)){placementAxisOverride=nextAxis(placementAxisOverride||hoverCell?.axis||'y');if(hoverCell)hoverCell.axis=placementAxisOverride;updateSelection();invalidate();return toast('Ось нового блока: '+placementAxisOverride.toUpperCase());}return toast('Выбери блок на сцене');}if(b.settings?.belt)return toast('Ориентацию ремня задают опорные валы');snapshot();if(AXIAL_BLOCKS.has(b.key)){b.axis=nextAxis(axisOf(b));b.rotation=0;}else if(!window.StudioLibraryUI?.rotateState(b))b.rotation=((b.rotation||0)+1)%4;refresh();}
function setTool(t){if(t==='build'&&byKey[activeBlock]?.id==='create:belt')t='belt';tool=t;if(t!=='belt'){beltStart=null;beltPreview=null;}if(t==='belt')activeBlock=byKey.belt?'belt':'create:belt';$$('[data-tool]').forEach(b=>b.classList.toggle('active',b.dataset.tool===t));scene.style.cursor=['build','belt'].includes(t)?'crosshair':'default';$('#status-message').textContent=t==='belt'?'Ремень: выбери первый вал, затем второй':t==='build'?'Нажми на сетку, чтобы добавить блок':'Готов к новым идеям';invalidate();}
function setTransformMode(){setTool('select');$('#status-message').textContent='Стрелки ±X / ±Y / ±Z — перемещение. Кольца — вращение. ПКМ — камера.';invalidate();}
function renderCatalog(){
  if(window.StudioLibraryUI)return window.StudioLibraryUI.renderCatalog();
  const query=$('#search').value.toLocaleLowerCase('ru');
  const items=catalog.filter(b=>(modFilter==='all'||b.mod===modFilter)&&(categoryFilter==='all'||b.category===categoryFilter)&&(`${b.name} ${b.id}`).toLowerCase().includes(query));
  $('#block-grid').replaceChildren();
  if(!items.length){const empty=document.createElement('div');empty.className='no-results';empty.textContent='Блоки не найдены. Попробуй другое название или категорию.';$('#block-grid').append(empty);}
  for(const def of items){
    const card=document.createElement('button');card.className=`block-card${activeBlock===def.key?' active':''}`;card.title=`${def.name} — выбрать для постройки`;
    const canvas=document.createElement('canvas');canvas.width=180;canvas.height=140;
    const name=document.createElement('span');name.className='block-name';name.textContent=def.name;
    const mod=document.createElement('span');mod.className='block-mod';mod.textContent=def.mod==='create'?'Create':'Minecraft';
    card.append(canvas,name,mod);$('#block-grid').append(card);renderIcon(canvas,def.key,180,140);
    card.addEventListener('click',()=>{activeBlock=def.key;selectedId=null;placementAxisOverride=null;setTool(def.id==='create:belt'?'belt':'build');renderCatalog();updateSelection();toast(`${def.name}: выбери грань блока или ячейку сетки`);});
  }
  $('#result-count').textContent=`${items.length} ${plural(items.length)}`;
  $('#catalog-label').textContent=({all:'Все блоки',kinetics:'Кинетика',logistics:'Логистика',building:'Строительство'})[categoryFilter];
}

// GPU-backed scene: original block models, textured faces, depth-tested picking.
function renderIcon(canvas,key,w,h,orientation){renderer3d?.icon(canvas,key,w,h,orientation);}
function drawScene(){renderer3d?.render({blocks,selectedId,gridVisible,outlineVisible,hiddenLayers,hoverCell,tool,activeBlock,transformMode,sceneRevision,beltPreview,transportPackets:transportPreview.renderPackets(),processingPoses:transportPreview.processing.poses(),phases:kineticClock.phases,kineticNetwork,version:profile.minecraft,...camera});}
const resizeObserver=new ResizeObserver(()=>{const rect=scene.getBoundingClientRect();sceneWidth=rect.width;sceneHeight=rect.height;renderer3d?.resize(sceneWidth,sceneHeight);invalidate();});
resizeObserver.observe(scene);
function frame(timestamp){framePending=false;const active=simulationRunning&&!document.hidden&&kineticNetwork.powered>0;if(active){if(lastAnimationTime!=null){const dt=Math.min(.25,Math.max(0,(timestamp-lastAnimationTime)/1000))*simulationRate;kineticClock.advance(dt,kineticNetwork);transportPreview.advance(dt);}lastAnimationTime=timestamp;}else lastAnimationTime=null;window.StudioTransportUI?.update(false,timestamp);drawScene();if(active)invalidate();}
document.addEventListener('visibilitychange',()=>{lastAnimationTime=null;invalidate();});
function hitBlock(x,y){const id=renderer3d?.hit(x,y);return blocks.find(b=>b.id===id)||null;}
function groundCell(x,y){return renderer3d?.groundCell(x,y)||{x:0,y:1,z:0};}
function placementAt(x,y){const pick=renderer3d?.pick(x,y),target=blocks.find(b=>b.id===pick?.id);const cell=target?adjacentCell(target,pick.normal):groundCell(x,y);const axis=placementAxisOverride||placementAxis(activeBlock,target,pick?.normal||{x:0,y:1,z:0});return {...cell,...(axis?{axis}:{})};}

let pointerStart=null,dragged=false;
scene.tabIndex=0;
function transformBlock(start,steps){
  const b=blocks.find(b=>b.id===start.block.id);if(!b)return;let next;
  if(b.settings?.belt){if(!start.warned)toast('Сними ремень и переставь опорные валы, затем натяни его снова');start.warned=true;return;}
  if(start.handle.mode==='move'){next={...structuredClone(start.block),[start.handle.axis]:start.block[start.handle.axis]+steps};if(Math.abs(next.x)>32||Math.abs(next.z)>32||next.y<0||next.y>32)return; if(blocks.some(other=>other.id!==b.id&&other.x===next.x&&other.y===next.y&&other.z===next.z)){if(start.lastBlocked!==steps)toast('Эта ячейка занята');start.lastBlocked=steps;return;}}
  else{next=window.StudioBehavior.rotatedBlock(start.block,byKey[b.key],start.handle.axis,steps);if(!next){if(!start.warned)toast('У этого блока нет состояния для поворота вокруг '+start.handle.axis.toUpperCase());start.warned=true;return;}}
  if(JSON.stringify(b)===JSON.stringify(next))return;if(!start.saved){snapshot();start.saved=true;}Object.assign(b,next);refresh();
}
function showControlHint(control,event){const hint=$('#block-control-hint');hint.hidden=!control;if(!control)return;const b=blocks.find(b=>b.id===control.id),filter=b?.settings?.filter;hint.textContent=control.kind==='speed'?`Скорость: ${b?.kinetics?.rpm??32} RPM · ЛКМ / колесо`:`Фильтр: ${filter?.item||'любой предмет'} · ЛКМ / колесо`;const viewport=$('#viewport').getBoundingClientRect();hint.style.left=Math.max(8,Math.min(event.clientX-viewport.left+16,viewport.width-245))+'px';hint.style.top=Math.max(52,Math.min(event.clientY-viewport.top+14,viewport.height-55))+'px';}
function beltClick(hit){if(!hit||!window.StudioBelts.isBeltAnchor(hit,byKey))return toast('Выбери обычный вал; оси обоих валов должны совпадать');const start=blocks.find(b=>b.id===beltStart);if(!start){beltStart=hit.id;selectedId=hit.id;beltPreview=null;updateSelection();invalidate();return toast('Первый вал выбран. Теперь нажми на второй вал.');}try{const plan=window.StudioBelts.planBelt(start,hit,blocks,byKey),result=window.StudioBelts.applyBeltPlan(plan,blocks,nextId,byKey);snapshot();blocks=result.blocks;nextId=result.nextId;selectedId=hit.id;beltStart=null;beltPreview=null;refresh();toast(`Ремень натянут: ${plan.length} блоков`);}catch(error){toast(error.message);}}
scene.addEventListener('pointerdown',e=>{if(pointerMode(e.button)==null||pointerStart)return;e.preventDefault();scene.focus({preventScroll:true});const rect=scene.getBoundingClientRect(),control=e.button===0?renderer3d?.pickControl(e.clientX-rect.left,e.clientY-rect.top):null,handle=e.button===0&&!control&&tool!=='belt'?renderer3d?.pickGizmo(e.clientX-rect.left,e.clientY-rect.top):null,selected=blocks.find(b=>b.id===selectedId);scene.setPointerCapture(e.pointerId);pointerStart={pointerId:e.pointerId,x:e.clientX,y:e.clientY,localX:e.clientX-rect.left,localY:e.clientY-rect.top,yaw:camera.yaw,pitch:camera.pitch,target:{...camera.target},mode:control?'control':pointerMode(e.button,!!(handle&&selected)),control,handle,block:handle&&selected?structuredClone(selected):null};renderer3d?.gizmo?.setHover(handle);showControlHint(null,e);scene.style.cursor=e.button===0?(handle?'move':'pointer'):'grabbing';dragged=false;});
scene.addEventListener('pointermove',e=>{const rect=scene.getBoundingClientRect();if(pointerStart){const dx=e.clientX-pointerStart.x,dy=e.clientY-pointerStart.y;if(Math.abs(dx)+Math.abs(dy)>4)dragged=true;if(dragged){if(pointerStart.mode==='transform'){const steps=renderer3d.dragGizmo(pointerStart.handle,pointerStart.localX,pointerStart.localY,e.clientX-rect.left,e.clientY-rect.top);transformBlock(pointerStart,steps);}else if(pointerStart.mode==='pan')camera.target=renderer3d.panFrom(pointerStart.target,dx,dy);else if(pointerStart.mode==='orbit'){camera.yaw=pointerStart.yaw-dx*.008;camera.pitch=Math.max(.2,Math.min(1.25,pointerStart.pitch+dy*.005));}invalidate();}}else{renderer3d?.hoverModel(e.clientX-rect.left,e.clientY-rect.top);const control=renderer3d?.hoverControl(e.clientX-rect.left,e.clientY-rect.top),handle=control||tool==='belt'?null:renderer3d?.hoverGizmo(e.clientX-rect.left,e.clientY-rect.top);if(control)renderer3d?.hoverGizmo(null);showControlHint(control,e);scene.style.cursor=control||handle?'pointer':['build','belt'].includes(tool)?'crosshair':'default';if(tool==='build'){hoverCell=handle||control?null:placementAt(e.clientX-rect.left,e.clientY-rect.top);invalidate();}else if(tool==='belt'&&beltStart!=null){const start=blocks.find(b=>b.id===beltStart),target=hitBlock(e.clientX-rect.left,e.clientY-rect.top);beltPreview=null;if(start&&target)try{beltPreview=window.StudioBelts.planBelt(start,target,blocks,byKey);}catch{}invalidate();}}});
scene.addEventListener('pointerup',e=>{
  if(!pointerStart||e.pointerId!==pointerStart.pointerId)return;const start=pointerStart,mode=start.mode;pointerStart=null;scene.style.cursor=tool==='build'?'crosshair':'default';if(mode==='control'){if(!dragged)window.StudioControlUI?.open(start.control,{x:e.clientX,y:e.clientY});return;}if(mode==='transform'){if(!dragged)transformBlock(start,handleClickStep(start.handle,e.shiftKey));return;}if(dragged||mode==='pan'||mode==='orbit')return;const rect=scene.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top,hit=hitBlock(x,y);
  if(tool==='belt'){beltClick(hit);return;}if(tool==='build'){
    if(hit&&window.StudioBelts.isBelt(hit,byKey)&&window.StudioBelts.isBeltAnchor({key:activeBlock},byKey)){if(hit.properties?.part!=='middle')return toast('В этом сегменте уже есть вал');snapshot();Object.assign(hit,window.StudioBelts.installPulley(hit,byKey));selectedId=hit.id;refresh();return toast('Вал установлен в ремень');}
    const cell=placementAt(x,y);
    if(Math.abs(cell.x)>32||Math.abs(cell.z)>32||cell.y<0||cell.y>32)return toast('Рабочая область: X/Z от −32 до 32, Y от 0 до 32');
    if(blocks.some(b=>b.x===cell.x&&b.y===cell.y&&b.z===cell.z))return toast('Эта ячейка уже занята');
    snapshot();const b=addBlock(activeBlock,cell.x,cell.y,cell.z,cell.axis);b.properties=window.StudioBlockControls.orientPlacement(byKey[activeBlock],renderer3d?.pick(x,y)?.normal||{x:0,y:1,z:0},placementProperties,placementManualProperties);b.manualProperties=[...placementManualProperties];b.autoConnect=placementAutoConnect;selectedId=b.id;hoverCell=null;refresh();
  }else if(hit){selectBlock(hit);}else{selectedId=null;updateSelection();invalidate();}
});
function stopPointer(){pointerStart=null;scene.style.cursor=tool==='build'?'crosshair':'default';}
scene.addEventListener('pointercancel',stopPointer);scene.addEventListener('lostpointercapture',stopPointer);scene.addEventListener('pointerleave',()=>{hoverCell=null;if(!pointerStart){renderer3d?.hoverGizmo(null);renderer3d?.hoverControl(null);renderer3d?.hoverModel(null);$('#block-control-hint').hidden=true;}invalidate();});scene.addEventListener('auxclick',e=>{if(e.button===1)e.preventDefault();});scene.addEventListener('contextmenu',e=>e.preventDefault());
scene.addEventListener('wheel',e=>{e.preventDefault();const rect=scene.getBoundingClientRect(),control=renderer3d?.pickControl(e.clientX-rect.left,e.clientY-rect.top);if(control&&window.StudioControlUI?.scroll(control,e))return;zoom(camera.zoom*Math.exp(-e.deltaY*.001));},{passive:false});
function zoom(value){camera.zoom=Math.max(.35,Math.min(2.5,value));$('#zoom-label').textContent=`${Math.round(camera.zoom*100)}%`;invalidate();}
function resetCamera(){camera.yaw=-.68;camera.pitch=.53;camera.target={x:0,y:1.35,z:0};zoom(1);}

$('#search').addEventListener('input',renderCatalog);
$$('[data-mod]').forEach(b=>b.addEventListener('click',()=>{modFilter=b.dataset.mod;$$('[data-mod]').forEach(el=>el.classList.toggle('active',el===b));renderCatalog();}));
$$('[data-category]').forEach(b=>b.addEventListener('click',()=>{categoryFilter=b.dataset.category;$$('[data-category]').forEach(el=>el.classList.toggle('active',el===b));renderCatalog();}));
$('#reset-filter').onclick=()=>{modFilter=categoryFilter='all';$('#search').value='';$$('[data-mod]').forEach(b=>b.classList.toggle('active',b.dataset.mod==='all'));$$('[data-category]').forEach(b=>b.classList.toggle('active',b.dataset.category==='all'));renderCatalog();};
$$('[data-tool]').forEach(b=>b.onclick=()=>setTool(b.dataset.tool));$('#undo').onclick=undo;$('#redo').onclick=redo;$('#delete').onclick=deleteSelected;$('#rotate').onclick=rotateSelected;
$('#zoom-in').onclick=()=>zoom(camera.zoom+.1);$('#zoom-out').onclick=()=>zoom(camera.zoom-.1);$('#fit').onclick=resetCamera;$('#orientation').onclick=resetCamera;
function setGrid(value){gridVisible=value;$('#grid-toggle').classList.toggle('active',value);$('#grid-check').checked=value;invalidate();}
$('#grid-toggle').onclick=()=>setGrid(!gridVisible);$('#grid-check').onchange=e=>setGrid(e.target.checked);$('#outline').onchange=e=>{outlineVisible=e.target.checked;invalidate();};
$('#light-toggle').onclick=()=>{$('#viewport').classList.toggle('daylight');$('#light-toggle').classList.toggle('active');invalidate();};
['x','y','z'].forEach(a=>$(`#pos-${a}`).onchange=e=>{const b=blocks.find(b=>b.id===selectedId);if(!b)return;if(b.settings?.belt){e.target.value=b[a];return toast('Сними ремень перед переносом опорных валов');}const value=Number(e.target.value);if(!Number.isInteger(value)||value< (a==='y'?0:-32)||value>32){e.target.value=b[a];return toast('Введи целую координату в пределах рабочей области');}if(blocks.some(other=>other.id!==b.id&&['x','y','z'].every(axis=>other[axis]===(axis===a?value:b[axis])))){e.target.value=b[a];return toast('В этой позиции уже есть блок');}snapshot();b[a]=value;refresh();});
$('#direction').onchange=e=>{const b=blocks.find(b=>b.id===selectedId);if(!b)return;snapshot();b.rotation=['north','east','south','west'].indexOf(e.target.value);refresh();};
$('#block-axis').onchange=e=>{const b=blocks.find(b=>b.id===selectedId);if(b){if(!AXIAL_BLOCKS.has(b.key)||e.target.value==='auto')return;snapshot();b.axis=e.target.value;b.rotation=0;refresh();}else{placementAxisOverride=e.target.value==='auto'?null:e.target.value;if(hoverCell)hoverCell.axis=placementAxisOverride||'y';updateSelection();invalidate();}};
$('#save').onclick=()=>persist(true);

function showModal(title,content,eyebrow='CREATE STUDIO'){ $('#modal-title').textContent=title;$('#modal-eyebrow').textContent=eyebrow;$('#modal-body').innerHTML=content;if(!$('#modal').open)$('#modal').showModal(); }
function closeModal(){$('#modal').close();}
$('#modal-close').onclick=closeModal;$('#modal').addEventListener('click',e=>{if(e.target===$('#modal')){const r=$('#modal').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeModal();}});
function showProfile(){
  if(window.StudioLibraryUI)return window.StudioLibraryUI.showProfile();
  showModal('Профиль сборки',`<p class="modal-description">Версии игры и модов, с которыми будет связан проект.</p><div class="modal-columns"><label class="modal-field">Minecraft<select id="mc-version"><option>1.20.1</option><option>1.21.1</option></select></label><label class="modal-field">Загрузчик<select id="loader-version" disabled><option>${profile.loader}</option></select></label></div><label class="modal-field">Create<select id="create-version" disabled><option>${profile.create}</option></select></label><div class="category-heading"><span>ВЫБРАННЫЕ АДДОНЫ</span><span>ДЕМОНСТРАЦИЯ</span></div><label class="addon-option"><input type="checkbox" value="railways" ${profile.addons.includes('railways')?'checked':''}><span>Create: Steam ’n’ Rails<small>Железные дороги и поезда</small></span><span>МАКЕТ</span></label><label class="addon-option"><input type="checkbox" value="addition" ${profile.addons.includes('addition')?'checked':''}><span>Create Crafts & Additions<small>Электричество и новые механизмы</small></span><span>МАКЕТ</span></label><div class="modal-note">Модели Create и Minecraft загружены из установленных сборок 1.20.1 и 1.21.1. При смене версии меняется набор ресурсов. Аддоны пока представлены настройками: их ресурсы и совместимость ещё не подключены.</div><div class="modal-actions"><button class="secondary-button" id="profile-cancel">Отмена</button><button class="primary-button" id="profile-apply">Применить профиль</button></div>`,'ОКРУЖЕНИЕ ПРОЕКТА');
  $('#mc-version').value=profile.minecraft;
  $('#mc-version').onchange=e=>{const legacy=e.target.value==='1.20.1';$('#loader-version').innerHTML=`<option>${legacy?'Forge':'NeoForge'}</option>`;$('#create-version').innerHTML=`<option>${globalThis.CREATE_ASSETS?.packs?.[e.target.value]?.createVersion||'6.0'}</option>`;};
  $('#profile-cancel').onclick=closeModal;$('#profile-apply').onclick=()=>{profile={minecraft:$('#mc-version').value,loader:$('#loader-version').value,create:$('#create-version').value,addons:$$('.addon-option input:checked').map(i=>i.value)};refresh();renderCatalog();closeModal();toast('Профиль сохранён. Подключены модели Create '+profile.create);};
}
$('#profile').onclick=showProfile;$('#profile-rail').onclick=showProfile;
function download(data,name,type='application/json'){const url=URL.createObjectURL(new Blob([data],{type}));const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);}
function downloadProject(){download(JSON.stringify(projectData(),null,2),`${projectName.replace(/[<>:"/\\|?*]/g,'_')}.createstudio.json`);toast('Файл проекта скачан');}
$('#export').onclick=()=>{
  showModal('Экспорт конструкции',`<p class="modal-description">В файл попадут все поставленные блоки, включая скрытые слои и блоки без модели. Фильтры каталога не влияют на экспорт.</p><label class="modal-field">Формат<select id="export-format"><option value="nbt">Схематика Create (.nbt)</option><option value="project">Проект Create Studio (.createstudio.json)</option></select></label><div class="help-row"><span>Блоков в проекте</span><strong>${blocks.length}</strong></div><div class="help-row"><span>Профиль</span><span>Minecraft ${profile.minecraft} · ${profile.loader}</span></div><div class="modal-note">NBT сохраняет ID, координаты и состояния. Сохраняются скорость творческого двигателя, простые предметные фильтры и связи ремня. Инвентари, сущности и программы пока не поддерживаются. Для загрузки в игре нужны те же моды. Файл положить в папку schematics сборки.</div><div class="modal-actions"><button class="secondary-button" id="export-cancel">Отмена</button><button class="primary-button" id="export-download">Скачать</button></div>`,'ИЗ МАСТЕРСКОЙ — В МИР');
  $('#export-cancel').onclick=closeModal;$('#export-download').onclick=async()=>{if($('#export-format').value==='project'){downloadProject();closeModal();return;}const button=$('#export-download');button.disabled=true;try{window.StudioBehavior.reconcileBlocks(blocks,byKey);const result=await window.StudioSchematic.exportSchematic(blocks.map(b=>({...b,properties:renderer3d?.externalState(b)||b.properties})),byKey,profile.minecraft);if(window.studioDesktop?.saveSchematic){const saved=await window.studioDesktop.saveSchematic({name:projectName,bytes:result.bytes});if(!saved){button.disabled=false;return;}}else download(result.bytes,projectName.replace(/[<>:"/\\|?*]/g,'_')+'.nbt','application/octet-stream');closeModal();toast(`Экспортировано ${result.count} ${plural(result.count)} в .nbt`);}catch(error){toast(error.message);button.disabled=false;}};
};
function newProject(){showModal('Новый проект',`<p class="modal-description">Текущий проект останется в списке проектов в этом браузере.</p><label class="modal-field">Название проекта<input id="new-name" placeholder="Например, ферма железа" maxlength="100"></label><label class="modal-field">Начальная сцена<select id="new-template"><option value="empty">Пустая площадка</option><option value="demo">Андезитовая мастерская</option></select></label><div class="modal-actions"><button class="secondary-button" id="new-cancel">Отмена</button><button class="primary-button" id="new-create">Создать проект</button></div>`,'НАЧАЛО ЧЕГО-ТО БОЛЬШОГО');$('#new-cancel').onclick=closeModal;$('#new-create').onclick=()=>{archiveCurrent();kineticClock.reset();transportPreview.reset();simulationRunning=false;lastAnimationTime=null;projectName=$('#new-name').value.trim()||'Новый механизм';if($('#new-template').value==='demo')demo();else{blocks=[];nextId=1;selectedId=null;for(let x=-3;x<=3;x++)for(let z=-2;z<=2;z++)addBlock('stone',x,0,z);}history=[];future=[];hiddenLayers.clear();resetCamera();refresh();closeModal();toast('Новый проект создан');};}
$('#new-project').onclick=newProject;
function archiveCurrent(){try{const projects=JSON.parse(localStorage.getItem('create-studio-archive')||'[]').filter(p=>p.name!==projectName);projects.unshift(projectData());localStorage.setItem('create-studio-archive',JSON.stringify(projects.slice(0,8)));}catch{toast('Не удалось сохранить архив. Скачай текущий проект.');}}
function showProjectMenu(){showModal('Проект',`<button class="project-item" id="menu-new"><strong>Новый проект</strong><small>Пустая сцена или демонстрационный механизм</small></button><button class="project-item" id="menu-open"><strong>Открыть файл проекта</strong><small>Формат .createstudio.json</small></button><button class="project-item" id="menu-download"><strong>Скачать текущий проект</strong><small>Локальная копия конструкции и профиля</small></button><button class="project-item" id="menu-rename"><strong>Переименовать проект</strong><small>Дай своей идее имя</small></button>`);$('#menu-new').onclick=newProject;$('#menu-download').onclick=()=>{downloadProject();closeModal();};$('#menu-open').onclick=()=>{const input=document.createElement('input');input.type='file';input.accept='.json';input.onchange=async()=>{try{const data=JSON.parse(await input.files[0].text());const backup=projectData();readProject(data);try{const projects=JSON.parse(localStorage.getItem('create-studio-archive')||'[]');projects.unshift(backup);localStorage.setItem('create-studio-archive',JSON.stringify(projects.slice(0,8)));}catch{}history=[];future=[];hiddenLayers.clear();refresh();renderCatalog();closeModal();toast('Проект открыт');}catch{toast('Не удалось открыть файл. Выбери проект Create Studio версии 1.');}};input.click();};$('#menu-rename').onclick=()=>{showModal('Название проекта','<label class="modal-field">Название<input id="rename-input" maxlength="100"></label><div class="modal-actions"><button class="primary-button" id="rename-save">Сохранить</button></div>');$('#rename-input').value=projectName;$('#rename-save').onclick=()=>{projectName=$('#rename-input').value.trim()||projectName;refresh();closeModal();};};}
$('#project-menu').onclick=showProjectMenu;$('#close-tab').onclick=e=>{e.stopPropagation();showProjectMenu();};
$('#edit-menu').onclick=()=>{showModal('Правка',`<button class="project-item" id="edit-undo"><strong>Отменить действие</strong><small>Ctrl + Z · ${history.length} в истории</small></button><button class="project-item" id="edit-redo"><strong>Повторить действие</strong><small>Ctrl + Y · ${future.length} доступно</small></button><button class="project-item" id="edit-rotate"><strong>Повернуть выбранный блок</strong><small>R · поворот или смена оси X/Y/Z</small></button>`);$('#edit-undo').onclick=()=>{undo();closeModal();};$('#edit-redo').onclick=()=>{redo();closeModal();};$('#edit-rotate').onclick=()=>{rotateSelected();closeModal();};};
function showHelp(){showModal('Управление мастерской',`<p class="modal-description">Выбери блок в библиотеке и нажми на площадку, чтобы добавить его. Нажми на нужную грань блока: новый появится рядом с ней. Можно строить сбоку и на весу.</p>${[['Выделение','V'],['Постройка','B'],['Запуск / пауза анимации','Пробел'],['Поворот / смена оси','R'],['Удаление блока','Delete'],['Отмена / повтор','Ctrl + Z / Y'],['Сохранить локально','Ctrl + S'],['Поиск блока','/'],['Вращение камеры','Перетаскивание ПКМ'],['Перенос камеры','Зажать среднее колесо'],['Приближение','Прокрутка колеса']].map(([a,b])=>`<div class="help-row"><span>${a}</span><kbd>${b}</kbd></div>`).join('')}<div class="modal-note">Оригинальные модели и текстуры из локальных сборок. Автосоединения можно переопределять вручную. Стрелки ±X / ±Y / ±Z и кольца вращения видны вместе сразу при выделении. Наведение подсвечивает нужную ручку. Щелчок по стрелке: 1 блок в её направлении; по кольцу: 90°. Shift — обратно. Перетаскивание — несколько шагов. Кнопка «Запустить» включает кинематический предпросмотр. Скорость источника задаётся в RPM. Рабочие циклы не обрабатывают предметы.</div>`,'ПОЗНАКОМЬСЯ С ИНСТРУМЕНТАМИ');}
$('#help-menu').onclick=showHelp;$('#guide').onclick=showHelp;
$('#view-menu').onclick=()=>{showModal('Вид редактора',`<button class="project-item" id="view-reset"><strong>Вписать конструкцию</strong><small>Вернуть начальный ракурс и масштаб</small></button><button class="project-item" id="view-grid"><strong>${gridVisible?'Скрыть':'Показать'} сетку</strong><small>Сетка строительной площадки</small></button><button class="project-item" id="view-top"><strong>Вид сверху</strong><small>Удобно для планировки производства</small></button>`);$('#view-reset').onclick=()=>{resetCamera();closeModal();};$('#view-grid').onclick=()=>{setGrid(!gridVisible);closeModal();};$('#view-top').onclick=()=>{camera.pitch=1.25;camera.yaw=0;invalidate();closeModal();};};
$('#scene-mode').onclick=()=>$('#view-menu').click();
$('#settings').onclick=()=>{showModal('Настройки',`<p class="modal-description">Create Studio · Preview 0.9.2</p><div class="modal-note">Проекты автоматически сохраняются в локальном хранилище браузера. Для резервной копии скачай файл проекта.</div><label class="addon-option"><span>Контур выделения</span><input type="checkbox" class="switch" id="settings-outline" ${outlineVisible?'checked':''}></label><label class="addon-option"><span>Строительная сетка</span><input type="checkbox" class="switch" id="settings-grid" ${gridVisible?'checked':''}></label><p class="modal-description">Рендеринг обновляется при изменении сцены. Поддерживаются экраны с высокой плотностью пикселей и системная настройка уменьшения анимации.</p>`);$('#settings-outline').onchange=e=>{outlineVisible=e.target.checked;$('#outline').checked=outlineVisible;invalidate();};$('#settings-grid').onchange=e=>setGrid(e.target.checked);};
$$('[data-panel]').forEach(b=>b.onclick=()=>{panel=b.dataset.panel;$$('[data-panel]').forEach(el=>el.classList.toggle('active',el===b));$('#library-content').hidden=panel!=='library';$('#alternate-panel').hidden=panel==='library';$('#panel-heading').textContent={library:'Библиотека блоков',projects:'Мои проекты',materials:'Материалы'}[panel];$('#total-count').textContent=panel==='library'?catalog.length:panel==='materials'?new Set(blocks.map(b=>b.key)).size:'↗';if(panel!=='library')renderAlternatePanel();});
function renderAlternatePanel(){
  const target=$('#alternate-panel');target.replaceChildren();
  if(panel==='materials'){
    const counts=new Map();for(const b of blocks)counts.set(b.key,(counts.get(b.key)||0)+1);
    for(const [key,n] of [...counts].sort((a,b)=>b[1]-a[1])){const def=byKey[key],row=document.createElement('div');row.className='material-row';const dot=document.createElement('span');dot.className='material-dot';dot.style.background=def.color;const label=document.createElement('span');label.textContent=def.name;const count=document.createElement('strong');count.textContent=n;row.append(dot,label,count);target.append(row);}
    const button=document.createElement('button');button.className='secondary-button';button.style.marginTop='18px';button.textContent='Скачать список (.csv)';button.onclick=()=>download('\uFEFFБлок;Количество\n'+[...counts].map(([k,n])=>`${byKey[k].name};${n}`).join('\n'),'materials.csv','text/csv;charset=utf-8');target.append(button);
  }else if(panel==='projects'){
    const create=document.createElement('button');create.className='project-item';create.innerHTML='<strong>+ Новый проект</strong><small>Дай начало новой идее</small>';create.onclick=newProject;target.append(create);
    let archives=[];try{archives=JSON.parse(localStorage.getItem('create-studio-archive')||'[]');}catch{}
    if(!archives.length){const note=document.createElement('p');note.className='empty-state';note.textContent='Здесь появятся предыдущие проекты. Текущий проект сохраняется автоматически.';target.append(note);}
    for(const data of archives){const button=document.createElement('button');button.className='project-item';const name=document.createElement('strong');name.textContent=data.name;const note=document.createElement('small');note.textContent=`${data.blocks.length} ${plural(data.blocks.length)} · ${data.profile.minecraft}`;button.append(name,note);button.onclick=()=>{const current=projectData();try{readProject(data);const updated=archives.filter(p=>p.name!==data.name);updated.unshift(current);localStorage.setItem('create-studio-archive',JSON.stringify(updated.slice(0,8)));history=[];future=[];hiddenLayers.clear();refresh();renderCatalog();toast('Проект открыт');}catch{toast('Не удалось открыть сохранённый проект');}};target.append(button);}
  }
}
$$('[data-inspector]').forEach(b=>b.onclick=()=>{$$('[data-inspector]').forEach(el=>el.classList.toggle('active',el===b));$('#properties-content').hidden=b.dataset.inspector!=='properties';$('#layers-content').hidden=b.dataset.inspector!=='layers';renderLayers();});
function renderLayers(){const target=$('#layer-list');target.replaceChildren();for(const y of [...new Set(blocks.map(b=>b.y))].sort((a,b)=>b-a)){const row=document.createElement('label');row.className='layer-row';const check=document.createElement('input');check.type='checkbox';check.checked=!hiddenLayers.has(y);check.onchange=()=>{check.checked?hiddenLayers.delete(y):hiddenLayers.add(y);invalidate();};const label=document.createElement('span');label.textContent=`Слой ${y}`;const count=document.createElement('span');count.textContent=`${blocks.filter(b=>b.y===y).length} бл.`;row.append(check,label,count);target.append(row);}}
$('#all-layers').onclick=()=>{hiddenLayers.clear();renderLayers();invalidate();};
document.addEventListener('keydown',e=>{if(['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)||$('#modal').open||window.StudioControlUI?.isOpen())return;const key=e.code?.startsWith('Key')?e.code.slice(3).toLowerCase():e.key.toLowerCase();if((e.ctrlKey||e.metaKey)&&key==='s'){e.preventDefault();persist(true);}else if((e.ctrlKey||e.metaKey)&&key==='z'){e.preventDefault();e.shiftKey?redo():undo();}else if((e.ctrlKey||e.metaKey)&&key==='y'){e.preventDefault();redo();}else if(e.code==='Space'){e.preventDefault();setSimulationRunning(!simulationRunning);}else if(key==='v'||key==='м')setTool('select');else if(key==='b'||key==='и')setTool('build');else if(key==='w'||key==='ц')setTransformMode('move');else if(key==='e'||key==='у')setTransformMode('rotate');else if(key==='r'||key==='к')rotateSelected();else if(key==='delete'||key==='backspace'){e.preventDefault();deleteSelected();}else if(key==='/'){e.preventDefault();if(panel!=='library')$('[data-panel="library"]').click();$('#search').focus();}else if(key==='escape'){setTool('select');selectedId=null;updateSelection();invalidate();}});
demo();try{const saved=localStorage.getItem(storageKey);if(saved)readProject(JSON.parse(saved));}catch{toast('Не удалось восстановить проект. Открыта демонстрационная сцена.');}
for(const b of blocks){if(b.key==='funnel'&&blocks.some(other=>other.id!==b.id&&other.key==='belt'&&other.x===b.x&&other.y===b.y&&other.z===b.z)&&!blocks.some(other=>other.x===b.x&&other.y===b.y+1&&other.z===b.z))b.y++;}
renderCatalog();refresh();

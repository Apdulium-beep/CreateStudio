'use strict';
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const {AXIAL_BLOCKS,axisOf,adjacentCell,placementAxis,nextAxis,pointerMode,handleClickStep}=window.StudioInteraction;
if(window.studioDesktop)document.documentElement.classList.add('has-desktop');
const catalog = window.StudioStarter.starterCatalog([
  { key:'press', name:'Механический пресс', id:'create:mechanical_press', mod:'create', category:'kinetics', color:'#888e78' },
  { key:'gear', name:'Шестерня', id:'create:cogwheel', mod:'create', category:'kinetics', color:'#ac8f58' },
  { key:'shaft', name:'Вал', id:'create:shaft', mod:'create', category:'kinetics', color:'#9da18f' },
  { key:'belt', name:'Конвейер', id:'create:belt', mod:'create', category:'logistics', color:'#575a4e' },
  { key:'casing', name:'Андезитовый корпус', id:'create:andesite_casing', mod:'create', category:'building', color:'#928c70' },
  { key:'depot', name:'Депо', id:'create:depot', mod:'create', category:'logistics', color:'#9e9b86' },
  { key:'largegear', name:'Большая шестерня', id:'create:large_cogwheel', mod:'create', category:'kinetics', color:'#ac8f58' },
  { key:'funnel', name:'Андезитовый шлюз', id:'create:andesite_funnel', mod:'create', category:'logistics', color:'#7f8a73' },
  { key:'chest', name:'Сундук', id:'minecraft:chest', mod:'minecraft', category:'logistics', color:'#b18c52' },
  { key:'stone', name:'Каменные кирпичи', id:'minecraft:stone_bricks', mod:'minecraft', category:'building', color:'#aaa997' },
  { key:'motor', name:'Творческий мотор', id:'create:creative_motor', mod:'create', category:'kinetics', color:'#8e829b' },
  { key:'glass', name:'Стекло в раме', id:'create:framed_glass', mod:'create', category:'building', color:'#b9c9b0' }
]);
const byKey = Object.fromEntries(catalog.map(b => [b.key,b]));
let blocks = [], nextId = 1, selectedId = null, activeBlock = 'press';
let projectName = '';
let profile = window.StudioProjects.projectProfile();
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
document.addEventListener('studio-renderer-status',event=>{
  if(!document.body.classList.contains('at-start'))toast(event.detail);
});
const Projects=window.StudioProjects;
const builtinBlocks=Object.fromEntries(catalog.map(def=>[def.key,{...def}]));
let workspace,projectId,saveError=false;
let flows=[],projectFolder=null,openingProject=false,changeNumber=0,folderBusy=false;
const addBlock=(key,x,y,z,axis='y')=>{
  const b={id:nextId++,key,x,y,z,rotation:0};if(AXIAL_BLOCKS.has(key))b.axis=axis;blocks.push(b);return b;
};
function projectData(includeFolder=true){
  return {format:'create-studio',version:1,sceneRevision:2,projectId,name:projectName,profile,blocks,nextId,selectedId,flows,
    ...includeFolder&&projectFolder?{folder:projectFolder}:{},
    view:{camera,hiddenLayers:[...hiddenLayers]}};
}
function registerMissingBlocks(){
  for(const b of blocks)if(!Object.hasOwn(byKey,b.key))byKey[b.key]={key:b.key,id:b.key,name:b.key,mod:b.key.split(':')[0],category:'building',color:'#b58a61',status:'missing'};
}
function clearGesture(){
  pointerStart=null;beltStart=beltPreview=hoverCell=null;dragged=false;
  renderer3d?.hoverGizmo(null);renderer3d?.hoverControl(null);renderer3d?.hoverModel(null);
  $('#block-control-hint').hidden=true;
}
function activateProject(data){
  clearTimeout(saveTimer);clearGesture();window.StudioControlUI?.close?.();
  openingProject=true;flows=data.flows||[];projectFolder=data.folder||null;changeNumber=0;
  window.StudioFlowUI?.reset();
  projectId=data.projectId;projectName=data.name;profile=data.profile;
  blocks=data.blocks;nextId=data.nextId;selectedId=data.selectedId;
  registerMissingBlocks();
  activeBlock=blocks.find(b=>b.id===selectedId)?.key||'press';
  kineticClock.reset();transportPreview.reset();simulationRunning=false;lastAnimationTime=null;
  placementAxisOverride=null;placementProperties={};placementManualProperties=[];placementAutoConnect=true;
  history=[];future=[];setTool('select');
  hiddenLayers=new Set(Array.isArray(data.view?.hiddenLayers)?data.view.hiddenLayers.filter(n=>Number.isInteger(n)&&n>=0&&n<=32):[]);
  camera=window.StudioInteraction.readCamera(data.view)||window.StudioInteraction.defaultCamera();
  $('#zoom-label').textContent=Math.round(camera.zoom*100)+'%';
  window.StudioLibraryUI?.prepareProfile?.(profile.minecraft);
  refresh();renderCatalog();
  if(!data.view?.camera&&blocks.length)fitScene();
  openingProject=false;window.StudioFlowUI?.sync();
}
function switchProject(data,message='Проект открыт'){
  try{
    if(!workspace)throw Error('Локальное хранилище недоступно. Сохрани текущий проект в файл.');
    const incoming=workspace.switchTo(projectData(),data);
    window.StudioLoading?.scene('Открываем модель',incoming.blocks);
    activateProject(incoming);closeModal();enterEditor();toast(message);return true;
  }catch(error){showError(error);return false;}
}
function errorText(error){
  if(error?.name==='QuotaExceededError')return 'Не хватает места для сохранения. Сохрани копию в файл и освободи место в «Моих проектах».';
  if(error instanceof SyntaxError)return 'Файл повреждён или содержит некорректный JSON.';
  return String(error?.message||error).replace(/^Error invoking remote method '[^']+': (Error: )?/,'');
}
function showError(error){
  const message=errorText(error);
  if(!$('#modal').open)return toast(message);
  let warning=$('#dialog-error');
  if(!warning){warning=document.createElement('p');warning.id='dialog-error';warning.className='dialog-error';warning.setAttribute('role','alert');$('#modal-body').append(warning);}
  warning.textContent=message;warning.scrollIntoView({block:'nearest'});
}
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),3500);}
function persist(announce=false){
  clearTimeout(saveTimer);
  try{
    if(!workspace)throw Error('Локальное хранилище недоступно. Сохрани проект в файл.');
    workspace.save(projectData());saveError=false;$('#autosave').classList.remove('warning');
    updateSaveLabel();
    if(announce)toast('Проект сохранён на этом устройстве');return true;
  }catch(error){
    $('#autosave').textContent='Не сохранено · в файл';$('#autosave').classList.add('warning');
    if(announce||!saveError)showError(error);saveError=true;return false;
  }
}
function updateSaveLabel(){
  const target=$('#autosave');
  target.classList.toggle('draft',!!projectFolder?.dirty);
  target.textContent=projectFolder?(projectFolder.dirty?'Черновик · Ctrl+S':'В папке'):'Сохранено локально';
  target.title=projectFolder?(projectFolder.dirty?'Сохранено локально. Нажми, чтобы обновить файлы проекта.':'Проект сохранён в папке '+projectFolder.label):'Сохранено на этом устройстве';
}
function scheduleSave(mark=true){
  if(mark&&!openingProject){changeNumber++;if(projectFolder)projectFolder.dirty=true;}
  if(!saveError)$('#autosave').textContent='Сохранение…';
  clearTimeout(saveTimer);saveTimer=setTimeout(()=>persist(),500);
}
async function folderAction(action){
  if(!window.studioDesktop?.projectFolder)return toast('Папки проектов доступны в приложении Windows');
  if(folderBusy)return;
  folderBusy=true;
  const startId=projectId,change=changeNumber;
  let job;
  const start=()=>job=window.StudioLoading?.begin(action==='open'?'Открываем проект':'Сохраняем проект',
    {delay:180,blocks:action==='open'?[]:blocks});
  const unsubscribe=window.studioDesktop.onSelectionConfirmed?.(confirmed=>{if(confirmed===action)start();});
  if(action==='save')start();
  try{
    const writing=action==='save'||action==='create';
    const result=await window.studioDesktop.projectFolder({action,folder:projectFolder,project:writing?projectData(false):undefined});
    if(!result||startId!==projectId){job?.cancel();return;}
    if(action==='open'){
      const incoming=Projects.readProject(result.project,builtinBlocks,true);
      incoming.folder=result.folder;
      if(switchProject(incoming,'Папка проекта открыта'))$('[data-panel="files"]').click();
      else job?.cancel();
    }else if(writing){
      projectFolder={...result,dirty:changeNumber!==change};
      persist();
      closeModal();
      if(panel==='files')renderAlternatePanel();
      toast(projectFolder.dirty?'Версия записана. Есть новые изменения.':'Проект сохранён в папке «'+result.label+'»');
    }
  }catch(error){job?.cancel();showError(error);}
  finally{unsubscribe?.();folderBusy=false;job?.finish();}
}
function saveCurrent(){
  if(projectFolder)return folderAction('save');
  return persist(true);
}
async function exportToFolder(name,kind,data){
  const file=await window.studioDesktop.projectFolder({action:'export',folder:projectFolder,name,kind,data});
  window.StudioFlowUI?.refreshExports();
  toast('Сохранено в exports/'+file);return file;
}
window.addEventListener('beforeunload',()=>{if(projectId)persist();});
function updateHistoryButtons(){
  $('#undo').disabled=!history.length;$('#redo').disabled=!future.length;
  $('#delete').disabled=selectedId==null;
}
function snapshot(){history.push(JSON.stringify({blocks,selectedId,stress:profile.stress}));if(history.length>60)history.shift();future=[];}
function undo(){if(!history.length)return toast('Пока нечего отменять');future.push(JSON.stringify({blocks,selectedId,stress:profile.stress}));restore(history.pop());}
function redo(){if(!future.length)return toast('Пока нечего повторять');history.push(JSON.stringify({blocks,selectedId,stress:profile.stress}));restore(future.pop());}
function restore(s){clearGesture();const data=JSON.parse(s);blocks=data.blocks;profile.stress=data.stress;registerMissingBlocks();selectedId=data.selectedId;activeBlock=blocks.find(b=>b.id===selectedId)?.key||activeBlock;nextId=Math.max(nextId,...blocks.map(b=>b.id+1));refresh();}
function invalidate(){if(!framePending){framePending=true;requestAnimationFrame(frame);}}
function updateProfileUI(){
  const library=window.StudioLibraryUI?.summary(profile.minecraft);
  if(renderer3d&&renderer3d.version!==profile.minecraft){renderer3d.setPack(profile.minecraft);renderer3d.redrawIcons();}
  const addons=library?.mods.filter(m=>!['create','minecraft'].includes(m.id)&&(!profile.enabledMods||profile.enabledMods.includes(m.id)))||[];
  const n=addons.length,word=n%10===1&&n%100!==11?'аддон':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'аддона':'аддонов';
  if(library){profile.create=library.mods.find(m=>m.id==='create')?.version?.replace(/\$\{.*?\}/g,'')||'';profile.addons=addons.map(m=>m.id);}
  $('#profile').title=library?'Локальные ресурсы · JAR '+library.files.length:'Учебный набор · без JAR';
  $('#profile-title').textContent='Create · '+profile.minecraft;
  $('#profile-subtitle').innerHTML='<i></i>'+profile.loader+' · '+(n?n+' '+word:library?'без аддонов':'локальный профиль');
  window.StudioLibraryUI?.ensureProfile(profile.minecraft);
}
function refresh(mark=true){
  window.StudioBelts.migrateLegacyBelts(blocks,byKey);
  window.StudioBehavior.reconcileBlocks(blocks,byKey);
  sceneRevision++;kineticNetwork=window.StudioKinetics.solveKinetics(blocks,byKey,profile.stress);kineticClock.retain(blocks);
  const library=window.StudioLibraryUI?.summary(profile.minecraft);
  const recipes=window.StudioPlanner.processingForProfile(library,profile.enabledMods);
  transportPreview.sync(blocks,byKey,kineticNetwork,recipes??window.StudioStarter.sampleProcessing);
  updateSimulationUI();window.StudioReview?.update();
  $('#project-name').textContent=projectName;$('#project-tab-name').textContent=projectName;window.StudioFlowUI?.sync();document.title=`${projectName} — Create Studio`;
  $('#scene-block-count').textContent=`${blocks.length} ${plural(blocks.length)}`;$('#summary-count').textContent=blocks.length;$('#summary-unit').textContent=plural(blocks.length);
  const dims=['x','y','z'].map(a=>blocks.length?Math.max(...blocks.map(b=>b[a]))-Math.min(...blocks.map(b=>b[a]))+1:0);
  $('#summary-size').textContent=dims.join(' × ');updateProfileUI();updateSelection();renderLayers();window.StudioBlockUI?.updateTrial();if(panel!=='library')renderAlternatePanel();invalidate();scheduleSave(mark);
}
function plural(n,one='блок',few='блока',many='блоков'){
  return n%10===1&&n%100!==11?one:n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?few:many;
}
function countLabel(n,...forms){return n.toLocaleString('ru')+' '+plural(n,...forms);}
function flowCounts(flow){
  return countLabel(flow.nodes.length,'этап','этапа','этапов')+' · '+countLabel(flow.edges.length,'связь','связи','связей');
}
function updateSelection(){
  updateHistoryButtons();
  const selected=blocks.find(b=>b.id===selectedId);const def=byKey[selected?.key||activeBlock]||byKey.press;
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
  const displayRpm=info?.rpm??0;$('#kinetic-rpm').textContent=selected&&info?Number(displayRpm.toFixed(2)):0;$('#kinetic-meter').style.width=`${Math.min(100,Math.abs(selected&&info?displayRpm:0)/256*100)}%`;
  const status=$('#kinetic-status');status.textContent=!info?'Для этого механизма ещё нет правил кинематики':!selected?'Поставь блок на сцену':info.reason+(info.status==='powered'&&!simulationRunning?' · на паузе':'');status.classList.toggle('warning',['conflict','overspeed','overloaded'].includes(info?.status));
  const intrinsic=info?.intrinsic;$('#kinetic-test-row').hidden=!info||!!intrinsic;$('#kinetic-test-drive').checked=selected?.kinetics?.externalDrive===true;$('#kinetic-test-drive').disabled=!selected||!info;
  $('#kinetic-input-row').hidden=!info||!(intrinsic&&!info.generator||selected?.kinetics?.externalDrive);$('#kinetic-drive-rpm').disabled=!selected;$('#kinetic-drive-rpm').value=selected?.kinetics?.rpm??32;
  $('#kinetic-drive-hint').textContent=selected?.kinetics?.externalDrive?'Внешний привод действует только в редакторе и не создаёт источник энергии в Minecraft.':info?'Знак RPM задаёт направление относительно мировой оси. Вращение требует соединения с приводом.':'';
  window.StudioReview?.inspect(selected,info);
  $('#kinetic-safe-speed').hidden=!selected||info?.safeRpm==null;$('#kinetic-safe-speed').textContent=`Установить безопасные ${info?.safeRpm} RPM`;$('#kinetic-safe-speed').onclick=()=>{if(!selected||info?.safeRpm==null)return;snapshot();selected.kinetics={...selected.kinetics,rpm:info.safeRpm};refresh();setSimulationRunning(true);};
}
window.updateKineticInspector=updateKineticInspector;
function setSimulationRunning(value){simulationRunning=value;lastAnimationTime=null;updateSimulationUI();updateSelection();invalidate();}
$('#simulation-toggle').onclick=()=>setSimulationRunning(!simulationRunning);
$('#simulation-reset').onclick=()=>{kineticClock.reset();transportPreview.reset();window.StudioTransportUI?.update(true);lastAnimationTime=null;invalidate();toast('Предпросмотр сброшен; пробные запасы очищены');};
$('#simulation-rate').onchange=e=>{simulationRate=Number(e.target.value)||1;savePreferences();lastAnimationTime=null;invalidate();};
$('#kinetic-drive-rpm').onchange=e=>{const selected=blocks.find(b=>b.id===selectedId),rpm=Number(e.target.value);if(!selected)return;if(!Number.isInteger(rpm)||e.target.value===''||Math.abs(rpm)>256){e.target.value=selected.kinetics?.rpm??32;return toast('Допустимо от −256 до +256 RPM');}snapshot();selected.kinetics={...selected.kinetics,rpm};refresh();};
$('#kinetic-test-drive').onchange=e=>{const selected=blocks.find(b=>b.id===selectedId);if(!selected)return;snapshot();selected.kinetics={...selected.kinetics,externalDrive:e.target.checked};refresh();};
function selectBlock(b){
  selectedId=b.id;activeBlock=b.key;placementProperties={...byKey[b.key]?.defaultState};
  placementAxisOverride=null;placementManualProperties=[];placementAutoConnect=true;updateSelection();
  for(const card of $$('.block-card'))card.classList.toggle('active',card.dataset.blockKey===b.key);
  invalidate();
}
function deleteSelected(){if(selectedId==null)return toast('Выбери блок на сцене');const b=blocks.find(b=>b.id===selectedId);snapshot();blocks=b&&window.StudioBelts.isBelt(b,byKey)?window.StudioBelts.removeBeltChain(b,blocks,byKey):blocks.filter(b=>b.id!==selectedId);selectedId=null;beltStart=null;beltPreview=null;refresh();toast(b?.settings?.belt?'Ремень снят, опорные валы сохранены':'Блок удалён');}
function rotateSelected(){const b=blocks.find(b=>b.id===selectedId);if(!b){if(tool==='build'&&AXIAL_BLOCKS.has(activeBlock)){placementAxisOverride=nextAxis(placementAxisOverride||hoverCell?.axis||'y');if(hoverCell)hoverCell.axis=placementAxisOverride;updateSelection();invalidate();return toast('Ось нового блока: '+placementAxisOverride.toUpperCase());}return toast('Выбери блок на сцене');}if(b.settings?.belt)return toast('Ориентацию ремня задают опорные валы');snapshot();if(AXIAL_BLOCKS.has(b.key)){b.axis=nextAxis(axisOf(b));b.rotation=0;}else if(!window.StudioLibraryUI?.rotateState(b))b.rotation=((b.rotation||0)+1)%4;refresh();}
function markActive(button,active){
  button.classList.toggle('active',active);
  button.setAttribute('aria-pressed',String(active));
}
function setTool(t){if(t==='build'&&byKey[activeBlock]?.id==='create:belt')t='belt';tool=t;if(t!=='belt'){beltStart=null;beltPreview=null;}if(t==='belt')activeBlock=byKey.belt?'belt':'create:belt';$$('[data-tool]').forEach(b=>markActive(b,b.dataset.tool===t));scene.style.cursor=['build','belt'].includes(t)?'crosshair':'default';if(t==='belt')toast('Выбери первый вал, затем второй');invalidate();}
function setTransformMode(){setTool('select');}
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
  if(panel==='library')$('#total-count').textContent=items.length.toLocaleString('ru');

}

// GPU-backed scene: original block models, textured faces, depth-tested picking.
function renderIcon(canvas,key,w,h,orientation){renderer3d?.icon(canvas,key,w,h,orientation);}
// Resize clears the WebGL buffer. Repaint it in the same frame.
function drawScene(){
  if(sceneWidth && sceneHeight)renderer3d?.resize(sceneWidth,sceneHeight);
  renderer3d?.render({blocks,selectedId:window.StudioBlockUI?.isInspecting()?null:selectedId,lids:window.StudioBlockUI?.lids,gridVisible,outlineVisible,hiddenLayers,hoverCell,tool,activeBlock,transformMode,sceneRevision,beltPreview,transportPackets:transportPreview.renderPackets(),processingPoses:transportPreview.processing.poses(),phases:kineticClock.phases,kineticNetwork,version:profile.minecraft,...camera});}
const resizeObserver=new ResizeObserver(()=>{const rect=scene.getBoundingClientRect();if(!rect.width||!rect.height)return;sceneWidth=rect.width;sceneHeight=rect.height;invalidate();});
resizeObserver.observe(scene);
function frame(timestamp){framePending=false;const active=simulationRunning&&!document.hidden&&(kineticNetwork.powered>0||transportPreview.passive);if(active){if(lastAnimationTime!=null){const dt=Math.min(.25,Math.max(0,(timestamp-lastAnimationTime)/1000))*simulationRate;kineticClock.advance(dt,kineticNetwork);transportPreview.advance(dt);}lastAnimationTime=timestamp;}else lastAnimationTime=null;window.StudioTransportUI?.update(false,timestamp);window.StudioBlockUI?.update();if(window.StudioFlowUI?.active())window.StudioFlowUI.update(timestamp);else drawScene();if(active)invalidate();}
document.addEventListener('visibilitychange',()=>{lastAnimationTime=null;invalidate();});
function groundCell(x,y){return renderer3d?.groundCell(x,y)||{x:0,y:1,z:0};}
function placementAt(x,y,pick=renderer3d?.pick(x,y)){const target=transportPreview.blocks.get(pick?.id);const cell=target?adjacentCell(target,pick.normal):groundCell(x,y);const axis=placementAxisOverride||placementAxis(activeBlock,target,pick?.normal||{x:0,y:1,z:0});return {...cell,...(axis?{axis}:{})};}

let pointerStart=null,dragged=false;
scene.tabIndex=0;
function transformBlock(start,steps){
  const b=blocks.find(b=>b.id===start.block.id);if(!b)return;let next;
  if(b.settings?.belt){if(!start.warned)toast('Сними ремень и переставь опорные валы, затем натяни его снова');start.warned=true;return;}
  if(start.handle.mode==='move'){next={...structuredClone(start.block),[start.handle.axis]:start.block[start.handle.axis]+steps};if(Math.abs(next.x)>32||Math.abs(next.z)>32||next.y<0||next.y>32)return; if(blocks.some(other=>other.id!==b.id&&other.x===next.x&&other.y===next.y&&other.z===next.z)){if(start.lastBlocked!==steps)toast('Эта ячейка занята');start.lastBlocked=steps;return;}}
  else{next=window.StudioBehavior.rotatedBlock(start.block,byKey[b.key],start.handle.axis,steps);if(!next){if(!start.warned)toast('У этого блока нет состояния для поворота вокруг '+start.handle.axis.toUpperCase());start.warned=true;return;}}
  if(JSON.stringify(b)===JSON.stringify(next))return;if(!start.saved){snapshot();start.saved=true;}Object.assign(b,next);refresh();
}
function showControlHint(control,event,target){
  const hint=$('#block-control-hint'),api=window.StudioBlockControls;
  let message='';
  if(control){
    const b=transportPreview.blocks.get(control.id),def=byKey[b?.key],spec=api.filterSpec(def?.id);
    if(control.kind==='speed')message='Скорость '+(b?.kinetics?.rpm??32)+' RPM · ЛКМ / колесо';
    else if(spec)message=spec.label+' · '+api.describeFilter(api.readFilter(b,spec.sided?control.side:null))+(spec.count?' · ЛКМ / колесо':' · ЛКМ');
  }else if(target)message=window.StudioBlockUI?.hint(target);
  hint.hidden=!message;if(!message)return;
  hint.textContent=message;
  const viewport=$('#viewport').getBoundingClientRect();
  hint.style.left=Math.max(8,Math.min(event.clientX-viewport.left+16,viewport.width-hint.offsetWidth-8))+'px';
  hint.style.top=Math.max(52,Math.min(event.clientY-viewport.top+14,viewport.height-hint.offsetHeight-9))+'px';
}
function beltClick(hit){if(!hit||!window.StudioBelts.isBeltAnchor(hit,byKey))return toast('Выбери обычный вал; оси обоих валов должны совпадать');const start=blocks.find(b=>b.id===beltStart);if(!start){beltStart=hit.id;selectedId=hit.id;beltPreview=null;updateSelection();invalidate();return toast('Первый вал выбран. Теперь нажми на второй вал.');}try{const plan=window.StudioBelts.planBelt(start,hit,blocks,byKey),result=window.StudioBelts.applyBeltPlan(plan,blocks,nextId,byKey);snapshot();blocks=result.blocks;nextId=result.nextId;selectedId=hit.id;beltStart=null;beltPreview=null;refresh();toast(`Ремень натянут: ${plan.length} блоков`);}catch(error){toast(error.message);}}
scene.addEventListener('pointerdown',e=>{if(pointerMode(e.button)==null||pointerStart)return;e.preventDefault();scene.focus({preventScroll:true});const rect=scene.getBoundingClientRect(),control=e.button===0?renderer3d?.pickControl(e.clientX-rect.left,e.clientY-rect.top):null,handle=e.button===0&&!control&&tool!=='belt'?renderer3d?.pickGizmo(e.clientX-rect.left,e.clientY-rect.top):null,selected=blocks.find(b=>b.id===selectedId);scene.setPointerCapture(e.pointerId);pointerStart={pointerId:e.pointerId,x:e.clientX,y:e.clientY,localX:e.clientX-rect.left,localY:e.clientY-rect.top,yaw:camera.yaw,pitch:camera.pitch,target:{...camera.target},mode:control?'control':pointerMode(e.button,!!(handle&&selected)),control,handle,block:handle&&selected?structuredClone(selected):null};renderer3d?.gizmo?.setHover(handle);showControlHint(null,e);scene.style.cursor=e.button===0?(handle?'move':'pointer'):'grabbing';dragged=false;});
scene.addEventListener('pointermove',e=>{
  const rect=scene.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;
  if(pointerStart){
    const dx=e.clientX-pointerStart.x,dy=e.clientY-pointerStart.y;
    if(Math.abs(dx)+Math.abs(dy)>4)dragged=true;
    if(dragged){
      if(pointerStart.mode==='transform'){
        const steps=renderer3d.dragGizmo(pointerStart.handle,pointerStart.localX,pointerStart.localY,x,y);
        transformBlock(pointerStart,steps);
      }else if(pointerStart.mode==='pan'&&renderer3d)camera.target=renderer3d.panFrom(pointerStart.target,dx,dy);
      else if(pointerStart.mode==='orbit'){
        camera.yaw=pointerStart.yaw-dx*.008;camera.pitch=Math.max(.08,Math.min(Math.PI/2,pointerStart.pitch+dy*.005));
      }
      invalidate();
    }
    return;
  }
  const pick=renderer3d?.pick(x,y),target=transportPreview.blocks.get(pick?.id);
  renderer3d?.hoverModel(x,y,pick);
  const control=renderer3d?.hoverControl(x,y,pick),handle=control||tool==='belt'?renderer3d?.hoverGizmo(null):renderer3d?.hoverGizmo(x,y);
  showControlHint(control,e,!handle&&tool==='select'?target:null);
  scene.style.cursor=control||handle?'pointer':['build','belt'].includes(tool)?'crosshair':'default';
  if(tool==='build'){
    hoverCell=handle||control?null:placementAt(x,y,pick);invalidate();
  }else if(tool==='belt'&&beltStart!=null){
    const start=transportPreview.blocks.get(beltStart);beltPreview=null;
    if(start&&target)try{beltPreview=window.StudioBelts.planBelt(start,target,blocks,byKey);}catch{}
    invalidate();
  }
});
scene.addEventListener('pointerup',e=>{
  if(!pointerStart||e.pointerId!==pointerStart.pointerId)return;const start=pointerStart,mode=start.mode;pointerStart=null;scene.style.cursor=tool==='build'?'crosshair':'default';if(dragged&&(mode==='pan'||mode==='orbit'))scheduleSave();if(mode==='control'){if(!dragged)window.StudioControlUI?.open(start.control,{x:e.clientX,y:e.clientY});return;}if(mode==='transform'){if(!dragged)transformBlock(start,handleClickStep(start.handle,e.shiftKey));return;}if(dragged||mode==='pan')return;
  const rect=scene.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top,pick=renderer3d?.pick(x,y),hit=transportPreview.blocks.get(pick?.id);
  if(mode==='orbit'){
    if(tool==='belt'&&beltStart!=null){beltStart=beltPreview=null;selectedId=null;updateSelection();invalidate();return;}
    window.StudioBlockUI?.open(hit,pick,{x:e.clientX,y:e.clientY});return;
  }
  if(tool==='belt'){beltClick(hit);return;}if(tool==='build'){
    if(hit&&window.StudioBelts.isBelt(hit,byKey)&&window.StudioBelts.isBeltAnchor({key:activeBlock},byKey)){if(hit.properties?.part!=='middle')return toast('В этом сегменте уже есть вал');snapshot();Object.assign(hit,window.StudioBelts.installPulley(hit,byKey));selectedId=hit.id;refresh();return toast('Вал установлен в ремень');}
    if(blocks.length>=Projects.MAX_BLOCKS)return toast('Достигнут лимит в 15 000 блоков');
    const cell=placementAt(x,y,pick);
    if(Math.abs(cell.x)>32||Math.abs(cell.z)>32||cell.y<0||cell.y>32)return toast('Рабочая область: X/Z от −32 до 32, Y от 0 до 32');
    if(blocks.some(b=>b.x===cell.x&&b.y===cell.y&&b.z===cell.z))return toast('Эта ячейка уже занята');
    snapshot();const b=addBlock(activeBlock,cell.x,cell.y,cell.z,cell.axis);b.properties=window.StudioBlockControls.orientPlacement(byKey[activeBlock],pick?.normal||{x:0,y:1,z:0},placementProperties,placementManualProperties);b.manualProperties=[...placementManualProperties];b.autoConnect=placementAutoConnect;selectedId=b.id;hoverCell=null;refresh();
  }else if(hit){selectBlock(hit);}else{selectedId=null;updateSelection();invalidate();}
});
function stopPointer(){pointerStart=null;scene.style.cursor=tool==='build'?'crosshair':'default';}
scene.addEventListener('pointercancel',stopPointer);scene.addEventListener('lostpointercapture',stopPointer);scene.addEventListener('pointerleave',()=>{hoverCell=null;if(!pointerStart){renderer3d?.hoverGizmo(null);renderer3d?.hoverControl(null);renderer3d?.hoverModel(null);$('#block-control-hint').hidden=true;}invalidate();});scene.addEventListener('auxclick',e=>{if(e.button===1)e.preventDefault();});scene.addEventListener('contextmenu',e=>e.preventDefault());
scene.addEventListener('wheel',e=>{
  e.preventDefault();const rect=scene.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top,control=renderer3d?.pickControl(x,y);
  if(control&&window.StudioControlUI?.scroll(control,e))return;
  const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?rect.height:1);
  camera=window.StudioInteraction.zoomAt(camera,camera.zoom*Math.exp(-delta*.001),x,y,rect.width,rect.height);zoom(camera.zoom);
},{passive:false});
function zoom(value){
  camera.zoom=window.StudioInteraction.clampZoom(value);$('#zoom-label').textContent=Math.round(camera.zoom*100)+'%';
  invalidate();scheduleSave();
}
function resetCamera(){camera=window.StudioInteraction.defaultCamera();zoom(1);}
function fitScene(){
  if(!blocks.length)return resetCamera();
  const rect=scene.getBoundingClientRect(),fit=window.StudioInteraction.fitCamera(blocks,hiddenLayers,camera,rect.width,rect.height,byKey);
  if(!fit)return toast('Нет видимых блоков. Включи нужные слои.');
  camera=fit;zoom(camera.zoom);
}
function focusBlock(b){
  if(!b)return;
  hiddenLayers.delete(b.y);renderLayers();setTool('select');selectBlock(b);
  camera.target={x:b.x,y:b.y+.5,z:b.z};zoom(Math.max(1.45,camera.zoom));
}
$('#search').addEventListener('input',renderCatalog);
$$('[data-category]').forEach(b=>b.addEventListener('click',()=>{categoryFilter=b.dataset.category;$$('[data-category]').forEach(el=>el.classList.toggle('active',el===b));renderCatalog();}));
$('#reset-filter').onclick=()=>{modFilter=categoryFilter='all';$('#search').value='';$$('[data-category]').forEach(b=>b.classList.toggle('active',b.dataset.category==='all'));renderCatalog();};
$$('[data-tool]').forEach(b=>b.onclick=()=>setTool(b.dataset.tool));$('#undo').onclick=undo;$('#redo').onclick=redo;$('#delete').onclick=deleteSelected;$('#rotate').onclick=rotateSelected;
$('#zoom-in').onclick=()=>zoom(camera.zoom*1.15);$('#zoom-out').onclick=()=>zoom(camera.zoom/1.15);$('#fit').onclick=fitScene;$('#orientation').onclick=resetCamera;
const prefKey='create-studio-settings';
function savePreferences(){
  try{localStorage.setItem(prefKey,JSON.stringify({grid:gridVisible,outline:outlineVisible,daylight:$('#viewport').classList.contains('daylight'),rate:simulationRate}));}catch{}
}
function setGrid(value){
  gridVisible=value;$('#grid-toggle').classList.toggle('active',value);$('#grid-check').checked=value;savePreferences();invalidate();
}
function setOutline(value){outlineVisible=value;$('#outline').checked=value;savePreferences();invalidate();}
function setDaylight(value){
  $('#viewport').classList.toggle('daylight',value);$('#light-toggle').classList.toggle('active',value);savePreferences();invalidate();
}
function loadPreferences(){
  try{
    const prefs=JSON.parse(localStorage.getItem(prefKey)||'{}');
    if([.25,.5,1,2].includes(prefs.rate)){simulationRate=prefs.rate;$('#simulation-rate').value=String(simulationRate);}
    setGrid(prefs.grid!==false);setOutline(prefs.outline!==false);setDaylight(prefs.daylight===true);
  }catch{}
}
$('#grid-toggle').onclick=()=>setGrid(!gridVisible);$('#grid-check').onchange=e=>setGrid(e.target.checked);
$('#outline').onchange=e=>setOutline(e.target.checked);
$('#light-toggle').onclick=()=>setDaylight(!$('#viewport').classList.contains('daylight'));
['x','y','z'].forEach(a=>$(`#pos-${a}`).onchange=e=>{const b=blocks.find(b=>b.id===selectedId);if(!b)return;if(b.settings?.belt){e.target.value=b[a];return toast('Сними ремень перед переносом опорных валов');}const value=Number(e.target.value);if(!Number.isInteger(value)||value< (a==='y'?0:-32)||value>32){e.target.value=b[a];return toast('Введи целую координату в пределах рабочей области');}if(blocks.some(other=>other.id!==b.id&&['x','y','z'].every(axis=>other[axis]===(axis===a?value:b[axis])))){e.target.value=b[a];return toast('В этой позиции уже есть блок');}snapshot();b[a]=value;refresh();});
$('#direction').onchange=e=>{const b=blocks.find(b=>b.id===selectedId);if(!b)return;snapshot();b.rotation=['north','east','south','west'].indexOf(e.target.value);refresh();};
$('#block-axis').onchange=e=>{const b=blocks.find(b=>b.id===selectedId);if(b){if(!AXIAL_BLOCKS.has(b.key)||e.target.value==='auto')return;snapshot();b.axis=e.target.value;b.rotation=0;refresh();}else{placementAxisOverride=e.target.value==='auto'?null:e.target.value;if(hoverCell)hoverCell.axis=placementAxisOverride||'y';updateSelection();invalidate();}};
$('#save').onclick=saveCurrent;

function showModal(title,content,eyebrow='CREATE STUDIO'){ $('#modal').classList.remove('batch-dialog','review-dialog','recipe-dialog','flow-dialog','item-dialog','inventory-dialog','profile-dialog','report-dialog','inventory-east','inventory-west');$('#modal-title').textContent=title;$('#modal-eyebrow').textContent=eyebrow;$('#modal-body').innerHTML=content;if(!$('#modal').open)$('#modal').showModal(); }
function closeModal(){$('#modal').close();}
$('#modal-close').onclick=closeModal;$('#modal').addEventListener('click',e=>{if(e.target===$('#modal')){const r=$('#modal').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeModal();}});
function showProfile(){window.StudioLibraryUI?.showProfile();}
$('#profile').onclick=showProfile;$('#profile-rail').onclick=showProfile;
function download(data,name,type='application/json'){const url=URL.createObjectURL(new Blob([data],{type}));const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);}
async function saveText(name,kind,data){
  try{
    if(window.studioDesktop?.saveDocument)return await window.studioDesktop.saveDocument({name,kind,data});
    const csv=kind==='materials',svg=kind==='diagram';download(data,name.replace(/[<>:"/\\|?*]/g,'_')+(svg?'.svg':csv?'.csv':'.createstudio.json'),svg?'image/svg+xml':csv?'text/csv;charset=utf-8':'application/json');return true;
  }catch(error){showError(error);return false;}
}
async function downloadProject(){
  if(!await saveText(projectName,'project',JSON.stringify(projectData(false),null,2)))return false;
  closeModal();toast(window.studioDesktop?'Файл проекта сохранён':'Передано на скачивание');return true;
}
async function downloadRecovery(){
  try{
    const raw=workspace?.blocked?localStorage.getItem('create-studio-project-v1'):workspace?.recovery();
    if(raw==null)throw Error('Нет доступной копии.');
    if(await saveText('Восстановление','project',raw))closeModal();
  }catch(error){showError(error);}
}
$('#autosave').onclick=()=>saveError&&!projectFolder?downloadProject():saveCurrent();
$('#export').onclick=()=>{
  showModal('Экспорт конструкции',`<p class="modal-description">В файл попадут все поставленные блоки, включая скрытые слои и блоки без модели. Фильтры каталога не влияют на экспорт.</p><label class="modal-field">Формат<select id="export-format"><option value="nbt">Схематика Create (.nbt)</option><option value="project">Проект Create Studio (.createstudio.json)</option></select></label><div class="help-row"><span>Блоков в проекте</span><strong>${blocks.length}</strong></div><div class="help-row"><span>Профиль</span><span>Minecraft ${profile.minecraft} · ${profile.loader}</span></div><div class="modal-note">NBT сохраняет ID, координаты и состояния. Сохраняются скорость творческого двигателя, предметные фильтры и их списки и связи ремня. Инвентари, сущности и программы пока не поддерживаются. Для загрузки в игре нужны те же моды. Файл положить в папку schematics сборки.</div><div class="modal-actions"><button class="secondary-button" id="export-cancel">Отмена</button><button class="primary-button" id="export-download">Сохранить</button></div>`,'ИЗ МАСТЕРСКОЙ — В МИР');
  $('#export-cancel').onclick=closeModal;
  window.StudioReview?.preflight();
  if(projectFolder){
    const option=new Option('В папку проекта · exports / .nbt','folder');
    $('#export-format').prepend(option);$('#export-format').value='folder';
  }
  $('#export-download').onclick=async()=>{
    const format=$('#export-format').value;
    if(format==='project'){await downloadProject();return;}
    const button=$('#export-download');button.disabled=true;
    const job=window.StudioLoading?.begin('Сборка схематики',{delay:250});
    try{
      window.StudioBehavior.reconcileBlocks(blocks,byKey);
      const result=await window.StudioSchematic.exportSchematic(blocks.map(b=>({...b,properties:renderer3d?.externalState(b)||b.properties})),byKey,profile.minecraft);
      if(format==='folder')await exportToFolder(projectName,'nbt',result.bytes);
      else if(window.studioDesktop?.saveSchematic){
        job?.finish();
        if(!await window.studioDesktop.saveSchematic({name:projectName,bytes:result.bytes}))return;
      }else download(result.bytes,projectName.replace(/[<>:"/\\|?*]/g,'_')+'.nbt','application/octet-stream');
      closeModal();if(format!=='folder')toast('Экспортировано '+result.count+' '+plural(result.count)+' в .nbt');
    }catch(error){job?.cancel();showError(error);}
    finally{button.disabled=false;job?.finish();}
  };
};
function newProject(){
  showModal('Новый проект',`<p class="modal-description">Текущий проект останется в «Моих проектах». Можно использовать одинаковые названия.</p>
    <label class="modal-field">Название проекта<input id="new-name" placeholder="Например, ферма железа" maxlength="100"></label>
    <label class="modal-field">Начальная сцена<select id="new-template"><option value="empty">С чистого листа</option><option value="platform">Каменная площадка 7 × 5</option><option value="demo">Линия железных листов · пресс</option><option value="cutting">Распил андезита · умный жёлоб и пила</option><option value="power">Стенд приводов · колёса и нагрузка SU</option></select></label>
    <div class="modal-actions"><button class="secondary-button" id="new-cancel">Отмена</button><button class="primary-button" id="new-create">Создать проект</button></div>`,'МАСТЕРСКАЯ');
  $('#new-cancel').onclick=closeModal;$('#new-name').focus();
  $('#new-name').onkeydown=e=>{if(e.key==='Enter')$('#new-create').click();};
  $('#new-create').onclick=()=>{
    const template=$('#new-template').value;
    switchProject(Projects.newProject($('#new-name').value.trim()||(template==='demo'?'Линия железных листов':template==='cutting'?'Распил андезита':template==='power'?'Стенд приводов':'Новый механизм'),profile,template),'Новый проект создан');
  };
}
$('#new-project').onclick=newProject;
function openSchematicFile(){
  const input=document.createElement('input');input.type='file';input.accept='.nbt';
  input.onchange=async()=>{
    const file=input.files[0];if(!file)return;
    const origin=projectId,job=window.StudioLoading?.begin('Чтение схематики');
    try{
      if(file.size>Projects.MAX_FILE_BYTES)throw Error('Размер файла превышает 32 МБ.');
      const result=await window.StudioImport.importSchematic(await file.arrayBuffer(),{
        name:file.name.replace(/\.nbt$/i,'')||'Схематика',defaults:builtinBlocks,profile
      });
      if(origin!==projectId){job?.cancel();return;}
      const {project,size,belts,filters,motors,warnings}=result;
      showModal('Открыть схематику',
        '<label class="modal-field">Новый проект<input id="import-nbt-name" maxlength="100"></label>'+
        '<label class="modal-field">Профиль Minecraft<select id="import-nbt-version"><option>1.20.1</option><option>1.21.1</option></select></label>'+
        '<p class="trace-total" id="import-nbt-summary"></p><div id="import-nbt-notes"></div>'+
        '<p class="modal-note">Оригинал останется на диске. Чтобы увидеть потоки, выбери «Из 3D-модели» в дереве нового проекта.</p>'+
        '<div class="modal-actions"><button class="secondary-button" id="nbt-cancel">Отмена</button><button class="primary-button" id="nbt-open">Открыть в 3D</button></div>',
        'ИМПОРТ · NBT');
      const name=$('#import-nbt-name'),version=$('#import-nbt-version');
      name.value=project.name;version.value=project.profile.minecraft;
      $('#import-nbt-summary').textContent=project.blocks.length+' '+plural(project.blocks.length)+' · '+size.join(' × ')+
        ' · ремней '+belts+' · фильтров '+filters+' · моторов с настройками '+motors;
      for(const line of warnings){
        const p=document.createElement('p');p.className='trace-note';p.textContent=line;$('#import-nbt-notes').append(p);
      }
      $('#nbt-cancel').onclick=closeModal;
      $('#nbt-open').onclick=()=>{
        project.name=name.value.trim()||project.name;
        project.profile=Projects.projectProfile(version.value===profile.minecraft?profile:{minecraft:version.value});
        if(switchProject(project,'Схематика открыта в новом проекте'))$('[data-panel="files"]').click();
      };
    }catch(error){job?.cancel();showError(error);}
    finally{job?.finish();}
  };
  input.click();
}
function openProjectFile(){
  const input=document.createElement('input');input.type='file';input.accept='.json';
  input.onchange=async()=>{
    try{
      const file=input.files[0];if(!file)return;
      if(file.size>Projects.MAX_FILE_BYTES)throw Error('Размер проекта превышает 32 МБ.');
      const data=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
      switchProject(Projects.readProject(data,builtinBlocks,true),'Открыта независимая копия проекта');
    }catch(error){showError(error);}
  };
  input.click();
}
function renameProject(){
  showModal('Название проекта','<label class="modal-field">Название<input id="rename-input" maxlength="100"></label><div class="modal-actions"><button class="primary-button" id="rename-save">Сохранить</button></div>');
  const input=$('#rename-input');input.value=projectName;input.select();
  input.onkeydown=e=>{if(e.key==='Enter')$('#rename-save').click();};
  $('#rename-save').onclick=()=>{projectName=input.value.trim()||projectName;refresh();closeModal();};
}
const startScreen=$('#start-screen');
const commandMenu=$('#command-menu');
const menuTriggers=[$('#project-menu'),$('#edit-menu'),$('#view-menu')];
let menuTrigger=null;

function enterEditor(){
  if(startScreen.hidden)return;
  startScreen.hidden=true;
  $('#recent-projects').replaceChildren();
  document.body.classList.remove('at-start');
  $('.app-shell').inert=false;
  window.StudioLibraryUI?.ensureProfile(profile.minecraft);
  invalidate();
}
function showStart(){
  closeCommands();
  clearTimeout(toastTimer);$('#toast').classList.remove('show');
  if(simulationRunning)setSimulationRunning(false);
  window.StudioFlowUI?.stopWalk();
  window.StudioControlUI?.close?.();
  clearGesture();
  document.body.classList.add('at-start');
  $('.app-shell').inert=true;
  startScreen.hidden=false;
  $('#start-folder').hidden=!window.studioDesktop?.projectFolder;
  const list=$('#recent-projects');
  list.replaceChildren();
  function add(data,current){
    const row=document.createElement('button');
    row.innerHTML='<svg><use href="#i-folder"/></svg><span><strong></strong><small></small></span><svg><use href="#i-chevron"/></svg>';
    const count=data.blocks?.length||0;
    row.querySelector('strong').textContent=data.name||'Без названия';
    row.title=row.querySelector('strong').textContent;
    row.querySelector('small').textContent=[
      current?'Последний':null,count+' '+plural(count),data.profile?.minecraft,data.folder?.label
    ].filter(Boolean).join(' · ');
    row.onclick=()=>current?enterEditor():switchProject(data);
    list.append(row);
  }
  add(projectData(),true);
  try{for(const data of workspace.list(projectId))add(data,false);}
  catch{
    const error=document.createElement('p');
    error.className='dialog-error';error.textContent='Не удалось загрузить архив проектов.';
    list.append(error);
  }
  list.scrollTop=0;
}
$('#start-new').onclick=newProject;
$('#start-folder').onclick=()=>folderAction('open');
$('#start-json').onclick=openProjectFile;
$('#start-nbt').onclick=openSchematicFile;

function closeCommands(restoreFocus=false){
  if(!menuTrigger)return;
  const trigger=menuTrigger;
  menuTrigger=null;
  trigger.setAttribute('aria-expanded','false');
  commandMenu.hidden=true;
  commandMenu.replaceChildren();
  if(restoreFocus)trigger.focus();
}
function projectCommands(){
  const rows=[
    ['Начальный экран',showStart],
    ['Новый проект…',newProject],
    ['Структура проекта',()=>$('[data-panel="files"]').click()],
    null
  ];
  if(window.studioDesktop?.projectFolder)rows.push(['Открыть папку…',()=>folderAction('open')]);
  rows.push(['Импорт проекта…',openProjectFile,'JSON'],['Импорт схематики…',openSchematicFile,'NBT'],null,
    [projectFolder?'Обновить папку':'Сохранить',saveCurrent,'Ctrl+S']);
  if(window.studioDesktop?.projectFolder)rows.push(['Сохранить в новую папку…',()=>folderAction('create')]);
  rows.push(['Сохранить в файл…',downloadProject,'Ctrl+Shift+S'],null,
    ['Создать копию',()=>switchProject({...projectData(false),name:projectName.slice(0,91)+' — копия',projectId:Projects.newId()},'Открыта копия проекта')],
    ['Переименовать…',renameProject]);
  try{if(workspace?.blocked||workspace?.recovery()!=null)rows.push(['Сохранить исходные данные…',downloadRecovery]);}catch{}
  return rows;
}
function menuCommands(trigger){
  const flow=window.StudioFlowUI;
  if(trigger.id==='project-menu')return projectCommands();
  if(trigger.id==='edit-menu')return flow?.active()?flow.editCommands():[
    ['Отменить',undo,'Ctrl+Z',!history.length],
    ['Повторить',redo,'Ctrl+Y',!future.length],null,
    ['Повернуть блок',rotateSelected,'R']
  ];
  if(flow?.active())return [
    ['Вписать лист',flow.fit,'F'],
    ['Увеличить',()=>$('#flow-plus').click()],
    ['Уменьшить',()=>$('#flow-minus').click()]
  ];
  return [
    ['Вписать конструкцию',fitScene,'F'],
    [gridVisible?'Скрыть сетку':'Показать сетку',()=>setGrid(!gridVisible)],
    ['Вид сверху',()=>{camera.pitch=Math.PI/2;camera.yaw=0;fitScene();}],
    ['Сбросить камеру',resetCamera]
  ];
}
function openCommands(trigger,last=false){
  closeCommands();
  menuTrigger=trigger;
  trigger.setAttribute('aria-expanded','true');
  commandMenu.setAttribute('aria-labelledby',trigger.id);
  for(const entry of menuCommands(trigger)){
    if(!entry){commandMenu.append(document.createElement('hr'));continue;}
    const [label,action,shortcut,disabled]=entry;
    const item=document.createElement('button');
    item.setAttribute('role','menuitem');item.tabIndex=-1;
    item.textContent=label;item.disabled=!!disabled;
    if(shortcut){
      const hint=document.createElement('small');hint.textContent=shortcut;item.append(hint);
    }
    item.onclick=()=>{closeCommands(true);action();};
    commandMenu.append(item);
  }
  commandMenu.hidden=false;
  const rect=trigger.getBoundingClientRect();
  commandMenu.style.left=Math.max(4,Math.min(rect.left,innerWidth-commandMenu.offsetWidth-4))+'px';
  commandMenu.style.top=rect.bottom+'px';
  const enabled=commandMenu.querySelectorAll('button:enabled');
  enabled[last?enabled.length-1:0]?.focus();
}
function showProjectMenu(){openCommands(menuTriggers[0]);}
for(const trigger of menuTriggers){
  trigger.setAttribute('aria-haspopup','menu');
  trigger.setAttribute('aria-controls',commandMenu.id);
  trigger.setAttribute('aria-expanded','false');
  trigger.onclick=()=>menuTrigger===trigger?closeCommands():openCommands(trigger);
}
document.addEventListener('pointerdown',e=>{
  if(menuTrigger&&!commandMenu.contains(e.target)&&!menuTriggers.some(t=>t.contains(e.target)))closeCommands();
},true);
window.addEventListener('blur',()=>closeCommands());
window.addEventListener('resize',()=>closeCommands());
document.addEventListener('keydown',e=>{
  if(!menuTrigger){
    if(menuTriggers.includes(e.target)&&e.key===' ')e.stopImmediatePropagation();
    if(menuTriggers.includes(e.target)&&['ArrowDown','ArrowUp'].includes(e.key)){
      e.preventDefault();openCommands(e.target,e.key==='ArrowUp');
    }
    return;
  }
  e.stopImmediatePropagation();
  if(e.key==='Tab'){closeCommands(true);return;}
  if(e.key==='Enter'||e.key===' ')return;
  e.preventDefault();
  if(e.key==='Escape')return closeCommands(true);
  if(['ArrowRight','ArrowLeft'].includes(e.key)){
    const index=menuTriggers.indexOf(menuTrigger)+(e.key==='ArrowRight'?1:-1);
    return openCommands(menuTriggers[(index+menuTriggers.length)%menuTriggers.length]);
  }
  const items=[...commandMenu.querySelectorAll('button:enabled')];
  let at=items.indexOf(document.activeElement);
  if(e.key==='Home')at=0;
  else if(e.key==='End')at=items.length-1;
  else if(e.key==='ArrowDown')at++;
  else if(e.key==='ArrowUp')at--;
  else return;
  items[(at+items.length)%items.length]?.focus();
},true);
$('#tree-toggle').onclick=()=>$('[data-panel="files"]').click();
function showHelp(){
  const rows=[
    ['Открыть сундук, хранилище или механизм','Щелчок ПКМ'],
    ['Настроить фильтр или скорость','ЛКМ по квадратику'],
    ['Повернуть камеру','Зажать ПКМ'],
    ['Перенести камеру','Зажать колёсико'],
    ['Масштаб под курсором','Колёсико'],
    ['Вписать конструкцию / приблизить выбранное','F / Shift + F'],
    ['Выделение / постройка','V / B'],['Запуск или пауза','Пробел'],
    ['Поворот или смена оси','R'],['Удалить выбранное','Delete'],
    ['Отменить / повторить','Ctrl + Z / Y'],['Сохранить в подключённую папку или локально','Ctrl + S'],
    ['Сохранить копию в файл','Ctrl + Shift + S'],['Найти блок','/'],['Отменить текущий инструмент','Esc']
  ];
  showModal('Управление мастерской',`<p class="modal-description">Начни с шаблона «Линия железных листов» или «Распил андезита». Подай пробную партию кнопкой рядом с запуском и открой выходной сундук правой кнопкой мыши.</p>
    <p class="modal-description">«По рецепту» рассчитает расход сырья и разложит этапы на новом листе. В «Блок-схемах» выбери «Из 3D-модели», чтобы увидеть путь предметов или передачу вращения. Соединяй выходы и входы за цветные точки. Двойной щелчок по связанному этапу вернёт к блоку.</p>
    ${rows.map(([a,b])=>'<div class="help-row"><span>'+a+'</span><kbd>'+b+'</kbd></div>').join('')}
    <div class="modal-note">Стрелки переносят блок на одну ячейку, кольца поворачивают его на 90°. Shift меняет направление. Для конвейера поставь два параллельных вала и выбери их инструментом ремня. Фильтр пилы выбирает результат распила, фильтр жёлоба — входящие предметы.</div>`,'МАСТЕРСКАЯ');
}
$('#help-menu').onclick=showHelp;$('#guide').onclick=showHelp;
$('#scene-mode').onclick=()=>$('#view-menu').click();
$('#settings').onclick=()=>{
  showModal('Настройки',`<p class="modal-description">Create Studio · <span id="settings-app-version"></span></p>
    <div class="modal-note">Автосохранение хранит проекты на этом устройстве. Для резервной копии выбери «Проект → Сохранить в файл» или нажми Ctrl + Shift + S.</div>
    <label class="addon-option"><span>Контур выделения</span><input type="checkbox" class="switch" id="settings-outline" ${outlineVisible?'checked':''}></label>
    <label class="addon-option"><span>Строительная сетка</span><input type="checkbox" class="switch" id="settings-grid" ${gridVisible?'checked':''}></label>
    <label class="addon-option"><span>Светлый фон сцены</span><input type="checkbox" class="switch" id="settings-light" ${$('#viewport').classList.contains('daylight')?'checked':''}></label>
    <p class="modal-description">Эти настройки и скорость предпросмотра сохраняются для всех проектов. Положение камеры и скрытые слои запоминаются для каждой конструкции отдельно.</p>`);
  $('#settings-app-version').textContent=window.studioDesktop?.version||'1.1.0-beta';
  $('#settings-outline').onchange=e=>setOutline(e.target.checked);$('#settings-grid').onchange=e=>setGrid(e.target.checked);$('#settings-light').onchange=e=>setDaylight(e.target.checked);
};
$$('[data-panel]').forEach(button=>button.onclick=()=>{
  panel=button.dataset.panel;
  if(panel==='library')window.StudioFlowUI?.model();
  $('.library').classList.toggle('files-panel',panel==='files');
  $$('[data-panel]').forEach(el=>markActive(el,el===button));
  $('#library-content').hidden=panel!=='library';
  $('#alternate-panel').hidden=panel==='library';
  $('#panel-heading').textContent={files:'Структура проекта',library:'Библиотека блоков',projects:'Мои проекты',materials:'Материалы'}[panel];
  $('#total-count').textContent=panel==='library'?catalog.length:panel==='materials'?new Set(blocks.map(b=>b.key)).size:'↗';
  if(panel!=='library')renderAlternatePanel();else renderCatalog();
});
function renderAlternatePanel(){
  const target=$('#alternate-panel');target.replaceChildren();
  if(panel==='files')return window.StudioFlowUI?.renderTree(target);
  if(panel==='materials'){
    const counts=new Map();for(const b of blocks)counts.set(b.key,(counts.get(b.key)||0)+1);
    $('#total-count').textContent=counts.size;
    for(const [key,n] of [...counts].sort((a,b)=>b[1]-a[1])){const def=byKey[key],row=document.createElement('div');row.className='material-row';const dot=document.createElement('span');dot.className='material-dot';dot.style.background=def.color;const label=document.createElement('span');label.textContent=def.name;label.title=def.id;const count=document.createElement('strong');count.textContent=n;row.append(dot,label,count);target.append(row);}
    const button=document.createElement('button');button.className='secondary-button';button.style.marginTop='18px';button.textContent='Сохранить список (.csv)';button.disabled=!counts.size;
    button.onclick=async()=>{
      const rows=[...counts].map(([key,n])=>[byKey[key].name,byKey[key].id,n]);
      if(await saveText(projectName+' — материалы','materials',Projects.materialsCSV(rows)))toast('Список материалов сохранён');
    };
    target.append(button);
  }else if(panel==='projects'){
    const create=document.createElement('button');create.className='project-item';create.innerHTML='<strong>+ Новый проект</strong><small>Пустая сцена или шаблон</small>';create.onclick=newProject;target.append(create);
    let archives=[];
    try{archives=workspace.list(projectId);}catch{const note=document.createElement('p');note.className='dialog-error';note.textContent='Архив не открывается. Сохрани текущий проект в файл.';target.append(note);}
    $('#total-count').textContent=archives.length+1;
    for(const data of [projectData(),...archives]){
      const current=data.projectId===projectId;
      const row=document.createElement('div');row.className='project-row';
      const button=document.createElement('button');button.className='project-item'+(current?' current':'');
      const name=document.createElement('strong');name.textContent=data.name||'Без названия';
      const note=document.createElement('small'),n=data.blocks?.length||0;
      note.textContent=(current?'Открыт · ':'')+n+' '+plural(n)+' · '+(data.profile?.minecraft||'—');
      button.append(name,note);row.append(button);target.append(row);
      button.onclick=()=>current?showProjectMenu():switchProject(data);
      if(current)continue;
      const remove=document.createElement('button');remove.className='remove-project';remove.textContent='×';remove.title='Удалить из архива';remove.setAttribute('aria-label','Удалить из архива '+name.textContent);
      remove.onclick=()=>{
        showModal('Удалить из архива?','<p id="remove-name" class="modal-description"></p><p class="modal-note">Копии в файлах сохранятся. Удаление из архива нельзя отменить.</p><div class="modal-actions"><button class="secondary-button" id="remove-cancel">Отмена</button><button class="primary-button" id="remove-accept">Удалить</button></div>');
        $('#remove-name').textContent=name.textContent+' · '+note.textContent;
        $('#remove-cancel').onclick=closeModal;$('#remove-accept').onclick=()=>{
          try{workspace.remove(data.projectId,projectId);closeModal();renderAlternatePanel();persist();}catch(error){showError(error);}
        };
      };row.append(remove);
    }
  }
}
$$('[data-inspector]').forEach(b=>b.onclick=()=>{$$('[data-inspector]').forEach(el=>markActive(el,el===b));$('#properties-content').hidden=b.dataset.inspector!=='properties';$('#layers-content').hidden=b.dataset.inspector!=='layers';renderLayers();});
function renderLayers(){const target=$('#layer-list');target.replaceChildren();for(const y of [...new Set(blocks.map(b=>b.y))].sort((a,b)=>b-a)){const row=document.createElement('label');row.className='layer-row';const check=document.createElement('input');check.type='checkbox';check.checked=!hiddenLayers.has(y);check.onchange=()=>{check.checked?hiddenLayers.delete(y):hiddenLayers.add(y);scheduleSave();invalidate();};const label=document.createElement('span');label.textContent=`Слой ${y}`;const count=document.createElement('span');count.textContent=`${blocks.filter(b=>b.y===y).length} бл.`;row.append(check,label,count);target.append(row);}}
$('#all-layers').onclick=()=>{hiddenLayers.clear();renderLayers();scheduleSave();invalidate();};
document.addEventListener('keydown',e=>{if(!startScreen.hidden||window.StudioFlowUI?.active()||window.StudioLoading?.busy()||$('#modal').open||window.StudioControlUI?.isOpen())return;const key=e.code?.startsWith('Key')?e.code.slice(3).toLowerCase():e.key.toLowerCase();if((e.ctrlKey||e.metaKey)&&key==='s'){e.preventDefault();e.target.blur();e.shiftKey?downloadProject():saveCurrent();}else if(['INPUT','TEXTAREA'].includes(e.target.tagName))return;else if((e.ctrlKey||e.metaKey)&&key==='z'){e.preventDefault();e.shiftKey?redo():undo();}else if((e.ctrlKey||e.metaKey)&&key==='y'){e.preventDefault();redo();}else if(e.ctrlKey||e.metaKey||e.altKey||e.target.tagName==='SELECT')return;else if((e.key==='Enter'||e.code==='NumpadEnter')&&e.target.tagName!=='BUTTON'){if(window.StudioBlockUI?.open(transportPreview.blocks.get(selectedId)))e.preventDefault();}else if(e.code==='KeyF'){e.shiftKey?focusBlock(blocks.find(b=>b.id===selectedId)):fitScene();}else if(e.code==='Space'){e.preventDefault();setSimulationRunning(!simulationRunning);}else if(key==='v'||key==='м')setTool('select');else if(key==='b'||key==='и')setTool('build');else if(key==='w'||key==='ц')setTransformMode('move');else if(key==='e'||key==='у')setTransformMode('rotate');else if(key==='r'||key==='к')rotateSelected();else if(key==='delete'||key==='backspace'){e.preventDefault();deleteSelected();}else if(key==='/'){e.preventDefault();if(panel!=='library')$('[data-panel="library"]').click();$('#search').focus();}else if(key==='escape'){setTool('select');selectedId=null;updateSelection();invalidate();}});
loadPreferences();
let startupProject=null,startupError=null;
try{workspace=new Projects.Workspace(localStorage,builtinBlocks);startupProject=workspace.open();}
catch(error){startupError=error;}
activateProject(startupProject||Projects.newProject('Линия железных листов',profile,'demo'));
showStart();
if(startupError){
  showModal('Не удалось восстановить проект','<p class="modal-description" id="recovery-reason"></p><div class="modal-note" id="recovery-note"></div><div class="modal-actions"><button class="secondary-button" id="recovery-close">Закрыть</button><button class="primary-button" id="recovery-download">Сохранить исходные данные</button></div>','ВОССТАНОВЛЕНИЕ');
  $('#recovery-reason').textContent=errorText(startupError);
  $('#recovery-note').textContent=workspace?.recovered?'Исходные данные сохранены отдельно. Доступ к копии останется в меню проекта.':'Автосохранение остановлено, чтобы не потерять исходные данные. Сохраняй работу в файл.';
  $('#recovery-close').onclick=closeModal;$('#recovery-download').onclick=downloadRecovery;
}

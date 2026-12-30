import path from 'node:path';
import {processingRecipes} from './processing.mjs';
import {ResourceArchive} from './archive.mjs';
import {resourceId,defaultState,stateProperties,selectParts} from './blockstates.mjs';
import {createParts,categoryFor,entityBlocks} from './adapters.mjs';
import {recipeIndex} from './recipe-index.mjs';
import {russianNames} from './locale.mjs';
import {parseOBJ,parseMTL} from './obj.mjs';

const aliases={'create:mechanical_press':'press','create:cogwheel':'gear','create:large_cogwheel':'largegear','create:shaft':'shaft','create:belt':'belt','create:andesite_casing':'casing','create:depot':'depot','create:andesite_funnel':'funnel','create:creative_motor':'motor','create:framed_glass':'glass','minecraft:stone_bricks':'stone','minecraft:chest':'chest'};
export const LEGACY_IDS=Object.fromEntries(Object.entries(aliases).map(([id,key])=>[key,id]));
const validId=/^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
function safeId(id){id=resourceId(id);if(!validId.test(id)||id.includes('..'))throw Error('Некорректный ID ресурса');return id;}
function assetPath(id,kind,extension){const [ns,name]=safeId(id).split(':');return `assets/${ns}/${kind}/${name}.${extension}`;}
function plainName(id){return id.split(':')[1].split('/').at(-1).split('_').map(s=>s[0]?.toUpperCase()+s.slice(1)).join(' ');}

export class BlockLibrary{
  constructor({id,version,files,progress=()=>{}}){
    this.id=id;this.version=version;this.files=[...new Set(files.map(f=>path.resolve(f)))];this.index=new Map();this.archives=[];this.errors=[];this.rawModels=new Map();this.recipes=new Map();this.lang=Object.create(null);this.mods=new Map();this.definitions=new Map();this.textureCache=new Map();
    this.files.forEach((file,i)=>{progress({phase:'archives',current:i+1,total:this.files.length,file:path.basename(file)});try{
      const archive=new ResourceArchive(file);this.archives.push(archive);const dataOnly=/^(?:neo)?forge-.+-universal\.jar$/.test(path.basename(file));let meta;
      try{meta=archive.json('fabric.mod.json');}catch{}
      if(meta)this.mods.set(meta.id,{id:meta.id,name:typeof meta.name==='string'?meta.name:meta.id,version:String(meta.version||''),file:path.basename(file)});
      else for(const entry of ['META-INF/neoforge.mods.toml','META-INF/mods.toml']){const raw=archive.read(entry,1024*1024);if(!raw)continue;const text=raw.toString('utf8');for(const section of text.split(/\[\[mods\]\]/).slice(1)){const id=section.match(/modId\s*=\s*["']([^"']+)["']/)?.[1];if(id)this.mods.set(id,{id,name:section.match(/displayName\s*=\s*["']([^"']+)["']/)?.[1]||id,version:section.match(/version\s*=\s*["']([^"']+)["']/)?.[1]||'',file:path.basename(file)});}break;}
      for(const name of archive.entries.keys())if(!dataOnly&&/^assets\/[a-z0-9_.-]+\/(blockstates|models|textures|lang)\/.+\.(json|png|obj|mtl|mcmeta)$/.test(name)||/^data\/[a-z0-9_.-]+\/(?:tags\/(?:blocks?|items?|fluids?)|recipes?|loot_tables?\/entities)\/.+\.json$/.test(name))this.index.set(name,archive);
    }catch(error){this.errors.push({file:path.basename(file),message:error.message});}});
    progress({phase:'catalog'});
    // Translations are tiny and merge in the same order as resource packs.
    const translated=this.archives.filter(a=>!/^(?:neo)?forge-.+-universal\.jar$/.test(path.basename(a.file)));
    for(const locale of ['en_us','ru_ru']){
      if(locale==='ru_ru'&&this.index.has('assets/minecraft/blockstates/stone.json'))Object.assign(this.lang,russianNames(version));
      for(const archive of translated)for(const name of archive.entries.keys())if(name.endsWith('/lang/'+locale+'.json')){
        try{for(const [id,value] of Object.entries(archive.json(name)))if(typeof value==='string'&&/^(block|item|entity)\./.test(id))this.lang[id]=value;}catch{}
      }
    }
    this.mods.set('minecraft',{id:'minecraft',name:'Minecraft',version,file:'Minecraft client'});
    const catalog=[];
    for(const name of this.index.keys()){
      const match=name.match(/^assets\/([^/]+)\/blockstates\/(.+)\.json$/);if(!match)continue;
      const id=`${match[1]}:${match[2]}`;try{
        const definition=this.json(name);this.definitions.set(id,definition);const properties=stateProperties(definition),defaults=defaultState(definition);
        if(['minecraft:chest','minecraft:trapped_chest'].includes(id)){
          Object.assign(properties,{facing:['north','east','south','west'],type:['single','left','right'],waterlogged:['false','true']});
          Object.assign(defaults,{facing:'north',type:'single',waterlogged:'false'});
        }
        if(id==='create:mechanical_saw'&&properties.facing?.includes('up'))defaults.facing='up';
        if(id==='create:fluid_pipe'&&properties.north?.includes('true')&&properties.south?.includes('true')){defaults.north='true';defaults.south='true';}
        const mod=this.mods.get(match[1])||{id:match[1],name:match[1],version:''};if(!this.mods.has(match[1]))this.mods.set(match[1],mod);
        catalog.push({key:aliases[id]||id,id,name:this.lang[`block.${match[1]}.${match[2].replaceAll('/','.')}`]||this.lang[`block.${match[1]}.${match[2]}`]||plainName(id),mod:match[1],modName:mod.name,category:categoryFor(id),color:match[1]==='create'?'#ad8b59':'#92908a',properties,defaultState:defaults,status:'unloaded',source:path.basename(this.index.get(name).file)});
      }catch(error){this.errors.push({resource:id,message:error.message});}
    }
    this.catalog=catalog.sort((a,b)=>(a.mod==='create'?-2:a.mod==='minecraft'?-1:0)-(b.mod==='create'?-2:b.mod==='minecraft'?-1:0)||a.name.localeCompare(b.name,'ru'));this.byId=new Map(this.catalog.map(block=>[block.id,block]));
    const tagCache=new Map(),tag=(id,parents=[])=>{if(tagCache.has(id))return tagCache.get(id);if(parents.includes(id)||parents.length>32)return new Set();const [ns,name]=id.split(':'),values=new Set();for(const archive of this.archives)for(const kind of ['blocks','block']){let data;try{data=archive.json(`data/${ns}/tags/${kind}/${name}.json`);}catch{}if(!data)continue;if(data.replace)values.clear();for(const entry of data.values||[]){const value=typeof entry==='string'?entry:entry.id;if(typeof value!=='string')continue;if(value.startsWith('#'))for(const v of tag(value.slice(1),[...parents,id]))values.add(v);else values.add(resourceId(value));}}tagCache.set(id,values);return values;};
    const wooden=tag('minecraft:wooden_fences'),fences=tag('minecraft:fences'),walls=tag('minecraft:walls');
    for(const block of this.catalog){
      const name=block.id.split(':')[1];let kind=/fence_gate$/.test(name)?'gate':fences.has(block.id)||/_fence$/.test(name)?'fence':walls.has(block.id)||/_wall$/.test(name)?'wall':/pane|(?:^|_)bars(?:_overlay)?$/.test(name)?'pane':/_stairs$/.test(name)?'stairs':/^create:(?:encased_)?fluid_pipe$/.test(block.id)?'pipe':null;
      block.behavior={kind,woodenFence:wooden.has(block.id)||kind==='fence'&&!/(nether_brick|iron|steel|brass|copper)/.test(name),solidFaces:[]};
      if(!kind)try{const selected=selectParts(this.definitions.get(block.id),block.defaultState);for(const part of selected.parts){if(part.x||part.y)continue;const model=this.flatten(part.model);for(const e of model.elements||[]){if(e.rotation)continue;const [a,b]=[e.from,e.to];if(!a||!b)continue;for(const[d,i,edge]of [['west',0,0],['east',0,16],['down',1,0],['up',1,16],['north',2,0],['south',2,16]])if((edge===0?a[i]<=0:b[i]>=16)&&[0,1,2].filter(v=>v!==i).every(v=>a[v]<=0&&b[v]>=16)&&!block.behavior.solidFaces.includes(d))block.behavior.solidFaces.push(d);}}}catch{}
    }
  }
  json(name){return this.index.get(name)?.json(name)??null;}
  read(name){return this.index.get(name)?.read(name)??null;}
  summary(){
    const counts=new Map(),recipeCounts=new Map(),items=[];
    for(const b of this.catalog)counts.set(b.mod,(counts.get(b.mod)||0)+1);
    for(const name of this.index.keys()){
      const match=name.match(/^assets\/([^/]+)\/models\/item\/(.+)\.json$/);if(!match)continue;
      const id=match[1]+':'+match[2];
      const label=this.lang['item.'+match[1]+'.'+match[2]]||this.lang['block.'+match[1]+'.'+match[2]]||this.byId.get(id)?.name;
      if(!label&&!this.byId.has(id)||['minecraft:air','minecraft:cave_air','minecraft:void_air'].includes(id))continue;
      items.push({id,name:label||plainName(id),mod:match[1],blockKey:this.byId.get(id)?.key});
    }
    const processing=processingRecipes(this),production=recipeIndex(this);
    for(const r of production.recipes)recipeCounts.set(r.owner,(recipeCounts.get(r.owner)||0)+1);
    // Data-only add-ons must remain selectable even when they register no blocks.
    const all=new Set([...counts.keys(),...recipeCounts.keys()]);
    production.namespaces=[...all];
    const mods=[...all].map(id=>({name:id,...this.mods.get(id),id,count:counts.get(id)||0,recipes:recipeCounts.get(id)||0}));
    return {id:this.id,version:this.version,files:this.files.map(f=>path.basename(f)),catalog:this.catalog,items,
      processingRecipes:processing,production,mods,errors:this.errors,resourceCount:this.index.size};
  }
  resolveItem(id){id=safeId(id);try{const model=this.flatten(id.split(':')[0]+':item/'+id.split(':')[1]),ref=model.textures.layer0||model.textures.particle||Object.values(model.textures)[0];return{id,texture:ref?this.textureInfo(this.resolveTexture(ref,model)):null};}catch{return{id,texture:null};}}
  flatten(id,stack=[]){
    id=safeId(id);if(this.rawModels.has(id))return this.rawModels.get(id);if(stack.includes(id)||stack.length>64)throw Error('Цикл наследования: '+id);
    let data=this.json(assetPath(id,'models','json'));if(!data&&/^(neo)?forge:block\/default$/.test(id))data={textures:{},elements:[]};if(!data)throw Error('Не найдена модель '+id);const model=this.flattenInline(data,[...stack,id]);this.rawModels.set(id,model);return model;
  }
  flattenInline(data,stack=[]){
    let parent={};if(data.parent&&!data.parent.startsWith('builtin/'))parent=this.flatten(data.parent,stack);else if(data.parent?.startsWith('builtin/'))parent={builtin:data.parent};
    return {...parent,...data,textures:{...parent.textures,...data.textures},children:{...parent.children,...data.children},visibility:{...parent.visibility,...data.visibility},elements:data.elements??parent.elements??[]};
  }
  resolveTexture(ref,model){let value=ref;const visited=new Set();while(value?.startsWith('#')){if(visited.has(value))throw Error('Цикл ссылок текстуры');visited.add(value);value=model.textures[value.slice(1)];}if(!value)throw Error('Не найдена ссылка на текстуру '+ref);return safeId(value);}
  textureInfo(id){
    if(this.textureCache.has(id))return this.textureCache.get(id);const name=assetPath(id,'textures','png'),bytes=this.read(name);if(!bytes)throw Error('Не найдена текстура '+id);if(bytes.length<24||bytes.toString('hex',0,8)!=='89504e470d0a1a0a')throw Error('Повреждён PNG '+id);
    let animation;try{animation=this.json(name+'.mcmeta')?.animation;}catch{}const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);if(width>8192||height>65536)throw Error('Текстура слишком большая');
    const info={uri:`studio://app/library-texture/${encodeURIComponent(this.id)}/${encodeURIComponent(id)}`,width,height,frameHeight:animation?(animation.height||width):height};this.textureCache.set(id,info);return info;
  }
  bake(id,models,textures,warnings,stack=[]){
    id=safeId(id);if(models[id])return id;if(stack.includes(id)||stack.length>64)throw Error('Цикл составных моделей');const model=this.flatten(id);return this.bakeInline(id,model,models,textures,warnings,[...stack,id]);
  }
  bakeInline(id,model,models,textures,warnings,stack=[]){
    const output={elements:[],meshes:[],tint:model.tint??null};models[id]=output;
    const loader=model.loader;
    if(loader&&/:(composite|separate_transforms)$/.test(loader)){
      const children=loader.endsWith('separate_transforms')?{base:model.base}:model.children;
      for(const [name,child]of Object.entries(children||{})){if(model.visibility?.[name]===false||!child)continue;const flat=this.flattenInline({...child,textures:{...model.textures,...child.textures}},stack),key=`${id}/__part_${name}`;this.bakeInline(key,flat,models,textures,warnings,stack);output.elements.push(...models[key].elements);output.meshes.push(...models[key].meshes);}
    }else if(loader&&loader.endsWith(':obj')){
      const objId=safeId(model.model),[ns,name]=objId.split(':'),objPath=`assets/${ns}/${name}`,bytes=this.read(objPath);if(!bytes)throw Error('Не найден OBJ '+objId);
      const mtlName=model.mtl_override?(()=>{const[n,p]=safeId(model.mtl_override).split(':');return `assets/${n}/${p}`;})():objPath.replace(/\.obj$/,'.mtl');const mtl=this.read(mtlName),mapping=mtl?parseMTL(mtl.toString('utf8')):{};
      for(const key of Object.keys(mapping)){let value=mapping[key];if(value.startsWith('#'))value=this.resolveTexture(value,model);else value=resourceId(value.replace(/^textures\//,'').replace(/\.png$/,''));mapping[key]=value;textures[value]=this.textureInfo(value);}
      const fallback=model.textures.particle?this.resolveTexture('#particle',model):Object.values(mapping)[0];if(fallback)textures[fallback]=this.textureInfo(fallback);output.meshes=parseOBJ(bytes.toString('utf8'),mapping,fallback,!!model.flip_v);
    }else if(loader&&!/:(elements|empty)$/.test(loader))warnings.push('Нестандартный загрузчик: '+loader);
    if(model.builtin)warnings.push('Модель создаётся игровым рендерером: '+model.builtin);
    if(model.transform)warnings.push('Дополнительное преобразование модели требует адаптера');
    for(const element of model.elements||[]){
      if(!Array.isArray(element.from)||!Array.isArray(element.to)||![...element.from,...element.to].every(Number.isFinite))throw Error('Некорректные размеры элемента '+id);const clone=structuredClone(element);
      for(const face of Object.values(clone.faces||{})){const texture=this.resolveTexture(face.texture,model);face.texture=texture;try{textures[texture]=this.textureInfo(texture);}catch(error){warnings.push(error.message);face.texture='studio:missing';}if(face.tintindex!=null&&face.tintindex>=0){face.tint=/redstone/.test(id)?0xb52a1c:/water/.test(id)?0x4779bd:0x8ca65f;warnings.push('Цвет зависит от биома или игрового обработчика; используется базовый оттенок');}}
      output.elements.push(clone);
    }
    return id;
  }
  resolveBlock(id,properties={}){
    id=LEGACY_IDS[id]||safeId(id);const cacheKey=JSON.stringify([id,Object.entries(properties).sort()]);if(this.recipes.has(cacheKey))return this.recipes.get(cacheKey);
    const definition=this.definitions.get(id);if(!definition)throw Error('Блок не найден в выбранных JAR: '+id);const chosen=selectParts(definition,{...this.byId.get(id)?.defaultState,...properties}),models={},textures={},parts=[],warnings=[];let adapter=null;
    for(const part of chosen.parts){try{this.bake(part.model,models,textures,warnings);parts.push(part);}catch(error){warnings.push(error.message);}}
    const [namespace,block]=id.split(':');
    const appendPart=(model,rotation={})=>{try{this.bake(model,models,textures,warnings);parts.push({model,x:0,y:0,...rotation});}catch(error){warnings.push(error.message);}};
    if(namespace==='create'&&block==='creative_motor'){appendPart('create:block/shaft_half',{x:['up','down'].includes(chosen.state.facing)?90:0,parentRotation:chosen.parts[0]});adapter='create:motor';}
    if(['create','createcasing'].includes(namespace)&&block.includes('_encased_')&&/(shaft|cogwheel)$/.test(block)){
      const suffix=block.slice(block.indexOf('_encased_')+9),kind=suffix.endsWith('large_cogwheel')?'large_cogwheel':suffix.endsWith('cogwheel')?'cogwheel':'shaft',material=suffix.slice(0,-kind.length).replace(/_$/,''),axis=chosen.state.axis||'y',rotation=axis==='x'?{x:90,y:90}:axis==='z'?{x:90,y:180}:{x:0,y:0};
      if(kind==='shaft')appendPart(material?`createcasing:block/shaft/${material}`:'create:block/shaft',rotation);
      else{
        appendPart(material?`createcasing:block/${kind}_shaftless/${material}`:`create:block/${kind}_shaftless`,rotation);
        for(const half of ['top','bottom'])if(chosen.state[half+'_shaft']==='true'){
          const base='create:block/cogwheel_shaft';try{this.bake(base,models,textures,warnings);const key=`studio:encased/${half}_shaft`,copy=structuredClone(models[base]);for(const e of copy.elements){if(half==='top')e.from[1]=Math.max(8,e.from[1]);else e.to[1]=Math.min(8,e.to[1]);}models[key]=copy;parts.push({model:key,...rotation});}catch(error){warnings.push(error.message);}
        }
      }
      adapter=namespace+':encased-kinetics';
    }
    if(namespace==='createcasing'){
      const type=Object.keys(createParts).find(t=>block.endsWith('_'+t))||(/_press$/.test(block)?'mechanical_press':/_mixer$/.test(block)?'mechanical_mixer':null);
      if(type){const suffix=type==='mechanical_press'?'press':type==='mechanical_mixer'?'mixer':type,material=block.slice(0,-suffix.length-1);for(const extra of createParts[type]){const pathName=extra.model.split('create:block/')[1],pieces=pathName.split('/'),family=pieces.shift().replace('mechanical_press','press').replace('mechanical_mixer','mixer'),candidate=`createcasing:block/${family}/${material}/${pieces.join('/')}`,model=this.index.has(assetPath(candidate,'models','json'))?candidate:extra.model;appendPart(model,{...extra,model,parentRotation:chosen.parts[0]});}adapter='createcasing:static-parts';}
    }
    if(['create','createcasing'].includes(namespace)&&/(?:^|_)(?:gearbox|clutch|gearshift|encased_chain_drive|adjustable_chain_gearshift)$/.test(block)){
      const axis=chosen.state.axis||'y',directions={x:['up','down','north','south'],y:['east','west','north','south'],z:['up','down','east','west']},rotations={east:{y:270},west:{y:90},north:{y:180},south:{},up:{x:90},down:{x:270}};
      for(const d of block.endsWith('gearbox')?directions[axis]:axis==='x'?['east','west']:axis==='z'?['north','south']:['up','down'])if(chosen.state[d]!=='false')appendPart('create:block/shaft_half',rotations[d]);adapter=namespace+':shaft-ports';
    }
    if(namespace==='create'&&createParts[block]){
      adapter='create:static-parts';for(const extra of createParts[block])if(this.index.has(assetPath(extra.model,'models','json'))){try{this.bake(extra.model,models,textures,warnings);parts.push({...extra,x:extra.x||0,y:extra.y||0,parentRotation:chosen.parts[0]?{x:chosen.parts[0].x,y:chosen.parts[0].y}:null});}catch(error){warnings.push(error.message);}}
    }
    if(namespace==='create'&&block==='mechanical_saw'){
      const vertical=['up','down'].includes(chosen.state.facing),extra={model:`create:block/mechanical_saw/blade_${vertical?'vertical':'horizontal'}_inactive`,x:0,y:0,parentRotation:chosen.parts[0]};try{this.bake(extra.model,models,textures,warnings);parts.push(extra);adapter='create:saw';}catch(error){warnings.push(error.message);}
    }
    if(namespace==='create'&&block==='belt'){
      adapter='create:belt';const part=['start','end'].includes(chosen.state.part)?chosen.state.part:'middle',rotation=chosen.parts[0]||{},slope=chosen.state.slope;
      const references=!['upward','downward'].includes(slope)?[`create:block/belt/${part}`,`create:block/belt/${part}_bottom`]:[`create:block/belt/diagonal_${part}`];
      for(const model of references){try{this.bake(model,models,textures,warnings);parts.push({model,x:slope==='vertical'?90:0,z:slope==='sideways'?-90:0,y:rotation.y||0});}catch(error){warnings.push(error.message);}}
      if(chosen.state.part!=='middle'){const axis=slope==='sideways'?'y':['east','west'].includes(chosen.state.facing)?'z':'x';appendPart('create:block/belt_pulley',axis==='x'?{x:90,y:90}:axis==='z'?{x:90,y:180}:{});}
    }
    let geometryCount=parts.reduce((n,part)=>n+(models[part.model]?.elements.length||0)+(models[part.model]?.meshes.length||0),0);
    if(!geometryCount&&namespace!=='minecraft'){
      const item=`${namespace}:item/${block}`;if(this.index.has(assetPath(item,'models','json')))try{this.bake(item,models,textures,warnings);const preview=models[item];if(preview.elements.length||preview.meshes.length){parts.push({model:item,x:0,y:0});geometryCount=preview.elements.length+preview.meshes.length;adapter='item:static-preview';warnings.push('Статическая модель предмета; игровая геометрия может отличаться');}}catch{}
    }
    if(!geometryCount&&namespace==='minecraft'&&['chest','trapped_chest'].includes(block)){try{const texture='minecraft:entity/chest/normal';textures[texture]=this.textureInfo(texture);adapter='minecraft:chest';warnings.length=0;}catch(error){warnings.push(error.message);}}
    const supported=geometryCount>0||adapter==='minecraft:chest';if(!supported&&!warnings.length)warnings.push(entityBlocks.has(block)?'Для блока нужен адаптер игрового рендерера':'JAR не содержит доступной статической геометрии');
    const result={id,state:chosen.state,properties:stateProperties(definition),parts,models,textures,adapter,status:!supported?'unsupported':warnings.length?'partial':'ready',warnings:[...new Set(warnings)],source:this.byId.get(id)?.source};
    if(this.recipes.size>1500)this.recipes.delete(this.recipes.keys().next().value);this.recipes.set(cacheKey,result);return result;
  }
  texture(id){return this.read(assetPath(safeId(id),'textures','png'));}
}

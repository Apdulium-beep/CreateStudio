// Read declarative resource data only. Custom serializers that cannot be
// described as explicit ingredients and results remain outside the index.
import path from 'node:path';
import {entityDrops} from './drops.mjs';

const valid=id=>typeof id==='string'&&id.length<=200&&/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)&&!id.includes('..');
function idOf(value){
  if(typeof value!=='string')return null;
  const id=value.includes(':')?value:'minecraft:'+value;
  return valid(id)?id:null;
}
// A manual client + Create import may lack the loader's common item tags.
// Only infer known vanilla members present in the selected client, never add
// anything to an explicitly declared tag (including an intentional empty one).
const vanillaMembers=new Map(Object.entries({
  eggs:'egg',string:'string',strings:'string','gems/lapis':'lapis_lazuli',
  'rods/wooden':'stick',ender_pearls:'ender_pearl',obsidian:'obsidian',obsidians:'obsidian',
  glass:'glass',glass_blocks:'glass',stone:'stone',stones:'stone',
  cobblestone:'cobblestone',cobblestones:'cobblestone',
  'nuggets/iron':'iron_nugget','nuggets/gold':'gold_nugget'
}));
for(const metal of ['iron','gold','copper']){
  vanillaMembers.set('ingots/'+metal,metal+'_ingot');
  vanillaMembers.set('raw_materials/'+metal,'raw_'+metal);
  vanillaMembers.set('storage_blocks/raw_'+metal,'raw_'+metal+'_block');
  vanillaMembers.set('storage_blocks/'+metal,metal+'_block');
}
export function makeTagReader(library){
  if(library.itemTagReader)return library.itemTagReader;
  const cache=new Map(),inferred=library.inferredTags=new Set();
  function expand(id,fluid=false,visiting=new Set()){
    const k=(fluid?'#':'')+id;
    if(cache.has(k))return cache.get(k);
    if(visiting.has(k)||visiting.size>=24||!valid(id))return [];
    const next=new Set(visiting).add(k),[mod,name]=id.split(':'),values=new Set();
    let declared=false;
    for(const kind of fluid?['fluids','fluid']:['items','item']){
      const file='data/'+mod+'/tags/'+kind+'/'+name+'.json';
      if(!library.index.has(file))continue;
      declared=true;
      for(const archive of library.archives){
        let data;try{data=archive.json(file);}catch{continue;}
        if(!Array.isArray(data?.values))continue;
        if(data.replace)values.clear();
        for(const v of data.values){
          const value=typeof v==='string'?v:v?.id;if(typeof value!=='string')continue;
          if(value.startsWith('#')){for(const child of expand(value.slice(1),fluid,next))values.add(child);}
          else{const id=idOf(value);if(id)values.add(id);}
          if(values.size>4096)break;
        }
      }
    }
    if(!declared&&!fluid&&(mod==='forge'||mod==='c')){
      const vanilla=vanillaMembers.get(name);
      if(vanilla&&library.index.has('assets/minecraft/models/item/'+vanilla+'.json')){
        values.add('minecraft:'+vanilla);inferred.add(id);
      }
    }
    const list=[...values];cache.set(k,list);return list;
  }
  return library.itemTagReader=expand;
}
function chooseRecipe(data,library,tags){
  const test=c=>{
    const kind=c?.type?.split(':').at(-1);
    if(kind==='true')return true;
    if(kind==='false')return false;
    if(kind==='mod_loaded')return library.mods.has(c.modid||c.mod_id);
    if(kind==='item_exists')return library.byId.has(c.item)||library.index.has('assets/'+c.item?.split(':')[0]+'/models/item/'+c.item?.split(':')[1]+'.json');
    if(kind==='tag_empty')return !tags(c.tag).length;
    if(kind==='not'){const result=test(c.value);return result==null?null:!result;}
    if(kind==='and'||kind==='or'){
      const values=(c.values||[]).map(test);
      if(kind==='and')return values.includes(false)?false:values.includes(null)?null:true;
      return values.includes(true)?true:values.includes(null)?null:false;
    }
    return null;
  };
  const entries=/:(?:conditional|conditional_recipe)$/.test(data?.type)?data.recipes:[data];
  for(const entry of entries||[]){
    const recipe=entry.recipe||entry,conditions=entry.conditions||entry['neoforge:conditions']||[];
    if(!Array.isArray(conditions)||typeof recipe?.type!=='string')continue;
    const checks=conditions.map(test);if(checks.includes(false))continue;
    return {recipe,conditional:checks.includes(null)};
  }
  return null;
}
function inputFrom(value,tags){
  if(!value)return null;
  const choices=Array.isArray(value)?value:[value],items=new Set();
  let fluid=false,amount=1,tag='';
  for(const raw of choices){
    const src=raw?.ingredient||raw;
    if(!src)continue;
    if(Array.isArray(src)){
      const nested=inputFrom(src,tags);if(nested)for(const item of nested.items)items.add(item);
      continue;
    }
    const ref=typeof src==='string'?src:src.item||src.id||src.fluid;
    fluid=fluid||!!src.fluid||src.type==='neoforge:tag'&&!!src.amount||!!src.fluidTag;
    const quantity=Number(raw.count??raw.amount??src.count??src.amount??1);
    if(!Number.isFinite(quantity)||quantity<=0||quantity>1e9)return null;
    amount=quantity;
    const label=typeof ref==='string'&&ref.startsWith('#')?ref.slice(1):src.tag||src.fluidTag;
    if(label){
      tag=idOf(label);if(!tag)continue;
      for(const item of tags(tag,fluid))items.add(item);
    }else{
      const item=idOf(ref);if(item&&item!=='minecraft:air')items.add(item);
    }
  }
  // An unresolved tag is still an explicit requirement, never a free input.
  if(!items.size&&tag)items.add('#'+tag);
  return items.size?{items:[...items].slice(0,512),amount,...fluid?{fluid:true}:{},...tag?{tag}:{}}:null;
}
function outputFrom(value,count,weighted=false,create=false){
  const raw=value?.stack||value;
  const fluid=!!raw?.fluid||!!(create&&raw?.id&&raw.amount!=null&&raw.count==null);
  const item=idOf(typeof raw==='string'?raw:raw?.id||raw?.item||raw?.fluid);
  const amount=Number(raw?.count??raw?.amount??count??1);
  const chance=Number(value?.chance??1);
  if(!item||item==='minecraft:air'||!Number.isFinite(amount)||amount<=0||amount>1e9||!Number.isFinite(chance)||chance<=0||!weighted&&chance>1)return null;
  return {item,amount,chance,...fluid?{fluid:true}:{}};
}
function parse(recipe,tags){
  const type=idOf(recipe.type);if(!type)return null;
  const kind=type.split(':')[1],sequence=kind==='sequenced_assembly',inputs=[],outputList=recipe.results??recipe.result??recipe.outputs??recipe.output;
  if(!outputList||recipe.type==='create:conversion')return null;
  let outputs=(Array.isArray(outputList)?outputList:[outputList]).map(x=>outputFrom(x,recipe.count,sequence,type.startsWith('create:'))).filter(Boolean);
  if(!outputs.length||outputs.length>12)return null;
  let invalid=false;
  function add(raw,mult=1,tool=false){
    const input=inputFrom(raw,tags);if(!input){invalid=true;return;}
    input.amount*=mult;
    if(tool)input.tool=true;
    const key=input.items.join('|'),old=inputs.find(v=>v.items.join('|')===key&&!!v.tool===tool&&!!v.fluid===!!input.fluid);
    if(old)old.amount+=input.amount;else inputs.push(input);
    return {index:inputs.indexOf(old||input),amount:input.amount};
  }
  const meta={};
  if(sequence){
    if(!Array.isArray(recipe.sequence)||!recipe.sequence.length||recipe.sequence.length>32)return null;
    add(recipe.ingredient);
    const loops=Math.max(1,Math.min(100,Number(recipe.loops)||1)),weight=outputs.reduce((s,p)=>s+p.chance,0);
    for(const output of outputs)output.chance/=weight;
    if(!Number.isSafeInteger(loops))return null;
    meta.loops=loops;meta.steps=[];meta.sequence=[];
    const temp=recipe.transitionalItem||recipe.transitional_item;
    meta.intermediate=idOf(temp?.item||temp?.id||temp)||'Заготовка';
    for(const step of recipe.sequence){
      if(!valid(step.type)||!Array.isArray(step.ingredients))return null;
      if(!step.ingredients.length||step.ingredients.length>12)return null;
      meta.steps.push(step.type);
      const extras=[],tool=!!(step.keepHeldItem||step.keep_held_item);
      for(const extra of step.ingredients.slice(1))extras.push(add(extra,tool?1:loops,tool));
      meta.sequence.push({type:step.type,extras});
    }
  }else if(Array.isArray(recipe.pattern)&&recipe.key){
    for(const row of recipe.pattern){
      if(typeof row!=='string'||row.length>16)return null;
      for(const code of row)if(code!==' ')add(recipe.key[code]);
    }
    if(recipe.pattern.length===3&&recipe.pattern.every(row=>row.length===3&&!row.includes(' '))&&inputs.length===1&&inputs[0].amount===9&&type==='minecraft:crafting_shaped')meta.square=true;
  }else if(kind==='smithing_transform'){add(recipe.template);add(recipe.base);add(recipe.addition);}
  else{
    const rows=recipe.ingredients??recipe.inputs??recipe.ingredient??recipe.input??recipe.base;
    if(rows==null)return null;
    const parts=Array.isArray(rows)&&!recipe.ingredient?rows:[rows];
    for(const [index,value] of parts.entries())add(value,1,index===1&&!!(recipe.keepHeldItem||recipe.keep_held_item));
    if(recipe.tool)add(recipe.tool,1,true);
    if(recipe.container?.required&&recipe.container.item)add(recipe.container.item);
    if(recipe.fluidIngredient)add(recipe.fluidIngredient);
  }
  if(invalid||!inputs.length||inputs.length>12)return null;
  const heat=recipe.heatRequirement||recipe.heat_requirement;if(typeof heat==='string'&&heat!=='none')meta.heat=heat;
  const duration=recipe.processingTime??recipe.processing_time??recipe.cookingtime??recipe.duration;
  if(Number.isFinite(duration)&&duration>0)meta.duration=duration;
  return {type,inputs,outputs,...meta};
}
export function recipeIndex(library){
  if(library.recipeIndex)return library.recipeIndex;
  const tags=makeTagReader(library),recipes=[];
  let scanned=0,skipped=0,disabled=0;
  const owners=new Map();
  for(const [id,m]of library.mods){
    if(!m?.file||!valid(id+':recipe'))continue;
    owners.set(m.file,owners.has(m.file)?null:id);
  }
  for(const [file,source]of library.index){
    const match=file.match(/^data\/([a-z0-9_.-]+)\/recipes?\/([a-z0-9_./-]+)\.json$/);if(!match)continue;
    scanned++;
    try{
      const data=library.json(file),chosen=chooseRecipe(data,library,tags);
      if(!chosen){disabled++;continue;}
      const parsed=parse(chosen.recipe,tags);if(!parsed){skipped++;continue;}
      const id=match[1]+':'+match[2];if(!valid(id)){skipped++;continue;}
      const owner=source?.file&&owners.get(path.basename(source.file))||match[1];
      recipes.push({id,owner,...parsed,...chosen.conditional?{conditional:true}:{}});
    }catch{skipped++;}
  }
  for(const derived of library.processingCache||[])if(derived.derived)recipes.push({
    id:derived.id,owner:'create',type:'create:cutting',inputs:[{items:derived.input,amount:1}],
    outputs:[{item:derived.result.item,amount:derived.result.count,chance:1}],derived:true
  });
  // Only reversible 3x3 packing is offered as the basin + press alternative.
  const unpack=new Set();
  for(const recipe of recipes)if(recipe.type==='minecraft:crafting_shapeless'&&recipe.inputs.length===1&&recipe.inputs[0].amount===1&&recipe.outputs.length===1&&recipe.outputs[0].amount===9){
    for(const item of recipe.inputs[0].items)unpack.add(item+'|'+recipe.outputs[0].item);
  }
  for(const r of recipes)if(r.square){
    if(library.mods.has('create')&&r.outputs.length===1&&r.outputs[0].amount===1&&r.inputs[0].items.some(key=>unpack.has(r.outputs[0].item+'|'+key)))r.compactable=true;
    delete r.square;
  }
  const drops=entityDrops(library);
  recipes.push(...drops.recipes);
  return library.recipeIndex={recipes,scanned,skipped,disabled,inferredTags:[...library.inferredTags],entities:drops.recipes.length,skippedPools:drops.skipped};
}

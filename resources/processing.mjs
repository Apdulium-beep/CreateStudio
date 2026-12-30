import {makeTagReader} from './recipe-index.mjs';
const valid=id=>typeof id==='string'&&/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)&&!id.includes('..');
export function processingRecipes(library){
  if(library.processingCache)return library.processingCache;const tag=makeTagReader(library);
  function ingredient(value){if(Array.isArray(value))return [...new Set(value.flatMap(ingredient))];if(typeof value==='string')return value.startsWith('#')?tag(value.slice(1)):valid(value)?[value]:[];if(value?.item&&valid(value.item))return[value.item];if(value?.id&&valid(value.id)&&!value.amount)return[value.id];if(value?.tag&&valid(value.tag))return tag(value.tag);return[];}
  const allowed=condition=>{if(/:mod_loaded$/.test(condition.type))return library.mods.has(condition.modid||condition.mod_id);if(/:true$/.test(condition.type))return true;if(/:false$/.test(condition.type))return false;if(/:not$/.test(condition.type)){const value=allowed(condition.value);return value==null?null:!value;}if(/:and$/.test(condition.type))return(condition.values||[]).every(allowed);if(/:or$/.test(condition.type))return(condition.values||[]).some(allowed);return null;};
  const recipes=[];
  for(const [name]of library.index){
    const match=name.match(/^data\/([^/]+)\/recipes?\/(.+)\.json$/);if(!match)continue;
    let r;try{r=library.json(name);}catch{continue;}
    if(!['create:pressing','create:deploying','create:cutting','minecraft:stonecutting'].includes(r?.type))continue;
    const conditions=r.conditions||r['neoforge:conditions']||[];
    if(!Array.isArray(conditions)||conditions.some(c=>!c||!allowed(c)))continue;
    const stone=r.type==='minecraft:stonecutting',type=stone?'cutting':r.type.slice(7);
    const ingredients=stone?[r.ingredient]:r.ingredients;
    const results=stone?[typeof r.result==='string'?{item:r.result,count:r.count}:r.result]:r.results;
    if(!Array.isArray(ingredients)||!Array.isArray(results)||ingredients.length!==(type==='deploying'?2:1)||results.length!==1)continue;
    const inputs=ingredients.map(ingredient);if(inputs.some(a=>!a.length))continue;
    const out=results[0];if(!out)continue;
    const item=out.item||out.id,count=out.count??1;
    if(!valid(item)||(out.chance??1)!==1||!Number.isInteger(count)||count<1||count>64||inputs[0].includes(item))continue;
    const recipe={id:match[1]+':'+match[2],type,input:inputs[0],held:inputs[1]||[],keepHeld:r.keepHeldItem===true||r.keep_held_item===true,result:{item,count}};
    if(type==='cutting')recipe.time=Math.max(1,Math.min(1200,Number(r.processingTime??r.processing_time)||50));
    recipes.push(recipe);
  }
  // Create derives log stripping and sawing from the available wood families.
  // Only offer conversions when both block IDs exist in this exact profile.
  for(const b of library.catalog||[]){
    const match=b.id.match(/^minecraft:(stripped_)?([a-z_]+)_(log|wood|stem|hyphae)$/);if(!match)continue;
    const [,stripped,family,kind]=match;
    const result=stripped?'minecraft:'+family+'_planks':'minecraft:stripped_'+family+'_'+kind;
    if(!library.byId.has(result)||recipes.some(r=>r.type==='cutting'&&r.input.includes(b.id)&&r.result.item===result))continue;
    recipes.push({id:'studio:cutting/'+b.id.slice(10),type:'cutting',input:[b.id],held:[],keepHeld:false,time:50,
      result:{item:result,count:stripped?6:1},derived:true});
  }
  return library.processingCache=recipes;
}

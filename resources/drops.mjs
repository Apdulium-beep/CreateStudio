// Static drops without enchantments or conditional equipment. Skip a whole
// pool when its weights, predicates or functions need runtime entity state.
const validInt=n=>Number.isSafeInteger(n)&&n>=0&&n<=100000;
function interval(value){
  if(validInt(value))return [value,value];
  if(value?.type==='minecraft:constant'&&validInt(value.value))return [value.value,value.value];
  if(value?.type==='minecraft:uniform'&&validInt(value.min)&&validInt(value.max)&&value.min<=value.max)return [value.min,value.max];
}
function poolDrops(pool){
  if(pool?.rolls!==1||pool.functions?.length||!Array.isArray(pool.entries)||pool.entries.length>64)return;
  let chance=1;
  for(const cond of pool.conditions||[]){
    if(cond?.condition!=='minecraft:random_chance'||typeof cond.chance!=='number'||!(cond.chance>0&&cond.chance<=1))return;
    chance*=cond.chance;
  }
  let total=0;const outputs=[];
  for(const entry of pool.entries){
    const weight=entry?.weight??1;
    if(!validInt(weight)||!weight||entry?.conditions?.length)return;
    total+=weight;
    if(entry.type==='minecraft:empty')continue;
    const item=entry.name;
    if(entry.type!=='minecraft:item'||typeof item!=='string'||item.length>200||!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(item)||item.includes('..'))return;
    let range=[1,1];
    for(const fn of entry.functions||[]){
      if(fn?.function==='minecraft:looting_enchant'||fn?.function==='minecraft:enchanted_count_increase')continue;
      if(fn?.function!=='minecraft:set_count'||fn.add||fn.conditions?.length)return;
      range=interval(fn.count);if(!range)return;
    }
    const [min,max]=range;if(max===0)continue;
    const positive=min?1:max/(max+1),amount=(Math.max(1,min)+max)/2;
    outputs.push({item,amount,chance:chance*weight*positive,min,max});
  }
  for(const row of outputs)row.chance/=total;
  return outputs;
}
export function entityDrops(library){
  const recipes=[];let skipped=0;
  for(const file of library.index.keys()){
    const match=file.match(/^data\/([a-z0-9_.-]+)\/loot_tables?\/entities\/([a-z0-9_.-]+)\.json$/);
    if(!match||match[2].length>130||match[2].includes('..'))continue;
    try{
      const data=library.json(file);
      if(data?.type!=='minecraft:entity'||!Array.isArray(data.pools)||data.functions?.length)continue;
      const outputs=[];
      for(const pool of data.pools){
        const portion=poolDrops(pool);
        if(!portion){skipped++;continue;}
        for(const out of portion)if(!outputs.some(p=>p.item===out.item))outputs.push(out);
      }
      if(!outputs.length||outputs.length>12)continue;
      const [,mod,kind]=match;
      const entity=mod+':'+kind,entityName=library.lang?.['entity.'+mod+'.'+kind]||entity;
      recipes.push({id:mod+':loot/entities/'+kind,owner:mod,type:'studio:entity_drops',entity,entityName,inputs:[],outputs});
    }catch{skipped++;}
  }
  return {recipes,skipped};
}

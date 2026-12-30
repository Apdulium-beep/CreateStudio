const preferred={facing:'north',horizontal_facing:'north',axis:'y',horizontal_axis:'x',half:'bottom',type:'single',shape:'straight',part:'middle',waterlogged:'false',powered:'false',open:'false',lit:'false',inverted:'false',extended:'false',persistent:'true',face:'floor',mode:'normal',slope:'horizontal',segment:'middle',attachment:'single',north:'false',south:'false',east:'false',west:'false',up:'false',down:'false'};
export const resourceId=id=>id.includes(':')?id:`minecraft:${id}`;
export function matches(when,state){
  if(!when)return true;if(Array.isArray(when))return when.every(condition=>matches(condition,state));
  return Object.entries(when).every(([key,value])=>key==='OR'?value.some(v=>matches(v,state)):key==='AND'?value.every(v=>matches(v,state)):String(value).split('|').includes(String(state[key])));
}
export function variantCondition(key){return Object.fromEntries(key.split(',').filter(Boolean).map(pair=>{const at=pair.indexOf('=');if(at<1)throw Error('Некорректное состояние блока');return[pair.slice(0,at),pair.slice(at+1)];}));}
export function stateProperties(definition){
  const found={};function add(when){for(const [key,value]of Object.entries(when||{})){if(key==='OR'||key==='AND'){value.forEach(add);continue;}found[key]??=new Set();String(value).split('|').forEach(v=>found[key].add(v));}}
  Object.keys(definition.variants||{}).forEach(key=>add(variantCondition(key)));(definition.multipart||[]).forEach(part=>add(part.when));
  if(definition.multipart)for(const [key,values]of Object.entries(found)){
    if([...values].every(v=>v==='true'||v==='false')){values.add('true');values.add('false');}
    if(['north','east','south','west'].includes(key)&&[...values].every(v=>['none','low','tall'].includes(v))){values.add('none');values.add('low');values.add('tall');}
  }
  return Object.fromEntries(Object.entries(found).map(([key,values])=>[key,[...values].sort()]));
}
export function defaultState(definition){
  const options=stateProperties(definition),state=Object.fromEntries(Object.entries(options).map(([key,values])=>[key,values.includes(preferred[key])?preferred[key]:values[0]]));
  const variants=Object.keys(definition.variants||{});if(variants.length&&!variants.some(key=>matches(variantCondition(key),state))){const best=variants.map(key=>({key,condition:variantCondition(key)})).sort((a,b)=>Object.entries(b.condition).filter(([k,v])=>v===state[k]).length-Object.entries(a.condition).filter(([k,v])=>v===state[k]).length)[0];Object.assign(state,Object.fromEntries(Object.entries(best.condition).map(([k,v])=>[k,v.split('|')[0]])));}
  return state;
}
export function selectParts(definition,properties={}){
  const state={...defaultState(definition),...properties},parts=[];
  const choose=entry=>{if(Array.isArray(entry))entry=entry[0];if(entry?.model)parts.push({model:resourceId(entry.model),x:Number(entry.x)||0,y:Number(entry.y)||0,uvlock:!!entry.uvlock});};
  for(const [key,value]of Object.entries(definition.variants||{})){if(matches(variantCondition(key),state)){choose(value);break;}}
  for(const part of definition.multipart||[])if(matches(part.when,state))choose(part.apply);
  return {state,parts};
}

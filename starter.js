// A deliberately small set of working exercises for a machine without JARs.
// IDs match the user's project. The profile replaces all starter recipes.
export const sampleItems={
  'minecraft:iron_ingot':'Железный слиток','minecraft:iron_nugget':'Кусочек железа',
  'minecraft:cobblestone':'Булыжник','minecraft:gravel':'Гравий','minecraft:flint':'Кремень',
  'create:iron_sheet':'Железный лист','minecraft:andesite':'Андезит','minecraft:andesite_slab':'Андезитовая плита'
};
export const sampleProcessing=[
  {id:'example:press',type:'pressing',input:['minecraft:iron_ingot'],held:[],result:{item:'create:iron_sheet',count:1}},
  {id:'example:cutting',type:'cutting',input:['minecraft:andesite'],held:[],result:{item:'minecraft:andesite_slab',count:2}}
];
const output=(item,amount=1,chance=1)=>({item,amount,chance});
const recipe=(id,type,material,outputs,amount=1)=>({
  id:'example:'+id,type:'create:'+type,owner:'create',inputs:[{items:[material],amount}],outputs
});
export const tutorial={recipes:[
  recipe('milling','milling','minecraft:cobblestone',[output('minecraft:gravel')]),
  recipe('washing','splashing','minecraft:gravel',[output('minecraft:iron_nugget',1,.125),output('minecraft:flint',1,.25)]),
  {...recipe('packing','compacting','minecraft:iron_nugget',[output('minecraft:iron_ingot')],9),compactable:true},
  ...sampleProcessing.map(r=>recipe(r.type==='pressing'?'press':'cutting',r.type,r.input[0],[output(r.result.item,r.result.count)]))
]};
export function starterCatalog(base){
  const compass=['north','east','south','west'],facing=[...compass,'up','down'],toggle=['false','true'];
  const settings={
    press:{facing:compass},motor:{facing},chest:{facing:compass,type:['single','left','right']},
    funnel:{facing,extracting:toggle},'create:brass_funnel':{facing,extracting:toggle},
    'create:smart_chute':{powered:toggle},'create:mechanical_saw':{facing:['up'],axis_along_first:toggle,flipped:toggle}
  };
  for(const key of ['create:andesite_belt_funnel','create:brass_belt_funnel'])
    settings[key]={facing:compass,shape:['retracted','pulling','pushing','extended']};
  const extra=[
    ['mechanical_saw','Механическая пила','kinetics'],['smart_chute','Умный жёлоб'],
    ['brass_funnel','Латунный шлюз'],['andesite_belt_funnel','Андезитовый шлюз на ленте'],
    ['brass_belt_funnel','Латунный шлюз на ленте']
  ].map(([id,name,category='logistics'])=>({key:'create:'+id,id:'create:'+id,name,category,mod:'create',color:'#b18c52'}));
  return [...base,...extra].map(def=>{
    const properties=settings[def.key];if(!properties)return def;
    return {...def,properties,defaultState:Object.fromEntries(Object.entries(properties).map(([k,v])=>[k,v[0]]))};
  });
}
// Distinct workshop symbols for inputs, finished pieces and loose material.
// Shared by inventory slots, diagram rows and the conveyor sprite.
export function drawSampleItem(ctx,id){
  if(!Object.hasOwn(sampleItems,id))return false;
  function polygon(fill,...points){
    ctx.fillStyle=fill;ctx.beginPath();
    for(let i=0;i<points.length;i+=2)ctx.lineTo(points[i],points[i+1]);
    ctx.closePath();ctx.fill();
  }
  function billet(x,y,w,d,h,shade){
    const [top,left,right]=shade;
    polygon(left,x,y,x+w,y+w*.46,x+w,y+w*.46+h,x,y+h);
    polygon(right,x+w,y+w*.46,x+w+d,y+(w-d)*.46,x+w+d,y+(w-d)*.46+h,x+w,y+w*.46+h);
    polygon(top,x,y,x+d,y-d*.46,x+d+w,y+(w-d)*.46,x+w,y+w*.46);
  }
  const steel=['#e6f4fd','#8ea8c0','#69849a'];
  switch(id){
    case 'minecraft:iron_ingot':
      billet(2,15,11,17,7,steel);
      polygon('#ffffff',4,15,19,8,22,9,7,16);break;
    case 'minecraft:iron_nugget':
      billet(6,15,10,10,7,steel);
      polygon('#fff',9,14,16,11,19,12,12,15);break;
    case 'create:iron_sheet':
      for(const y of [20,16,12])billet(2,y,14,14,2.4,steel);
      polygon('#fff',7,13,19,7.5,23,9.5,11,15);break;
    case 'minecraft:flint':
      polygon('#a5abbb',4,24,17,6,26,4,22,24,12,28);
      polygon('#353b4d',7,23,18,8,24,6,16,23,12,26);
      polygon('#616677',17,23,26,4,22,24,12,28);break;
    case 'minecraft:gravel':
      for(const [x,y,w]of [[3,19,6],[12,21,6],[20,18,5],[6,14,5],[13,13,7],[11,8,5]])
        billet(x,y,w,w-1,4,['#bfb0a7','#82756a','#745e5a']);
      break;
    default:{
      const slab=id==='minecraft:andesite_slab';
      billet(3,slab?16:10,13,13,slab?6:13,['#d0cdc3','#84858a','#62666b']);
      polygon('#acaeae',7,slab?15:9,12,slab?13:7,17,slab?15:9,12,slab?17:11);
    }
  }
  return true;
}

globalThis.StudioStarter={starterCatalog,sampleItems,sampleProcessing,tutorial,drawSampleItem};

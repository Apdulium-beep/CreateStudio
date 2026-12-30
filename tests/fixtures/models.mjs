// Original primitive fixtures for renderer tests; no game resources are distributed.
const texture='create:block/belt';
const box=(from=[0,0,0],to=[16,16,16])=>({elements:[{from,to,faces:Object.fromEntries(['north','south','east','west','up','down'].map(face=>[face,{texture}]))}]});
const models={};
for(const name of ['mechanical_press/block','mechanical_press/head','shaft','cogwheel','large_cogwheel','belt/middle','belt/middle_bottom','belt/start','belt/start_bottom','belt/end','belt/end_bottom','belt_pulley','andesite_casing','depot/block','andesite_funnel_horizontal_pull_unpowered','creative_motor/block','framed_glass'])models['create:block/'+name]=box();
models['minecraft:block/stone_bricks']=box();
models['create:block/shaft']=box([6,0,6],[10,16,10]);
models['create:block/belt_pulley']=box([6,0,6],[10,16,10]);
models['create:block/mechanical_press/head']=box([3,0,3],[13,4,13]);
models['create:block/depot/block']=box([0,0,0],[16,13,16]);
for(const part of ['middle','start','end']){
  models['create:block/belt/'+part]=box([0,12,0],[16,13,16]);
  models['create:block/belt/'+part+'_bottom']=box([0,3,0],[16,4,16]);
}
const pack={models,textures:{[texture]:{uri:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4////fwAJ+wP9KobjigAAAABJRU5ErkJggg==',width:1,height:1,frameHeight:1}}};
export const packs={'1.20.1':pack,'1.21.1':structuredClone(pack)};

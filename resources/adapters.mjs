// Resource-only adapters. No Java bytecode is loaded or executed.
export const createParts={
  mechanical_press:[{model:'create:block/mechanical_press/head',translate:[0,-.72,0]},{model:'create:block/shaft',x:90}],
  mechanical_mixer:[{model:'create:block/cogwheel_shaftless'},{model:'create:block/mechanical_mixer/head'},{model:'create:block/mechanical_mixer/pole'}],
  mechanical_drill:[{model:'create:block/mechanical_drill/head',x:90}],
  encased_fan:[{model:'create:block/encased_fan/propeller',x:90}],
  deployer:[{model:'create:block/deployer/pole'},{model:'create:block/deployer/hand_pointing'}],
  mechanical_pump:[{model:'create:block/mechanical_pump/cog',x:90}],
  water_wheel:[{model:'create:block/water_wheel/wheel'}],
  hand_crank:[{model:'create:block/hand_crank/handle',x:90}],
  millstone:[{model:'create:block/millstone/inner'}],
  flywheel:[{model:'create:block/shaft'}],
  mechanical_bearing:[{model:'create:block/mechanical_bearing/top'}],
  windmill_bearing:[{model:'create:block/windmill_bearing/top'}],
  clockwork_bearing:[{model:'create:block/clockwork_bearing/hour'},{model:'create:block/clockwork_bearing/minute'}],
  portable_storage_interface:[{model:'create:block/portable_storage_interface/block_middle'},{model:'create:block/portable_storage_interface/block_top'}],
  mechanical_piston:[{model:'create:block/mechanical_piston/head'}],
};
export const entityBlocks=new Set(['chest','trapped_chest','ender_chest','bell','enchanting_table','lectern','conduit','decorated_pot','shulker_box']);
export function categoryFor(id){if(/shaft|cogwheel|gearbox|bearing|motor|wheel|drill|saw|mixer|press|pump|fan|engine|piston|deployer|millstone|speedometer|stressometer|turntable|hand_crank|mechanical_arm|mechanical_crafter/.test(id))return 'kinetics';if(/chest|belt|funnel|chute|tunnel|vault|tank|depot|packag|pipe|storage|barrel|hopper|conveyor/.test(id))return 'logistics';return 'building';}

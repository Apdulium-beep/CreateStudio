import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
const files=['app.js','library-ui.js','controls-ui.js','scene3d.js','interaction.js','behavior.js','schematic.js','gizmo.js','kinetics.js','block-controls.js','control-widgets.js','belts.js','transport.js','transport-ui.js','transport-view.js','processing.js','model-outline.js','value-board.js','processing-ui.js','server.mjs',...['desktop','resources','tools'].flatMap(dir=>fs.readdirSync(dir).filter(f=>/\.(mjs|cjs|js)$/.test(f)).map(f=>dir+'/'+f))];
for(const file of files){const result=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});if(result.status!==0){console.error(result.stderr);process.exit(result.status||1);}}
console.log(`Syntax OK: ${files.length} files`);

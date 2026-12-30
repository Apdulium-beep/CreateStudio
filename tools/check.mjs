import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
const files=['.','desktop','resources','tools','tests'].flatMap(dir=>fs.readdirSync(dir).filter(f=>/\.(mjs|cjs|js)$/.test(f)).filter(f=>f!=='renderer.bundle.js').map(f=>dir+'/'+f));
for(const file of files){const result=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});if(result.status!==0){console.error(result.stderr);process.exit(result.status||1);}}
console.log(`Syntax OK: ${files.length} files`);

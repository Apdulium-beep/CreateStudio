import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const root=path.resolve(import.meta.dirname,'..');
const directories=['.','src','desktop','resources','tools','tests'];
const bundle=path.join(root,'renderer.bundle.js');
const files=directories.flatMap(dir=>fs.readdirSync(path.join(root,dir),{
  recursive:dir!=='.',withFileTypes:true
})).filter(entry=>entry.isFile()&&/\.[cm]?js$/.test(entry.name))
  .map(entry=>path.join(entry.parentPath,entry.name)).filter(file=>file!==bundle);

for(const file of files){
  const result=spawnSync(process.execPath,['--check',file],{stdio:'inherit'});
  if(result.error)throw result.error;
  if(result.status!==0)process.exit(result.status||1);
}
console.log(`Syntax OK: ${files.length} files`);

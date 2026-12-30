import fs from 'node:fs';
import path from 'node:path';

const indexes={'1.20.1':'5','1.21.1':'17'};
function readJSON(file,maxBytes){
  const info=fs.statSync(file);
  if(!info.isFile()||info.size>maxBytes)throw Error('Недопустимый размер файла локализации');
  return JSON.parse(fs.readFileSync(file,'utf8'));
}

// The client JAR usually contains only en_us. Locate the installed language
// object through the launcher's versioned index, without any network requests.
export function russianNames(version,root=process.env.APPDATA){
  if(!root||!Object.hasOwn(indexes,version))return {};
  for(const name of ['ElyPrismLauncher','PrismLauncher','.minecraft']){
    try{
      const assets=path.join(root,name,'assets');
      const index=readJSON(path.join(assets,'indexes',indexes[version]+'.json'),16*1024*1024);
      const hash=index?.objects?.['minecraft/lang/ru_ru.json']?.hash;
      if(typeof hash!=='string'||!/^[a-f0-9]{40}$/.test(hash))continue;
      const lang=readJSON(path.join(assets,'objects',hash.slice(0,2),hash),4*1024*1024);
      return Object.fromEntries(Object.entries(lang).filter(([id,value])=>/^(block|item|entity)\.minecraft\./.test(id)&&typeof value==='string'&&value.length<=512));
    }catch{/* No matching installed locale. Preserve the client translation. */}
  }
  return {};
}

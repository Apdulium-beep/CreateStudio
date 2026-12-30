const {Worker}=require('node:worker_threads');
const fs=require('node:fs');
const path=require('node:path');
class ResourceService{
  constructor({workerPath,manifestPath,progress}){this.manifestPath=manifestPath;this.pending=new Map();this.sequence=0;this.open=new Map();this.manifest={};try{this.manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));}catch{}
    this.worker=new Worker(workerPath,{resourceLimits:{maxOldGenerationSizeMb:768}});this.worker.on('message',message=>{if(message.progress){progress(message.progress);return;}const pending=this.pending.get(message.requestId);if(!pending)return;this.pending.delete(message.requestId);message.error?pending.reject(Error(message.error)):pending.resolve(message.result);});this.worker.on('error',error=>{for(const pending of this.pending.values())pending.reject(error);this.pending.clear();});
  }
  call(method,args){return new Promise((resolve,reject)=>{const requestId=++this.sequence;this.pending.set(requestId,{resolve,reject});this.worker.postMessage({method,args,requestId});});}
  installed(version){if(!['1.20.1','1.21.1'].includes(version))throw Error('Версия профиля не поддерживается');const launcher=path.join(process.env.APPDATA||'','ElyPrismLauncher'),mods=path.join(launcher,'instances',version,'minecraft','mods'),client=path.join(launcher,'libraries/com/mojang/minecraft',version,`minecraft-${version}-client.jar`),files=[];if(fs.existsSync(client))files.push(client);if(fs.existsSync(mods)){const create=fs.readdirSync(mods).find(f=>/^create-\d.*\.jar$/.test(f));if(create)files.push(path.join(mods,create));}return files;}
  loaderResources(version){const launcher=path.join(process.env.APPDATA||'','ElyPrismLauncher');try{const pack=JSON.parse(fs.readFileSync(path.join(launcher,'instances',version,'mmc-pack.json'),'utf8')),component=pack.components.find(c=>['net.minecraftforge','net.neoforged'].includes(c.uid));if(!component||!/^[0-9.]+$/.test(component.version))return[];const forge=component.uid==='net.minecraftforge',v=forge?version+'-'+component.version:component.version,name=forge?'forge':'neoforge',file=path.join(launcher,'libraries','net',forge?'minecraftforge':'neoforged',name,v,name+'-'+v+'-universal.jar');return fs.existsSync(file)?[file]:[];}catch{return[];}}
  async load(version,extraFiles=null,replace=false){
    if(extraFiles===null&&this.open.has(version))return this.open.get(version);
    const saved=Array.isArray(this.manifest[version])?this.manifest[version].filter(f=>typeof f==='string'&&fs.existsSync(f)):[];
    const current=replace?this.installed(version):saved.length?saved:this.installed(version);
    const files=[...new Set([...this.loaderResources(version),...current,...(extraFiles||[])].filter(f=>path.extname(f).toLowerCase()==='.jar'))];if(!files.length)throw Error('Не найдены JAR. Выбери клиент Minecraft и файлы модов через импорт.');
    const summary=await this.call('open',{version,files});this.open.set(version,summary);this.manifest[version]=files;fs.mkdirSync(path.dirname(this.manifestPath),{recursive:true});fs.writeFileSync(this.manifestPath,JSON.stringify(this.manifest,null,2));return summary;
  }
  resolve(libraryId,id,properties){if(typeof libraryId!=='string'||typeof id!=='string'||id.length>256||!properties||typeof properties!=='object'||Array.isArray(properties)||Object.keys(properties).length>48)throw Error('Некорректный запрос модели');for(const[k,v]of Object.entries(properties))if(k.length>80||typeof v!=='string'||v.length>80)throw Error('Некорректное состояние блока');return this.call('resolve',{libraryId,id,properties});}
  async texture(libraryId,id){const result=await this.call('texture',{libraryId,id});return result?Buffer.from(result):null;}
  item(libraryId,id){if(typeof libraryId!=='string'||typeof id!=='string'||id.length>200)throw Error('Некорректный предмет');return this.call('item',{libraryId,id});}
}
module.exports={ResourceService};

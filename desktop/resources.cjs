const {Worker}=require('node:worker_threads');
const fs=require('node:fs');
const path=require('node:path');
class ResourceService{
  constructor({workerPath,manifestPath,progress=()=>{}}){
    this.workerPath=workerPath;this.progress=progress;this.manifestPath=manifestPath;
    this.pending=new Map();this.sequence=0;this.open=new Map();this.loading=new Map();this.manifest={};
    try{const parsed=JSON.parse(fs.readFileSync(manifestPath,'utf8'));if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))this.manifest=parsed;}catch{}
    this.connect();
  }
  connect(){
    const worker=this.worker=new Worker(this.workerPath,{resourceLimits:{maxOldGenerationSizeMb:768}});
    worker.on('message',message=>{
      if(worker!==this.worker)return;
      if(message.progress){this.progress(message.progress);return;}
      const pending=this.pending.get(message.requestId);if(!pending)return;
      this.pending.delete(message.requestId);
      message.error?pending.reject(Error(message.error)):pending.resolve(message.result);
    });
    const disconnect=error=>{
      if(this.worker!==worker)return;this.worker=null;
      for(const pending of this.pending.values())pending.reject(error);
      this.pending.clear();this.open.clear();this.loading.clear();
    };
    worker.on('error',disconnect);
    worker.on('exit',()=>disconnect(Error('Чтение ресурсов прервано. Открой профиль повторно.')));
  }
  call(method,args){
    if(!this.worker)this.connect();
    return new Promise((resolve,reject)=>{
      const requestId=++this.sequence;this.pending.set(requestId,{resolve,reject});
      try{this.worker.postMessage({method,args,requestId});}
      catch(error){this.pending.delete(requestId);reject(error);}
    });
  }
  installed(version){
    if(!['1.20.1','1.21.1'].includes(version))throw Error('Версия профиля не поддерживается');
    const root=process.env.APPDATA||'',files=[];
    for(const name of ['ElyPrismLauncher','PrismLauncher','.minecraft']){
      const launcher=path.join(root,name),plain=name==='.minecraft';
      const client=plain?path.join(launcher,'versions',version,version+'.jar'):path.join(launcher,'libraries/com/mojang/minecraft',version,'minecraft-'+version+'-client.jar');
      if(!files.length&&fs.existsSync(client))files.push(client);
      for(const folder of plain?['mods']:['minecraft/mods','.minecraft/mods']){
        const mods=plain?path.join(launcher,folder):path.join(launcher,'instances',version,folder);
        if(!fs.existsSync(mods))continue;
        const create=fs.readdirSync(mods).find(f=>/^create-\d.*\.jar$/i.test(f)&&(f.includes(version)||!plain&&!/1\.\d+\.\d+/.test(f)));
        if(create){files.push(path.join(mods,create));return files;}
      }
    }
    return files;
  }
  loaderResources(version){const launcher=path.join(process.env.APPDATA||'','ElyPrismLauncher');try{const pack=JSON.parse(fs.readFileSync(path.join(launcher,'instances',version,'mmc-pack.json'),'utf8')),component=pack.components.find(c=>['net.minecraftforge','net.neoforged'].includes(c.uid));if(!component||!/^[0-9.]+$/.test(component.version))return[];const forge=component.uid==='net.minecraftforge',v=forge?version+'-'+component.version:component.version,name=forge?'forge':'neoforge',file=path.join(launcher,'libraries','net',forge?'minecraftforge':'neoforged',name,v,name+'-'+v+'-universal.jar');return fs.existsSync(file)?[file]:[];}catch{return[];}}
  async load(version,extraFiles=null,replace=false){
    if(!['1.20.1','1.21.1'].includes(version))throw Error('Версия профиля не поддерживается');
    if(!extraFiles&&this.loading.has(version))return this.loading.get(version);
    if(!extraFiles&&this.open.has(version))return this.open.get(version);
    if(this.loading.has(version))await this.loading.get(version).catch(()=>{});
    const task=this.readProfile(version,extraFiles,replace);this.loading.set(version,task);
    try{return await task;}finally{if(this.loading.get(version)===task)this.loading.delete(version);}
  }
  async readProfile(version,extraFiles,replace){
    const saved=Array.isArray(this.manifest[version])?this.manifest[version].filter(f=>typeof f==='string'&&fs.existsSync(f)):[];
    const installed=this.installed(version);
    const client=file=>file===this.manifest.clients?.[version]||[version+'.jar','minecraft-'+version+'-client.jar','minecraft-'+version+'.jar'].includes(path.basename(file).toLowerCase());
    const isCreate=file=>/^create-\d.*\.jar$/i.test(path.basename(file));
    const extra=extraFiles||[];
    let current=replace?saved.filter(client):[...saved];
    if(!current.some(client))current.unshift(...installed.filter(client));
    if(!current.some(isCreate)&&!extra.some(isCreate))current.push(...installed.filter(isCreate));
    if(extra.some(isCreate))current=current.filter(f=>!isCreate(f));
    if(extra.some(client))current=current.filter(f=>!client(f));
    const paths=new Map();
    for(const file of [...this.loaderResources(version),...current,...extra]){
      if(path.extname(file).toLowerCase()!=='.jar')continue;
      paths.set(process.platform==='win32'?path.resolve(file).toLowerCase():path.resolve(file),file);
    }
    const files=[...paths.values()];
    if(!files.length)throw Error('Не найдены JAR. Выбери клиент Minecraft и файлы модов через импорт.');
    if(files.length>1002)throw Error('Слишком много архивов в профиле.');
    const summary=await this.call('open',{version,files,extra});
    const clientSource=summary.catalog.find(b=>b.id==='minecraft:stone')?.source;
    if(clientSource)this.manifest.clients={...this.manifest.clients,[version]:files.find(f=>path.basename(f)===clientSource)};
    this.open.set(version,summary);this.manifest[version]=files;
    try{
      fs.mkdirSync(path.dirname(this.manifestPath),{recursive:true});
      const tmp=this.manifestPath+'.tmp';
      fs.writeFileSync(tmp,JSON.stringify(this.manifest,null,2));fs.renameSync(tmp,this.manifestPath);
    }catch{summary.errors.push({message:'Не удалось запомнить пути к JAR для следующего запуска.'});}
    return summary;
  }
  resolve(libraryId,id,properties){if(typeof libraryId!=='string'||typeof id!=='string'||id.length>256||!properties||typeof properties!=='object'||Array.isArray(properties)||Object.keys(properties).length>48)throw Error('Некорректный запрос модели');for(const[k,v]of Object.entries(properties))if(k.length>80||typeof v!=='string'||v.length>80)throw Error('Некорректное состояние блока');return this.call('resolve',{libraryId,id,properties});}
  async texture(libraryId,id){const result=await this.call('texture',{libraryId,id});return result?Buffer.from(result):null;}
  item(libraryId,id){if(typeof libraryId!=='string'||typeof id!=='string'||id.length>200)throw Error('Некорректный предмет');return this.call('item',{libraryId,id});}
}
module.exports={ResourceService};

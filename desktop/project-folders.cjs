'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');

const MODEL='models/main.model.json',MANIFEST='project.json',MAX=32*1024*1024;
const reserved=/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;
const stringify=value=>JSON.stringify(value,null,2)+'\n';
function safeName(value){
  const name=String(value||'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').trim().slice(0,100).replace(/[. ]+$/g,'');
  return !name?'Create Studio':reserved.test(name)?'_'+name:name;
}
function flowPath(id){
  if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(id)||reserved.test(id))throw Error('Недопустимое имя файла блок-схемы.');
  return 'flows/'+id+'.flow.json';
}
function checkFlows(flows){
  if(!Array.isArray(flows)||flows.length>60)throw Error('Повреждён список блок-схем.');
  const used=new Set();
  for(const entry of flows){
    const key=flowPath(entry?.id).toLowerCase();
    if(used.has(key))throw Error('Два листа с одинаковым именем файла.');
    used.add(key);
  }
}
function serialize(project,projectId){
  if(project?.format!=='create-studio'||project.version!==1||!Array.isArray(project.blocks)||project.blocks.length>15000||
    !project.name?.trim()||typeof projectId!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(projectId))throw Error('Неверные данные проекта.');
  const {name,profile,sceneRevision,blocks,selectedId,nextId,view,flows=[]}=project;
  checkFlows(flows);
  const documents=new Map([[MODEL,stringify({format:'create-studio-model',version:1,sceneRevision,blocks,nextId,selectedId,view})]]);
  for(const flow of flows){
    if(flow.format!=='create-studio-flow'||flow.version!==1)throw Error('Неизвестный формат листа.');
    documents.set(flowPath(flow.id),stringify(flow));
  }
  documents.set(MANIFEST,stringify({format:'create-studio-workspace',version:1,projectId,name,profile,
    model:MODEL,flows:flows.map(({id})=>({id,file:flowPath(id)})),exports:'exports/'}));
  if([...documents.values()].reduce((sum,text)=>sum+Buffer.byteLength(text),0)>MAX)throw Error('Размер проекта превышает 32 МБ.');
  return documents;
}
async function stat(file){
  try{return await fs.lstat(file);}catch(e){if(e.code!=='ENOENT')throw e;return null;}
}
async function directory(dir,create=false){
  let s=await stat(dir);
  if(!s&&create){await fs.mkdir(dir);s=await fs.lstat(dir);}
  if(!s||s.isSymbolicLink()||!s.isDirectory())throw Error('Проверь, что '+path.basename(dir)+' — обычная папка без перенаправления.');
}
function revision(docs){
  const hash=createHash('sha256');
  for(const key of [...docs.keys()].sort())hash.update(key).update('\0').update(docs.get(key)).update('\0');
  return hash.digest('hex');
}
async function readFolder(root){
  await directory(root);
  const docs=new Map();
  let bytes=0;
  async function load(key){
    const file=path.join(root,key),s=await stat(file);
    if(!s||s.isSymbolicLink()||!s.isFile())throw Error('Не найден обычный файл '+key+'.');
    bytes+=s.size;
    if(bytes>MAX)throw Error('Размер проекта превышает 32 МБ.');
    const text=await fs.readFile(file,'utf8');
    docs.set(key,text);
    try{return JSON.parse(text.replace(/^\uFEFF/,''));}catch{throw Error('Не удалось прочитать JSON в '+key+'.');}
  }
  const header=await load(MANIFEST);
  if(header?.format!=='create-studio-workspace'||header.version!==1||header.model!==MODEL||header.exports!=='exports/'||
    typeof header.projectId!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(header.projectId))throw Error('Выбери папку с проектом Create Studio версии 1.');
  checkFlows(header.flows);
  await directory(path.join(root,'models'));
  if(header.flows.length)await directory(path.join(root,'flows'));
  const model=await load(MODEL);
  if(model?.format!=='create-studio-model'||model.version!==1||!Array.isArray(model.blocks))throw Error('Повреждена модель проекта.');
  const flows=[];
  for(const ref of header.flows){
    if(ref.file!==flowPath(ref.id))throw Error('Недопустимый путь к блок-схеме.');
    const flow=await load(ref.file);
    if(flow?.format!=='create-studio-flow'||flow.version!==1||flow.id!==ref.id)throw Error('Проверь лист '+ref.file+'.');
    flows.push(flow);
  }
  const {projectId,name,profile}=header,{sceneRevision,blocks,nextId,selectedId,view}=model;
  return {project:{format:'create-studio',version:1,projectId,name,profile,sceneRevision,blocks,nextId,selectedId,view,flows},
    revision:revision(docs),docs};
}

// Stage all documents under the selected folder, publish the manifest last.
// Only files owned by the previous manifest may be replaced or retired.
async function commit(root,docs,old){
  for(const key of ['models','flows','exports'])await directory(path.join(root,key),true);
  const stage=await fs.mkdtemp(path.join(root,'.studio-save-'));
  const copied=[],installed=[],saved=[];
  let recovery=false;
  try{
    for(const [key,data] of docs){
      if(!old?.docs.has(key)&&await stat(path.join(root,key)))throw Error('В папке уже есть посторонний файл '+key+'. Сохрани в новую папку.');
      if(old?.docs.get(key)===data)continue;
      const temp=path.join(stage,'new-'+copied.length);
      await fs.writeFile(temp,data,{flag:'wx'});
      copied.push([temp,key]);
    }
    if(old&&(await readFolder(root)).revision!==old.revision)throw Error('Пока шло сохранение, проект изменился на диске.');
    for(const key of old?.docs.keys()||[]){
      if(old.docs.get(key)===docs.get(key))continue;
      const file=path.join(root,key),backup=path.join(stage,'previous-'+saved.length);
      await fs.rename(file,backup);saved.push([backup,file]);
    }
    for(const [temp,key] of copied){
      const file=path.join(root,key);
      await fs.copyFile(temp,file,fs.constants.COPYFILE_EXCL);installed.push(file);
    }
  }catch(error){
    try{
      for(const file of installed.reverse())await fs.unlink(file);
      for(const [backup,file]of saved.reverse())await fs.rename(backup,file);
    }catch{
      recovery=true;throw Error('Не удалось восстановить все файлы. Предыдущие данные оставлены в '+stage+'.');
    }
    throw error;
  }finally{
    if(!recovery){
      for(const [file]of [...copied,...saved])await fs.unlink(file).catch(()=>{});
      await fs.rmdir(stage).catch(()=>{});
    }
  }
}

// The renderer only receives a random reference, never a path it can repoint.
class FolderStore{
  constructor(registry=null){this.registry=registry;this.entries=null;this.busy=new Set();}
  async records(){
    if(!this.entries){
      let entries={};
      if(this.registry&&await stat(this.registry))entries=JSON.parse(await fs.readFile(this.registry,'utf8'));
      this.entries=new Map(Object.entries(entries).filter(([id,val])=>/^[a-f0-9-]{36}$/.test(id)&&typeof val==='string'&&path.isAbsolute(val)));
    }
    return this.entries;
  }
  async register(root,revision){
    const records=await this.records();
    let key=[...records].find(([,existing])=>root===existing)?.[0];
    if(!key){
      key=randomUUID();records.set(key,root);
      if(this.registry){
        const tmp=this.registry+'.'+key+'.tmp';
        await fs.writeFile(tmp,stringify(Object.fromEntries(records)),{flag:'wx'});
        await fs.rename(tmp,this.registry);
      }
    }
    return {key,revision,label:path.basename(root)};
  }
  async resolve(key){
    const root=(await this.records()).get(key);
    if(!root)throw Error('Папка не подключена. Открой её снова через меню проекта.');
    await directory(root);
    if(await fs.realpath(root)!==root)throw Error('Путь к проекту изменился. Открой папку заново.');
    return root;
  }
  async open(dir){
    const root=await fs.realpath(dir),data=await readFolder(root);
    return {folder:await this.register(root,data.revision),project:data.project};
  }
  async create(parent,project){
    const docs=serialize(project,project.projectId),dir=await fs.realpath(parent),name=safeName(project.name);
    for(let i=1;i<=1000;i++){
      const root=path.join(dir,name+(i===1?'':' ('+i+')'));
      try{await fs.mkdir(root);}catch(error){if(error.code==='EEXIST')continue;throw error;}
      await commit(root,docs);
      return this.register(await fs.realpath(root),revision(docs));
    }
    throw Error('Укажи другое имя проекта.');
  }
  async save(folder,project){
    const root=await this.resolve(folder?.key);
    if(this.busy.has(root))throw Error('Сохранение уже выполняется.');
    this.busy.add(root);
    try{
      const data=await readFolder(root);
      if(data.revision!==folder.revision)throw Error('Файлы на диске изменились. Сохрани свою версию в новую папку или открой папку заново.');
      const docs=serialize(project,data.project.projectId);
      await commit(root,docs,data);
      return this.register(root,revision(docs));
    }finally{this.busy.delete(root);}
  }
  async listExports(key){
    const dir=path.join(await this.resolve(key),'exports');
    if(!await stat(dir))return [];
    await directory(dir);
    const entries=await fs.readdir(dir,{withFileTypes:true});
    return entries.filter(e=>e.isFile()&&/\.(?:svg|nbt)$/i.test(e.name)).map(e=>e.name)
      .sort((a,b)=>a.localeCompare(b,'ru',{numeric:true}));
  }
  async exportedFile(key,name){
    if(typeof name!=='string'||/[<>:"/\\|?*\x00-\x1f]/.test(name)||!/\.(?:svg|nbt)$/i.test(name))
      throw Error('Недопустимое имя файла экспорта.');
    const dir=path.join(await this.resolve(key),'exports');
    await directory(dir);
    const file=path.join(dir,name),info=await stat(file);
    if(!info?.isFile()||info.isSymbolicLink())throw Error('Файл экспорта больше не доступен.');
    return file;
  }
  async export(key,name,kind,data){
    const root=await this.resolve(key);
    await readFolder(root);
    const dir=path.join(root,'exports');
    await directory(dir,true);
    if(kind==='nbt'&&ArrayBuffer.isView(data)&&data.byteLength<=8*1024*1024&&data.byteLength>=20&&data[0]===31&&data[1]===139)
      data=Buffer.from(data.buffer,data.byteOffset,data.byteLength);
    else if(kind!=='svg'||!validDiagram(data))throw Error('Неизвестный формат экспорта.');
    const stem=safeName(name).replace(/\.(svg|nbt)$/i,'');
    for(let i=1;i<=1000;i++){
      const file=stem+(i===1?'':' ('+i+')')+'.'+kind;
      try{await fs.writeFile(path.join(dir,file),data,{flag:'wx'});return file;}
      catch(e){if(e.code!=='EEXIST')throw e;}
    }
    throw Error('Слишком много версий экспорта с одним именем.');
  }
}
function validDiagram(data){
  return typeof data==='string'&&Buffer.byteLength(data)<=MAX&&data.startsWith('<svg xmlns="http://www.w3.org/2000/svg" ')&&
    data.endsWith('</svg>')&&!/<(?!\/?(?:svg|g|circle|text|path|marker|defs|rect|title)\b)|\s(?:on[a-z]+|href|style)\s*=/i.test(data);
}
module.exports={FolderStore,readFolder,validDiagram,safeName};

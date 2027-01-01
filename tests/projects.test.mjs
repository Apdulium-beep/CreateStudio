import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import {newProject,readProject,Workspace,materialsCSV} from '../src/project/projects.js';
import {LEGACY_IDS} from '../resources/library.mjs';
import {emptyFlow,newNode,diagramSVG} from '../src/planning/flows.js';
import {FolderStore,readFolder,validDiagram,safeName} from '../desktop/project-folders.cjs';

const defaults=Object.fromEntries(Object.keys(LEGACY_IDS).map(key=>[key,{key}]));
const json=value=>JSON.parse(JSON.stringify(value));
function storage(){
  const data=new Map();
  return {data,getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)};
}
async function sandbox(t){
  const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'studio-project-')));
  t.after(async()=>{
    const parent=await fs.realpath(os.tmpdir());
    if(path.dirname(root)!==parent||!path.basename(root).startsWith('studio-project-'))throw Error('unexpected fixture directory');
    await fs.rm(root,{recursive:true,force:true});
  });
  return root;
}
test('legacy single-scene saves, copies and links to deleted blocks retain safe IDs',()=>{
  const data=json(newProject('Тест',{minecraft:'1.21.1'},'demo'));
  assert.ok(data.flows[0].nodes.every(n=>n.blockId));
  const copy=readProject(data,defaults,true);
  assert.notEqual(copy.projectId,data.projectId);assert.equal(copy.profile.loader,'NeoForge');
  copy.blocks[0].x=16;assert.notEqual(copy.blocks[0].x,data.blocks[0].x);
  copy.flows[0].nodes[0].blockId=12345;
  assert.equal(readProject(copy,defaults).nextId,12346);
  delete data.flows;delete data.projectId;
  assert.deepEqual(readProject(data,defaults).flows,[]);
  data.blocks.push({...data.blocks[0],id:10000});
  assert.throws(()=>readProject(data,defaults),/ячейке/);
  data.blocks.pop();data.blocks=data.blocks.filter(b=>b.settings?.belt?.index!==1);
  assert.throws(()=>readProject(data,defaults),/ремень/);
});
test('a project switch keeps both independent projects even when names match',()=>{
  const db=storage(),app=new Workspace(db,defaults),a=newProject('Ферма',{},'demo'),b=newProject('Ферма',{},'cutting');
  app.save(a);const next=app.switchTo(a,b);assert.equal(next.projectId,b.projectId);
  assert.equal(app.list(b.projectId).length,1);assert.equal(app.open().flows[0].name,'Распил андезита');
  const back=app.switchTo(next,app.list(b.projectId)[0]);
  assert.equal(back.projectId,a.projectId);assert.equal(app.list(a.projectId)[0].projectId,b.projectId);
  assert.throws(()=>app.switchTo(back,{...b,blocks:[{key:'invalid'}]}));
  assert.equal(app.open().projectId,a.projectId);
  assert.throws(()=>app.remove(a.projectId,a.projectId));
});
test('quota failures and damaged drafts never overwrite the only recoverable project',()=>{
  const db=storage(),a=newProject('А',{},'demo'),b=newProject('Б');
  const app=new Workspace(db,defaults);app.save(a);
  const old=db.setItem;
  db.setItem=(key,value)=>{if(key.includes('project'))throw Error('quota');old(key,value);};
  assert.throws(()=>app.switchTo(a,b),/quota/);
  assert.equal(app.open().projectId,a.projectId);
  db.setItem=old;db.setItem('create-studio-project-v1','{oops');
  assert.throws(()=>app.open());assert.equal(app.recovery(),'{oops');assert.equal(app.recovered,true);
  db.setItem('create-studio-project-v1','{oops2');
  assert.throws(()=>app.open());assert.throws(()=>app.save(b),/резервную/);
  assert.equal(db.getItem('create-studio-project-v1'),'{oops2');
});
test('portable project import never inherits local directory access',()=>{
  const data=newProject('Узел');
  data.folder={key:crypto.randomUUID(),revision:'a'.repeat(64),label:'Папка'};
  assert.equal(readProject(data,defaults).folder.key,data.folder.key);
  assert.equal(readProject(data,defaults,true).folder,undefined);
  assert.equal(readProject({...data,folder:{key:'../../'}},defaults).folder,undefined);
  assert.equal(safeName('CON'),'_CON');assert.equal(safeName('Первая/вторая.'),'Первая_вторая');
  assert.match(materialsCSV([['Медь','example:copper',3]]),/Медь/);
});
test('native directory roundtrip with independent model, sheets, disk revision and exports',async t=>{
  const root=await sandbox(t),registry=path.join(root,'bindings.json'),store=new FolderStore(registry);
  const p=newProject('Ферма железа',{},'demo');
  const first=await store.create(root,p),dir=path.join(root,first.label);
  assert.equal(first.label,p.name);
  const copy=await store.create(root,p);assert.notEqual(copy.label,first.label);
  assert.deepEqual((await fs.readdir(dir)).sort(),['exports','flows','models','project.json']);
  const reopened=await new FolderStore(registry).open(dir);
  assert.equal(reopened.folder.revision,first.revision);assert.equal(reopened.folder.key,first.key);
  assert.deepEqual(json(reopened.project),json(p));
  assert.equal((await readFolder(dir)).project.blocks.length,p.blocks.length);
  const spare=path.join(dir,'flows','notes.txt');await fs.writeFile(spare,'заметки');
  const oldId=p.projectId;p.projectId=crypto.randomUUID();
  p.name='Участок 2';p.blocks[0].rotation=1;p.flows.push(emptyFlow('Второй лист',p.flows));
  const updated=await store.save(first,p);
  await assert.rejects(store.save(first,p),/изменились/);
  const saved=await readFolder(dir);assert.equal(saved.project.projectId,oldId);assert.equal(saved.project.name,p.name);
  assert.equal(saved.project.flows.length,2);assert.equal(saved.project.blocks[0].rotation,1);
  assert.deepEqual(await store.listExports(first.key),[]);
  const file=diagramSVG(p.flows[0]);assert.ok(validDiagram(file));
  assert.equal(await store.export(first.key,'Чертёж','svg',file),'Чертёж.svg');
  assert.equal(await store.export(first.key,'Чертёж','svg',file),'Чертёж (2).svg');
  await fs.writeFile(path.join(dir,'exports','notes.txt'),'notes');
  await fs.mkdir(path.join(dir,'exports','folder.svg'));
  assert.deepEqual((await store.listExports(first.key)).sort(),['Чертёж (2).svg','Чертёж.svg']);
  assert.equal(await store.exportedFile(first.key,'Чертёж.svg'),path.join(dir,'exports','Чертёж.svg'));
  for(const name of ['../project.json','../Чертёж.svg','notes.txt','folder.svg','missing.nbt','a:stream.svg'])
    await assert.rejects(store.exportedFile(first.key,name));
  await assert.rejects(store.export(first.key,'документ','svg','<svg><script/></svg>'));
  await assert.rejects(store.export(first.key,'документ','nbt',new Uint8Array(50)));
  p.flows.shift();const next=await store.save(updated,p);
  assert.equal(await fs.readFile(spare,'utf8'),'заметки');
  assert.deepEqual((await fs.readdir(path.join(dir,'flows'))).sort(),['flow-2.flow.json','notes.txt']);
  const f=path.join(dir,'flows','flow-2.flow.json');await fs.appendFile(f,' ');
  await assert.rejects(store.save(next,p),/изменились/);
  assert.ok((await fs.readFile(f,'utf8')).endsWith(' '));
});
test('folder operations reject redirected paths, collisions and unregistered tokens',async t=>{
  const root=await sandbox(t),store=new FolderStore(),p=newProject('Folder');
  await assert.rejects(store.resolve(crypto.randomUUID()),/не подключена/);
  const binding=await store.create(root,p),dir=path.join(root,binding.label);
  const flow=emptyFlow('Лист');p.flows=[flow];
  const file=path.join(dir,'flows','flow-1.flow.json');await fs.writeFile(file,'чужой файл');
  await assert.rejects(store.save(binding,p),/посторонний/);
  assert.equal(await fs.readFile(file,'utf8'),'чужой файл');
  assert.deepEqual((await readFolder(dir)).project.flows,[]);
  for(const id of ['../test','a/b','C:bad','AUX','NUL','COM1']){
    flow.id=id;await assert.rejects(store.save(binding,p),/имя файла/);
  }
  flow.id='abc';p.flows.push({...flow,id:'Abc'});
  await assert.rejects(store.save(binding,p),/одинаковым/);
  const header=path.join(dir,'project.json');
  const data=JSON.parse(await fs.readFile(header,'utf8'));data.model='../outside.json';
  await fs.writeFile(header,JSON.stringify(data));await assert.rejects(store.open(dir),/папку/);
});
test('diagram names, notes and item names are escaped in vector files',()=>{
  const d=emptyFlow('<script>');newNode(d,'process',0,0,{title:'A&B',notes:'</text><script>'});
  const svg=diagramSVG(d,()=>'<object>');
  assert.doesNotMatch(svg,/<script>|<object>/);assert.match(svg,/A&amp;B/);assert.ok(validDiagram(svg));
});

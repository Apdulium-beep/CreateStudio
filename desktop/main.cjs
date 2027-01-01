const { app,BrowserWindow,Menu,protocol,net,session,ipcMain,dialog,shell }=require('electron');
const {FolderStore,validDiagram}=require('./project-folders.cjs');
const fs=require('node:fs');
const {ResourceService}=require('./resources.cjs');
const path=require('node:path');
const { pathToFileURL }=require('node:url');

protocol.registerSchemesAsPrivileged([{scheme:'studio',privileges:{standard:true,secure:true,supportFetchAPI:true,codeCache:true}}]);
app.setName('Create Studio');
app.setAppUserModelId('dev.createstudio.desktop');
const root=path.resolve(__dirname,'..');
const allowed=new Set([
  'index.html',
  'src/ui/app.js',
  'src/ui/library-ui.js',
  'src/ui/controls-ui.js',
  'src/ui/transport-ui.js',
  'src/ui/processing-ui.js',
  'src/ui/block-ui.js',
  'src/ui/flow-ui.js',
  'src/ui/recipe-ui.js',
  'src/ui/review-ui.js',
  'src/ui/loading.js',
  'renderer.bundle.js',
  'src/styles/style.css',
  'src/styles/steampunk.css',
  'src/styles/workshop.css',
  'src/styles/engineering.css',
  'assets/app-icon.png'
]);
let window,resources;
if(!app.requestSingleInstanceLock()){app.quit();}
else{
  app.on('second-instance',()=>{if(window){if(window.isMinimized())window.restore();window.show();window.focus();}});
  app.whenReady().then(()=>{
    resources=new ResourceService({workerPath:app.isPackaged?path.join(process.resourcesPath,'resources','worker.mjs'):path.join(root,'resources','worker.mjs'),manifestPath:path.join(app.getPath('userData'),'resource-profiles.json'),progress:data=>window?.webContents.send('resources-progress',data)});
    const trusted=event=>{if(event.sender!==window?.webContents||event.senderFrame?.url.split('#')[0]!=='studio://app/index.html')throw Error('Недопустимый источник запроса');};
    const folders=new FolderStore(path.join(app.getPath('userData'),'project-folders.json'));
    ipcMain.handle('project-folder',async(event,request)=>{
      trusted(event);
      const {action,folder,project,name,kind,data}=request;
      if(action==='open'||action==='create'){
        const title=action==='open'?'Открыть папку проекта с project.json':'Где создать новую папку проекта?';
        const selection=await dialog.showOpenDialog(window,{title,properties:['openDirectory','createDirectory']});
        if(selection.canceled||!selection.filePaths[0])return null;
        event.sender.send('selection-confirmed',action);
        return action==='open'?folders.open(selection.filePaths[0]):folders.create(selection.filePaths[0],project);
      }
      if(action==='save')return folders.save(folder,project);
      if(action==='list-exports')return folders.listExports(folder?.key);
      if(action==='reveal-export'){
        shell.showItemInFolder(await folders.exportedFile(folder?.key,name));
        return true;
      }
      if(action==='export')return folders.export(folder?.key,name,kind,data);
      if(action==='reveal'){
        const result=await shell.openPath(await folders.resolve(folder?.key));
        if(result)throw Error('Не удалось показать папку проекта.');
        return true;
      }
      throw Error('Неизвестная операция с папкой.');
    });
    ipcMain.handle('resources-open',async(event,version)=>{trusted(event);return resources.load(version);});
    ipcMain.handle('resources-resolve',async(event,args)=>{trusted(event);return resources.resolve(args.libraryId,args.id,args.properties||{});});
    ipcMain.handle('resources-item',async(event,args)=>{trusted(event);return resources.item(args.libraryId,args.id);});
    ipcMain.handle('document-save',async(event,{name,kind,data})=>{
      trusted(event);
      if(!['materials','project','diagram'].includes(kind)||kind==='diagram'&&!validDiagram(data)||typeof name!=='string'||name.length>150||typeof data!=='string'||Buffer.byteLength(data,'utf8')>32*1024*1024)throw Error('Некорректный файл проекта или списка материалов');
      const csv=kind==='materials',svg=kind==='diagram',ext=svg?'svg':csv?'csv':'json',suffix=svg?'.svg':csv?'.csv':'.createstudio.json';
      const title=svg?'Сохранить блок-схему':csv?'Сохранить список материалов':'Сохранить проект Create Studio';
      const safeName=name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[. ]+$/,'').replace(/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i,'_$1$2')||'Create Studio';
      const selection=await dialog.showSaveDialog(window,{title,defaultPath:path.join(app.getPath('downloads'),safeName+suffix),filters:[{name:svg?'Блок-схема SVG':csv?'Список материалов':'Проект Create Studio',extensions:[ext]}],properties:['showOverwriteConfirmation']});
      if(selection.canceled||!selection.filePath)return false;
      if(path.extname(selection.filePath).toLowerCase()!=='.'+ext)throw Error('Укажи расширение .'+ext);
      await fs.promises.writeFile(selection.filePath,data,'utf8');return true;
    });
    ipcMain.handle('schematic-save',async(event,{name,bytes})=>{trusted(event);if(typeof name!=='string'||name.length>150||!ArrayBuffer.isView(bytes)||bytes.byteLength<20||bytes.byteLength>8*1024*1024)throw Error('Некорректная схематика');const data=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);if(data[0]!==31||data[1]!==139)throw Error('Ожидается сжатый NBT');const safeName=name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/\.nbt$/i,'')+'.nbt',selection=await dialog.showSaveDialog(window,{title:'Сохранить схематику Create',defaultPath:path.join(app.getPath('downloads'),safeName),filters:[{name:'Схематика Create',extensions:['nbt']}],properties:['showOverwriteConfirmation']});if(selection.canceled||!selection.filePath)return false;await fs.promises.writeFile(selection.filePath,data);return true;});
    ipcMain.handle('resources-import',async(event,{version,mode})=>{trusted(event);if(!['1.20.1','1.21.1'].includes(version))throw Error('Выбери версию профиля');
      const selection=await dialog.showOpenDialog(window,mode==='folder'?{title:'Папка сборки или mods',properties:['openDirectory']}:{title:'Добавить JAR модов или клиент Minecraft',filters:[{name:'Minecraft / моды',extensions:['jar']}],properties:['openFile','multiSelections']});
      if(selection.canceled)return null;
      event.sender.send('selection-confirmed','resources');
      let files=selection.filePaths;
      if(mode==='folder'){const folder=files[0],choices=[path.join(folder,'minecraft','mods'),path.join(folder,'.minecraft','mods'),path.join(folder,'mods'),folder],mods=choices.find(dir=>fs.existsSync(dir)&&fs.statSync(dir).isDirectory()&&fs.readdirSync(dir).some(f=>f.toLowerCase().endsWith('.jar')));if(!mods)throw Error('В выбранной папке не найдены JAR');files=fs.readdirSync(mods).filter(f=>f.toLowerCase().endsWith('.jar')).map(f=>path.join(mods,f));}
      if(files.length>1000)throw Error('Слишком много архивов в одном профиле');return resources.load(version,files,mode==='folder');
    });
    protocol.handle('studio',async request=>{
      const url=new URL(request.url);let name;try{name=decodeURIComponent(url.pathname).replace(/^\//,'')||'index.html';}catch{return new Response('Bad path',{status:400});}
      if(url.hostname==='app'&&url.pathname.startsWith('/library-texture/')){try{const pieces=url.pathname.slice('/library-texture/'.length).split('/');if(pieces.length!==2)return new Response('Bad resource',{status:400});const bytes=await resources.texture(decodeURIComponent(pieces[0]),decodeURIComponent(pieces[1]));return bytes?new Response(bytes,{headers:{'Content-Type':'image/png','Cache-Control':'private, max-age=3600'}}):new Response('Texture missing',{status:404});}catch{return new Response('Texture unavailable',{status:404});}}
      if(url.hostname!=='app'||!allowed.has(name))return new Response('Not found',{status:404});
      return net.fetch(pathToFileURL(path.join(root,name)).toString());
    });
    session.defaultSession.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
    session.defaultSession.setPermissionCheckHandler(()=>false);
    Menu.setApplicationMenu(null);
    window=new BrowserWindow({width:1550,height:1000,minWidth:1060,minHeight:720,show:false,backgroundColor:'#252426',title:'Create Studio',icon:path.join(root,'assets/app-icon.png'),titleBarStyle:'hidden',titleBarOverlay:{color:'#252426',symbolColor:'#d8bb91',height:35},webPreferences:{preload:path.join(__dirname,'preload.cjs'),additionalArguments:[`--create-studio-version=${app.getVersion()}`],contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}});
    window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    window.webContents.on('will-navigate',(event,url)=>{if(url.split('#')[0]!=='studio://app/index.html')event.preventDefault();});
    window.once('ready-to-show',()=>window.show());
    window.on('closed',()=>{window=null;});
    window.webContents.on('render-process-gone',(_event,details)=>console.error('Renderer stopped:',details.reason));
    window.loadURL('studio://app/index.html');
  });
  app.on('window-all-closed',()=>{resources?.worker?.terminate();app.quit();});
}

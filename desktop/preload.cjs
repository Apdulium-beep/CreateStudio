const {contextBridge,ipcRenderer}=require('electron');
const subscribe=(channel,callback)=>{
  const listener=(_event,data)=>callback(data);
  ipcRenderer.on(channel,listener);
  return ()=>ipcRenderer.removeListener(channel,listener);
};
contextBridge.exposeInMainWorld('studioDesktop',Object.freeze({platform:process.platform,version:'0.11.0',openResources:version=>ipcRenderer.invoke('resources-open',version),importResources:options=>ipcRenderer.invoke('resources-import',options),resolveBlock:args=>ipcRenderer.invoke('resources-resolve',args),resolveItem:args=>ipcRenderer.invoke('resources-item',args),projectFolder:args=>ipcRenderer.invoke('project-folder',args),saveDocument:args=>ipcRenderer.invoke('document-save',args),saveSchematic:args=>ipcRenderer.invoke('schematic-save',args),
  onResourceProgress:callback=>subscribe('resources-progress',callback),
  onSelectionConfirmed:callback=>subscribe('selection-confirmed',callback)
}));

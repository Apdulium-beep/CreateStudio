import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {packager} from '@electron/packager';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pkg=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8'));
const stage=await fs.mkdtemp(path.join(os.tmpdir(),'create-studio-package-'));
try{
const files=['index.html','app.js','library-ui.js','controls-ui.js','transport-ui.js','processing-ui.js','block-ui.js','flow-ui.js','recipe-ui.js','review-ui.js','loading.js','renderer.bundle.js','style.css','steampunk.css','workshop.css','engineering.css','assets/app-icon.png','assets/app-icon.ico','desktop/main.cjs','desktop/preload.cjs','desktop/resources.cjs','desktop/project-folders.cjs','licenses/three-MIT.txt','THIRD_PARTY_NOTICES.md'];
for(const name of files){const destination=path.join(stage,name);await fs.mkdir(path.dirname(destination),{recursive:true});await fs.copyFile(path.join(root,name),destination);}
await fs.writeFile(path.join(stage,'package.json'),JSON.stringify({name:'create-studio',productName:'Create Studio',version:pkg.version,description:pkg.description,main:'desktop/main.cjs',author:'Create Studio',private:true},null,2));
const output=path.resolve(root,'dist',`v${pkg.version}`);
if(!output.startsWith(root+path.sep))throw Error('Output must remain inside the project');
const expectedApp=path.join(output,'Create Studio-win32-x64');
if(path.relative(path.join(root,'dist'),expectedApp).startsWith('..'))throw Error('Unsafe application output');
const electronVersion=pkg.devDependencies.electron.replace(/^[^\d]*/,'');
const apps=await packager({dir:stage,out:output,name:'Create Studio',platform:'win32',arch:'x64',electronVersion,electronZipDir:process.env.CREATE_STUDIO_ELECTRON_ZIP_DIR||undefined,icon:path.join(root,'assets/app-icon.ico'),extraResource:[path.join(root,'resources')],asar:true,prune:false,overwrite:true,win32metadata:{CompanyName:'Create Studio',FileDescription:'Create Studio — инженерная мастерская',ProductName:'Create Studio',InternalName:'CreateStudio'},appVersion:pkg.version,buildVersion:pkg.version});
for(const directory of apps)console.log(path.join(directory,'Create Studio.exe'));
}finally{await fs.rm(stage,{recursive:true,force:true});}

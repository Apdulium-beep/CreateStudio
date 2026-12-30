import {parentPort} from 'node:worker_threads';
import {BlockLibrary} from './library.mjs';
let libraries=new Map(),sequence=0;
parentPort.on('message',message=>{
  try{
    let result;
    if(message.method==='open'){
      const id=`library-${Date.now()}-${++sequence}`;const library=new BlockLibrary({id,version:message.args.version,files:message.args.files,progress:progress=>parentPort.postMessage({progress})});
      for(const [key,value]of libraries)if(value.version===library.version)libraries.delete(key);libraries.set(id,library);result=library.summary();
    }else{
      const library=libraries.get(message.args.libraryId);if(!library)throw Error('Библиотека устарела, выбери профиль заново');
      if(message.method==='resolve')result=library.resolveBlock(message.args.id,message.args.properties||{});
      else if(message.method==='item')result=library.resolveItem(message.args.id);
      else if(message.method==='texture')result=library.texture(message.args.id);
      else throw Error('Unknown resource operation');
    }
    parentPort.postMessage({requestId:message.requestId,result});
  }catch(error){parentPort.postMessage({requestId:message.requestId,error:error.message});}
});

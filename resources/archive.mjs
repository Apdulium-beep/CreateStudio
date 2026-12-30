import fs from 'node:fs';
import {inflateRawSync} from 'node:zlib';

// Random access: keep only the directory in memory, never execute JAR contents.
export class ResourceArchive {
  constructor(file){
    this.file=file;this.entries=new Map();const fd=fs.openSync(file,'r');
    try{
      this.size=fs.fstatSync(fd).size;if(this.size<22)throw Error('Не является ZIP/JAR');
      const length=Math.min(this.size,65557),tail=Buffer.alloc(length);fs.readSync(fd,tail,0,length,this.size-length);
      let end=length-22;while(end>=0&&(tail.readUInt32LE(end)!==0x06054b50||end+22+tail.readUInt16LE(end+20)!==length))end--;
      if(end<0)throw Error('Не найдена директория JAR');
      const count=tail.readUInt16LE(end+10),directorySize=tail.readUInt32LE(end+12),directoryOffset=tail.readUInt32LE(end+16);
      if(count===65535||directoryOffset===0xffffffff)throw Error('Архив ZIP64 пока не поддерживается');
      if(directorySize>64*1024*1024||directoryOffset+directorySize>this.size)throw Error('Повреждена директория JAR');
      const directory=Buffer.alloc(directorySize);fs.readSync(fd,directory,0,directorySize,directoryOffset);let at=0;
      for(let i=0;i<count;i++){
        if(at+46>directory.length||directory.readUInt32LE(at)!==0x02014b50)throw Error('Повреждена запись JAR');
        const n=directory.readUInt16LE(at+28),extra=directory.readUInt16LE(at+30),comment=directory.readUInt16LE(at+32);if(at+46+n+extra+comment>directory.length)throw Error('Повреждён путь JAR');
        const name=directory.toString('utf8',at+46,at+46+n);
        if(!name.includes('..')&&!name.startsWith('/')&&!name.includes('\\'))this.entries.set(name,{method:directory.readUInt16LE(at+10),flags:directory.readUInt16LE(at+8),compressed:directory.readUInt32LE(at+20),size:directory.readUInt32LE(at+24),offset:directory.readUInt32LE(at+42)});
        at+=46+n+extra+comment;
      }
    }finally{fs.closeSync(fd);}
  }
  read(name,maxSize=32*1024*1024){
    const e=this.entries.get(name);if(!e)return null;if(e.flags&1)throw Error('Зашифрованные записи не читаются');
    if(e.size>maxSize||e.compressed>maxSize||e.offset+30>this.size)throw Error('Превышен размер ресурса');
    const fd=fs.openSync(this.file,'r');try{const header=Buffer.alloc(30);fs.readSync(fd,header,0,30,e.offset);if(header.readUInt32LE(0)!==0x04034b50)throw Error('Повреждён заголовок ресурса');const offset=e.offset+30+header.readUInt16LE(26)+header.readUInt16LE(28);if(offset+e.compressed>this.size)throw Error('Ресурс за пределами JAR');const data=Buffer.alloc(e.compressed);fs.readSync(fd,data,0,data.length,offset);const output=e.method===0?data:e.method===8?inflateRawSync(data,{maxOutputLength:maxSize}):null;if(!output||output.length!==e.size)throw Error('Некорректный ресурс JAR');return output;}finally{fs.closeSync(fd);}
  }
  json(name){const raw=this.read(name,8*1024*1024);if(!raw)return null;return JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,''));}
}

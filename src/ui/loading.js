// The last cube is reserved for the completion signal of the actual job.
(()=>{
  const overlay=document.createElement('dialog');
  overlay.id='construction';
  overlay.innerHTML='<div class="build-caption"><span>CREATE STUDIO</span> <b>СХЕМАТИЧЕСКАЯ ПУШКА</b></div><canvas width="1080" height="440" aria-hidden="true"></canvas><div class="build-count"><strong></strong><span></span></div><div class="build-meter"><i></i></div><p role="status" aria-live="polite"></p><button hidden>Свернуть</button>';
  document.body.append(overlay);
  const el=sel=>overlay.querySelector(sel),ctx=el('canvas').getContext('2d'),jobs=new Set();
  ctx?.scale(2,2);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const palette=[
    ['#908b7b','#625e56','#474340'],['#dcaf72','#ac7243','#775235'],['#b0c1bf','#7a949b','#4f676e'],
    ['#ecad76','#ae603c','#844030'],['#d3c4a4','#958369','#6d5f4b'],['#ab979d','#816668','#584249']
  ];
  let timer=0,frame=0,beginAt=0,finishAt=0,hidden=false,progress=0,blueprint=[],placed=0;
  function color(key){
    return /chest|funnel|casing|wood|log|plank/.test(key)?1:/glass|shaft|depot|iron/.test(key)?2:/gear|brass|copper|press|saw/.test(key)?3:/motor|creative/.test(key)?5:/stone|belt/.test(key)?0:4;
  }
  function miniature(blocks){
    let shape=[];
    if(blocks?.length>=6){
      const step=Math.ceil(blocks.length/220);
      for(let i=0;i<blocks.length;i+=step){const {x,y,z,key}=blocks[i];shape.push({x,y,z,c:color(key)});}
    }else{
      const add=(x,y,z,c)=>shape.push({x,y,z,c});
      for(let x=0;x<6;x++)for(let z=0;z<4;z++)add(x,0,z,0);
      for(let x=0;x<6;x++)for(let y=1;y<=2;y++){
        add(x,y,0,x===0||x===5?1:2);
        if(x!==2&&x!==3)add(x,y,3,x===1||x===4?2:1);
      }
      for(let z=1;z<=2;z++)for(const x of [0,5])for(let y=1;y<=2;y++)add(x,y,z,1);
      for(let x=0;x<=5;x++)for(let z=0;z<=3;z++)add(x,z===0||z===3?3:4,z,3);
      for(let i=4;i<=6;i++)add(4,i,0,i===5?3:0);
    }
    shape.sort((a,b)=>a.y-b.y||a.x+a.z-b.x-b.z||a.x-b.x);
    const u=b=>b.x-b.z,v=b=>(b.x+b.z)*.46-b.y*1.08;
    const minX=Math.min(...shape.map(u)),maxX=Math.max(...shape.map(u)),minY=Math.min(...shape.map(v)),maxY=Math.max(...shape.map(v));
    const scale=Math.min(23,268/(maxX-minX+2),169/(maxY-minY+2.2));
    return shape.map(b=>({x:362+(u(b)-(minX+maxX)/2)*scale,y:188+(v(b)-maxY-1)*scale,s:scale,c:b.c}));
  }
  function poly(points,fill,stroke='#352b23'){
    ctx.beginPath();for(const [x,y]of points)ctx.lineTo(x,y);
    ctx.closePath();ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=stroke;ctx.lineWidth=.85;ctx.stroke();
  }
  function cube({x,y,s,c},ghost=false){
    const h=s*.46,b=s*1.08,p=palette[c],line=ghost?'#92805c':'#3e3027';
    const side=(points,i)=>poly(points,ghost?'#3b3730':p[i],line);
    side([[x-s,y],[x,y+h],[x,y+h+b],[x-s,y+b]],1);
    side([[x+s,y],[x,y+h],[x,y+h+b],[x+s,y+b]],2);
    side([[x,y-h],[x+s,y],[x,y+h],[x-s,y]],0);
    if(!ghost&&s>7){ctx.strokeStyle='#ffedbd66';ctx.beginPath();ctx.moveTo(x-s+2,y);ctx.lineTo(x,y+h-1);ctx.lineTo(x+s-2,y);ctx.stroke();}
  }
  function gear(x,y,r,turn){
    ctx.save();ctx.translate(x,y);ctx.rotate(turn);
    for(let i=0;i<10;i++){ctx.rotate(Math.PI/5);ctx.fillStyle='#be8749';ctx.fillRect(-3,-r-3,6,9);}
    for(const [k,col]of [[1,'#755134'],[.82,'#d7a162'],[.62,'#443933'],[.26,'#d7b477']]){
      ctx.beginPath();ctx.arc(0,0,r*k,0,Math.PI*2);ctx.fillStyle=col;ctx.fill();ctx.strokeStyle='#30271f';ctx.stroke();
    }
    for(let i=0;i<4;i++){ctx.rotate(Math.PI/2);ctx.fillStyle='#d2a062';ctx.fillRect(-1.6,-r*.73,3.2,r*.53);}
    ctx.restore();
  }
  function launcher(turn,angle,recoil){
    ctx.fillStyle='#19171599';ctx.beginPath();ctx.ellipse(87,188,77,12,0,0,Math.PI*2);ctx.fill();
    cube({x:77,y:145,s:36,c:1});
    for(let i=0;i<3;i++)cube({x:71,y:146-i*10,s:19,c:i===1?3:0});
    ctx.save();ctx.translate(71,133);ctx.rotate(angle);ctx.translate(-recoil,0);
    poly([[-17,-16],[26,-16],[69,-11],[69,11],[26,16],[-17,16]],'#5b5652');
    ctx.fillStyle='#948b77';ctx.fillRect(-14,-10,83,6);
    for(const [x,h,w]of [[-14,18,8],[16,18,12],[53,15,7],[66,16,10]]){
      ctx.fillStyle='#935f33';ctx.fillRect(x,-h,w,h*2);
      ctx.fillStyle='#e3b46e';ctx.fillRect(x,-h+1,w,9);
      ctx.fillStyle='#b68752';ctx.fillRect(x,1,w,h-4);
    }
    ctx.restore();gear(57,157,17,turn);gear(89,166,11,-turn*1.5);
  }
  function draw(now,ratio){
    if(!ctx||!blueprint.length)return;
    const length=blueprint.length;
    const speed=reduced.matches?1:finishAt?Math.min(1,(now-finishAt)/240):0;
    const next=finishAt?Math.max(placed,ratio+(1-ratio)*speed):Math.min((length-1)/length,ratio);
    placed=reduced.matches?next:finishAt?next:Math.min(next,placed+.015);
    const n=Math.min(length,Math.floor(placed*length)),target=blueprint[Math.min(length-1,n)];
    ctx.clearRect(0,0,540,220);ctx.lineJoin='round';
    const turn=reduced.matches?0:(now-beginAt)/890,flight=reduced.matches?0:(now-beginAt)%310/310;
    const sorted=blueprint.map((b,i)=>({b,i})).sort((a,b)=>a.b.y-b.b.y);
    ctx.globalAlpha=.35;
    for(const {b,i}of sorted)if(i>=n)cube(b,true);
    ctx.globalAlpha=1;
    // Render completed blocks back-to-front in isometric grid order.
    for(let i=0;i<n;i++)cube(blueprint[i]);
    const angle=Math.atan2(target.y-133-170,target.x-71);
    launcher(turn,angle,n<length?(1-flight)**4*7:0);
    if(n<length&&!reduced.matches){
      const x=71+Math.cos(angle)*78,y=133+Math.sin(angle)*78;
      for(let i=0;i<7;i++){
        const f=flight-i*.034;if(f<0)break;
        const px=x+(target.x-x)*f,py=y+(target.y-y)*f-215*f*(1-f);
        if(!i)cube({x:px,y:py,s:Math.min(target.s,9),c:target.c});
        else{ctx.fillStyle='rgba(231,180,102,'+(.78-i*.095)+')';ctx.fillRect(px,py,4-i*.4,4-i*.4);}
      }
    }
    el('.build-count span').textContent=n+' / '+length;
    el('.build-meter i').style.width=100*placed+'%';
  }
  function tick(now){
    if(!overlay.open)return;
    const job=[...jobs].at(-1);
    if(job){
      el('strong').textContent=job.title;
      el('p').textContent=job.label||'Подготовка чертежа…';
      // Easing is purely illustrative. Real phases set a lower bound and
      // the timer alone can never put the final block in place.
      progress=Math.max(progress,job.progress,.86*(1-Math.exp(-(now-beginAt)/4150)));
    }else if(!finishAt){finishAt=now;el('p').textContent='Готово';}
    draw(now,progress);
    if(!reduced.matches&&now-beginAt>4500)el('button').hidden=false;
    if(finishAt&&now-finishAt>(reduced.matches?50:410)){hide();return;}
    frame=requestAnimationFrame(tick);
  }
  function hide(){
    cancelAnimationFrame(frame);clearTimeout(timer);timer=0;
    hidden=jobs.size>0;if(overlay.open)overlay.close();
  }
  el('button').onclick=hide;
  overlay.addEventListener('cancel',e=>{e.preventDefault();hide();});
  function begin(title,{delay=170,blocks:input=[]}={}){
    const job={title,progress:.035,label:'',input};
    const idle=!jobs.size;jobs.add(job);
    if(idle){hidden=false;progress=0;finishAt=0;}
    if(!overlay.open&&!timer&&!hidden){
      timer=setTimeout(()=>{
        timer=0;if(!jobs.size||hidden)return;
        beginAt=performance.now();placed=0;blueprint=miniature([...jobs].at(-1).input);
        el('button').hidden=true;overlay.showModal();tick(beginAt);
      },delay);
    }
    function done(failed){
      if(!jobs.delete(job)||jobs.size)return;
      clearTimeout(timer);timer=0;
      if(failed)hide();
    }
    return {
      step(p,label){if(!jobs.has(job))return;job.progress=Math.max(job.progress,Math.min(.97,p));if(label)job.label=label;},
      finish:()=>done(false),cancel:()=>done(true)
    };
  }
  const paint=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  async function ready(job,model){
    job.step(.83,'Собираем 3D-модели…');
    if(typeof renderer3d!=='undefined'&&renderer3d?.prepareScene)
      await renderer3d.prepareScene(model,(n,total)=>job.step(.83+.14*n/total,'Модели конструкции · '+n+' из '+total));
    await paint();await paint();
  }
  function scene(title,model){
    const job=begin(title,{delay:130,blocks:model});
    Promise.resolve().then(()=>ready(job,model)).then(job.finish,job.cancel);
  }
  window.StudioLoading={begin,ready,scene,busy:()=>overlay.open};
})();

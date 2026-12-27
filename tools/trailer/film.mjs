/* global Buffer, WebSocket, console, fetch, process, setTimeout */
/**
 * Films the shots of the trailer from the game itself, driven by a script.
 *
 *   npm run dev
 *   node tools/trailer/film.mjs <working folder> [shot names...]
 *
 * Needs Chrome or Edge. For each shot, writes 60 pictures a second in <folder>/<shot>/, the sound in <shot>.wav, and pictures of the menus.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const [dir, ...only] = process.argv.slice(2);
const SITE = 'http://trailer.localhost:5174/';
const PORT = Number(process.env.PORT ?? 9335);
// Where: metres after the start, or a kind of place to look for after them. Speed in m/s.
const SHOTS = [
  { name: 'start', stage: 'mulini', weather: 'sun', car: 'yfour', camera: 'grid', seconds: 7.5 },
  { name: 'forest', stage: 'mulini', weather: 'sun', car: 'yfour', camera: 'chase', from: 500, find: 'bend', speed: 25, seconds: 6 },
  { name: 'jump', stage: 'foresta', weather: 'sun', car: 'rx20', camera: 'low', from: 300, find: 'crest', speed: 33, seconds: 5 },
  { name: 'dunes', stage: 'dune', weather: 'sunset', car: 'rx20', camera: 'drone', from: 700, find: 'bend', speed: 27, seconds: 6 },
  { name: 'heli', stage: 'dune', weather: 'sunset', car: 'rx20', camera: 'helicopter', from: 1400, find: 'bend', speed: 27, seconds: 5 },
  { name: 'rain', stage: 'nero', weather: 'rain', car: 'tr3', camera: 'cockpit', from: 400, find: 'bend', speed: 23, seconds: 6 },
  { name: 'snow', stage: 'bianco', weather: 'snow', car: 'hfour', camera: 'side', from: 600, find: 'bend', speed: 22, seconds: 6 },
  { name: 'storm', stage: 'nero', weather: 'rain', car: 'yfour', camera: 'side', from: 1500, find: 'bend', speed: 24, seconds: 5 },
  { name: 'night', stage: 'lanterne', weather: 'night', car: 'yfour', camera: 'front', from: 500, find: 'bend', speed: 24, seconds: 6 },
  { name: 'duel', arena: 90, car: 'yfour', camera: 'front', from: 40, speed: 24, seconds: 7 },
  { name: 'crash', stage: 'mulini', weather: 'sun', car: 'tr3', camera: 'side', from: 900, find: 'bend', speed: 34, seconds: 5, crash: 150 },
];
const MENUS = ['title', 'cars', 'stages', 'career'];
const wanted = (name) => !only.length || only.includes(name);
mkdirSync(dir, { recursive: true });
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser = spawn(exe, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${dir}/profile-${PORT}`, '--no-first-run', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--window-size=1920,1200', '--enable-unsafe-webgpu', 'about:blank'], { stdio: 'ignore' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Runs in the page before the game: a copy of everything that is heard. */
const LISTEN = `const connect=AudioNode.prototype.connect;AudioNode.prototype.connect=function(to,...rest){
  if(to instanceof AudioDestinationNode){window.heard??=this.context.createMediaStreamDestination();connect.call(this,window.heard)}
  return connect.call(this,to,...rest)};`;

/** Runs in the page: how a shot is driven and filmed. */
const CREW = `
  window.W=ms=>new Promise(r=>setTimeout(r,ms));
  const {game,store}=retry;
  const {Director}=await import('/src/game/director.ts');
  // Faster than the driver of the tests, and it uses the whole width of a bend.
  window.pilot=(s,gas=1)=>{const {route}=s.stage,b=s.vehicle.body,p=b.translation(),r=b.rotation(),n=route.nearest(p.x,p.z),v=Math.max(s.vehicle.speed,1);
    const ahead=Math.min(route.count-1,Math.round(n.index+5+v*0.42)),fx=2*(r.x*r.z+r.w*r.y),fz=1-2*(r.x*r.x+r.y*r.y),dx=route.x(ahead)-p.x,dz=route.z(ahead)-p.z;
    let want=44;for(let i=n.index;i<Math.min(n.index+60,route.count);i+=4)want=Math.min(want,Math.sqrt(5.5/Math.max(Math.abs(route.curvature(i)),1e-4)+0.7*Math.max(0,i-n.index-8)*8)+1);
    const e=Math.atan2(fz*dx-fx*dz,fx*dx+fz*dz);return{steer:Math.max(-1,Math.min(1,-e*2.6)),throttle:v<want?gas:0,brake:v>want+3?0.6:0,handbrake:0}};
  window.place=(s,shot)=>{const r=s.stage.route,a=s.stage.start+shot.from,end=Math.min(s.stage.finish-260,a+1500);let best=a,score=-1;
    for(let i=a;i<end&&shot.find;i+=4){if(r.deck(i)||s.stage.tunnelNear(i,120))continue;
      const c=shot.find==='crest'?r.y(i)*2-r.y(i-14)-r.y(i+14):Math.min(Math.abs(r.curvature(i)),0.035);
      if(c>score*(shot.find==='crest'?1:1.25)){score=c;best=i}}
    return best-Math.round(shot.speed*(shot.lead??2.2))};
  window.film=(shot,s)=>{const stage=s.stage,r=stage.route,d=new Director(stage),V=s.velocity.constructor,eye=new V(),look=new V();let clock=0;const own=game.rig.update.bind(game.rig);
    const mark=shot.mark;
    const post=(i,out,up)=>{const h=r.headingAt(i),k=r.curvature(i),side=(shot.side??(k>0?-1:1)),x=r.x(i)+Math.cos(h)*(r.half(i)+out)*side,z=r.z(i)-Math.sin(h)*(r.half(i)+out)*side;eye.set(x,Math.max(stage.heightAt(x,z),r.y(i)-1)+up,z)};
    if(shot.camera==='low')post(mark+16,1.5,0.7);
    if(shot.camera==='side')post(mark+6,3,1.5);
    game.rig.update=(dt,t)=>{clock+=dt;const at=t.position;
      if(shot.camera==='chase'||shot.camera==='cockpit'){game.rig.view=shot.camera;return own(dt,t)}
      game.rig.view='chase';
      if(shot.camera==='drone'||shot.camera==='helicopter'){const p=d.view(shot.camera,s.index,t,clock);return game.rig.frame(p.position,p.at,p.fov)}
      look.copy(at).setY(at.y+0.3);
      if(shot.camera==='low'||shot.camera==='side'){const far=eye.distanceTo(at);return game.rig.frame(eye,look,Math.min(62,Math.max(14,2*Math.atan(3.4/far)*57.3)))}
      const h=r.headingAt(Math.min(s.index,r.count-1)),f=[Math.sin(h),Math.cos(h)],l=[Math.cos(h),-Math.sin(h)];
      if(shot.camera==='grid'){const h0=r.headingAt(stage.start);eye.set(r.x(stage.start)+Math.sin(h0)*9+Math.cos(h0)*3.2,0,r.z(stage.start)+Math.cos(h0)*9-Math.sin(h0)*3.2);eye.y=stage.heightAt(eye.x,eye.z)+0.75;return game.rig.frame(eye,look,46)}
      if(shot.camera==='front'){const a=clock*0.22;eye.set(at.x+f[0]*(8.5-a)+l[0]*(2.6+a),0,at.z+f[1]*(8.5-a)+l[1]*(2.6+a));eye.y=Math.max(at.y+1.2,stage.heightAt(eye.x,eye.z)+0.8);return game.rig.frame(eye,look,52)}
    };return()=>{delete game.rig.update}};
  const {renderer}=game.view,nodes=renderer._nodes.nodeFrame,paced=nodes.update.bind(nodes);
  // The sound comes from a pass in real time.
  window.listen=async(seconds)=>{const rec=new MediaRecorder(window.heard.stream,{mimeType:'audio/webm;codecs=opus',audioBitsPerSecond:256e3}),parts=[];rec.ondataavailable=e=>parts.push(e.data);
    const done=new Promise(r=>rec.onstop=r);rec.start();await W(seconds*1000);rec.stop();await done;
    const b=await new OfflineAudioContext(2,48,48000).decodeAudioData(await new Blob(parts).arrayBuffer()),n=b.length,out=new DataView(new ArrayBuffer(44+n*4));
    [0x52494646,36+n*4,0x57415645,0x666d7420,16,0x20001,48000,192000,0x100004,0x64617461,n*4].forEach((v,k)=>out.setUint32(k*4,v,![0,2,3,9].includes(k)));
    for(let c=0;c<2;c++){const d=b.getChannelData(Math.min(c,b.numberOfChannels-1));for(let k=0;k<n;k++)out.setInt16(44+k*4+c*2,Math.max(-1,Math.min(1,d[k]))*32767,true)}
    return window.text(new Uint8Array(out.buffer))};
  window.text=(bytes)=>{let t='';for(let k=0;k<bytes.length;k+=32768)t+=String.fromCharCode(...bytes.subarray(k,k+32768));return btoa(t)};
  // The pictures come from a second pass, one by one, however long each takes.
  const small=new OffscreenCanvas(1280,720),pen=small.getContext('2d');pen.imageSmoothingQuality='high';
  window.hold=(on)=>{if(on){game.view.renderer.setAnimationLoop(null);nodes.update=()=>{}}else{nodes.update=paced;game.view.loop(t=>game.frame(t/1000))}};
  window.pictures=async(count)=>{const list=[];for(let k=0;k<count;k++){nodes.deltaTime=1/60;nodes.time+=1/60;nodes.frameId++;game.frame(game.lastTime+1/60);
      pen.drawImage(renderer.domElement,0,0,1280,720);const blob=await small.convertToBlob({type:'image/jpeg',quality:0.93});list.push(window.text(new Uint8Array(await blob.arrayBuffer())))}return list};
`;

try {
  let pages;
  for (let i = 0; i < 40 && !pages; i++) {
    await wait(300);
    pages = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).catch(() => null);
  }
  const ws = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const open = new Map();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    open.get(m.id)?.(m);
    open.delete(m.id);
  };
  const send = (method, params = {}) => new Promise((r) => {
    open.set(++id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const run = async (code) => {
    const { result } = await send('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails).slice(0, 700));
    return result.result.value;
  };
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: LISTEN });
  await send('Page.navigate', { url: SITE });
  await wait(4000);
  await run(`for(let i=0;i<240&&!(window.retry&&retry.store.getState().phase==='menu');i++)await new Promise(r=>setTimeout(r,250));${CREW}
    store.setState({gate:false,player:{id:'trailer',name:'Alessandro'},profile:{...store.getState().profile,quality:'high',volume:0.8,credits:12400}});await W(1500)`);
  for (const menu of MENUS) {
    if (!wanted(menu)) continue;
    await run(`document.getElementById('root').style.display='';if('${menu}'!=='title')retry.game.openGarage('${menu}');await W(3500)`);
    const { result } = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(`${dir}/${menu}.png`, Buffer.from(result.data, 'base64'));
    console.log(menu);
  }
  await run(`document.getElementById('root').style.display='none'`);
  for (const shot of SHOTS) {
    if (!wanted(shot.name)) continue;
    // Both passes start the same way and take the same line.
    const set = `
      const {game,store}=retry,shot=${JSON.stringify(shot)},K=await import('/src/game/knockout.ts');
      const p={...store.getState().profile,car:shot.car,changing:false,codriver:false,ghost:'off'};let event={kind:'free'};
      if(shot.arena){const want=K.ARENAS.find(a=>a.seed===shot.arena);let k,s=1;do{k=K.newKnockout(shot.car,s++,'pro')}while(K.heatAt(k,0).spec!==want);p.knockout=k;event={kind:'knockout'}}
      else{p.stage=shot.stage;p.weather=shot.weather}
      window.stop?.();window.hold(false);game.rig.view='chase';store.setState({profile:p});game.stale=true;await game.play(event);
      const s=game.session;game.input.step=()=>({steer:0,throttle:0,brake:0,handbrake:0});
      if(shot.camera==='grid')game.input.step=()=>store.getState().phase==='running'?window.pilot(s):{steer:0,throttle:0.55,brake:1,handbrake:1};
      else{for(let i=0;i<400&&store.getState().phase!=='running';i++)await W(30);
        if(shot.arena)game.input.step=()=>window.pilot(s,0.96);
        else{const at=window.place(s,shot);shot.mark=at+Math.round(shot.speed*(shot.lead??2.2));s.recover(at);const h=s.stage.route.headingAt(at);
          s.vehicle.body.setLinvel({x:Math.sin(h)*shot.speed,y:0,z:Math.cos(h)*shot.speed},true);
          let ticks=0;game.input.step=()=>shot.crash&&ticks++>shot.crash?{steer:0,throttle:1,brake:0,handbrake:0}:window.pilot(s)}}
      window.stop=window.film(shot,s);game.rig.snap(s.target);`;
    const sound = await run(`${set}return await window.listen(shot.seconds)`);
    writeFileSync(`${dir}/${shot.name}.wav`, Buffer.from(sound, 'base64'));
    const info = await run(`${set}window.hold(true);return[s.stage.spec.name,s.weather.id,'at '+(shot.mark??0)]`);
    mkdirSync(`${dir}/${shot.name}`, { recursive: true });
    const from = Date.now();
    for (let n = 0; n < shot.seconds * 60; n += 30) {
      const list = await run(`return await window.pictures(30)`);
      for (const [k, picture] of list.entries()) writeFileSync(`${dir}/${shot.name}/${String(n + k).padStart(4, '0')}.jpg`, Buffer.from(picture, 'base64'));
    }
    const end = await run(`const v=retry.game.session.vehicle;return[retry.store.getState().phase,Math.round(v.speed*3.6)+' km/h']`);
    console.log(shot.name, [...info, ...end].join(', '), `${Math.round((Date.now() - from) / 1000)} s`);
  }
} catch (error) {
  console.log('FAILED', String(error));
  process.exitCode = 1;
} finally {
  browser.kill();
}
process.exit();

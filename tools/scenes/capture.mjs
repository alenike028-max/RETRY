/* global Buffer, WebSocket, console, fetch, process, setTimeout */
/**
 * Takes the pictures of the career page from the game itself.
 *
 *   npm run dev
 *   node tools/scenes/capture.mjs <empty working folder> [names...]
 *
 * Needs Chrome or Edge. Writes public/scenes/<name>.webp. The names `cars` and `car-<id>` take portraits in the garage.
 */
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';

const [dir, ...only] = process.argv.slice(2);
const SITE = process.env.SITE ?? 'http://foto.localhost:5174/';
const CARS = ['yfour', 'rx20', 'tr3', 'hfour'];
// Name, stage or arena, weather. Roads of the builder stand for the landscapes of new roads.
const SHOTS = [
  ['mulini', 'mulini', 'sun'], ['lupo', 'lupo', 'sun'], ['bianco', 'bianco', 'snow'], ['dune', 'dune', 'wind'], ['nero', 'nero', 'rain'], ['foresta', 'foresta', 'sun'], ['lanterne', 'lanterne', 'sunset'], ['borgo', 'borgo', 'sunset'],
  ['land-forest', { land: 0, road: 0 }, 'sunset'], ['land-alpine', { land: 1, road: 0 }, 'sun'], ['land-nordic', { land: 2, road: 0 }, 'fog'], ['land-snow', { land: 2, road: 5 }, 'sun'], ['land-desert', { land: 3, road: 0 }, 'sunset'], ['land-moor', { land: 4, road: 0 }, 'fog'],
  ...[18, 3, 7, 29, 41, 64, 77, 90].map((seed) => [`arena-${seed}`, seed, null]),
];
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser = spawn(exe, ['--headless=new', '--remote-debugging-port=9334', `--user-data-dir=${dir}/profile`, '--no-first-run', '--mute-audio', '--window-size=960,640', '--enable-unsafe-webgpu', 'about:blank'], { stdio: 'ignore' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  let pages;
  for (let i = 0; i < 40 && !pages; i++) {
    await wait(300);
    pages = await fetch('http://127.0.0.1:9334/json').then((r) => r.json()).catch(() => null);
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
    const { result } = await send('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails).slice(0, 500));
    return result.result.value;
  };
  await send('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: SITE });
  await wait(5000);
  await run(`window.W=ms=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<200&&!(window.retry&&retry.store.getState().phase==='menu');i++)await W(250);
    retry.store.setState({gate:false});document.getElementById('root').style.display='none';`);
  for (const id of [...CARS, 'retry4']) {
    if (only.length && !only.includes('cars') && !only.includes(`car-${id}`)) continue;
    await run(`const {game,store}=retry;store.setState({profile:{...store.getState().profile,car:'${id}'}});game.openGarage('cars');await W(3500);
      const {studio}=game.view,{camera}=studio;studio.update=dt=>{studio.car?.stand(dt,true);studio.table.rotation.y=0.75;studio.table.position.x=0;
        camera.position.set(0,1.5,7.6);camera.lookAt(0,0.55,0);camera.clearViewOffset()};await W(600)`);
    const { result } = await send('Page.captureScreenshot', { format: 'webp', quality: 80, clip: { x: 160, y: 80, width: 640, height: 360, scale: 0.7 } });
    writeFileSync(`public/scenes/car-${id}.webp`, Buffer.from(result.data, 'base64'));
    console.log(id, `${Math.round(result.data.length * 0.75 / 1024)} KB`);
  }
  for (const [n, [name, place, weather]] of SHOTS.entries()) {
    if (only.length && !only.includes(name)) continue;
    const info = await run(`
      const {game,store}=retry,K=await import('/src/game/knockout.ts'),C=await import('/server/stageCode.ts');
      const place=${JSON.stringify(place)},car='${CARS[n % CARS.length]}';let event={kind:'free'};const p={...store.getState().profile,car,changing:false,quality:'high'};
      if(typeof place==='number'){const want=K.ARENAS.find(a=>a.seed===place);let k,s=1;do{k=K.newKnockout(car,s++,'pro')}while(!(K.heatAt(k,0).spec===want&&K.heatAt(k,0).weather===want.weather));p.knockout=k;event={kind:'knockout'}}
      else{p.stage=typeof place==='string'?place:C.CUSTOM+C.codeOf({seed:4711,km:4,twist:2,hills:3,...place});p.weather='${weather}'}
      store.setState({profile:p});game.stale=true;await game.play(event);
      for(let i=0;i<300&&store.getState().phase!=='running';i++)await W(100);
      const s=game.session,r=s.stage.route,from=s.stage.start+${typeof place === 'number' ? 330 : 420};
      // A gentle bend shows more of the land than a straight.
      let at=from;for(let i=from;i<from+${typeof place === 'number' ? 200 : 700};i+=5){const k=Math.abs(r.curvature(i-14));if(k>0.008&&k<0.03&&!r.deck(i)&&r.half(i)>3.4){at=i;break}}
      s.recover(at);game.input.step=()=>({steer:0,throttle:0,brake:1,handbrake:1});
      const b=s.vehicle.body.translation(),h=r.headingAt(s.index),f=[Math.sin(h),Math.cos(h)],l=[Math.cos(h),-Math.sin(h)],side=${n % 2 ? 1 : -1};
      const V=s.velocity.constructor,eye=new V(b.x+f[0]*6.6+l[0]*3.1*side,0,b.z+f[1]*6.6+l[1]*3.1*side),look=new V(b.x-f[0]*3-l[0]*1.2*side,b.y+1.15,b.z-f[1]*3-l[1]*1.2*side);
      eye.y=Math.max(b.y+1.05,s.stage.heightAt(eye.x,eye.z)+0.9);
      game.rig.update=()=>game.rig.frame(eye,look,48);await W(2500);
      return [s.stage.spec.name,s.weather.id,store.getState().phase,at]`);
    const { result } = await send('Page.captureScreenshot', { format: 'webp', quality: 76, clip: { x: 0, y: 0, width: 960, height: 540, scale: 0.667 } });
    writeFileSync(`public/scenes/${name}.webp`, Buffer.from(result.data, 'base64'));
    console.log(name, info.join(', '), `${Math.round(result.data.length * 0.75 / 1024)} KB`);
  }
} catch (error) {
  console.log('FAILED', String(error));
  process.exitCode = 1;
} finally {
  browser.kill();
}
process.exit();

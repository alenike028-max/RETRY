/* global Buffer, WebSocket, console, fetch, process, setTimeout */
/** Writes the words of the trailer as transparent pictures: node tools/trailer/titles.mjs <working folder> */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const dir = process.argv[2];
const LINES = {
  stages: ['Otto prove', 'dagli Appennini al Marocco'],
  weather: ['Pioggia, neve, notte', 'e l’aderenza cambia'],
  rivals: ['Rivali in pista', 'nello stesso momento'],
  damage: ['Danni veri', 'i pezzi si staccano'],
  menus: ['Carriera, garage, amici', 'gare online fino a sei'],
};
const CSS = `*{margin:0;box-sizing:border-box}body{width:1280px;height:720px;font-family:Bahnschrift,sans-serif;color:#e4e2dc;overflow:hidden}
.line{position:absolute;left:64px;bottom:58px;padding-left:22px}.line::before{content:'';position:absolute;left:0;top:8px;bottom:6px;width:7px;background:#d2643c;transform:skewX(-12deg)}
.line b{display:block;font-size:62px;font-stretch:78%;font-weight:700;line-height:1;letter-spacing:-.5px;text-shadow:0 2px 22px rgb(0 0 0/.75),0 1px 3px rgb(0 0 0/.6)}
.line span{display:block;margin-top:8px;font-size:29px;font-stretch:88%;text-shadow:0 1px 12px rgb(0 0 0/.9),0 1px 2px rgb(0 0 0/.7)}
.end{position:absolute;inset:0;display:grid;align-content:center;justify-items:center;background:#0d1012}
.end b{font-size:210px;font-stretch:75%;font-weight:700;line-height:.95;letter-spacing:-6px;transform:skewX(-10deg)}
.end p{margin-top:26px;font-size:36px;font-stretch:88%}.end p+p{margin-top:14px;font-size:26px;color:#d9825f}`;
const pages = Object.fromEntries(Object.entries(LINES).map(([k, [a, b]]) => [k, `<div class="line"><b>${a}</b><span>${b}</span></div>`]));
pages.end = '<div class="end"><b>RETRY</b><p>Si gioca nel browser: retry-peach.vercel.app</p><p>Un gioco di Alessandro Fina</p></div>';
mkdirSync(dir, { recursive: true });
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser = spawn(exe, ['--headless=new', '--remote-debugging-port=9336', `--user-data-dir=${dir}/profile`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let list;
for (let i = 0; i < 40 && !list; i++) {
  await wait(250);
  list = await fetch('http://127.0.0.1:9336/json').then((r) => r.json()).catch(() => null);
}
const ws = new WebSocket(list.find((p) => p.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const send = (method, params = {}) => new Promise((r) => {
  const mine = ++id;
  const hear = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id !== mine) return;
    ws.removeEventListener('message', hear);
    r(m.result);
  };
  ws.addEventListener('message', hear);
  ws.send(JSON.stringify({ id: mine, method, params }));
});
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
for (const [name, html] of Object.entries(pages)) {
  await send('Runtime.evaluate', { expression: `document.documentElement.innerHTML=${JSON.stringify(`<head><style>${CSS}</style></head><body>${html}</body>`)}` });
  await wait(250);
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${dir}/${name}.png`, Buffer.from(data, 'base64'));
  console.log(name);
}
browser.kill();
process.exit();

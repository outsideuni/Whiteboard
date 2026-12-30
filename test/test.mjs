// Bedient die gebaute App wie ein Mensch (echte Maus-, Tasten- und Drag-Ereignisse) mit eigenem Testordner.
// Aufruf: node test/test.mjs <Arbeitsordner> [Port] [quelle]   (deine Boards und die Zwischenablage bleiben unberührt)
import { spawn } from 'child_process'; import fs from 'fs'; import path from 'path'; import zlib from 'zlib'; import http from 'http';
const out = path.resolve(process.argv[2]), root = path.resolve(import.meta.dirname, '..'), PORT = Number(process.argv[3] || 9377);
fs.rmSync(path.join(out, 'wb-boards'), { recursive: true, force: true }); fs.rmSync(path.join(out, 'wb-user'), { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
let fails = 0; const ok = (n, c, x = '') => { if (!c) fails++; console.log(((performance.now() / 1000).toFixed(1) + 's').padEnd(7) + (c ? 'ok   ' : 'FEHLER ') + n, c ? '' : x); };

// Testbild (PNG) ohne Zusatzpakete
function png(w, h, rgb) {
  const T = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = b => { let c = ~0; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
  const H = Buffer.alloc(13); H.writeUInt32BE(w, 0); H.writeUInt32BE(h, 4); H[8] = 8; H[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let i = 0; i < 3; i++) raw[y * (w * 3 + 1) + 1 + x * 3 + i] = y < 60 ? 40 : (x % 200 < 180 && y % 160 > 40 ? rgb[i] : 235);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', H), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]);
}
const bild1 = path.join(out, 'bild1.png'), bild2 = path.join(out, 'bild2.png'), kaputt = path.join(out, 'kaputt.png');
fs.writeFileSync(bild1, png(1600, 1000, [70, 130, 180])); fs.writeFileSync(bild2, png(400, 300, [200, 120, 80])); fs.writeFileSync(kaputt, 'kein bild');

let proc, ws, id = 0; const pend = new Map(), errors = [];
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
async function start() {
  // „quelle“ prüft den Ordner app\ vor dem Bauen, sonst wird die fertige App geprüft
  const src = process.argv[4] === 'quelle', own = path.join(root, 'node_modules/electron/dist/electron.exe'), exe = src ? (fs.existsSync(own) ? own : path.join(root, '../Construction-Kit/node_modules/electron/dist/electron.exe')) : path.join(root, 'fertig', 'Whiteboard.exe');
  proc = spawn(exe, [...(src ? [path.join(root, 'app')] : []), '--remote-debugging-port=' + PORT, '--inspect=' + (PORT + 1), '--disable-features=CalculateNativeWinOcclusion', '--disable-renderer-backgrounding'], { env: { ...process.env, WB_BOARDS: path.join(out, 'wb-boards'), WB_USERDATA: path.join(out, 'wb-user') }, stdio: 'ignore' });
  let page; for (let i = 0; i < 60 && !page; i++) { await wait(200); try { page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(p => p.type === 'page' && p.url.startsWith('wb:')); } catch { } }
  ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(new Error(d.error.message)) : p.res(d.result); } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); };
  await send('Runtime.enable'); await send('Page.enable'); await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  // Fenster aus dem Bild schieben, damit die echte Maus den Test nicht stört
  await main('process.mainModule.require("electron").BrowserWindow.getAllWindows()[0].setPosition(-6000,0);1');
  await send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 860, deviceScaleFactor: 1, mobile: false }); await wait(500);
}
// Schließen wie über das X: das Fenster muss dabei noch offene Änderungen sichern.
const stop = async () => { const done = new Promise(r => proc.on('exit', () => r(true))); send('Runtime.evaluate', { expression: 'window.close()' }).catch(() => { }); const c = await Promise.race([done, wait(6000)]); ok('App beendet sich sauber', c); };
// Hauptprozess: Systemdialoge, Papierkorb und Zwischenablage durch Attrappen ersetzen
async function main(expression) {
  const t = (await (await fetch(`http://127.0.0.1:${PORT + 1}/json`)).json())[0], w = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => w.onopen = r);
  const p = new Promise(r => w.onmessage = m => r(JSON.parse(m.data).result)); w.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, includeCommandLineAPI: true } }));
  const r = await p; w.close(); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception.description); return r.result.value;
}
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
const mouse = (type, x, y, o = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...o });
const click = async (x, y, o) => { await mouse('mousePressed', x, y, o); await mouse('mouseReleased', x, y, o); await wait(40); };
const drag = async (x, y, X, Y, o = {}) => { await mouse('mousePressed', x, y, o); for (let i = 1; i <= 8; i++) await mouse('mouseMoved', x + (X - x) * i / 8, y + (Y - y) * i / 8, o); await mouse('mouseReleased', X, Y, o); await wait(60); };
const dbl = async (x, y) => { await click(x, y); await click(x, y); await wait(60); };
const VK = { Enter: 13, Escape: 27, Delete: 46, Backspace: 8 };
const key = async (k, mod = 0) => { const c = { key: k, windowsVirtualKeyCode: VK[k] || k.toUpperCase().charCodeAt(0), modifiers: mod, ...(k === 'Enter' ? { text: '\r' } : {}) }; await send('Input.dispatchKeyEvent', { type: 'keyDown', ...c }); await send('Input.dispatchKeyEvent', { type: 'keyUp', ...c }); await wait(40); };
const type = async t => { await send('Input.insertText', { text: t }); await wait(30); };
const tool = async t => { const p = await ev(`(()=>{const r=document.querySelector('[data-t=${t}]').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); await click(...p); };
const hit = async s => { const p = await ev(`(()=>{const r=document.querySelector(${JSON.stringify(s)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); await click(...p); };
const drop = async (files, x, y) => { const data = { items: [], files, dragOperationsMask: 1 }; for (const t of ['dragEnter', 'dragOver', 'drop']) await send('Input.dispatchDragEvent', { type: t, x, y, data }); await wait(700); };
const shot = async n => fs.writeFileSync(path.join(out, n), Buffer.from((await send('Page.captureScreenshot')).data, 'base64'));

try {
  await start();
  ok('startet mit leerem Board', await ev('els.length===0 && !!board.id && !document.querySelector("#empty").hidden'));
  await shot('1-leer.png');
  await drop([bild1], 300, 180);
  ok('Bild hineingezogen', await ev('els.length===1 && els[0].type==="image" && nodes.get(els[0].id).firstChild.naturalWidth===1600'), JSON.stringify(await ev('els')));
  const r = await ev('(()=>{const b=bounds(els[0]);return {x:b.x*v.z+v.x,y:b.y*v.z+v.y+44,w:b.w*v.z,h:b.h*v.z}})()');
  await tool('pin'); await click(r.x + 200, r.y + 150); await type('Knopf größer machen'); await key('Escape');
  await tool('pin'); await click(r.x + 200, r.y + 260); await type('Farbe ändern'); await key('Escape');
  ok('Nummern 1 und 2', await ev('els.filter(e=>e.type==="pin").map(e=>e.n+e.text).join("|")') === '1Knopf größer machen|2Farbe ändern');
  await tool('arrow'); await drag(r.x + 620, r.y + 330, r.x + 500, r.y + 200);
  await tool('rect'); await drag(r.x + 420, r.y + 90, r.x + 560, r.y + 190);
  await tool('pen'); await drag(r.x + 60, r.y + 400, r.x + 260, r.y + 430); await tool('hl'); await drag(r.x + 60, r.y + 360, r.x + 330, r.y + 360); await key('Escape');
  ok('Pfeil, Rahmen, Stift, Marker', await ev('els.map(e=>e.type).join()') === 'image,pin,pin,arrow,rect,pen,pen', await ev('els.map(e=>e.type).join()'));
  // Bild verschieben: Markierungen kommen mit
  const before = await ev('JSON.stringify(els.map(e=>[e.x,e.y]))'); await drag(r.x + 380, r.y + 300, r.x + 330, r.y + 280);
  const a = JSON.parse(before), b = await ev('els.map(e=>[e.x,e.y])');
  ok('Markierungen wandern mit dem Bild', a.every((p, i) => Math.abs(b[i][0] - p[0] + 50) < 1 && Math.abs(b[i][1] - p[1] + 20) < 1), JSON.stringify([a, b]));
  await key('z', 2); ok('Rückgängig', await ev('JSON.stringify(els.map(e=>[e.x,e.y]))') === before);
  await key('y', 2); ok('Wiederholen', await ev('JSON.stringify(els.map(e=>[e.x,e.y]))') !== before);
  // Skalieren am Griff
  await ev('sel=new Set([els[0].id]);chrome()');
  const w0 = await ev('els[0].w'), g = await ev('(()=>{const q=document.querySelector("[data-h=se]").getBoundingClientRect();return [q.x+6,q.y+6]})()');
  await drag(g[0], g[1], g[0] - 100, g[1] - 60);
  const s = await ev('({w:els[0].w,h:els[0].h,p:[els[1].x+16-els[0].x,els[1].y+16-els[0].y]})');
  ok('Bild skaliert mit festem Seitenverhältnis', s.w < w0 - 50 && Math.abs(s.w / s.h - 1.6) < .01, JSON.stringify(s));
  // Nummer saß bei 200/150 auf dem Bild
  ok('Nummer bleibt an ihrer Stelle im Bild', Math.abs(s.p[0] / s.w - 200 / w0) < .01, JSON.stringify([s, w0]));
  // Notiz per Doppelklick, mehrzeilig
  await dbl(1150, 180); await type('Startseite'); await key('Enter'); await type('Logo austauschen'); await key('Escape');
  ok('Notiz mit zwei Zeilen', await ev('els.at(-1).type+":"+els.at(-1).text') === 'note:Startseite\nLogo austauschen', JSON.stringify(await ev('els.at(-1)')));
  // Liste
  await tool('todo'); await click(1060, 390); await type('Änderungen'); await key('Enter'); await type('Schrift prüfen'); await key('Enter'); await type('Preise anpassen'); await key('Enter'); await key('Enter');
  ok('Liste mit zwei Aufgaben', await ev('els.at(-1).title+els.at(-1).items.map(i=>i.t).join("|")') === 'ÄnderungenSchrift prüfen|Preise anpassen', JSON.stringify(await ev('els.at(-1)')));
  await hit('.todo .cb'); ok('Aufgabe abgehakt', await ev('els.at(-1).items[0].d===1'));
  await tool('text'); await click(1000, 640); await type('Überschrift'); await key('Escape');
  await tool('text'); await click(1000, 760); await key('Escape'); ok('leerer Text verschwindet', await ev('els.filter(e=>e.type==="text").length===1'));
  // Leiste: Farbe
  await ev('sel=new Set([els.find(e=>e.type==="note").id]);chrome()'); await hit('#bar [data-c=gruen]'); ok('Farbe geändert', await ev('els.find(e=>e.type==="note").c==="gruen"'));
  await ev('sel=new Set([els[1].id]);chrome()'); await hit('#bar [data-b=done]'); ok('Nummer erledigt', await ev('els[1].done===true'));
  await key('Escape'); await shot('2-voll.png');
  // Einfügen (nachgestelltes Ereignis, damit die echte Zwischenablage bleibt)
  const b64 = fs.readFileSync(bild2).toString('base64');
  await ev(`(()=>{const d=new DataTransfer();d.items.add(new File([Uint8Array.from(atob("${b64}"),c=>c.charCodeAt(0))],"x.png",{type:"image/png"}));dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true}))})()`); await wait(500);
  ok('Screenshot eingefügt', await ev('els.at(-1).type==="image" && els.at(-1).w>0')); const n = await ev('els.length');
  await key('d', 2); ok('Duplizieren', await ev('els.length') === n + 1); await key('Delete'); ok('Löschen', await ev('els.length') === n);
  await drop([kaputt], 700, 500); ok('kaputtes Bild wird abgewiesen', await ev('els.length') === n && await ev('!document.querySelector("#toast").hidden')); 
  // Kopieren in ein zweites Board nimmt Bilddateien mit
  await ev('sel=new Set([els[0].id,els[1].id]);var clip=new DataTransfer();dispatchEvent(new ClipboardEvent("copy",{clipboardData:clip,cancelable:true}))');
  const first = await ev('board.id'), exp = await ev('sel.clear(),toPng(els).then(u=>{let s="";for(let i=0;i<u.length;i+=9000)s+=String.fromCharCode(...u.subarray(i,i+9000));return btoa(s)})');
  fs.writeFileSync(path.join(out, '3-export.png'), Buffer.from(exp, 'base64')); ok('Bildexport', exp.length > 20000);
  fs.writeFileSync(path.join(out, 'text.txt'), await ev('toText(els)'));
  await hit('#boardBtn'); await wait(200); await shot('4-boards.png'); await hit('#newBoard'); await wait(400);
  ok('neues Board', await ev('board.id') !== first && await ev('els.length===0'));
  await ev('dispatchEvent(new ClipboardEvent("paste",{clipboardData:clip,cancelable:true}))'); await wait(500);
  ok('Kopie samt Bild im zweiten Board', await ev('els.length===2 && nodes.get(els[0].id).firstChild.naturalWidth===1600'));
  await hit('#boardBtn'); await wait(200); await ev('document.querySelector(".brow:not(.cur) .open").click()'); await wait(500); ok('zurück zum ersten Board', await ev('board.id') === first && await ev('els.length') === n);
  // Weitergeben und Löschen über die Menüs
  const E = 'process.mainModule.require("electron")', saved = path.join(out, 'gespeichert.png'); fs.rmSync(saved, { force: true });
  await main(`${E}.dialog.showSaveDialog=async()=>({canceled:false,filePath:${JSON.stringify(saved)}});${E}.dialog.showMessageBox=async()=>({response:0});${E}.clipboard.writeImage=i=>{globalThis.gI=i.getSize().width};${E}.clipboard.writeText=t=>{globalThis.gT=t};${E}.shell.trashItem=async p=>{globalThis.gP=p;process.mainModule.require("fs").rmSync(p,{recursive:true})};1`);
  const share = async a => { await hit('#shareBtn'); await hit(`[data-share=${a}]`); await wait(1200); };
  await share('save'); ok('Als Bild speichern', fs.existsSync(saved) && fs.statSync(saved).size > 15000);
  await share('copy'); ok('Als Bild kopieren', await main('globalThis.gI') > 500);
  await share('text'); ok('Als Text kopieren', (await main('globalThis.gT')).includes('2. [ ] Farbe ändern'));
  await hit('#boardBtn'); await wait(250); await hit('.brow:not(.cur) .del'); await wait(400);
  ok('Board löschen', fs.readdirSync(path.join(out, 'wb-boards')).join() === first && await ev('board.id') === first); await hit('#boardBtn');
  // Bild aus dem Browser (nur Adresse) und echte Tastenkürzel
  const srv = http.createServer((q, a) => { a.setHeader('content-type', 'image/png'); a.end(fs.readFileSync(bild2)); }).listen(PORT + 2, '127.0.0.1');
  await ev(`var dt=new DataTransfer();dt.setData("text/html","<img src=\\"http://127.0.0.1:${PORT + 2}/a.png\\">");dt.setData("text/uri-list","http://127.0.0.1:${PORT + 2}/");take(dt,{x:0,y:0},false)`); await wait(300); srv.close();
  ok('Bild aus dem Browser gezogen', await ev('els.at(-1).type==="image" && els.length') === n + 1); await key('Delete');
  await ev('var hits=[];for(const t of ["copy","paste"])addEventListener(t,e=>{hits.push(t);e.stopImmediatePropagation();e.preventDefault()},{capture:true});view.focus()');
  for (const [k, c] of [['c', 'copy'], ['v', 'paste']]) await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: 'Key' + k.toUpperCase(), windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0), modifiers: 2, commands: [c] });
  await wait(100); ok('Strg+C und Strg+V kommen an', await ev('hits.join()') === 'copy,paste', await ev('hits.join()'));
  // Zoom und Verschieben
  const at = await ev('toWorld(700,400)'); await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 700, y: 400, deltaX: 0, deltaY: 120 }); await wait(150); const at2 = await ev('toWorld(700,400)');
  ok('Mausrad zoomt um den Zeiger', await ev('v.z<1') && Math.abs(at.x - at2.x) < .01 && Math.abs(at.y - at2.y) < .01);
  const vx = await ev('v.x'); await drag(700, 820, 760, 820, { button: 'right', buttons: 2 }); ok('rechte Maustaste verschiebt', Math.abs(await ev('v.x') - vx - 60) < 1);
  await hit('#theme'); await key('1', 2); await wait(150); await shot('5-dunkel.png');
  // Mitten im Tippen schließen, dann neu öffnen
  await dbl(30 + 700, 840); await type('Nicht verlieren'); const all = await ev('els.length');
  await stop(); await start();
  ok('nach Neustart alles da', await ev('els.length') === all && await ev('els.at(-1).text') === 'Nicht verlieren', JSON.stringify(await ev('[els.length,els.at(-1)]')) + all);
  await wait(400); ok('Bilder nach Neustart geladen', await ev('[...document.querySelectorAll(".image img")].every(i=>i.naturalWidth>0)'));
  // Beschädigte Datei: Sicherung greift
  const f = path.join(out, 'wb-boards', first, 'board.json'); await stop(); fs.writeFileSync(f, '{kaputt'); await start();
  ok('Sicherung greift bei beschädigter Datei', await ev('board.id') === first && await ev('els.length') >= n);
  // Bilder und Karten: nichts darf verschwinden
  await send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 860, deviceScaleFactor: 1, mobile: false });
  await hit('#boardBtn'); await wait(200); await hit('#newBoard'); await wait(400); if (await ev('document.documentElement.dataset.theme') === 'dark') await hit('#theme');
  const paste = async (x, y) => { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await ev(`(()=>{const d=new DataTransfer();d.items.add(new File([Uint8Array.from(atob("${b64}"),c=>c.charCodeAt(0))],"x.png",{type:"image/png"}));document.activeElement.dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true}))})()`); await wait(400); };
  const state = () => ev('els.map(e=>e.type+(e.imgs?.length||"")).join()'), mid = () => ev('(()=>{const r=nodes.get(els.find(e=>CARDS.includes(e.type)).id).getBoundingClientRect();return [r.x+r.width/2,r.y+20]})()');
  await paste(400, 300); await dbl(950, 200); await type('Fehler beim Start'); await key('Escape');
  await drag(400, 300, ...await mid()); ok('älteres Bild auf Karte gezogen: steckt in der Karte', await state() === 'note1', await state());
  ok('Bild in der Karte sichtbar', await ev('(()=>{const i=document.querySelector(".note .in img"),r=i.getBoundingClientRect();return i.naturalWidth===400&&r.width>200&&document.elementsFromPoint(r.x+r.width/2,r.y+r.height/2).includes(i)})()'));
  await key('z', 2); ok('Rückgängig holt das Bild aus der Karte', await state() === 'image,note', await state()); await key('y', 2);
  await paste(400, 300); await drag(400, 300, ...await mid()); ok('zweites Bild in dieselbe Karte', await state() === 'note2', await state());
  await ev('startEdit(els[0])'); await paste(300, 700); await type('!'); ok('Einfügen beim Schreiben landet in der Karte, Schreiben geht weiter', await state() === 'note3' && await ev('editing===els[0].id && els[0].text+"|"+els[0].imgs.map(i=>i.t||"").join("|")') === 'Fehler beim Start|||!', JSON.stringify(await ev('[editing,els[0]]'))); await key('Escape');
  await ev('fit()'); await drop([bild2], ...await mid()); ok('Datei auf Karte gezogen', await state() === 'note4', await state()); await shot('7-karte.png');
  const o = await ev('(()=>{const r=document.querySelector(".in .out").getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()'); await click(...o); ok('Bild wieder herausgenommen', await state() === 'note3,image', await state());
  await key('Escape'); await tool('todo'); await click(150, 650); await type('Liste'); await key('Escape'); await paste(200, 660); ok('Einfügen über einer Liste', (await state()).endsWith('todo1'), await state());
  ok('Export mit Bildern in Karten', await ev('toPng(els).then(u=>u.length)') > 15000);
  await ev('fit()'); await paste(300, 250); await drag(300, 250, 330, 300); ok('Bild auf freier Fläche bleibt frei', (await state()).endsWith('todo1,image'), await state());
  // Unter Bildern weiterschreiben
  const neu = async () => { await hit('#boardBtn'); await wait(200); await hit('#newBoard'); await wait(400); }, karte = () => ev('(e=>[e.text??e.title,...(e.imgs||[]).map(i=>i.t||"")].join("|"))(els[0])');
  const feld = f => ev(`(()=>{const r=document.querySelector('[data-f="${f}"]').getBoundingClientRect();return [r.x+30,r.y+r.height/2]})()`), pfeil = async k => { const c = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37 }[k]; for (const t of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type: t, key: k, code: k, windowsVirtualKeyCode: c }); await wait(40); };
  await neu(); await dbl(600, 150); await type('oben'); await paste(600, 150); await type('unten'); await key('Enter'); await type('zweite Zeile');
  ok('unter dem Bild weitergeschrieben', await karte() === 'oben|unten\nzweite Zeile', await karte());
  await paste(600, 150); await type('ganz unten'); ok('zweites Bild an der Schreibmarke', await karte() === 'oben|unten\nzweite Zeile|ganz unten', await karte()); await key('Escape'); await shot('8-darunter.png');
  ok('Reihenfolge Text, Bild, Text', await ev('(()=>{const y=[...nodes.get(els[0].id).children].map(n=>n.getBoundingClientRect().y);return y.length===5&&y.every((v,i)=>!i||v>y[i-1])})()'));
  await dbl(...await feld('after:0')); await type('!'); await key('Escape'); ok('Doppelklick auf den Text unter dem Bild', await karte() === 'oben|unten\nzweite Zeile!|ganz unten', await karte());
  await ev('startEdit(els[0],"text")'); await pfeil('ArrowDown'); await type('A'); await pfeil('ArrowLeft'); await pfeil('ArrowUp'); await type('B'); await key('Escape');
  ok('mit Pfeiltasten über das Bild', await karte() === 'obenB|Aunten\nzweite Zeile!|ganz unten', await karte());
  ok('Text unter Bildern wird weitergegeben', await ev('toText(els)') === 'obenB\nAunten\nzweite Zeile!\nganz unten' && await ev('toPng(els).then(u=>u.length)') > 5000);
  await ev('sel=new Set([els[0].id]);takeOut(els[0],0)'); ok('Herausnehmen behält den Text', await karte() === 'obenB\nAunten\nzweite Zeile!|ganz unten' && await state() === 'note1,image', await karte());
  await neu(); await dbl(600, 150); await type('eins'); for (let i = 0; i < 4; i++) await key('Enter'); await type('zwei'); await key('Escape'); await paste(200, 600); await drag(200, 600, ...await ev('(()=>{const r=document.querySelector("[data-f=text]").getBoundingClientRect();return [r.x+40,r.y+r.height/2]})()'));
  ok('Bild zwischen zwei Zeilen gezogen', await karte() === 'eins|zwei', await karte()); 
  await neu(); await dbl(600, 150); await type('x'); await key('Escape'); await paste(200, 600); await drag(200, 600, ...await mid()); await key('Escape'); await wait(400); await click(...await feld('after:0')); await type('getippt'); await key('Escape'); ok('ein Klick unter das Bild genügt zum Schreiben', await karte() === 'x|getippt', await karte());
  await neu(); await tool('todo'); await click(600, 150); await type('Liste'); await key('Escape'); await paste(600, 160); await wait(400); await click(...await feld('after:0')); await type('dazu'); await key('Enter'); await type('mehr'); await key('Escape'); ok('unter einem Bild in einer Liste', await karte() === 'Liste|dazu\nmehr' && await ev('els[0].items.length') === 1, await karte());
  // Nach einem Fensterwechsel mitten in einer Bewegung muss alles weitergehen
  await neu(); await dbl(600, 200); await type('weg'); await key('Escape'); await mouse('mousePressed', 600, 200); await mouse('mouseMoved', 640, 220); await ev('dispatchEvent(new Event("blur"));1'); ok('Fensterwechsel beendet die Bewegung', await ev('gesture===null'));
  await mouse('mouseReleased', 640, 220); await dbl(300, 400); await type('da'); await key('Escape'); ok('danach lässt sich weiterschreiben', await ev('els.map(e=>e.text).join()') === 'weg,da', await ev('els.map(e=>e.text).join()'));
  await dbl(900, 800); for (let i = 0; i < 12; i++) await key('Enter'); await type('Ende'); await key('Escape'); ok('lange Notiz am unteren Rand verschiebt nichts', await ev('view.scrollTop===0 && v.y<400'), await ev('view.scrollTop'));
  const vorher = await ev('els.length'); await dbl(250, 700); await type('genau hier'); const q = await ev('(()=>{const r=nodes.get(els.at(-1).id).getBoundingClientRect();return r.left<250&&r.right>250&&r.top<700&&r.bottom>700})()'); await key('Escape'); ok('neue Notiz liegt unter der Maus', q && await ev('els.length') === vorher + 1);
  await send('Emulation.setDeviceMetricsOverride', { width: 760, height: 500, deviceScaleFactor: 1, mobile: false }); await wait(200); await shot('6-klein.png');
  ok('keine Skriptfehler', !errors.length, errors.join('\n'));
} catch (e) { fails++; console.log('ABBRUCH', e.stack, errors.join('\n')); await shot('abbruch.png').catch(() => { }); }
await stop(); if (proc.exitCode === null) proc.kill();
console.log(fails ? `${fails} Fehler` : 'Alles bestanden'); process.exit(fails ? 1 : 0);

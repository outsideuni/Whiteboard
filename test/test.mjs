// Operates the built app like a person would (real mouse, keyboard and drag events) with its own test folder.
// Usage: node test/test.mjs <work folder> [port] [source]   (your boards and the clipboard are not touched)
import { spawn } from 'child_process'; import fs from 'fs'; import path from 'path'; import zlib from 'zlib'; import http from 'http';
const out = path.resolve(process.argv[2]), root = path.resolve(import.meta.dirname, '..'), PORT = Number(process.argv[3] || 9377);
fs.rmSync(path.join(out, 'wb-boards'), { recursive: true, force: true }); fs.rmSync(path.join(out, 'wb-user'), { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
let fails = 0; const ok = (n, c, x = '') => { if (!c) fails++; console.log(((performance.now() / 1000).toFixed(1) + 's').padEnd(7) + (c ? 'ok   ' : 'FAILED ') + n, c ? '' : x); };

// Test picture (PNG) without extra packages
function png(w, h, rgb) {
  const T = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = b => { let c = ~0; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
  const H = Buffer.alloc(13); H.writeUInt32BE(w, 0); H.writeUInt32BE(h, 4); H[8] = 8; H[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let i = 0; i < 3; i++) raw[y * (w * 3 + 1) + 1 + x * 3 + i] = y < 60 ? 40 : (x % 200 < 180 && y % 160 > 40 ? rgb[i] : 235);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', H), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]);
}
const pic1 = path.join(out, 'pic1.png'), pic2 = path.join(out, 'pic2.png'), broken = path.join(out, 'broken.png');
fs.writeFileSync(pic1, png(1600, 1000, [70, 130, 180])); fs.writeFileSync(pic2, png(400, 300, [200, 120, 80])); fs.writeFileSync(broken, 'not a picture');

let proc, ws, id = 0; const pend = new Map(), errors = [];
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
async function start() {
  // "source" tests the folder app\ before building, otherwise the built app is tested
  const src = process.argv[4] === 'source', own = path.join(root, 'node_modules/electron/dist/electron.exe'), exe = src ? (fs.existsSync(own) ? own : path.join(root, '../Construction-Kit/node_modules/electron/dist/electron.exe')) : path.join(root, 'fertig', 'Whiteboard.exe');
  proc = spawn(exe, [...(src ? [path.join(root, 'app')] : []), '--remote-debugging-port=' + PORT, '--inspect=' + (PORT + 1), '--disable-features=CalculateNativeWinOcclusion', '--disable-renderer-backgrounding'], { env: { ...process.env, WB_BOARDS: path.join(out, 'wb-boards'), WB_USERDATA: path.join(out, 'wb-user') }, stdio: 'ignore' });
  let page; for (let i = 0; i < 60 && !page; i++) { await wait(200); try { page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(p => p.type === 'page' && p.url.startsWith('wb:')); } catch { } }
  ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(new Error(d.error.message)) : p.res(d.result); } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); };
  await send('Runtime.enable'); await send('Page.enable'); await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  // Move the window off the screen so the real mouse does not disturb the test
  await main('process.mainModule.require("electron").BrowserWindow.getAllWindows()[0].setPosition(-6000,0);1');
  await send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 860, deviceScaleFactor: 1, mobile: false }); await wait(500);
}
// Close as with the X: the window still has to save open changes.
const stop = async () => { const done = new Promise(r => proc.on('exit', () => r(true))); send('Runtime.evaluate', { expression: 'window.close()' }).catch(() => { }); const c = await Promise.race([done, wait(6000)]); ok('app closes cleanly', c); };
// Main process: replace system dialogs, recycle bin and clipboard with stand-ins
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
  ok('starts with an empty board', await ev('els.length===0 && !!board.id && !document.querySelector("#empty").hidden'));
  await shot('1-empty.png');
  await drop([pic1], 300, 180);
  ok('picture dragged in', await ev('els.length===1 && els[0].type==="image" && nodes.get(els[0].id).firstChild.naturalWidth===1600'), JSON.stringify(await ev('els')));
  const r = await ev('(()=>{const b=bounds(els[0]);return {x:b.x*v.z+v.x,y:b.y*v.z+v.y+44,w:b.w*v.z,h:b.h*v.z}})()');
  await tool('pin'); await click(r.x + 200, r.y + 150); await type('Bigger button'); await key('Escape');
  await tool('pin'); await click(r.x + 200, r.y + 260); await type('Change color'); await key('Escape');
  ok('numbers 1 and 2', await ev('els.filter(e=>e.type==="pin").map(e=>e.n+e.text).join("|")') === '1Bigger button|2Change color');
  await tool('arrow'); await drag(r.x + 620, r.y + 330, r.x + 500, r.y + 200);
  await tool('rect'); await drag(r.x + 420, r.y + 90, r.x + 560, r.y + 190);
  await tool('pen'); await drag(r.x + 60, r.y + 400, r.x + 260, r.y + 430); await tool('hl'); await drag(r.x + 60, r.y + 360, r.x + 330, r.y + 360); await key('Escape');
  ok('arrow, frame, pen, marker', await ev('els.map(e=>e.type).join()') === 'image,pin,pin,arrow,rect,pen,pen', await ev('els.map(e=>e.type).join()'));
  // Move the picture: marks come along
  const before = await ev('JSON.stringify(els.map(e=>[e.x,e.y]))'); await drag(r.x + 380, r.y + 300, r.x + 330, r.y + 280);
  const a = JSON.parse(before), b = await ev('els.map(e=>[e.x,e.y])');
  ok('marks move with the picture', a.every((p, i) => Math.abs(b[i][0] - p[0] + 50) < 1 && Math.abs(b[i][1] - p[1] + 20) < 1), JSON.stringify([a, b]));
  await key('z', 2); ok('undo', await ev('JSON.stringify(els.map(e=>[e.x,e.y]))') === before);
  await key('y', 2); ok('redo', await ev('JSON.stringify(els.map(e=>[e.x,e.y]))') !== before);
  // Resize with the handle
  await ev('sel=new Set([els[0].id]);chrome()');
  const w0 = await ev('els[0].w'), g = await ev('(()=>{const q=document.querySelector("[data-h=se]").getBoundingClientRect();return [q.x+6,q.y+6]})()');
  await drag(g[0], g[1], g[0] - 100, g[1] - 60);
  const s = await ev('({w:els[0].w,h:els[0].h,p:[els[1].x+16-els[0].x,els[1].y+16-els[0].y]})');
  ok('picture keeps its proportions', s.w < w0 - 50 && Math.abs(s.w / s.h - 1.6) < .01, JSON.stringify(s));
  // The number was at 200/150 on the picture
  ok('number keeps its place on the picture', Math.abs(s.p[0] / s.w - 200 / w0) < .01, JSON.stringify([s, w0]));
  // Note by double-click, several lines
  await dbl(1150, 180); await type('Home page'); await key('Enter'); await type('Replace logo'); await key('Escape');
  ok('note with two lines', await ev('els.at(-1).type+":"+els.at(-1).text') === 'note:Home page\nReplace logo', JSON.stringify(await ev('els.at(-1)')));
  // List
  await tool('todo'); await click(1060, 390); await type('Changes'); await key('Enter'); await type('Check font'); await key('Enter'); await type('Update prices'); await key('Enter'); await key('Enter');
  ok('list with two tasks', await ev('els.at(-1).title+els.at(-1).items.map(i=>i.t).join("|")') === 'ChangesCheck font|Update prices', JSON.stringify(await ev('els.at(-1)')));
  await hit('.todo .cb'); ok('task ticked off', await ev('els.at(-1).items[0].d===1'));
  await tool('text'); await click(1000, 640); await type('Heading'); await key('Escape');
  await tool('text'); await click(1000, 760); await key('Escape'); ok('empty text disappears', await ev('els.filter(e=>e.type==="text").length===1'));
  // Toolbar: color
  await ev('sel=new Set([els.find(e=>e.type==="note").id]);chrome()'); await hit('#bar [data-c=gruen]'); ok('color changed', await ev('els.find(e=>e.type==="note").c==="gruen"'));
  await ev('sel=new Set([els[1].id]);chrome()'); await hit('#bar [data-b=done]'); ok('number done', await ev('els[1].done===true'));
  await key('Escape'); await shot('2-full.png');
  // Paste (simulated event, so the real clipboard stays as it is)
  const b64 = fs.readFileSync(pic2).toString('base64');
  await ev(`(()=>{const d=new DataTransfer();d.items.add(new File([Uint8Array.from(atob("${b64}"),c=>c.charCodeAt(0))],"x.png",{type:"image/png"}));dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true}))})()`); await wait(500);
  ok('screenshot pasted', await ev('els.at(-1).type==="image" && els.at(-1).w>0')); const n = await ev('els.length');
  await key('d', 2); ok('duplicate', await ev('els.length') === n + 1); await key('Delete'); ok('delete', await ev('els.length') === n);
  await drop([broken], 700, 500); ok('broken picture is rejected', await ev('els.length') === n && await ev('!document.querySelector("#toast").hidden')); 
  // Copying to a second board takes the picture files along
  await ev('sel=new Set([els[0].id,els[1].id]);var clip=new DataTransfer();dispatchEvent(new ClipboardEvent("copy",{clipboardData:clip,cancelable:true}))');
  const first = await ev('board.id'), exp = await ev('sel.clear(),toPng(els).then(u=>{let s="";for(let i=0;i<u.length;i+=9000)s+=String.fromCharCode(...u.subarray(i,i+9000));return btoa(s)})');
  fs.writeFileSync(path.join(out, '3-export.png'), Buffer.from(exp, 'base64')); ok('picture export', exp.length > 20000);
  fs.writeFileSync(path.join(out, 'text.txt'), await ev('toText(els)'));
  await hit('#boardBtn'); await wait(200); await shot('4-boards.png'); await hit('#newBoard'); await wait(400);
  ok('new board', await ev('board.id') !== first && await ev('els.length===0'));
  await ev('dispatchEvent(new ClipboardEvent("paste",{clipboardData:clip,cancelable:true}))'); await wait(500);
  ok('copy with picture on the second board', await ev('els.length===2 && nodes.get(els[0].id).firstChild.naturalWidth===1600'));
  await hit('#boardBtn'); await wait(200); await ev('document.querySelector(".brow:not(.cur) .open").click()'); await wait(500); ok('back to the first board', await ev('board.id') === first && await ev('els.length') === n);
  // Share and delete with the menus
  const E = 'process.mainModule.require("electron")', saved = path.join(out, 'saved.png'); fs.rmSync(saved, { force: true });
  await main(`${E}.dialog.showSaveDialog=async()=>({canceled:false,filePath:${JSON.stringify(saved)}});${E}.dialog.showMessageBox=async()=>({response:0});${E}.clipboard.writeImage=i=>{globalThis.gI=i.getSize().width};${E}.clipboard.writeText=t=>{globalThis.gT=t};${E}.shell.trashItem=async p=>{globalThis.gP=p;process.mainModule.require("fs").rmSync(p,{recursive:true})};1`);
  const share = async a => { await hit('#shareBtn'); await hit(`[data-share=${a}]`); await wait(1200); };
  await share('save'); ok('save as picture', fs.existsSync(saved) && fs.statSync(saved).size > 15000);
  await share('copy'); ok('copy as picture', await main('globalThis.gI') > 500);
  await share('text'); ok('copy as text', (await main('globalThis.gT')).includes('2. [ ] Change color'));
  await hit('#boardBtn'); await wait(250); await hit('.brow:not(.cur) .del'); await wait(400);
  ok('delete board', fs.readdirSync(path.join(out, 'wb-boards')).join() === first && await ev('board.id') === first); await hit('#boardBtn');
  // Picture from the browser (address only) and real shortcuts
  const srv = http.createServer((q, a) => { a.setHeader('content-type', 'image/png'); a.end(fs.readFileSync(pic2)); }).listen(PORT + 2, '127.0.0.1');
  await ev(`var dt=new DataTransfer();dt.setData("text/html","<img src=\\"http://127.0.0.1:${PORT + 2}/a.png\\">");dt.setData("text/uri-list","http://127.0.0.1:${PORT + 2}/");take(dt,{x:0,y:0},false)`); await wait(300); srv.close();
  ok('picture dragged from the browser', await ev('els.at(-1).type==="image" && els.length') === n + 1); await key('Delete');
  await ev('var hits=[];for(const t of ["copy","paste"])addEventListener(t,e=>{hits.push(t);e.stopImmediatePropagation();e.preventDefault()},{capture:true});view.focus()');
  for (const [k, c] of [['c', 'copy'], ['v', 'paste']]) await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: 'Key' + k.toUpperCase(), windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0), modifiers: 2, commands: [c] });
  await wait(100); ok('Ctrl+C and Ctrl+V arrive', await ev('hits.join()') === 'copy,paste', await ev('hits.join()'));
  // Zoom and pan
  const at = await ev('toWorld(700,400)'); await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 700, y: 400, deltaX: 0, deltaY: 120 }); await wait(150); const at2 = await ev('toWorld(700,400)');
  ok('mouse wheel zooms around the pointer', await ev('v.z<1') && Math.abs(at.x - at2.x) < .01 && Math.abs(at.y - at2.y) < .01);
  const vx = await ev('v.x'); await drag(700, 820, 760, 820, { button: 'right', buttons: 2 }); ok('right mouse button moves the board', Math.abs(await ev('v.x') - vx - 60) < 1);
  await hit('#theme'); await key('1', 2); await wait(150); await shot('5-dark.png');
  // Close in the middle of typing, then open again
  await dbl(30 + 700, 840); await type('Do not lose this'); const all = await ev('els.length');
  await stop(); await start();
  ok('everything is there after a restart', await ev('els.length') === all && await ev('els.at(-1).text') === 'Do not lose this', JSON.stringify(await ev('[els.length,els.at(-1)]')) + all);
  await wait(400); ok('pictures load after a restart', await ev('[...document.querySelectorAll(".image img")].every(i=>i.naturalWidth>0)'));
  // Damaged file: the backup is used
  const f = path.join(out, 'wb-boards', first, 'board.json'); await stop(); fs.writeFileSync(f, '{broken'); await start();
  ok('backup is used for a damaged file', await ev('board.id') === first && await ev('els.length') >= n);
  // Pictures and cards: nothing may disappear
  await send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 860, deviceScaleFactor: 1, mobile: false });
  await hit('#boardBtn'); await wait(200); await hit('#newBoard'); await wait(400); if (await ev('document.documentElement.dataset.theme') === 'dark') await hit('#theme');
  const paste = async (x, y) => { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await ev(`(()=>{const d=new DataTransfer();d.items.add(new File([Uint8Array.from(atob("${b64}"),c=>c.charCodeAt(0))],"x.png",{type:"image/png"}));document.activeElement.dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true}))})()`); await wait(400); };
  const state = () => ev('els.map(e=>e.type+(e.imgs?.length||"")).join()'), mid = () => ev('(()=>{const r=nodes.get(els.find(e=>CARDS.includes(e.type)).id).getBoundingClientRect();return [r.x+r.width/2,r.y+20]})()');
  await paste(400, 300); await dbl(950, 200); await type('Error on start'); await key('Escape');
  await drag(400, 300, ...await mid()); ok('older picture dragged onto a card goes into the card', await state() === 'note1', await state());
  ok('picture is visible in the card', await ev('(()=>{const i=document.querySelector(".note .in img"),r=i.getBoundingClientRect();return i.naturalWidth===400&&r.width>200&&document.elementsFromPoint(r.x+r.width/2,r.y+r.height/2).includes(i)})()'));
  await key('z', 2); ok('undo takes the picture out of the card', await state() === 'image,note', await state()); await key('y', 2);
  await paste(400, 300); await drag(400, 300, ...await mid()); ok('second picture into the same card', await state() === 'note2', await state());
  await ev('startEdit(els[0])'); await paste(300, 700); await type('!'); ok('pasting while writing goes into the card, writing continues', await state() === 'note3' && await ev('editing===els[0].id && els[0].text+"|"+els[0].imgs.map(i=>i.t||"").join("|")') === 'Error on start|||!', JSON.stringify(await ev('[editing,els[0]]'))); await key('Escape');
  await ev('fit()'); await drop([pic2], ...await mid()); ok('file dragged onto a card', await state() === 'note4', await state()); await shot('7-card.png');
  const o = await ev('(()=>{const r=document.querySelector(".in .out").getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()'); await click(...o); ok('picture taken out again', await state() === 'note3,image', await state());
  await key('Escape'); await tool('todo'); await click(150, 650); await type('List'); await key('Escape'); await paste(200, 660); ok('paste over a list', (await state()).endsWith('todo1'), await state());
  ok('export with pictures in cards', await ev('toPng(els).then(u=>u.length)') > 15000);
  await ev('fit()'); await paste(300, 250); await drag(300, 250, 330, 300); ok('picture on free space stays free', (await state()).endsWith('todo1,image'), await state());
  // Keep writing below pictures
  const fresh = async () => { await hit('#boardBtn'); await wait(200); await hit('#newBoard'); await wait(400); }, card = () => ev('(e=>[e.text??e.title,...(e.imgs||[]).map(i=>i.t||"")].join("|"))(els[0])');
  const field = f => ev(`(()=>{const r=document.querySelector('[data-f="${f}"]').getBoundingClientRect();return [r.x+30,r.y+r.height/2]})()`), arrow = async k => { const c = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37 }[k]; for (const t of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type: t, key: k, code: k, windowsVirtualKeyCode: c }); await wait(40); };
  await fresh(); await dbl(600, 150); await type('top'); await paste(600, 150); await type('bottom'); await key('Enter'); await type('second line');
  ok('writing continues below the picture', await card() === 'top|bottom\nsecond line', await card());
  await paste(600, 150); await type('very bottom'); ok('second picture at the caret', await card() === 'top|bottom\nsecond line|very bottom', await card()); await key('Escape'); await shot('8-below.png');
  ok('order: text, picture, text', await ev('(()=>{const y=[...nodes.get(els[0].id).children].map(n=>n.getBoundingClientRect().y);return y.length===5&&y.every((v,i)=>!i||v>y[i-1])})()'));
  await dbl(...await field('after:0')); await type('!'); await key('Escape'); ok('double-click on the text below the picture', await card() === 'top|bottom\nsecond line!|very bottom', await card());
  await ev('startEdit(els[0],"text")'); await arrow('ArrowDown'); await type('A'); await arrow('ArrowLeft'); await arrow('ArrowUp'); await type('B'); await key('Escape');
  ok('arrow keys jump across the picture', await card() === 'topB|Abottom\nsecond line!|very bottom', await card());
  ok('text below pictures is shared', await ev('toText(els)') === 'topB\nAbottom\nsecond line!\nvery bottom' && await ev('toPng(els).then(u=>u.length)') > 5000);
  await ev('sel=new Set([els[0].id]);takeOut(els[0],0)'); ok('taking out keeps the text', await card() === 'topB\nAbottom\nsecond line!|very bottom' && await state() === 'note1,image', await card());
  await fresh(); await dbl(600, 150); await type('one'); for (let i = 0; i < 4; i++) await key('Enter'); await type('two'); await key('Escape'); await paste(200, 600); await drag(200, 600, ...await ev('(()=>{const r=document.querySelector("[data-f=text]").getBoundingClientRect();return [r.x+40,r.y+r.height/2]})()'));
  ok('picture dropped between two lines', await card() === 'one|two', await card()); 
  await fresh(); await dbl(600, 150); await type('x'); await key('Escape'); await paste(200, 600); await drag(200, 600, ...await mid()); await key('Escape'); await wait(400); await click(...await field('after:0')); await type('typed'); await key('Escape'); ok('one click below the picture is enough to write', await card() === 'x|typed', await card());
  await fresh(); await tool('todo'); await click(600, 150); await type('List'); await key('Escape'); await paste(600, 160); await wait(400); await click(...await field('after:0')); await type('added'); await key('Enter'); await type('more'); await key('Escape'); ok('below a picture in a list', await card() === 'List|added\nmore' && await ev('els[0].items.length') === 1, await card());
  // After switching windows in the middle of a gesture, everything has to continue
  await fresh(); await dbl(600, 200); await type('gone'); await key('Escape'); await mouse('mousePressed', 600, 200); await mouse('mouseMoved', 640, 220); await ev('dispatchEvent(new Event("blur"));1'); ok('switching windows ends the gesture', await ev('gesture===null'));
  await mouse('mouseReleased', 640, 220); await dbl(300, 400); await type('here'); await key('Escape'); ok('writing works afterwards', await ev('els.map(e=>e.text).join()') === 'gone,here', await ev('els.map(e=>e.text).join()'));
  await dbl(900, 800); for (let i = 0; i < 12; i++) await key('Enter'); await type('End'); await key('Escape'); ok('long note at the bottom edge moves nothing', await ev('view.scrollTop===0 && v.y<400'), await ev('view.scrollTop'));
  const before2 = await ev('els.length'); await dbl(250, 700); await type('right here'); const q = await ev('(()=>{const r=nodes.get(els.at(-1).id).getBoundingClientRect();return r.left<250&&r.right>250&&r.top<700&&r.bottom>700})()'); await key('Escape'); ok('new note lies below the mouse', q && await ev('els.length') === before2 + 1);
  // Every text of the interface, in the language of the app
  const lang = await ev('wb.lang'), words = await ev('[document.body.innerText,...[...document.querySelectorAll("[title],[aria-label]")].map(n=>n.title+" "+n.getAttribute("aria-label")),document.querySelector("#empty").textContent,document.querySelector("#share").textContent,document.querySelector("#boards").textContent].join(" ")');
  ok('interface language is ' + lang, lang === (process.env.WB_LANG || 'en') && (lang === 'de' ? /Auswahl/.test(words) && /Zieh ein Bild/.test(words) && !/Show boards|Copy notes|Drag a picture/.test(words) : /Select/.test(words) && !/[äöüß]|Strg|Bild|Weitergeben/i.test(words)), words);
  await send('Emulation.setDeviceMetricsOverride', { width: 760, height: 500, deviceScaleFactor: 1, mobile: false }); await wait(200); await shot('6-small.png');
  ok('no script errors', !errors.length, errors.join('\n'));
} catch (e) { fails++; console.log('ABORTED', e.stack, errors.join('\n')); await shot('aborted.png').catch(() => { }); }
await stop(); if (proc.exitCode === null) proc.kill();
console.log(fails ? `${fails} failed` : 'All passed'); process.exit(fails ? 1 : 0);

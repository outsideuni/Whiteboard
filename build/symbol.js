// Erzeugt app/icon.ico aus symbol.svg. Aufruf: electron.exe build/symbol.js
const { app, BrowserWindow } = require('electron'), fs = require('fs'), path = require('path');
app.setPath('userData', path.join(require('os').tmpdir(), 'wb-symbol'));
app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(__dirname, 'symbol.svg')).toString('base64');
  const w = new BrowserWindow({ show: false });
  await w.loadURL('data:text/html,<p>');
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const urls = await w.webContents.executeJavaScript(`(async()=>{const i=new Image();i.src='data:image/svg+xml;base64,${svg}';await i.decode();
    return ${JSON.stringify(sizes)}.map(s=>{const c=document.createElement('canvas');c.width=c.height=s;const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(i,0,0,s,s);return c.toDataURL()})})()`);
  const png = urls.map(u => Buffer.from(u.split(',')[1], 'base64')), head = Buffer.alloc(6 + 16 * png.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(png.length, 4);
  let off = head.length;
  png.forEach((b, i) => { const p = 6 + 16 * i; head[p] = head[p + 1] = sizes[i] % 256; head.writeUInt16LE(1, p + 4); head.writeUInt16LE(32, p + 6); head.writeUInt32LE(b.length, p + 8); head.writeUInt32LE(off, p + 12); off += b.length; });
  fs.writeFileSync(path.join(__dirname, '..', 'app', 'icon.ico'), Buffer.concat([head, ...png]));
  app.quit();
});

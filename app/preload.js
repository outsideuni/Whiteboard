const { contextBridge, ipcRenderer: ipc } = require('electron');

contextBridge.exposeInMainWorld('wb', {
  lang: process.argv.includes('--wb-lang=de') ? 'de' : 'en',
  list: () => ipc.invoke('boards:list'),
  read: id => ipc.invoke('boards:read', id),
  write: b => ipc.invoke('boards:write', b),
  writeSync: b => ipc.sendSync('boards:write-sync', b),
  trash: (id, name) => ipc.invoke('boards:trash', id, name),
  saveImage: (id, ext, bytes) => ipc.invoke('image:save', id, ext, bytes),
  fetchImage: url => ipc.invoke('image:fetch', url),
  exportSave: (name, bytes) => ipc.invoke('export:save', name, bytes),
  copyImage: bytes => ipc.invoke('export:copy-image', bytes),
  copyText: t => ipc.invoke('export:copy-text', t),
  focus: () => ipc.send('focus'),
  theme: dark => ipc.send('theme', dark)
});

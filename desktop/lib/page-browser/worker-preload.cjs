// Loaded by the engine into our extension's worker, never into a page: the private channel between that worker and the page browser's process (process.js). Signals that come before the worker listens are kept.
const {contextBridge, ipcRenderer} = require('electron');
let hear = null;
const early = [];
ipcRenderer.on('page-signal', (_event, name, detail) => { if (hear) hear(name, detail); else early.push([name, detail]); });
contextBridge.exposeInMainWorld('jobadabraPage', {
  ask: (what, value) => ipcRenderer.invoke('page-ask', what, value),
  listen: fn => { hear = fn; for (const [name, detail] of early.splice(0)) fn(name, detail); },
});

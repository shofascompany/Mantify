// What the web app may ask of the Windows app (src/lib/native.js uses it).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mantifyDesktop', {
  version: process.argv.find((a) => a.startsWith('--mantify-version='))?.split('=')[1] || '',
  /** Opens a page in your own browser (for logging in). */
  openBrowser: (url) => ipcRenderer.invoke('open-browser', url),
  /** The link this app was opened with, if a browser sent somebody back. */
  launchUrl: () => ipcRenderer.invoke('launch-url'),
  /** Newer versions (updates.js). */
  updates: {
    state: () => ipcRenderer.invoke('update-state'),
    look: () => ipcRenderer.invoke('update-look'),
    install: () => ipcRenderer.invoke('update-install'),
    onState: (fn) => ipcRenderer.on('update', (_, s) => fn(s)),
  },
  onReturn: (fn) => ipcRenderer.on('return', (_, url) => fn(url)),
});

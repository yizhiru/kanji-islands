const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('islands', {
  localSpeechStatus: () => ipcRenderer.invoke('speech:status'),
  localSpeechSizes: () => ipcRenderer.invoke('speech:sizes'),
  removeLocalSpeech: (engine) => ipcRenderer.invoke('speech:remove', engine),
  warmLocalSpeech: (engine) => ipcRenderer.invoke('speech:warmup', engine),
  synthesizeLocal: (engine, text, style) =>
    ipcRenderer.invoke('speech:synthesize', engine, text, style),
  onLocalSpeechStatus: (callback) => {
    const listener = (_event, engine, state) => callback(engine, state);
    ipcRenderer.on('speech:changed', listener);
    return () => ipcRenderer.removeListener('speech:changed', listener);
  },
  copyText: (text) => ipcRenderer.invoke('clipboard:copy', text),
});

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("neontripDesktop", Object.freeze({
  isMacPilot: true,
  platform: process.platform,
  notifyIncomingCall: (call) => ipcRenderer.send("neontrip:incoming-call", call),
  closeIncomingCall: (id) => ipcRenderer.send("neontrip:close-incoming-call", id),
  onIncomingCall: (callback) => {
    const listener = (_event, call) => callback(call);
    ipcRenderer.on("neontrip:incoming-focus", listener);
    return () => ipcRenderer.removeListener("neontrip:incoming-focus", listener);
  },
}));

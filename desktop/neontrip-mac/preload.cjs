const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("neontripDesktop", Object.freeze({
  isMacPilot: true,
  platform: process.platform,
}));

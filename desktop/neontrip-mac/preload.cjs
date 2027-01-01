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

// Observe the existing SIP sender only. No extra capture, audio processing or IPC.
function installMicMeter() {
  const proto = RTCPeerConnection.prototype;
  const original = proto.addTrack;
  proto.addTrack = function (...args) {
    const sender = Reflect.apply(original, this, args);
    try {
      if (sender.track?.kind === "audio") watch(this, sender);
    } catch { /* Diagnostics must never interrupt SIP setup. */ }
    return sender;
  };

  function watch(pc, sender) {
    const panel = document.createElement("aside");
    panel.setAttribute("aria-label", "Mikrofon und Übertragung");
    panel.style.cssText = "position:fixed;bottom:16px;left:16px;z-index:2147483645;width:min(292px,calc(100vw - 150px));padding:14px 16px;border:1px solid #d5e2db;border-radius:16px;background:white;color:#193e30;box-shadow:0 6px 24px #132f241f;font:13px -apple-system,sans-serif;pointer-events:none";
    const title = document.createElement("strong");
    const bar = document.createElement("progress");
    bar.max = 100;
    bar.value = 0;
    bar.setAttribute("aria-label", "Mikrofonpegel");
    bar.style.cssText = "display:block;width:100%;height:12px;margin:7px 0;accent-color:#207852";
    const detail = document.createElement("div");
    panel.append(title, bar, detail);
    let timer, pending = false, previous, lastSent = 0, lastSound = 0;
    let peak = 0, packets = 0, ended = false;
    function finish() {
      if (ended) return;
      ended = true;
      clearInterval(timer);
      pc.removeEventListener("connectionstatechange", onState);
      window.removeEventListener("pagehide", finish);
      if (!panel.isConnected) return;
      panel.remove();
      if (!previous) return;
      document.querySelector("#ops-mic-summary")?.remove();
      panel.id = "ops-mic-summary";
      title.textContent = "Letztes Gespräch · Mikrofon";
      bar.remove();
      detail.textContent = "Spitze " + (peak ? Math.round(20 * Math.log10(peak)) + " dBFS" : "–") + " · " + packets + " Pakete gesendet";
      document.body.append(panel);
      setTimeout(() => panel.remove(), 30000);
    }
    function onState() {
      if (["closed", "failed"].includes(pc.connectionState)) finish();
    }
    async function update() {
      onState();
      if (ended || pending) return;
      if (!sender.track || sender.track.readyState === "ended") return finish();
      if (!document.body || !document.querySelector('[aria-label="OPS Telefon"]')) return;
      if (!panel.isConnected) {
        document.querySelector("#ops-mic-summary")?.remove();
        document.body.append(panel);
      }
      pending = true;
      try {
        const stats = await sender.getStats();
        if (ended) return;
        const values = Array.from(stats.values());
        const out = values.find(s => s.type === "outbound-rtp" && s.kind === "audio");
        const source = stats.get(out?.mediaSourceId) || values.find(s => s.type === "media-source" && s.kind === "audio");
        const now = performance.now();
        const muted = !sender.track?.enabled || sender.track.muted;
        const level = muted ? 0 : source?.audioLevel;
        const db = level > 0 ? 20 * Math.log10(level) : -Infinity;
        peak = Math.max(peak, level || 0);
        if (db > -50) lastSound = now;
        bar.value = Math.max(0, (db + 60) * 100 / 60);
        title.textContent = "Mikrofon · " + (muted ? "stumm" : level == null ? "Pegel fehlt" :
          lastSound && now - lastSound < 1500 ? "Signal" : "kein deutliches Signal");
        if (out) {
          packets = out.packetsSent;
          if (previous && packets > previous.packetsSent) lastSent = now;
          previous = out;
        }
        const sending = lastSent && now - lastSent < 1500;
        detail.textContent = pc.connectionState !== "connected" ? "Verbindung wird aufgebaut …" :
          !out ? "Sendestatistik fehlt" : sending ? "Audio wird gesendet · " + packets + " Pakete" : "Warte auf Audiopakete";
        detail.style.color = sending && !muted ? "#207852" : "#96521b";
      } catch {
        if (!ended) detail.textContent = "Messung nicht verfügbar";
      } finally { pending = false; }
    }
    pc.addEventListener("connectionstatechange", onState);
    window.addEventListener("pagehide", finish, { once: true });
    timer = setInterval(update, 160);
    void update();
  }
}

if (location.origin === "https://ops.neontrip.de" && location.pathname === "/ops/voice-copilot" &&
    process.isMainFrame && !process.argv.includes("--simulate-call")) {
  contextBridge.executeInMainWorld({ func: installMicMeter });
}

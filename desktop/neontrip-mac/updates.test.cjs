const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { createUpdates } = require("./updates.cjs");
const { manifest } = require("./release.cjs");

function fixture(t, enabled = true) {
  const events = [];
  const autoUpdater = new EventEmitter();
  autoUpdater.setFeedURL = feed => events.push(feed);
  autoUpdater.checkForUpdates = () => events.push("check");
  class Notification {
    static isSupported() { return true; }
    show() { events.push("notice"); }
  }
  const menu = createUpdates({
    autoUpdater, Notification, app: { getVersion: () => "0.1.0" },
    dialog: { showMessageBox: msg => events.push(msg.message) },
  }, () => {}, enabled);
  return { menu, events, autoUpdater };
}
test("Pilot ohne Netzwerk", t => {
  const { menu, events } = fixture(t, false);
  menu()[1].click();
  assert.deepEqual(events, ["Lokaler Testbuild · Updates inaktiv"]);
});
test("Automatische Prüfung, nur ein Download, keine Neustartaktion", t => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { menu, events, autoUpdater } = fixture(t);
  t.mock.timers.tick(15000);
  assert.equal(events[0].url, "https://ops.neontrip.de/telefonie/mac/" + process.arch + "/releases.json");
  assert.equal(events[0].serverType, "json");
  autoUpdater.emit("update-available");
  assert.equal(menu()[1].enabled, false);
  menu()[1].click();
  autoUpdater.emit("update-downloaded");
  t.mock.timers.tick(14400000);
  assert.deepEqual(events.slice(1), ["check", "notice"]);
  assert.match(menu()[0].label, /beim Beenden/);
});
test("Fehler anzeigen, später erneut prüfen", t => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { menu, events, autoUpdater } = fixture(t);
  menu()[1].click();
  autoUpdater.emit("error", new Error("offline"));
  assert.match(events.at(-1), /fehlgeschlagen/);
  t.mock.timers.tick(15000);
  autoUpdater.emit("update-not-available");
  t.mock.timers.tick(14400000);
  assert.equal(events.filter(x => x === "check").length, 3);
  autoUpdater.emit("update-not-available");
  assert.match(menu()[0].label, /neuesten Stand/);
});
test("Getrennte Updatepakete für beide Architekturen", () => {
  for (const arch of ["arm64", "x64"]) {
    const feed = manifest(arch, "test.zip", Buffer.from("abc"));
    const item = feed.releases[0].updateTo;
    assert.equal(item.version, feed.currentRelease);
    assert.ok(item.url.endsWith("/" + arch + "/test.zip"));
    assert.equal(item.size, 3);
    assert.equal(item.sha256, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  }
});

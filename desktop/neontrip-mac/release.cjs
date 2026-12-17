const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { base } = require("./updates.cjs");
const { version, build } = require("./package.json");

function manifest(arch, zip, bytes) {
  const updateTo = {
    version, name: version, pub_date: new Date().toISOString(),
    url: base + "/" + arch + "/" + zip, size: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
  return { currentRelease: version, releases: [{ version, updateTo }] };
}

async function release(arch) {
  if (process.platform !== "darwin" || !["arm64", "x64"].includes(arch))
    throw new Error("Auf dem Mac mit -- arm64 oder -- x64 aufrufen.");
  const team = process.env.NEONTRIP_TEAM_ID;
  if (!/^[A-Z0-9]{10}$/.test(team || "") ||
      !execFileSync("security", ["find-identity", "-v", "-p", "codesigning"], { encoding: "utf8" })
        .split("\n").some(line => line.includes('"Developer ID Application: ') && line.includes("(" + team + ")")))
    throw new Error("Developer ID Application für NEONTRIP_TEAM_ID fehlt.");
  const run = (tool, ...args) => execFileSync(tool, args, { stdio: "inherit" });
  const { build: pack, Platform, Arch } = require("electron-builder");
  const out = "dist/release-" + arch;
  const dir = out + "/" + arch;
  const zip = "NEONTRIP-Telefonie-" + version + "-" + arch + ".zip";
  if (fs.existsSync(dir)) throw new Error("Vorhandene Auslieferung zuerst archivieren.");
  await pack({
    targets: Platform.MAC.createTarget("dir", Arch[arch]), publish: "never",
    config: {
      directories: { output: out }, forceCodeSigning: true,
      extraMetadata: { neontripRelease: true },
      mac: { identity: team, hardenedRuntime: true, notarize: false,
        entitlements: "entitlements.mac.plist", entitlementsInherit: "entitlements.mac.plist",
        extendInfo: { NSMicrophoneUsageDescription: "Für deine Telefonate in NEONTRIP." } },
    },
  });
  const app = out + (arch === "arm64" ? "/mac-arm64/" : "/mac/") + build.productName + ".app";
  run("codesign", "--verify", "--deep", "--strict", "-R=anchor apple generic and certificate leaf[subject.OU] = \"" + team + "\" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and identifier \"" + build.appId + "\"", app);
  const archive = file => run("ditto", "-c", "-k", "--keepParent", app, file);
  const submission = out + "/submission.zip";
  archive(submission);
  run("xcrun", "notarytool", "submit", submission, "--keychain-profile", "neontrip-notary", "--wait");
  run("xcrun", "stapler", "staple", app);
  run("xcrun", "stapler", "validate", app);
  run("spctl", "--assess", "--type", "execute", app);
  fs.mkdirSync(dir);
  archive(dir + "/" + zip);
  const feed = manifest(arch, zip, fs.readFileSync(dir + "/" + zip));
  fs.writeFileSync(dir + "/releases.json", JSON.stringify(feed, null, 2));
}
if (require.main === module) release(process.argv[2]).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
module.exports = { manifest };

import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import path from "node:path";

export type PrintJobResult = "dispatching" | "submitted" | "printed" | "retryable_error" | "uncertain";

export class PrintInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PrintInputError";
  }
}

export function formatOperationalError(error: unknown) {
  const message = error instanceof Error ? error.message : error ? String(error) : "unknown";
  let candidate: unknown = error;
  for (let depth = 0; depth < 3 && candidate && typeof candidate === "object"; depth += 1) {
    const code = String((candidate as { code?: unknown }).code || "");
    if (/^[A-Z][A-Z0-9_]{1,63}$/.test(code)) return `${message} (${code})`.slice(0, 500);
    candidate = (candidate as { cause?: unknown }).cause;
  }
  return message.slice(0, 500);
}

export function validatePrintWorkerId(value: string) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{2,95}$/.test(value)) throw new PrintInputError("Ungueltige Print-Worker-ID.");
  return value;
}

export function validatePrinterKey(value: string) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value)) throw new PrintInputError("Ungueltiger logischer Druckerschluessel.");
  return value;
}

export function validateCupsName(value: string) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value)) throw new PrintInputError("Ungueltiger CUPS-Druckername.");
  return value;
}

export function validatePrintMedia(value: string) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value)) throw new PrintInputError("Ungueltiges CUPS-Medium.");
  return value;
}

const APPROVED_LOCAL_PRINTER_MAPPINGS = {
  "shipping-a6": { cupsPrinter: "Brother_QL_1110NWB", media: "4x6" },
  "shipping-a4-delivery-note": { cupsPrinter: "HP_Color_LaserJet_Pro_MFP_3302", media: "A4" },
} as const;

export function validateApprovedArrivalPrinterMapping(input: { printerKey: string; cupsPrinter: string; media: string }) {
  const printerKey = validatePrinterKey(input.printerKey);
  const cupsPrinter = validateCupsName(input.cupsPrinter);
  const media = validatePrintMedia(input.media);
  const approved = APPROVED_LOCAL_PRINTER_MAPPINGS[printerKey as keyof typeof APPROVED_LOCAL_PRINTER_MAPPINGS];
  if (!approved || approved.cupsPrinter !== cupsPrinter || approved.media !== media) {
    throw new PrintInputError("Logischer Drucker, physische CUPS-Queue und Medium entsprechen nicht der freigegebenen Zuordnung.");
  }
  return { printerKey, cupsPrinter, media };
}

export async function readBoundedResponseBytes(response: Response, maximumBytes: number) {
  const declaredLength = Number(response.headers.get("content-length") || 0);
  if (declaredLength > maximumBytes) throw new PrintInputError("Antwort ist groesser als erlaubt.");
  if (!response.body) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  const reader = response.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > maximumBytes) {
        await reader.cancel();
        throw new PrintInputError("Antwort ist groesser als erlaubt.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function readBoundedJson<T>(request: Request, maximumBytes = 4096): Promise<T> {
  const contentType = String(request.headers.get("content-type") || "").split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") throw new PrintInputError("Content-Type muss application/json sein.");
  const response = new Response(request.body, { headers: request.headers });
  const bytes = await readBoundedResponseBytes(response, maximumBytes);
  try {
    const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    return parsed as T;
  } catch {
    throw new PrintInputError("Ungueltiger JSON-Request.");
  }
}

export function assertPrintPdf(bytes: Uint8Array, expectedSha256: string) {
  if (bytes.byteLength < 100 || bytes.byteLength > 10 * 1024 * 1024) throw new Error("Druck-PDF hat eine ungueltige Groesse.");
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") throw new Error("Druckdatei ist kein PDF.");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (!/^[0-9a-f]{64}$/.test(expectedSha256) || sha256 !== expectedSha256) throw new Error("Druck-PDF-Pruefsumme stimmt nicht.");
  return sha256;
}

export function parseCupsJobId(output: string) {
  const normalized = output.replace(/[\u2010-\u2015\u2212]/g, "-");
  const matches = normalized.match(/[A-Za-z0-9][A-Za-z0-9_.-]{0,127}-\d+/g) || [];
  const jobId = matches.at(-1) || null;
  if (!jobId) throw new Error("CUPS lieferte keine auswertbare Job-ID.");
  return jobId;
}

export function cupsSupportsMedia(output: string, media: string) {
  const pageSize = output
    .split(/\r?\n/)
    .find((line) => line.startsWith("PageSize/") || line.startsWith("media/"));
  if (!pageSize) return false;
  const values = pageSize.slice(pageSize.indexOf(":") + 1)
    .trim()
    .split(/\s+/)
    .map((value) => value.replace(/^\*/, ""));
  return values.includes(media);
}

export type ProcessResult = { exitCode: number; stdout: string; stderr: string };
export type ProcessRunner = (command: string, args: string[], timeoutMs?: number) => Promise<ProcessResult>;

export const runBoundedProcess: ProcessRunner = (command, args, timeoutMs = 30_000) => new Promise((resolve, reject) => {
  const child = spawn(command, args, { shell: false, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  // CUPS lists completed jobs newest-first. Preserve the beginning so recent jobs
  // remain visible after the local history grows beyond the output limit.
  const append = (current: string, value: Buffer) => current.length >= 16_000
    ? current
    : `${current}${value.toString("utf8")}`.slice(0, 16_000);
  child.stdout.on("data", (chunk: Buffer) => { stdout = append(stdout, chunk); });
  child.stderr.on("data", (chunk: Buffer) => { stderr = append(stderr, chunk); });
  child.on("error", reject);
  const timer = setTimeout(() => {
    child.kill("SIGKILL");
    reject(new Error(`${command} Zeitlimit ueberschritten.`));
  }, timeoutMs);
  child.on("close", (code) => {
    clearTimeout(timer);
    resolve({ exitCode: code ?? 1, stdout, stderr });
  });
});

export function createCupsPrinter(input: {
  cupsPrinter: string;
  media: string;
  runner?: ProcessRunner;
}) {
  const cupsPrinter = validateCupsName(input.cupsPrinter);
  const media = validatePrintMedia(input.media);
  const runner = input.runner || runBoundedProcess;
  return {
    async readyForClaim() {
      if (cupsPrinter !== "Brother_QL_1110NWB") return true;
      // The local CUPS queue can be idle while the physical device is stopped.
      const configured = await runner("lpstat", ["-v", cupsPrinter]);
      const uris = configured.stdout.match(/ipps?:\/\/[^\s]+/g);
      if (configured.exitCode !== 0 || uris?.length !== 1) return false;
      const device = new URL(uris[0]);
      if (device.username || device.password || device.search || device.hash) return false;
      const response = await runner("ipptool", ["-T", "8", "-t", "-v", device.href,
        "/usr/share/cups/ipptool/get-printer-attributes.test"]);
      if (response.exitCode !== 0) return false;
      const lines = response.stdout.split(/\r?\n/).map(line => line.trim());
      const matches = (name: string, value: string) => {
        const rows = lines.filter(line => line.startsWith(name + " "));
        return rows.length === 1 && rows[0].endsWith(" = " + value);
      };
      return matches("status-code", "successful-ok (successful-ok)") && matches("printer-state", "idle")
        && matches("printer-state-reasons", "none") && matches("queued-job-count", "0");
    },
    async selfTest() {
      const [printer, options, ipp] = await Promise.all([
        runner("lpstat", ["-p", cupsPrinter]),
        runner("lpoptions", ["-p", cupsPrinter, "-l"]),
        runner("ipptool", ["-t", "-v", `ipp://localhost/printers/${cupsPrinter}`,
          "/usr/share/cups/ipptool/get-printer-attributes.test"]),
      ]);
      if (printer.exitCode !== 0 || options.exitCode !== 0 || ipp.exitCode !== 0) throw new Error("CUPS oder der konfigurierte Drucker ist nicht bereit.");
      if (!cupsSupportsMedia(options.stdout, media)) throw new Error("Der konfigurierte CUPS-Drucker bietet das freigegebene Medium nicht an.");
    },
    async submit(pdfPath: string) {
      const result = await runner("lp", ["-d", cupsPrinter, "-o", `media=${media}`, "-o", "sides=one-sided", pdfPath]);
      if (result.exitCode !== 0) throw new Error(`CUPS-Druckauftrag abgelehnt: ${(result.stderr || result.stdout).trim().slice(0, 500)}`);
      return parseCupsJobId(`${result.stdout}\n${result.stderr}`);
    },
    async isCompleted(cupsJobId: string) {
      const prefix = `${cupsPrinter}-`;
      const id = cupsJobId.startsWith(prefix) ? cupsJobId.slice(prefix.length) : "";
      if (!/^[1-9][0-9]{0,9}$/.test(id)) throw new PrintInputError("CUPS-Job-ID passt nicht zur konfigurierten Queue.");
      // `lpstat -W completed` also lists canceled/aborted jobs. Read this exact
      // job's IPP receipt instead; missing/ambiguous evidence never confirms output.
      const result = cupsPrinter === "Brother_QL_1110NWB"
        ? await readBrotherJob(runner, `ipp://localhost/jobs/${id}`)
        : await runner("ipptool", ["-t", "-v", `ipp://localhost/jobs/${id}`,
          "/usr/share/cups/ipptool/get-job-attributes.test"]);
      if (result.exitCode !== 0) return false;
      const attribute = (name: string) => {
        const lines = result.stdout.split(/\r?\n/).map(line => line.trim())
          .filter(line => line.startsWith(`${name} = `));
        return lines.length === 1 ? lines[0].slice(name.length + 3) : null;
      };
      const reasons = attribute("job-state-reasons (keyword)") || attribute("job-state-reasons (1setOf keyword)");
      const sheets = attribute("job-media-sheets-completed (integer)");
      const localCompleted = attribute("status-code") === "successful-ok (successful-ok)"
        && attribute("job-id (integer)") === id
        && [`ipp://localhost/printers/${cupsPrinter}`, `ipp://localhost:631/printers/${cupsPrinter}`]
          .includes(attribute("job-printer-uri (uri)") || "")
        && attribute("job-state (enum)") === "completed"
        && !!reasons && !/error|warn|cancel|abort|fail/i.test(reasons)
        && !!sheets && /^[1-9][0-9]*$/.test(sheets);
      if (!localCompleted || cupsPrinter !== "Brother_QL_1110NWB") return localCompleted;
      // CUPS can exit successfully when the device has forgotten the job. Its
      // local PAGE accounting is therefore insufficient for this label printer.
      return hasBrotherDeviceReceipt(runner, cupsPrinter, attribute("job-name (nameWithoutLanguage)"));
    },
  };
}


async function hasBrotherDeviceReceipt(runner: ProcessRunner, cupsPrinter: string, jobName: string | null) {
  if (!jobName) return false;
  const value = (text: string, name: string) => {
    const responseStart = text.indexOf("status-code =");
    if (responseStart >= 0) text = text.slice(responseStart);
    const matches = text.split(/\r?\n/).map(line => line.trim()).filter(line => line.startsWith(`${name} = `));
    return matches.length === 1 ? matches[0].slice(name.length + 3) : null;
  };
  const successful = (result: Awaited<ReturnType<ProcessRunner>>) => result.stdout.length < 16_000
    && [0, 1].includes(result.exitCode)
    && ["successful-ok (successful-ok)", "successful-ok-ignored-or-substituted-attributes (successful-ok-ignored-or-substituted-attributes)"]
      .includes(value(result.stdout, "status-code") || "");
  try {
    const configured = await runner("lpstat", ["-v", cupsPrinter]);
    if (configured.exitCode !== 0) return false;
    const uris = configured.stdout.match(/ipps?:\/\/[^\s]+/g);
    if (uris?.length !== 1) return false;
    const device = new URL(uris[0]);
    if (device.username || device.password || device.search || device.hash) return false;
    const history = await runner("ipptool", ["-T", "10", "-t", "-v", device.href,
      "/usr/share/cups/ipptool/get-completed-jobs.test"]);
    if (!successful(history)) return false;
    const jobs = history.stdout.split(/(?=^\s*job-id \(integer\) = )/m).slice(1);
    const matching = jobs.filter(job => value(job, "job-name (nameWithoutLanguage)") === jobName);
    if (matching.length !== 1) return false;
    const id = value(matching[0], "job-id (integer)");
    const uri = value(matching[0], "job-uri (uri)");
    if (!id || !/^[1-9][0-9]*$/.test(id) || !uri) return false;
    const jobUri = new URL(uri);
    if (jobUri.protocol !== device.protocol || jobUri.hostname !== device.hostname
      || (jobUri.port || "631") !== (device.port || "631")
      || jobUri.username || jobUri.password || jobUri.search || jobUri.hash
      || jobUri.pathname !== `${device.pathname.replace(/\/$/, "")}/job-${id}`) return false;
    const receipt = await readBrotherJob(runner, device.href, id);
    if (!successful(receipt)) return false;
    const pages = value(receipt.stdout, "job-impressions-completed (integer)");
    const confirmed = value(receipt.stdout, "job-id (integer)") === id
      && value(receipt.stdout, "job-uri (uri)") === uri
      && value(receipt.stdout, "job-name (nameWithoutLanguage)") === jobName
      && value(receipt.stdout, "job-state (enum)") === "completed"
      && value(receipt.stdout, "job-state-reasons (keyword)") === "job-completed-successfully"
      && !!pages && /^[1-9][0-9]*$/.test(pages);
    if (confirmed) process.stdout.write(`device_print_receipt ${JSON.stringify({ printer: cupsPrinter, deviceJobId: id, jobName, impressions: Number(pages), state: "completed" })}\n`);
    return confirmed;
  } catch {
    // Missing device evidence stays pending; never re-submit from confirmation.
    return false;
  }
}


async function readBrotherJob(runner: ProcessRunner, uri: string, deviceJobId?: string) {
  const directory = await mkdtemp(path.join(tmpdir(), "neontrip-print-receipt-"));
  try {
    const testPath = path.join(directory, "device-job.test");
    // CUPS hides the job name unless its owner is supplied. Brother expects
    // job-id on the printer endpoint instead of a POST to its returned job URI.
    await writeFile(testPath, `{
OPERATION Get-Job-Attributes
GROUP operation-attributes-tag
ATTR charset attributes-charset utf-8
ATTR language attributes-natural-language en
ATTR uri ${deviceJobId ? "printer-uri" : "job-uri"} $uri
ATTR name requesting-user-name $owner
${deviceJobId ? "ATTR integer job-id $jobid" : ""}
STATUS successful-ok
STATUS successful-ok-ignored-or-substituted-attributes
}`, { mode: 0o600 });
    return await runner("ipptool", ["-T", "10", "-t", "-v", "-d", `owner=${userInfo().username}`,
      ...(deviceJobId ? ["-d", `jobid=${deviceJobId}`] : []), uri, testPath]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

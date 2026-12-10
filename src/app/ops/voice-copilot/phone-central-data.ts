import {parsePhoneNumberFromString} from "libphonenumber-js/core";
import metadata from "libphonenumber-js/metadata.min.json";

export function dialPhoneNumber(value: string) {
  if (!/^[+\d\s()./-]+$/.test(value)) return null;
  const normalized = value.trim().replace(/^00/, "+");
  const phone = parsePhoneNumberFromString(normalized, "DE", metadata);
  return phone?.isPossible() ? phone.number : null;
}

export async function readPhoneCentralResponse<T>(response: Response, fallback: string): Promise<T> {
  // Proxies can return HTML even while the Ops session is valid.
  if (response.status === 401) throw new Error("Deine Sitzung ist abgelaufen. Bitte öffne die Seite erneut.");
  const data = await response.json().catch(() => null);
  if (response.status === 409 && data?.ok === false && Array.isArray(data.issues) && data.issues.includes("revision_conflict")) throw new Error("Dieser Eintrag wurde inzwischen geändert. Bitte aktualisieren und den aktuellen Stand vor einer weiteren Änderung prüfen.");
  if (!response.ok || !data || data.ok !== true) throw new Error(fallback);
  return data as T;
}

// A brief upstream outage must not leave the directory stuck until a manual reload.
// Only this read is retried; session/validation errors and cancelled searches are not.
export async function fetchPhoneDirectory<T>(url: string, signal: AbortSignal): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    signal.throwIfAborted();
    let response: Response;
    try {
      response = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      });
    } catch (error) {
      if (signal.aborted || attempt === 1) throw error;
      continue;
    }
    if (attempt === 0 && [500, 502, 503, 504].includes(response.status)) {
      await response.body?.cancel();
      continue;
    }
    return readPhoneCentralResponse<T>(response, "Kunden konnten nicht geladen werden. Bitte versuche es erneut.");
  }
  throw new Error("Kunden konnten nicht geladen werden.");
}

// Only reads may recover automatically. Writes and dial requests are never replayed.
export async function fetchPhoneRead<T>(url: string, signal: AbortSignal, timeoutMs = 15000): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    signal.throwIfAborted();
    let response: Response;
    try {
      response = await fetch(url, {cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])});
    } catch (error) {
      if (signal.aborted || attempt === 1) throw error;
      continue;
    }
    if (attempt === 0 && [500, 502, 503, 504].includes(response.status)) {
      await response.body?.cancel();
      continue;
    }
    if (!response.ok) throw new Error(response.status === 401 ? "Sitzung abgelaufen." : "Laden fehlgeschlagen.");
    const data = await response.json();
    signal.throwIfAborted();
    return data as T;
  }
  throw new Error("Laden fehlgeschlagen.");
}

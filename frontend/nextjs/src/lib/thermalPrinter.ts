/**
 * Direct printing to a USB / Bluetooth thermal printer from the browser using the Web Serial API
 * (Chrome / Edge on desktop). A paired Bluetooth printer shows up as a serial port, so no driver or
 * print dialog is involved: raw ESC/POS bytes go straight to the printer.
 */
export type PrinterMode = "agent" | "thermal" | "rawbt" | "browser";
/** colsSet: the width was chosen on purpose; otherwise a stale 48 from the old default is read as 32 */
export type PrinterPrefs = { mode: PrinterMode; cols: 32 | 48; agentUrl: string; colsSet?: boolean };

const KEY = "fg_kot_printer";
export const DEFAULT_AGENT_URL = "http://127.0.0.1:9101";
// The BT-583 (and most small Bluetooth bill printers) fit 32 characters per line
const DEFAULTS: PrinterPrefs = { mode: "browser", cols: 32, agentUrl: DEFAULT_AGENT_URL };

export function getPrinterPrefs(): PrinterPrefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = { ...DEFAULTS, ...JSON.parse(raw) } as PrinterPrefs;
      if (!p.colsSet) p.cols = 32;
      return p;
    }
  } catch { /* storage unavailable */ }
  return DEFAULTS;
}

export function setPrinterPrefs(p: Partial<PrinterPrefs>) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...getPrinterPrefs(), ...p, ...(p.cols !== undefined ? { colsSet: true } : {}) })); } catch { /* ignore */ }
}

const serial = (): any => (typeof navigator === "undefined" ? undefined : (navigator as any).serial);
export const serialSupported = () => !!serial();

/** Ports this site was already allowed to use (no prompt). The most recently granted comes last. */
export async function grantedPorts(): Promise<any[]> {
  try { return (await serial()?.getPorts()) ?? []; } catch { return []; }
}

/**
 * Shows the browser's port chooser. Must be called straight from a click (user gesture).
 * Returns false if the user dismissed it.
 */
export async function choosePrinter(): Promise<boolean> {
  try {
    await serial().requestPort();
    setPrinterPrefs({ mode: "thermal" });
    return true;
  } catch (e: any) {
    if (e?.name === "NotFoundError") return false; // dismissed
    throw e;
  }
}

const CHUNK = 32;
const CHUNK_DELAY_MS = 60;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function sendToPrinter(bytes: Uint8Array): Promise<void> {
  if (!serialSupported()) throw new Error("This browser can't talk to a thermal printer. Use Chrome or Edge.");
  const ports = await grantedPorts();
  const port = ports[ports.length - 1];
  if (!port) throw new Error("No printer selected. Open Printer settings and choose your printer.");

  try {
    await port.open({ baudRate: 9600 });
  } catch (e: any) {
    if (e?.name !== "InvalidStateError") throw new Error(`Couldn't open the printer (${e?.message || e}). Is it switched on and in range?`);
    // already open: carry on
  }
  try {
    const writer = port.writable.getWriter();
    try {
      // Cheap Bluetooth printers have no flow control and a tiny buffer, so a long ticket sent at full
      // speed overflows and prints garbage: feed it in small slow chunks.
      for (let i = 0; i < bytes.length; i += CHUNK) {
        await writer.write(bytes.slice(i, i + CHUNK));
        await sleep(CHUNK_DELAY_MS);
      }
    } finally {
      writer.releaseLock();
    }
    await sleep(600); // let the last bytes leave before the link closes
  } finally {
    try { await port.close(); } catch { /* ignore */ }
  }
}

// ---- Print agent (recommended) ---------------------------------------------------------------------
// A small program on the till computer keeps the Bluetooth printer connected and reconnects when it
// drops; the browser just posts the ticket to it. See tools/printer-agent.

export type AgentStatus = { reachable: boolean; connected: boolean; error?: string };

export async function agentStatus(url = getPrinterPrefs().agentUrl): Promise<AgentStatus> {
  try {
    const r = await fetch(`${url}/status`, { signal: AbortSignal.timeout(4000) });
    const j = await r.json();
    return { reachable: true, connected: !!j.connected, error: j.error || undefined };
  } catch {
    return { reachable: false, connected: false, error: "The print agent isn't running on this computer." };
  }
}

export async function sendToAgent(bytes: Uint8Array, url = getPrinterPrefs().agentUrl): Promise<void> {
  let r: Response;
  try {
    r = await fetch(`${url}/print`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: bytes as unknown as BodyInit,
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw new Error("The print agent isn't running on this computer. Start it, then press Print KOT again.");
  }
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error ? `Printer: ${j.error}` : `The print agent returned ${r.status}`);
  }
}

// ---- RawBT (Android) -------------------------------------------------------------------------------
// The RawBT app (ru.a402d.rawbtprinter) owns the Bluetooth link to the printer and keeps it alive, so this
// works offline on Android. The ticket is handed to the app through an Android intent link.

export const isAndroid = () => typeof navigator !== "undefined" && /android/i.test(navigator.userAgent);

export function sendToRawBt(bytes: Uint8Array): void {
  if (!isAndroid()) throw new Error("RawBT printing only works on Android. Pick another print mode on this device.");
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const b64 = btoa(bin);
  window.location.href = `intent:base64,${b64}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`;
}

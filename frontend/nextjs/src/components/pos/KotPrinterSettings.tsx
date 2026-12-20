"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Printer, X, Check } from "lucide-react";
import { dialog } from "@/lib/dialog";
import { printKot } from "@/lib/printKot";
import {
  agentStatus, choosePrinter, getPrinterPrefs, grantedPorts, serialSupported, setPrinterPrefs, type AgentStatus, type PrinterMode, type PrinterPrefs,
} from "@/lib/thermalPrinter";

const chip = (active: boolean): React.CSSProperties => ({
  flex: 1, padding: "10px 12px", borderRadius: 10, cursor: "pointer", textAlign: "left",
  border: `2px solid ${active ? "var(--primary)" : "var(--component-border)"}`,
  background: active ? "var(--primary-light)" : "var(--bg-secondary)", color: "var(--text-primary)",
});
const btn: React.CSSProperties = {
  padding: "9px 14px", borderRadius: 10, border: "1px solid var(--component-border)",
  background: "var(--bg-surface)", color: "var(--text-primary)", fontWeight: 700, fontSize: 13, cursor: "pointer",
};

/** Small "Printer settings" link plus the dialog it opens. */
export default function KotPrinterSettings({ outletName, label = "Printer settings" }: { outletName?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState<PrinterPrefs>({ mode: "browser", cols: 32, agentUrl: "http://127.0.0.1:9101" });
  const [hasPort, setHasPort] = useState(false);
  const [busy, setBusy] = useState(false);
  const [agent, setAgent] = useState<AgentStatus | null>(null);

  const refresh = useCallback(async () => {
    setPrefs(getPrinterPrefs());
    setHasPort((await grantedPorts()).length > 0);
  }, []);
  useEffect(() => { refresh(); }, [refresh, open]);
  useEffect(() => {
    if (!open || prefs.mode !== "agent") return;
    let alive = true;
    const poll = async () => { const s = await agentStatus(prefs.agentUrl); if (alive) setAgent(s); };
    poll();
    const id = setInterval(poll, 3000);
    return () => { alive = false; clearInterval(id); };
  }, [open, prefs.mode, prefs.agentUrl]);

  const update = (p: Partial<PrinterPrefs>) => { setPrinterPrefs(p); setPrefs(getPrinterPrefs()); };
  const supported = serialSupported();

  const choose = async () => {
    try {
      await choosePrinter();
    } catch (e: any) {
      dialog.alert(e?.message || "Could not open the printer chooser");
    }
    refresh();
  };

  const test = async () => {
    setBusy(true);
    try {
      await printKot({
        outletName, orderRef: "TEST", table: "T1", orderType: "Dine in",
        lines: [{ qty: 2, name: "Cappuccino", note: "Less sugar" }, { qty: 1, name: "Sea Salt Caramel Mocha" }],
      });
    } catch (e: any) {
      dialog.alert(e?.message || "Test print failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} style={{ background: "none", border: 0, padding: "6px 0", color: "var(--text-secondary)", fontSize: 12, fontWeight: 600, cursor: "pointer", display: "inline-flex", gap: 6, alignItems: "center" }}>
        <Printer size={13} /> {label}
      </button>

      {open && (
        <div onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Printer settings" style={{ width: "100%", maxWidth: 460, background: "var(--bg-surface)", border: "1px solid var(--component-border)", borderRadius: "var(--radius-lg)", padding: 20, boxShadow: "var(--shadow-lg)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <div style={{ fontWeight: 800, fontSize: 16, color: "var(--text-primary)" }}>Kitchen printer</div>
              <button type="button" aria-label="Close" onClick={() => setOpen(false)} style={{ background: "none", border: 0, cursor: "pointer", color: "var(--text-secondary)" }}><X size={18} /></button>
            </div>

            <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
              {([["agent", "Print agent", "Recommended: stays connected"], ["rawbt", "Android (RawBT)", "Bluetooth, works offline"], ["thermal", "Direct (USB)", "Chrome serial port"], ["browser", "Browser print", "System print dialog"]] as [PrinterMode, string, string][]).map(([m, t, d]) => (
                <button key={m} type="button" style={chip(prefs.mode === m)} onClick={() => update({ mode: m })}>
                  <div style={{ fontWeight: 700, fontSize: 13 }}>{t}</div>
                  <div style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 2 }}>{d}</div>
                </button>
              ))}
            </div>

            {prefs.mode === "agent" && (
              <div style={{ display: "grid", gap: 10, marginBottom: 14 }}>
                <div style={{ fontSize: 13, display: "flex", gap: 8, alignItems: "center", color: agent?.connected ? "var(--success)" : agent?.reachable ? "var(--warning)" : "var(--danger)" }}>
                  <span style={{ width: 9, height: 9, borderRadius: 9, background: "currentColor" }} />
                  {agent == null ? "Checking..." : agent.connected ? "Printer connected" : agent.reachable ? `Agent running, printer not connected${agent.error ? `: ${agent.error}` : ""}` : "Print agent not running"}
                </div>
                {agent && !agent.reachable && (
                  <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                    Start the FoodGrid print agent on this computer (see <code>tools/printer-agent/README.md</code>). It keeps the Bluetooth printer connected and reconnects it automatically.
                  </div>
                )}
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ fontSize: 13, color: "var(--text-primary)", fontWeight: 600 }}>Paper width</span>
                  {([[32, "58 mm (32 col)"], [48, "80 mm (48 col)"]] as [32 | 48, string][]).map(([c, l]) => (
                    <button key={c} type="button" onClick={() => update({ cols: c })} style={{ ...btn, borderColor: prefs.cols === c ? "var(--primary)" : "var(--component-border)", background: prefs.cols === c ? "var(--primary-light)" : "var(--bg-surface)" }}>{l}</button>
                  ))}
                </div>
              </div>
            )}

            {prefs.mode === "rawbt" && (
              <div style={{ display: "grid", gap: 10, marginBottom: 14, fontSize: 13, color: "var(--text-primary)" }}>
                <ol style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
                  <li>Install <b>RawBT</b> from the Play Store.</li>
                  <li>Pair the printer in Android Bluetooth settings.</li>
                  <li>In RawBT, choose the printer (Bluetooth) and turn on auto-print / "Print without confirmation".</li>
                  <li>Press Test print. RawBT keeps the link alive and needs no internet.</li>
                </ol>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ fontWeight: 600 }}>Paper width</span>
                  {([[32, "58 mm (32 col)"], [48, "80 mm (48 col)"]] as [32 | 48, string][]).map(([c, l]) => (
                    <button key={c} type="button" onClick={() => update({ cols: c })} style={{ ...btn, borderColor: prefs.cols === c ? "var(--primary)" : "var(--component-border)", background: prefs.cols === c ? "var(--primary-light)" : "var(--bg-surface)" }}>{l}</button>
                  ))}
                </div>
              </div>
            )}

            {prefs.mode === "thermal" && (
              <div style={{ display: "grid", gap: 12, marginBottom: 14 }}>
                {!supported && (
                  <div style={{ fontSize: 13, color: "var(--danger)" }}>This browser can't connect to a thermal printer. Open FoodGrid in Chrome or Edge.</div>
                )}
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <button type="button" style={btn} onClick={choose} disabled={!supported}>{hasPort ? "Change printer" : "Choose printer"}</button>
                  <span style={{ fontSize: 12, color: hasPort ? "var(--success)" : "var(--text-secondary)", display: "inline-flex", gap: 4, alignItems: "center" }}>
                    {hasPort ? <><Check size={14} /> Printer selected</> : "Pair it in your computer's Bluetooth settings first, then choose it here."}
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ fontSize: 13, color: "var(--text-primary)", fontWeight: 600 }}>Paper width</span>
                  {([[32, "58 mm (32 col)"], [48, "80 mm (48 col)"]] as [32 | 48, string][]).map(([c, l]) => (
                    <button key={c} type="button" onClick={() => update({ cols: c })} style={{ ...btn, borderColor: prefs.cols === c ? "var(--primary)" : "var(--component-border)", background: prefs.cols === c ? "var(--primary-light)" : "var(--bg-surface)" }}>{l}</button>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" style={btn} onClick={test} disabled={busy || (prefs.mode === "thermal" && !hasPort) || (prefs.mode === "agent" && !agent?.reachable)}>{busy ? "Printing..." : "Test print"}</button>
              <button type="button" style={{ ...btn, background: "var(--primary)", color: "#fff", borderColor: "var(--primary)" }} onClick={() => setOpen(false)}>Done</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

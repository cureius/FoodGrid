/** Minimal ESC/POS ticket builder for 58mm (32 col) and 80mm (48 col) thermal printers. */
const ESC = 0x1b;
const GS = 0x1d;

/** Thermal printers speak a single-byte code page; keep to plain ASCII so nothing prints as garbage. */
export function toAscii(s: string): string {
  return s
    .replace(/₹/g, "Rs ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7e]/g, "?");
}

export function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of toAscii(text).split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      let w = word;
      while (w.length > width) {
        if (line) { out.push(line); line = ""; }
        out.push(w.slice(0, width));
        w = w.slice(width);
      }
      if (!line) line = w;
      else if (line.length + 1 + w.length <= width) line += " " + w;
      else { out.push(line); line = w; }
    }
    out.push(line);
  }
  return out;
}

export class Ticket {
  private bytes: number[] = [];
  constructor(public readonly cols: 32 | 48 = 48) {
    this.raw(ESC, 0x40); // initialise
  }
  private raw(...b: number[]) { this.bytes.push(...b); return this; }
  align(a: "left" | "center" | "right") { return this.raw(ESC, 0x61, { left: 0, center: 1, right: 2 }[a]); }
  bold(on: boolean) { return this.raw(ESC, 0x45, on ? 1 : 0); }
  /** 1 = normal, 2 = double. Double width halves the characters per line. */
  size(w: 1 | 2, h: 1 | 2) { return this.raw(GS, 0x21, ((w - 1) << 4) | (h - 1)); }
  text(s: string) {
    for (const ch of toAscii(s)) this.bytes.push(ch.charCodeAt(0));
    return this;
  }
  line(s = "") { return this.text(s).raw(0x0a); }
  divider(ch = "-") { return this.line(ch.repeat(this.cols)); }
  /** left text and right text on one line */
  row(left: string, right: string) {
    let l = toAscii(left);
    const r = toAscii(right);
    // never let a long left side push the line past the paper width (the printer would wrap it)
    if (l.length + r.length + 1 > this.cols) l = l.slice(0, Math.max(1, this.cols - r.length - 1));
    const gap = Math.max(1, this.cols - l.length - r.length);
    return this.line(l + " ".repeat(gap) + r);
  }
  feed(n = 1) { return this.raw(ESC, 0x64, n); }
  cut() { return this.feed(4).raw(GS, 0x56, 0x42, 0x00); }
  build(): Uint8Array { return new Uint8Array(this.bytes); }
}

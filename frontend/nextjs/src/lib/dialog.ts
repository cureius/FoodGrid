/**
 * In-app replacement for window.alert / window.confirm.
 *   dialog.alert("Saved!")                              // fire and forget, or await it
 *   if (!(await dialog.confirm("Delete?", { destructive: true }))) return;
 * Rendered by <DialogHost /> (mounted once in the root layout).
 */
export type DialogVariant = "success" | "error" | "warning" | "info";

export interface DialogRequest {
  kind: "alert" | "confirm";
  title: string;
  message: string;
  variant: DialogVariant;
  confirmText: string;
  cancelText: string;
  destructive: boolean;
  resolve: (result: boolean) => void;
}

export interface DialogOptions {
  title?: string;
  variant?: DialogVariant;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
}

type Listener = (req: DialogRequest) => void;
let listener: Listener | null = null;
const pending: DialogRequest[] = [];

export function subscribeDialog(fn: Listener): () => void {
  listener = fn;
  pending.splice(0).forEach(fn);
  return () => { if (listener === fn) listener = null; };
}

function detectVariant(message: string): DialogVariant {
  if (/\b(fail|failed|error|could not|cannot|can't|unable|invalid|not available)\b/i.test(message)) return "error";
  if (/\b(success|successful|successfully|complete|completed|started|initiated|triggered|saved)\b/i.test(message)) return "success";
  if (/\b(please|required|provide|already)\b/i.test(message)) return "warning";
  return "info";
}

const TITLES: Record<DialogVariant, string> = {
  success: "Done",
  error: "Something went wrong",
  warning: "Heads up",
  info: "Notice",
};

function enqueue(req: DialogRequest) {
  if (listener) listener(req);
  else pending.push(req);
}

export const dialog = {
  alert(message: unknown, opts: DialogOptions = {}): Promise<void> {
    const text = String(message ?? "");
    const variant = opts.variant ?? detectVariant(text);
    return new Promise<void>((resolve) => {
      enqueue({
        kind: "alert",
        title: opts.title ?? TITLES[variant],
        message: text,
        variant,
        confirmText: opts.confirmText ?? "OK",
        cancelText: "",
        destructive: false,
        resolve: () => resolve(),
      });
    });
  },
  confirm(message: unknown, opts: DialogOptions = {}): Promise<boolean> {
    const destructive = opts.destructive ?? /\b(delete|remove|deactivate|clear|cannot be undone)\b/i.test(String(message));
    return new Promise<boolean>((resolve) => {
      enqueue({
        kind: "confirm",
        title: opts.title ?? (destructive ? "Are you sure?" : "Please confirm"),
        message: String(message ?? ""),
        variant: opts.variant ?? (destructive ? "warning" : "info"),
        confirmText: opts.confirmText ?? (destructive ? "Yes, continue" : "Confirm"),
        cancelText: opts.cancelText ?? "Cancel",
        destructive,
        resolve,
      });
    });
  },
};

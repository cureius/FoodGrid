"use client";

import { useEffect, useState } from "react";
import { supportAdminApi, supportApi } from "@/lib/api/support";

/** Number of support tickets with something new for this user; refreshed every minute and on tab focus. */
export function useSupportUnread(scope: "customer" | "platform"): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () => {
      (scope === "platform" ? supportAdminApi.unread() : supportApi.unread())
        .then((r) => alive && setN(r?.unread ?? 0))
        .catch(() => {});
    };
    load();
    const t = setInterval(load, 60_000);
    window.addEventListener("focus", load);
    window.addEventListener("fg-support-changed", load);
    return () => {
      alive = false;
      clearInterval(t);
      window.removeEventListener("focus", load);
      window.removeEventListener("fg-support-changed", load);
    };
  }, [scope]);
  return n;
}

export const notifySupportChanged = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("fg-support-changed"));
};

#!/usr/bin/env python3
"""
Onboard "Old Monks' Cafe & Take-Away" into FoodGrid: client (tenant) + owner login, one QSR outlet with KOT,
menu categories + items (299) and the dish photos. Idempotent: safe to re-run.

Credentials are read from the environment (never stored in the repo):
  FOODGRID_PLATFORM_EMAIL / FOODGRID_PLATFORM_PASSWORD   platform owner (creates the client)
  OLD_MONKS_OWNER_EMAIL                                   login email for the restaurant owner
  OLD_MONKS_OWNER_PASSWORD                                optional; generated if omitted
The owner password, outlet manager PIN etc. are written to ../.credentials (gitignored, mode 600).

Usage:  python3 onboard.py [BASE_URL] [--dry-run] [--no-images]
"""
import json, os, secrets, string, sys, mimetypes
import requests

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
args = [a for a in sys.argv[1:] if not a.startswith("--")]
BASE = args[0].rstrip("/") if args else "http://localhost:8080"
DRY = "--dry-run" in sys.argv
NO_IMG = "--no-images" in sys.argv

profile = json.load(open(os.path.join(ROOT, "data/profile.json"), encoding="utf8"))
menu = json.load(open(os.path.join(ROOT, "data/menu_final.json"), encoding="utf8"))


def env(name, required=True):
    v = os.environ.get(name, "").strip()
    if required and not v:
        sys.exit(f"Set {name} first (see the docstring at the top of this file).")
    return v


def gen_password():
    alphabet = string.ascii_letters + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(12)) + "!7"


def log(m):
    print(f"[old-monks] {m}", flush=True)


class Api:
    def __init__(self):
        self.s = requests.Session()
        self.tok = None

    def h(self):
        return {"Authorization": f"Bearer {self.tok}"}

    def login(self, email, password):
        r = self.s.post(f"{BASE}/api/v1/admin/auth/login", json={"email": email, "password": password})
        if r.status_code != 200:
            sys.exit(f"Login failed for {email}: {r.status_code} {r.text[:200]}")
        d = r.json()
        self.tok = d.get("accessToken")
        return d

    def get(self, path):
        r = self.s.get(f"{BASE}{path}", headers=self.h())
        r.raise_for_status()
        return r.json()

    def post(self, path, body):
        return self.s.post(f"{BASE}{path}", headers=self.h(), json=body)


def main():
    owner_email = env("OLD_MONKS_OWNER_EMAIL", required=False) or "admin@oldmonks.com"
    owner_pw = env("OLD_MONKS_OWNER_PASSWORD", required=False) or gen_password()
    if DRY:
        n = sum(len(c["items"]) for c in menu)
        imgs = sum(1 for c in menu for i in c["items"] if i.get("image"))
        log(f"DRY RUN against {BASE}: would create client + owner {owner_email}, 1 QSR outlet, "
            f"{len(menu)} categories, {n} items ({imgs} with photos)")
        return

    api = Api()

    # 1. Client (tenant) + owner login, created by the platform owner
    api.login(env("FOODGRID_PLATFORM_EMAIL"), env("FOODGRID_PLATFORM_PASSWORD"))
    tenants = api.get("/api/v1/admin/tenants")
    existing = next((t for t in tenants if t.get("contactEmail", "").lower() == owner_email.lower()), None)
    created_owner = False
    if existing:
        log(f"Client already exists (id {existing['id']}); keeping its current owner password")
        owner_pw = None
    else:
        r = api.post("/api/v1/admin/tenants", {
            "name": profile["name"], "contactEmail": owner_email, "status": "ACTIVE",
            "adminEmail": owner_email, "adminPassword": owner_pw, "adminDisplayName": profile["shortName"] + " Owner",
        })
        if r.status_code not in (200, 201):
            sys.exit(f"Could not create client: {r.status_code} {r.text[:300]}")
        log("Created client and owner login")
        created_owner = True

    # 2. Owner session
    if owner_pw is None:
        owner_pw = env("OLD_MONKS_OWNER_PASSWORD")
    login = api.login(owner_email, owner_pw)
    owner_id = (login.get("admin") or {}).get("id")

    # 3. Outlet (counter/takeaway = QSR, KOT on)
    outlets = api.get("/api/v1/admin/outlets")
    outlet = next((o for o in outlets if o["name"] == profile["name"]), None)
    if not outlet:
        r = api.post("/api/v1/admin/outlets", {
            "ownerId": owner_id, "name": profile["name"], "timezone": profile["timezone"],
            "status": "ACTIVE", "serviceMode": "QSR", "kotEnabled": True, "defaultStaffPage": "NEW_ORDER",
        })
        if r.status_code not in (200, 201):
            sys.exit(f"Could not create outlet: {r.status_code} {r.text[:300]}")
        outlet = r.json()
        log(f"Created outlet {outlet['id']}")
    oid = outlet["id"]

    # 4. Menu
    cats = {c["name"]: c["id"] for c in api.get(f"/api/v1/admin/outlets/{oid}/menu/categories")}
    items = api.get(f"/api/v1/admin/outlets/{oid}/menu/items")
    have = {(i["categoryId"], i["name"]): i["id"] for i in items}
    made = skipped = 0
    to_upload = []
    for order, cat in enumerate(menu, 1):
        cid = cats.get(cat["name"])
        if not cid:
            r = api.post(f"/api/v1/admin/outlets/{oid}/menu/categories",
                         {"name": cat["name"], "sortOrder": order, "status": "ACTIVE"})
            r.raise_for_status()
            cid = r.json()["id"]
            cats[cat["name"]] = cid
        for it in cat["items"]:
            key = (cid, it["name"])
            if key in have:
                skipped += 1
                iid = have[key]
            else:
                desc = it.get("description") or ""
                r = api.post(f"/api/v1/admin/outlets/{oid}/menu/items", {
                    "categoryId": cid, "name": it["name"], "description": desc,
                    "isVeg": it["veg"], "basePrice": it["price"], "images": [], "status": "ACTIVE",
                })
                if r.status_code not in (200, 201):
                    log(f"  ! {it['name']}: {r.status_code} {r.text[:120]}")
                    continue
                iid = r.json()["id"]
                made += 1
                if it.get("image"):
                    to_upload.append((iid, it["image"], it["name"]))
    log(f"Menu: {made} created, {skipped} already there, {len(cats)} categories")

    # 5. Photos (multipart upload; skipped for items that already exist)
    if not NO_IMG:
        ok = 0
        for iid, rel, name in to_upload:
            path = os.path.join(ROOT, rel)
            with open(path, "rb") as f:
                r = requests.post(f"{BASE}/api/v1/admin/outlets/{oid}/images/menu-items/{iid}",
                                  headers=api.h(), data={"isPrimary": "true", "sortOrder": "0"},
                                  files={"file": (os.path.basename(path), f, mimetypes.guess_type(path)[0] or "image/jpeg")})
            if r.status_code < 300:
                ok += 1
            else:
                log(f"  ! photo for {name}: {r.status_code} {r.text[:120]}")
        log(f"Photos uploaded: {ok}/{len(to_upload)}")

    # 6. Counter staff login (PIN)
    pin = "".join(secrets.choice(string.digits) for _ in range(6))
    emp = api.get(f"/api/v1/admin/outlets/{oid}/employees")
    if not any(e.get("displayName") == "Counter" for e in emp):
        r = api.post(f"/api/v1/admin/outlets/{oid}/employees",
                     {"displayName": "Counter", "email": f"counter@{owner_email.split('@')[-1]}", "pin": pin, "status": "ACTIVE"})
        log("Created staff 'Counter'" if r.status_code < 300 else f"  ! staff: {r.status_code} {r.text[:120]}")
    else:
        pin = None

    cred = os.path.join(ROOT, ".credentials")
    with open(cred, "w") as f:
        f.write(f"client_admin_login: {BASE.replace('8080','3000')}/client-admin/login\n")
        f.write(f"owner_email: {owner_email}\n")
        if created_owner or os.environ.get("OLD_MONKS_OWNER_PASSWORD"):
            f.write(f"owner_password: {owner_pw}\n")
        f.write(f"outlet_id: {oid}\n")
        if pin:
            f.write(f"counter_staff_pin: {pin}\n")
    os.chmod(cred, 0o600)
    log(f"Done. Login details saved to {cred} (gitignored).")


if __name__ == "__main__":
    main()

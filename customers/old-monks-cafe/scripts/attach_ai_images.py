#!/usr/bin/env python3
"""Attach the generated dish-type photos (assets/menu-ai/<concept>.jpg) to menu items that have no photo yet.
Reads login from ../.credentials. Usage: attach_ai_images.py [BASE_URL] [--dry-run]"""
import json, os, re, sys, requests
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from find_open_images import concept_for
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = ([a for a in sys.argv[1:] if not a.startswith("--")] or ["http://localhost:8080"])[0]
DRY = "--dry-run" in sys.argv
cred = dict(l.strip().split(": ", 1) for l in open(os.path.join(ROOT, ".credentials")) if ": " in l)
def concept(name):
    if re.search(r"coriander|hot & sour|sweet corn|manchow|tom yum", name.lower()): return "soup"
    return concept_for(name)[0]
have = {os.path.splitext(f)[0] for f in os.listdir(os.path.join(ROOT, "assets/menu-ai"))}
r = requests.post(f"{BASE}/api/v1/admin/auth/login", json={"email": cred["owner_email"], "password": cred["owner_password"]}); r.raise_for_status()
H = {"Authorization": "Bearer " + r.json()["accessToken"]}
oid = cred["outlet_id"]
items = requests.get(f"{BASE}/api/v1/admin/outlets/{oid}/menu/items", headers=H).json()
todo, skipped = [], {}
for it in items:
    if it.get("images"): continue
    c = concept(it["name"])
    if c in have: todo.append((it, c))
    else: skipped.setdefault(c, []).append(it["name"])
print(f"{len(todo)} items get a generated photo; no image yet for: " + ", ".join(f"{k}({len(v)})" for k, v in skipped.items()))
if DRY: sys.exit()
ok = 0
for it, c in todo:
    with open(os.path.join(ROOT, f"assets/menu-ai/{c}.jpg"), "rb") as f:
        r = requests.post(f"{BASE}/api/v1/admin/outlets/{oid}/images/menu-items/{it['id']}", headers=H,
                          data={"isPrimary": "true", "sortOrder": "0"}, files={"file": (f"{c}.jpg", f, "image/jpeg")})
    ok += r.status_code < 300
    if r.status_code >= 300: print("  !", it["name"], r.status_code, r.text[:100])
print(f"uploaded {ok}/{len(todo)}")

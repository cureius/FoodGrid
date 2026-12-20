#!/usr/bin/env python3
"""Find openly licensed (CC0 / public domain / CC BY / CC BY-SA) Wikimedia Commons photos for menu items without a photo.
Writes candidates to data/open_candidates.json (concept -> chosen file + license/author) and downloads 800px thumbnails to assets/menu-open/."""
import json, re, os, sys, time, urllib.parse, requests
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = {"User-Agent": "FoodGridMenuImageFinder/1.0 (menu demo tooling)"}
API = "https://commons.wikimedia.org/w/api.php"
# (regex on lower-case item name, concept id, [search queries])
RULES = [
 (r"kathi kebab roll|mutton tikia roll|fish roll|monk's special", "kathi_roll", ["kathi roll", "chicken roll kolkata", "egg roll kolkata"]),
 (r"paratha", "paratha", ["mughlai paratha", "lachha paratha", "paratha"]),
 (r"cheese corn ball", "corn_balls", ["corn cheese balls", "cheese balls fried"]),
 (r"paneer wrapped|paneer tikka$", "paneer_tikka", ["paneer tikka"]),
 (r"cutlet|fish chop|tikia|fried fish|fish meuniere|egg devil|scotch egg|egg pakora", "fish_fry_cutlet", ["bengali fish fry", "fish cutlet", "fish fry"]),
 (r"gobi tandoori|mocha sheek|palang sheek", "veg_kebab", ["tandoori gobi", "veg seekh kebab", "cauliflower tandoori"]),
 (r"murg|kebab platter|fish tandoori|boti", "chicken_tikka", ["chicken tikka", "tandoori chicken", "chicken malai tikka"]),
 (r"soup|lung fung|thai soup", "soup", ["sweet corn soup", "hot and sour soup", "chinese soup bowl"]),
 (r"thukpa", "thukpa", ["thukpa", "thenthuk noodle soup"]),
 (r"momo", "momo", ["momo dumplings", "steamed momo", "nepali momo"]),
 (r"corn salt|babycorn", "baby_corn", ["crispy baby corn", "baby corn manchurian"]),
 (r"mushroom", "chilli_mushroom", ["chilli mushroom", "mushroom stir fry"]),
 (r"wings", "wings", ["chicken wings barbecue", "buffalo wings"]),
 (r"lollypop|drums of heaven", "lollipop", ["chicken lollipop", "chicken drumsticks fried"]),
 (r"chicken 65|chilli garlic chicken|lemon honey chicken|red pepper chicken|salt & pepper chicken|stir fried chicken|chilli chicken", "chilli_chicken", ["chilli chicken", "chicken 65", "dry chilli chicken"]),
 (r"prawn ball|tiger prawn|prawn (chilli|garlic|hong kong|hunan|lemon|shanghai|sweet|szechuan|in )", "prawn", ["chilli prawns", "garlic prawns", "fried prawns"]),
 (r"fish (chilli|manchurian|sweet|szechuan|in )|fish.*\(dry\)", "chilli_fish", ["chilli fish", "sweet and sour fish", "fried fish chinese"]),
 (r"manchurian paneer|paneer manchurian|chilli paneer|hot garlic paneer", "chilli_paneer", ["chilli paneer"]),
 (r"manchurian|chilli plum|oyster sauce|black bean|black pepper|chicken szechuan|exotic veggies", "manchurian", ["chicken manchurian", "chinese stir fry vegetables", "chilli chicken gravy"]),
 (r"meifoon|(wok fried|burnt garlic|chilli garlic|szechuan)$", "meifoon", ["rice vermicelli stir fried", "singapore noodles", "mei fun"]),
 (r"chopsuey", "chopsuey", ["american chop suey", "chop suey"]),
 (r"noodles", "noodles", ["hakka noodles", "chow mein", "indo chinese noodles"]),
 (r"fried rice", "fried_rice", ["chinese fried rice", "egg fried rice", "schezwan fried rice"]),
 (r"sandwich", "sandwich", ["club sandwich", "grilled sandwich"]),
 (r"omlette", "omelette", ["cheese omelette", "omelette"]),
 (r"cordon bleu|lemon butter|cheese-e chicken", "cordon_bleu", ["chicken cordon bleu", "grilled chicken lemon butter"]),
 (r"fish n chips", "fish_chips", ["fish and chips"]),
 (r"biryani", "biryani", ["chicken biryani", "kolkata biryani", "mutton biryani"]),
 (r"jeera rice|pulao", "jeera_rice", ["jeera rice", "pulao rice", "peas pulao"]),
 (r"kasha|tikka butter masala|egg masala|matar paneer", "curry", ["chicken tikka masala", "kosha mangsho", "egg curry"]),
 (r"manchurian with|chilli chicken with|chilli mushroom with|with (noodles|rice|paratha)", "meal_box", ["chinese rice and chicken combo", "noodles and manchurian", "indo chinese meal"]),
 (r"darsaan", "darsaan", ["darsan bengali sweet", "darsan sweet"]),
]
OKLIC = re.compile(r"^(CC0|Public domain|PD|CC BY(-SA)? [\d.]+|CC BY(-SA)?( [\d.]+)?)", re.I)
def good_license(s):
    s = (s or "").strip()
    return bool(re.match(r"^(CC0|Public domain|PD[- ]|CC[- ]BY([- ]SA)?[- ][\d.]+)", s, re.I)) and "NC" not in s.upper() and "ND" not in s.upper()
def search(q):
    p = dict(action="query", generator="search", gsrsearch=q + " filetype:bitmap", gsrnamespace=6, gsrlimit=12,
             prop="imageinfo", iiprop="url|extmetadata|size|mime", iiurlwidth=800, format="json")
    r = requests.get(API, params=p, headers=UA, timeout=30).json()
    out = []
    for pg in (r.get("query", {}).get("pages", {}) or {}).values():
        ii = (pg.get("imageinfo") or [{}])[0]
        md = ii.get("extmetadata", {})
        lic = md.get("LicenseShortName", {}).get("value", "")
        if ii.get("mime") not in ("image/jpeg", "image/png") or not good_license(lic): continue
        if ii.get("width", 0) < 600 or ii.get("height", 0) < 450: continue
        author = re.sub(r"<[^>]+>", "", md.get("Artist", {}).get("value", "")).strip()
        out.append(dict(title=pg["title"], thumb=ii.get("thumburl") or ii["url"], page=ii["descriptionurl"], license=lic, author=author[:80],
                        rank=pg.get("index", 99)))
    return sorted(out, key=lambda x: (0 if x["license"].upper().startswith(("CC0", "PUBLIC", "PD")) else 1, x["rank"]))
def concept_for(name):
    n = name.lower()
    # the dish form decides the photo (a "Prawn Szechuan Noodles" is noodles, not prawns)
    if "with" not in n or "combo" in n:
        for form, cid in (("meifoon", "meifoon"), ("chopsuey", "chopsuey"), ("fried rice", "fried_rice"), ("noodles", "noodles")):
            if form in n:
                return cid, next(q for r, c, q in RULES if c == cid)
    for rx, cid, qs in RULES:
        if re.search(rx, n): return cid, qs
    return None, None
if __name__ == "__main__":
    menu = json.load(open(os.path.join(ROOT, "data/menu_final.json"), encoding="utf8"))
    concepts = {}
    unmapped = []
    for c in menu:
        for it in c["items"]:
            if it["image"]: continue
            cid, qs = concept_for(it["name"])
            if not cid: unmapped.append(it["name"]); continue
            concepts.setdefault(cid, dict(queries=qs, items=[]))["items"].append(it["name"])
    print(len(concepts), "concepts;", "unmapped:", unmapped)
    res = {}
    for cid, d in concepts.items():
        cands = []
        for q in d["queries"]:
            try: cands += search(q)
            except Exception as e: print("  err", q, e)
            if len(cands) >= 3: break
            time.sleep(0.4)
        res[cid] = dict(items=d["items"], candidates=cands[:4])
        print(f"{cid:16s} items={len(d['items']):3d} cands={len(cands)}  best={cands[0]['title'] if cands else None} [{cands[0]['license'] if cands else ''}]")
    json.dump(res, open(os.path.join(ROOT, "data/open_candidates.json"), "w"), indent=1, ensure_ascii=False)

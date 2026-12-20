import json,re,sys
CATS=["Roll-it-up MONK STYLE","Pujo Menu","Monks’ SAVOURIES","Monks’ VATTI SPECIALS","Monks’ WOK SPECIALS","Noodles | Meifoon | Fried Rice | Chopsuey","Gravy | Semi Gravy | Dry","PASTA | SANDWICH | Monks’ RECOMMENDATIONS","Biryani | Indian Rice | Indian Gravy","Meal Box","Dessert"]
NONVEG=re.compile(r"chicken|egg|fish|prawn|mutton|murg|omlette|kebab|biryani|mixed|tikia|lollypop|drums|scotch|cordon|meuniere|wings|momo.*chicken",re.I)
VEGNAME=re.compile(r"\bveg\b|paneer|mushroom|babycorn|vegetable|corn|gobi|palang|mocha|exotic|potato|lachha|jeera|pulao|peas|darsaan",re.I)
def veg(name,section):
    s=section.upper()
    if "NON-VEG" in s or "NON VEG" in s: return False
    if s.startswith("VEG"): return True
    if re.search(r"non-veg|\bmixed\b",name,re.I): return False
    if re.search(r"chicken|egg(?!\s*less)|fish|prawn|mutton|murg|omlette|tikia|lollypop|drums|scotch|cordon|meuniere|wings|bharta|kasha|biryani|bar-b-q",name,re.I): return False
    return True
out=[];cat=None;sec=None;last=None
RAW=open('data/zomato_menu_raw.txt',encoding='utf8').read()
for c0 in CATS: RAW=RAW.replace(c0,c0.replace('|','¦'))
CATS=[c0.replace('|','¦') for c0 in CATS]
for chunk in RAW.split('\n'):
    toks=[t for t in chunk.split('|') if t.strip()]
    i=0
    while i<len(toks):
        t=toks[i].strip()
        if t in CATS: cat={"name":t,"items":[]};out.append(cat);sec=None;i+=1;continue
        if i+1<len(toks) and toks[i+1].startswith('₹'):
            price=float(toks[i+1][1:].replace(',',''))
            last={"name":t.rstrip('.').strip(),"price":price,"section":sec,"veg":veg(t,sec or ""),"description":""}
            cat["items"].append(last);i+=2;continue
        if t.isupper() or t.startswith(("VEGETARIAN","NON-VEG","BIRYANI","INDIAN")) or re.fullmatch(r"[A-Z &()/\-']+",t):
            sec=t;i+=1;continue
        if last is not None: last["description"]=t  # note line like "Seasonal", "8 Pcs"
        i+=1
for c in out:
    for it in c["items"]:
        it["name"]=it["name"].replace("Monk' S","Monk's")
for c in out: c["name"]=c["name"].replace("¦","|")
menu=[c for c in out if c["name"]!="Pujo Menu"]
json.dump(menu,open('data/menu.json','w',encoding='utf8'),ensure_ascii=False,indent=1)
for c in menu: print(c["name"],len(c["items"]))
print(sum(len(c["items"]) for c in menu),"items")

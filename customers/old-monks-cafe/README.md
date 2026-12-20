# Old Monks' Cafe & Take-Away: customer pack

Prospect: take-away café, Lake Market / Kalighat, Kolkata. Gathered 2026-12-20 from Zomato, Swiggy, Justdial, Instagram and Google Maps.

```
data/profile.json            business details (address, phone, hours, FSSAI, sources)
data/menu_final.json         10 categories, 299 items, prices, veg flag, notes, photo path
data/menu.json               same without photo paths
data/zomato_menu_raw.txt     raw menu text as captured from Zomato
data/swiggy_images.txt       dish name -> Swiggy photo id (source of assets/menu)
assets/menu/                 83 dish photos (800x800) from Swiggy, named by dish slug
assets/photos/               storefront signboard + Zomato gallery photos
assets/branding/             logo crop (monk mascot), Swiggy banner
scripts/parse_menu.py        raw text -> menu.json
scripts/onboard.py           creates the client, owner login, QSR outlet, menu and photos in FoodGrid
```

## Create the client in FoodGrid
```
cd customers/old-monks-cafe/scripts
export FOODGRID_PLATFORM_EMAIL=...  FOODGRID_PLATFORM_PASSWORD=...   # platform owner
# optional: OLD_MONKS_OWNER_EMAIL (defaults to admin@oldmonks.com)
python3 onboard.py http://localhost:8080 --dry-run   # check first
python3 onboard.py http://localhost:8080
```
The owner password and staff PIN are generated into `customers/old-monks-cafe/.credentials` (gitignored).

## Caveats
- Prices are Zomato delivery prices; counter prices may differ. Seasonal "Pujo Menu" (58 duplicate items) skipped.
- Photos are the platforms'/restaurant's; get the owner's permission before using them commercially.
- Backend image storage is `LOCAL` by default (`./uploads`); configure S3/MinIO before a production demo.

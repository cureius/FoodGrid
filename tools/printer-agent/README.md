# FoodGrid print agent

Keeps a **Bluetooth thermal printer connected** and prints KOTs sent by the FoodGrid web app.

## Why
macOS only keeps a Bluetooth printer connected while something holds the link and re-opens it when the
printer drops (idle sleep, range). A phone app does that; a browser can't (Web Serial can only use a
printer that something else has already connected). The agent does it: it opens the link itself,
sends a harmless status request every 20 s so the printer doesn't idle-sleep, and reconnects every 5 s
if the link is lost. The web app just posts the ticket to `http://127.0.0.1:9101/print`.

## Setup (once)
1. `./build.sh` (needs `xcode-select --install`).
2. Pair the printer in System Settings → Bluetooth.
3. Find its address: `system_profiler SPBluetoothDataType | grep -A2 "<printer name>:"` (e.g. `86:67:7A:78:03:11`).
4. `./foodgrid-printer-agent --device 86-67-7A-78-03-11 --allow-origin http://localhost:3001`
   (use `-` between the address bytes; add every site origin that runs FoodGrid, comma separated).
5. The first run asks for **Bluetooth** permission: click Allow (or enable the app under System Settings →
   Privacy & Security → Bluetooth).
6. In FoodGrid: any order → **Printer settings** → **Print agent** → it should say "Printer connected" → Test print.

## Run at login
Copy `com.foodgrid.printer-agent.plist.example` to `~/Library/LaunchAgents/com.foodgrid.printer-agent.plist`,
fix the two paths / address, then `launchctl load ~/Library/LaunchAgents/com.foodgrid.printer-agent.plist`.
Launched this way the Bluetooth permission is asked for the agent binary itself.

## API (localhost only)
- `GET /status` → `{connected, error, device}`
- `POST /print` body = raw ESC/POS bytes → `{ok, bytes}` or `503 {error}`

Only the origins in `--allow-origin` may call it. Options: `--port 9101`, `--chunk 32`, `--chunk-delay-ms 60`.

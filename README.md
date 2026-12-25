# SpotiFree

A 100% ad-free, clean-room web & mobile PWA music player built from static reverse-engineering evidence on the Spotify Desktop Linux client (`xpui.spa` & Encore dark-theme design system).

## Highlights

- **Installable Mobile PWA (Android WebAPK & iOS Home Screen App)**:
  - Ships with `manifest.webmanifest`, `192×192` / `512×512` / `maskable` / `apple-touch-icon` PNG icons, offline `sw.js` Service Worker, and 1-tap **Install App** prompt.
  - **Dedicated Mobile Touch UI (`<= 768px`)**: Spotify-style floating color-matched Mini-Player pill, Full-Screen Now Playing sheet with Queue & Time-Synced Lyrics, and bottom tab navigation (`Home`, `Search`, `Your Library`, `Import`, `Get App`).
  - **Offline Phone Storage (IndexedDB)**: Audio files (`.mp3`, `.flac`, `.wav`, `.ogg`, `.m4a`) imported on your phone are persisted inside IndexedDB (`spotifree_local_audio_v1`), so they remain playable offline even after closing the app.
  - **Lock-Screen & Bluetooth Controls**: Full `navigator.mediaSession` integration for lock-screen metadata, play/pause, next/previous, and scrubbing.
- **Desktop Encore Bento Shell**:
  - `#000000` app frame, `#121212` `8px`-rounded panels, draggable sidebar resize splitter, and `#1db954`/`#1ed760` active transport indicators with `4px` status dots.
  - Polyphonic Web Audio API synthesizer for the 24-track built-in catalog + live FFT spectrum visualizer.

---

## Deploying to Your Raspberry Pi 4B (1-Command Setup)

With SSH working on your Raspberry Pi 4B (32 GB microSD card, Raspberry Pi OS Lite 64-bit), run **one command from your laptop**:

```bash
cd /home/aykon/EIGEN_PROJECTS/WEB/SpotiFree
./scripts/deploy-to-pi.sh <your-pi-user>@spotifree.local
# (or use your Pi's IP, e.g. ./scripts/deploy-to-pi.sh pi@192.168.1.42)
```

That script automatically:
1. Builds the production SpotiFree PWA bundle (`dist/`) on your laptop.
2. Copies `dist/`, `server.mjs`, and `scripts/setup-pi.sh` to `~/spotifree` on the Pi.
3. Installs Node.js 22 LTS on the Pi (if not already installed), creates `~/Music`, and installs + starts a `systemd` service (`spotifree.service`) so SpotiFree **auto-starts every time the Pi powers on**.

### Adding Songs to Your Pi
- **From Browser (PC or Phone)**: Click **Upload to Pi** (top bar) or **Import** (mobile bottom bar) — files stream directly into `~/Music` on the Pi's microSD card, ID3v2/FLAC tags and embedded cover art are extracted automatically, and every song immediately appears in Search on both PC and phone.
- **Bulk Copy from Laptop over SSH**:
  ```bash
  scp -r ~/Music/*.mp3 <your-pi-user>@spotifree.local:~/Music/
  ```
  Then click **Rescan ~/Music** inside **Pi NAS Music**!

### Installing as an App on Your Phone + Streaming Outside Home Wi-Fi (Tailscale HTTPS)
1. Install free **Tailscale** on your Raspberry Pi (`curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up`) and the **Tailscale app** on your phone.
2. Run `sudo tailscale serve --bg 4173` on the Pi — Tailscale gives your Pi a real, private `https://spotifree.<your-tailnet>.ts.net` HTTPS URL!
3. Open that `https://...` URL on your phone &rarr; tap **Install App / Get App** to install SpotiFree as a native **Android WebAPK** or **iOS Home Screen App**, streaming your entire Pi microSD library over Wi-Fi, 4G, or 5G with zero ads and zero subscriptions.

---

## Using SpotiFree as a Standalone App Without a Pi

### Option A — Free HTTPS Hosting (Recommended: True 1-Tap Android WebAPK & iOS App)
Android Chrome and iOS Safari enable full offline Service Worker + native **WebAPK ("Install App")** installation automatically when served over **HTTPS**. Because `dist/` is a pure static bundle (zero backend required yet, zero ads, all your imported audio stays locally on your phone's IndexedDB), you can host it for free in ~15 seconds:

```bash
pnpm run build
# Deploy the ./dist folder to any free static HTTPS host:
npx vercel deploy dist --prod
# OR: npx wrangler pages deploy dist --project-name spotifree
```

1. Open the generated `https://...` URL on your phone:
   - **Android (Chrome / Brave / Edge)**: Tap **Install App** in the top bar (or Chrome's `⋮` menu &rarr; **Install app**). Android compiles and installs a real **WebAPK** into your app drawer.
   - **iPhone (Safari)**: Tap **Share** &rarr; **Add to Home Screen** &rarr; **Add**.
2. Once installed, tap **Import** in the bottom bar to load `.mp3`/`.flac`/`.m4a` files from your phone—they stay saved offline on your phone.

### Option B — Host Locally Over Your Home Wi-Fi (PC or Raspberry Pi 4B)
Run the built-in zero-dependency LAN server:

```bash
pnpm run host
```

It builds `dist/` and prints your machine's exact `Phone Wi-Fi: http://<your-lan-ip>:4173` URL.
*(Note: On plain `http://` LAN IPs, browsers disable `beforeinstallprompt` unless accessed over HTTPS/Tailscale HTTPS, or on Android Chrome via `chrome://flags/#unsafely-treat-insecure-origin-as-secure` with your LAN URL added.)*

### Option C — Build a Standalone Android `.apk` File (via Capacitor)
If you specifically want a sideloadable `.apk` file without hosting anywhere:

```bash
pnpm add -D @capacitor/cli @capacitor/core @capacitor/android
npx cap init SpotiFree com.spotifree.app --web-dir dist
pnpm run build
npx cap add android
npx cap sync android
cd android && ./gradlew assembleDebug
# Output APK: android/app/build/outputs/apk/debug/app-debug.apk
```

---

## Development Commands

```bash
pnpm run dev      # Start Vite dev server on 0.0.0.0:5173
pnpm run build    # Typecheck (tsc -b) and build production PWA into dist/
pnpm run host     # Build and serve production PWA across Wi-Fi on port 4173
pnpm test         # Run Node playback, shuffle, queue, and search unit tests
```

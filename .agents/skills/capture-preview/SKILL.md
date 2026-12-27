---
name: capture-preview
description: Capture visual verification screenshots of Agora web pages (desktop or mobile viewports, light/dark themes) via headless Chrome CDP, or capture live screens from the local Android emulator via adb screencap. Use whenever verifying UI fixes or sending preview screenshots to the user.
---

# Agora Visual Preview Capture (`capture-preview`)

Use this project-local skill whenever you need to visually verify UI changes or share Web / Android Emulator screenshots with the user.

## 1. Pre-flight Checks (Always First)

- **Web captures**: Verify the local dev server is live before launching Chrome:
  ```bash
  curl -fsS --max-time 3 --noproxy '*' http://localhost:5173/api/health
  ```
  - If unreachable, start `pnpm dev` as a background daemon and wait until `http://localhost:5173/` is ready.
  - If dependencies were recently added/upgraded (`pnpm add` / `pnpm install`) and pages render blank, restart the `pnpm dev` daemon so Vite's `optimizeDeps` cache refreshes.
- **Avoid proxy hangs**: Always invoke `capture-web.mjs` without proxy variables (`env -u http_proxy -u https_proxy ...`), because local proxy rules can stall `127.0.0.1` CDP or `localhost:5173`. The bundled script also passes `--no-proxy-server` to Chrome automatically.

## 2. Mode A — Web Page Screenshots (Headless Chrome CDP)

Run the bundled script `.agents/skills/capture-preview/scripts/capture-web.mjs`:

```bash
env -u http_proxy -u https_proxy -u all_proxy -u HTTP_PROXY -u HTTPS_PROXY -u ALL_PROXY \
  node .agents/skills/capture-preview/scripts/capture-web.mjs \
  --routes "/,/settings?tab=models,/settings?tab=skills" \
  --width 375 --height 812 --theme dark --login \
  --out-dir "<artifact-dir>"
```

### Supported Flags

| Flag | Default | Description |
|------|---------|-------------|
| `--base-url` | `http://localhost:5173` | Target origin |
| `--routes` | `/` | Comma-separated route list (e.g. `/,/bots,/settings?tab=general`) |
| `--names` | auto-derived from routes | Optional comma-separated output filenames (without `.png`) |
| `--width` | `375` | Viewport width in CSS px (`375` mobile / `1280` desktop) |
| `--height` | `812` | Viewport height in CSS px (`812` mobile / `800` desktop) |
| `--scale` | `2` | `deviceScaleFactor` |
| `--theme` | `dark` | `dark` or `light` (`prefers-color-scheme`) |
| `--login` | `false` | Sign in (or sign up) local preview account `preview@agora.local` before capturing |
| `--wait` | `1500` | Settle wait (ms) after navigation |
| `--eval` | none | Optional JS snippet executed on the last route before capture (e.g. triggering a Toast or clicking a tab) |
| `--out-dir` | `.` | Output directory for PNG files |
| `--timeout` | `30000` | Hard watchdog timeout (ms) so the process never hangs |

The script prints JSON per route including `scrollW` and `clientW` so horizontal overflows (`scrollW > clientW`) are caught immediately.

## 3. Mode B — Android Emulator Screenshots (`adb screencap`)

Run `.agents/skills/capture-preview/scripts/capture-android.sh`:

```bash
bash .agents/skills/capture-preview/scripts/capture-android.sh \
  --out "<artifact-dir>/android_preview.png"
```

Optional flags:
- `--avd Medium_Phone_API_36.1`: Boot the AVD if no emulator is currently attached.
- `--install dist-apk/agora-0.1.0-release.apk`: Reinstall the APK and relaunch `cc.dokduk.agora/.MainActivity` before capturing.
- `--wait 3`: Seconds to wait after app launch before `screencap`.

## 4. Mandatory Visual Check & Delivery

1. **Always inspect every captured PNG with `read_file`** before sharing it — never send an unverified or blank white screenshot.
2. **Check for defects**: horizontal overflow (`scrollW > clientW`), awkward CJK text wrapping, overlapping sticky bars/buttons, clipped bottom nav / safe areas, and dark/light contrast.
3. **Deliver to user**: Place final PNGs directly inside `<appDataDir>/brain/<conversation-id>/` and present them in a concise user-facing Markdown artifact (using ````carousel` when showing 2+ screens).

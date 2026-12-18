# CoRE Stack GeoLibre Integration Status & Upgrade Ledger

> Plain-language operational status for CoRE Stack engineers, ops/deployment teams, researchers, and AI agents working on `core-stack-org/landscape-explorer`.

- **Current Verified Baseline:** `GeoLibre v3.14.0` (`@geolibre/core@3.14.0`)
- **Last Verified:** `2026-12-18`
- **Active Multi-Host Rolling Pool (4s Hedged Racing):**
  1. **Primary:** `https://web.geolibre.app/` (official rolling Fastly CDN deployment)
  2. **CoRE Stack Mirror:** `https://geolibre.core-stack.org/` (continuously synced via `npm run geolibre:mirror-sync` / CI; races in parallel at `t = 4s` if primary lags)
  3. **Cloudflare Mirror:** `https://geolibre.app/demo/` (independent Cloudflare CDN upstream deployment; promotes immediately if any earlier candidate is stale or lags)
- **Accepted Runtime Viewer Range:** `>= 3.6.0` through `3.x` (`supportedMajorVersion: 3`)
- **Project Format Schema:** `0.2.0` (verified via `@geolibre/core`'s `parseProject()` & `serializeProject()`)
- **Default Platform Basemap:** `Theme-Matched Reference` (`auto-reference`: Carto Voyager in Light mode ↔ OpenFreeMap Dark in Dark mode), user-switchable across 7 curated presets + custom style/tile URLs across both `/explore_data` (GeoLibre) and OpenLayers dashboards.
- **Platform View Mode:** Adaptive Light / Dark / Auto (System) / Day-Night local schedule (`06:00–18:29` Light, `18:30–05:59` Dark), synced across the app shell, GeoLibre iframe (`?theme=light|dark`), and map boundary stroke contrast.

---

## Adaptive Light / Dark View Mode & User-Selectable Basemaps

- **View Mode (`src/theme/appearanceStore.js`, `src/components/PlatformViewControls.jsx`):**
  - Supports **Auto (System)** (`prefers-color-scheme` live listener with clock fallback), **Day / Night** (local time schedule, checked every minute and on tab focus), **Light**, and **Dark**, plus `Alt+Shift+D` quick toggle, URL overrides (`?theme=dark|light|auto|schedule`), and `localStorage` persistence.
  - A pre-paint inline boot script in `public/index.html` applies `html.dark` and `color-scheme` before React hydrates to eliminate light/dark flash on load.
  - `/explore_data` passes `&theme=dark|light` to the GeoLibre viewer (preserving the user's current map viewport across theme switches) and automatically shifts Village and Micro-Watershed boundary strokes (`#000000` / `#05081c` on light basemaps → `#e2e8f0` / `#93c5fd` on dark or satellite basemaps) while keeping scientific raster palettes untouched.
- **Curated Basemap Catalog (`src/config/basemaps.config.js`):**
  - Replaces the previous hardcoded Google Satellite Hybrid default with **Theme-Matched Reference** (`auto-reference`), giving clean administrative, road, river, and place-name context out of the box.
  - Users can switch basemaps at any time from the top navigation bar (or via `?basemap=<id>`) across **7 presets**: `Theme-Matched Reference`, `Topographic & Relief` (OpenTopoMap), `Light Data Canvas` (OpenFreeMap Positron), `Dark Data Canvas` (OpenFreeMap Dark), `Streets & Places` (OpenFreeMap Liberty), `Satellite Imagery` (Esri World Imagery), and `Satellite Hybrid` (Google Hybrid), plus a **Custom URL** option supporting HTTPS MapLibre `style.json` URLs or `{z}/{x}/{y}` raster tile templates.
  - Switching between HTTPS vector styles inside `/explore_data` uses GeoLibre's live `setBasemap` scripting command with zero project or WMS layer reload; switching in OpenLayers dashboards swaps the live `XYZ` tile source and attribution in place.

---

## How Fast Automatic Failover Works When `web.geolibre.app` Lags

- **`t = 0s`:** Landscape Explorer starts loading `https://web.geolibre.app/` (with `<link rel="dns-prefetch">` and `<link rel="preconnect">` warming all 3 candidate origins in advance). When `web.geolibre.app` is fast (< 4s), zero standby iframes are mounted.
- **`t = 4s` (Hedged Race):** If `web.geolibre.app` has not completed its `geolibre:ready` handshake within 4 seconds, `GeoLibreFrame` launches CoRE Stack's continuously-updated mirror (`https://geolibre.core-stack.org/`) **in parallel** without aborting the primary load.
- **Immediate Promotion on Stale Host (0ms wait):** If a mirror responds with a stale version (`< 3.6.0`, e.g. before ops wires the mirror sync) or an unsupported major (`4.0.0`), it is rejected immediately and the next candidate (`https://geolibre.app/demo/` on Cloudflare CDN) mounts with zero wait.
- **First Compatible Host Wins & Session Affinity (15 min):** Whichever compatible `3.x` host responds first becomes the sole iframe (unmounting slower candidates immediately). If a mirror wins because `web.geolibre.app` lagged, `sessionStorage` remembers that fast mirror for 15 minutes so subsequent tehsil loads in the same tab start on the fast mirror at `t = 0s` (with `web.geolibre.app` right behind it as standby).
- **30-Second Overall Ceiling:** If all hosts are offline, users receive recovery guidance in 30s instead of waiting 90s.

---

## Important Ops Notice for CoRE Stack Deployment Engineers

1. **Keep `https://geolibre.core-stack.org/` continuously updated instead of running the frozen Oct 21, 2026 Docker container:**
   - Run `node scripts/geolibre-mirror-sync.mjs --print-ops-setup` for copy-paste setup options:
     - **Option A (Recommended — GitHub Actions → S3 + CloudFront):** Set `vars.GEOLIBRE_MIRROR_S3_BUCKET` (plus `vars.GEOLIBRE_MIRROR_CF_DISTRIBUTION_ID` and AWS credentials) or `secrets.GEOLIBRE_MIRROR_RSYNC_TARGET` on `core-stack-org/landscape-explorer`. `.github/workflows/geolibre-autoupdate.yml` will automatically sync the verified prebuilt static `opengeos/geolibre-web` bundle after KYL's 88-layer `@geolibre/core` tests pass.
     - **Option B (Zero-Docker static nginx on the `geolibre.core-stack.org` VM):** Schedule `node scripts/geolibre-mirror-sync.mjs --local-dir /var/www/geolibre` every 6 hours via cron/systemd and serve `/var/www/geolibre` from nginx `location /`.
     - **Option C (Temporary Docker auto-pull):** Replace the frozen Oct 2026 container with `ghcr.io/opengeos/geolibre:latest` on a daily pull/restart timer.
2. **Unset `REACT_APP_GEOLIBRE_URL` in the `www.explorer.core-stack.org` build `.env`:**
   - `https://geolibre.core-stack.org/` is **already wired automatically** as the 4-second hedged failover mirror. Hard-setting `REACT_APP_GEOLIBRE_URL` disables primary rolling `web.geolibre.app` racing and is guarded by `scripts/geolibre-build-guard.mjs`.
3. **SEFT (`/seft/`) is completely unaffected:**
   - `REACT_APP_ASK_CORE_STACK_URL=https://geolibre.core-stack.org/seft/` is a separate reverse-proxied path on that server and continues to work with zero changes.

---

## How Continuous Upgrades Work

Landscape Explorer stays continually aligned with upstream GeoLibre through three coordinated layers:

1. **Hedged Multi-Host Rolling Viewers:** `web.geolibre.app` (Fastly) + continuously-synced `geolibre.core-stack.org` (CoRE Stack) + `geolibre.app/demo/` (Cloudflare) give both instant upstream features and fast automatic failover when any one host lags.
2. **Automated GitHub Actions CI/CD:**
   - **`.github/workflows/geolibre-ci.yml`**: Enforces the build guard, zero-warning GeoLibre ESLint, `@geolibre/core` `parseProject()` schema validation across all 88 KYL layers, hedged failover tests, and the CRA build on every PR/push.
   - **`.github/workflows/geolibre-autoupdate.yml`**: Runs twice weekly (Mon & Thu 09:30 IST) + manual dispatch — opens verified sync PRs for compatible `3.x` releases, syncs CoRE Stack's mirror when configured, and opens deduplicated GitHub Issues if an upstream release breaks verification or crosses to `v4.x` (while CoRE Stack's verified `3.x` mirror keeps production running with zero downtime!).
3. **Agent Governance (`AGENTS.md` & `CLAUDE.md`):** Any AI coding agent used in this repo checks `npm run geolibre:check`, updates responsibly via `npm run geolibre:sync`, and keeps this ledger updated for CoRE Stack teammates.

---

## What CoRE Stack Users Gained Moving from Oct 2026 Snapshot (~`v3.4.0`) → `v3.14.0`

- **Configurable popup sizing (`#2537`):** KYL's `popup.maxWidth: 480` setting is honored natively across 2D, Mapbox, and Cesium popups.
- **WMS CRS alignment & smoother workspace (`v3.5.0`):** Better WMS alignment across projections, multi-threaded WebAssembly SIMD geoprocessing, and automatic reload prompts when a new GeoLibre build deploys.
- **India GIS catalog & raster rendering fixes (`v3.6.0`):** Built-in open India boundary/municipal datasets under Plugins → Web Services, deck.gl raster stacking & NoData blending fixes, and worker-backed cancellable COG conversion.
- **True WGS 84 ellipsoid measurements (`v3.12.0`):** Measure tool distances/areas and buffers compute on the WGS 84 ellipsoid (`geographiclib-geodesic`) rather than a sphere.
- **Headless CLI, GeoArrow performance, & reactive projects (`v3.13.0`):** Faster columnar vector handling and a `geolibre` CLI (`render`, `validate`, `diff`) for geospatial CI.
- **GPU raster shaders & linked dashboards (`v3.14.0`):** On-the-fly WebGPU/WebGL2 COG indices (NDVI, NDWI, EVI, SAVI, custom band math), cross-filtering histograms/charts, searchable EPSG/ESRI CRS explorer, and richer print layouts.

---

## Upgrade Ledger

| Date (UTC) | Transition | Upstream Summary | Verification Gates |
|---|---|---|---|
<!-- GEOLIBRE_LEDGER_START -->
| 2026-12-18 | `3.0.0` / `2.6.0` → `3.14.0` | Upgraded `@geolibre/core` to `3.14.0`; replaced frozen single-host `geolibre.core-stack.org` Docker pin with 4s hedged multi-host racing (`web.geolibre.app` → continuously-synced `geolibre.core-stack.org` → `geolibre.app/demo/`) + 15-min fast-mirror session affinity; added `scripts/geolibre-mirror-sync.mjs`, `parseProject()` 88-layer contract tests, dual-key drought compatibility, adaptive Light/Dark/Auto/Day-Night view mode synced to GeoLibre `?theme=`, 7 curated user-selectable basemaps + custom URL across GeoLibre & OpenLayers (`Theme-Matched Reference` default), CI/CD workflows, and `AGENTS.md` governance ([v3.14.0](https://github.com/opengeos/GeoLibre/releases/tag/v3.14.0)) | Build guard, ESLint (`--max-warnings=0`), `test:geolibre` (8 suites, 198 tests incl. `parseProject`, 4s hedged race, appearance & basemap catalog), `geolibre:mirror-sync --dry-run`, `CI=false npm run build` |

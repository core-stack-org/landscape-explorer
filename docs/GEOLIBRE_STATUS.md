# CoRE Stack GeoLibre Integration Status & Upgrade Ledger

> Plain-language operational status for CoRE Stack engineers, ops/deployment teams, researchers, and AI agents working on `core-stack-org/landscape-explorer`.

- **Current Verified Baseline:** `GeoLibre v3.14.0` (`@geolibre/core@3.14.0`)
- **Last Verified:** `2026-12-18`
- **Active Viewer Host:** `https://web.geolibre.app/` (official rolling CDN-hosted GeoLibre web app, updated automatically on every merge to `opengeos/GeoLibre` `main`)
- **Accepted Runtime Viewer Range:** `>= 3.6.0` through `3.x` (`supportedMajorVersion: 3`)
- **Project Format Schema:** `0.2.0` (verified via `@geolibre/core`'s `parseProject()` & `serializeProject()`)

---

## Important Ops Notice for CoRE Stack Deployment Engineers

1. **Remove any stale `REACT_APP_GEOLIBRE_URL=https://geolibre.core-stack.org/` from deployment `.env` files.**
   - Previously, commit `47cbf84f` (Oct 22, 2026) pointed Landscape Explorer at a one-off Docker snapshot on `https://geolibre.core-stack.org/` (frozen since Oct 21, 2026, ~`v3.4.0`), leaving `/explore_data` 12+ releases behind upstream GeoLibre and breaking iframe bridge unit tests.
   - GeoLibre Web is a static client-side SPA hosted on Fastly CDN (including Delhi/India edge nodes). KYL fetches all WFS, WMS, and WCS data directly from `geoserver.core-stack.org` in the user's browser — **no GeoLibre Docker server is needed**.
   - Leaving `REACT_APP_GEOLIBRE_URL` unset causes Landscape Explorer to use `https://web.geolibre.app/` automatically.
2. **SEFT (`/seft/`) is completely unaffected.**
   - Production builds using `REACT_APP_ASK_CORE_STACK_URL=https://geolibre.core-stack.org/seft/` continue to work with zero changes. The build guard (`scripts/geolibre-build-guard.mjs`) only checks `REACT_APP_GEOLIBRE_URL` and `REACT_APP_GEOLIBRE_URL_TEMPLATE`.
3. **Automatic runtime safety net:**
   - Even if an older server `.env` bypasses the build guard and loads a stale self-hosted GeoLibre container (`< 3.6.0`) or an unreachable custom host, `GeoLibreFrame` automatically falls back to `https://web.geolibre.app/?embed=1&welcome=0` instead of stranding users.

---

## How Continuous Upgrades Work

Landscape Explorer stays continually aligned with upstream GeoLibre through three coordinated layers:

1. **Rolling Viewer (`https://web.geolibre.app/`)**: End users immediately benefit from upstream `3.x` fixes and features without waiting for manual Docker rebuilds.
2. **Automated GitHub Actions CI/CD**:
   - **`.github/workflows/geolibre-ci.yml`**: Runs on every push and PR to block regressions back to frozen Docker hosts, enforce zero ESLint warnings on GeoLibre integration files, validate all 88 KYL layers against `@geolibre/core`'s `parseProject()` schema parser, and verify the production CRA build.
   - **`.github/workflows/geolibre-autoupdate.yml`**: Runs twice weekly (Mondays & Thursdays, 09:30 IST) and on manual dispatch. When upstream publishes a compatible `3.x` release, it automatically runs `npm run geolibre:sync` and opens/updates a verified PR against `development`. If a release breaks a KYL contract or crosses into major `v4.x`, it opens a deduplicated GitHub Issue alerting CoRE Stack maintainers instead of shipping a broken change.
3. **Agent Governance (`AGENTS.md` & `CLAUDE.md`)**: Any AI coding agent used in this repo checks `npm run geolibre:check`, updates responsibly via `npm run geolibre:sync`, and keeps this ledger up to date for human teammates.

---

## What CoRE Stack Users Gained Moving from Oct 2026 Snapshot (~`v3.4.0`) → `v3.14.0`

- **Configurable popup sizing (`#2537`):** KYL's `popup.maxWidth: 480` setting is honored natively across 2D, Mapbox, and Cesium popups.
- **WMS CRS alignment & smoother workspace (`v3.5.0`):** Better WMS alignment across projections, multi-threaded WebAssembly SIMD geoprocessing, and automatic web reload prompts when a new GeoLibre build deploys.
- **India GIS catalog & raster rendering fixes (`v3.6.0`):** Built-in open India boundary/municipal datasets under Plugins → Web Services, deck.gl raster stacking & NoData blending fixes (no lower-raster holes or NoData bleed), and worker-backed cancellable COG conversion.
- **True WGS 84 ellipsoid measurements (`v3.12.0`):** Measure tool distances/areas and buffers compute on the WGS 84 ellipsoid (`geographiclib-geodesic`) rather than a sphere.
- **Headless CLI, GeoArrow performance, & reactive projects (`v3.13.0`):** Faster columnar vector handling and a `geolibre` CLI (`render`, `validate`, `diff`) for geospatial CI.
- **GPU raster shaders & linked dashboards (`v3.14.0`):** On-the-fly WebGPU/WebGL2 COG indices (NDVI, NDWI, EVI, SAVI, custom band math), cross-filtering histograms/charts, searchable EPSG/ESRI CRS explorer, and richer print layouts.

---

## Upgrade Ledger

| Date (UTC) | Transition | Upstream Summary | Verification Gates |
|---|---|---|---|
<!-- GEOLIBRE_LEDGER_START -->
| 2026-12-18 | `3.0.0` / `2.6.0` → `3.14.0` | Retired frozen Oct 21, 2026 `geolibre.core-stack.org` Docker default in favor of rolling `https://web.geolibre.app/`; upgraded `@geolibre/core` to `3.14.0`; added runtime stale-host fallback, build guard, `parseProject()` contract tests, dual-key drought compatibility, CI/CD workflows, and `AGENTS.md` governance ([v3.14.0](https://github.com/opengeos/GeoLibre/releases/tag/v3.14.0)) | Build guard, ESLint (`--max-warnings=0`), `test:geolibre` (7 suites, 180 tests incl. `parseProject`), `CI=false npm run build` |

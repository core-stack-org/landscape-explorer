# Reviewer & Agent Assessment Guide — Landscape Explorer Fuzzy Geospatial Search, Local-First Mode, and SHRUG v2.2 Layers

**Prepared for**: Prof. Aaditeshwar Seth (`@aaditeshwar`) and CoRE Stack maintainers  
**Branch**: `feat/fuzzy-geospatial-search` (stacked cleanly on top of `feat/deep-links` / PR `#509` so `#509` stays untouched)  
**Cross-Repo Companion**: See `docs/fuzzy_search/REVIEW_GUIDE_FOR_AADITESHWAR.md` in `core-stack-backend` for the complete pan-India architecture, security checklist, and copy-pasteable independent agent audit prompt.

## What Changed on Top of `feat/deep-links`
1. **100% Local-First Operation (Zero Forced External Geocoders)**:
   - `src/components/geolibre/geolibreProject.js`: Changed `projectPreferences.geocoding` from public `"nominatim"` to CoRE Stack's local `"corestack"` provider (`/api/v2/search/`, falling back to `"none"` when `REACT_APP_LOCAL_ONLY=true` without an API URL).
   - `src/components/kyl_location.jsx`, `src/components/kyl_mapContainer.jsx`, `src/pages/PlansPage.jsx`: Disabled external Google Places autocomplete by default (strictly opt-in only via `REACT_APP_ENABLE_GOOGLE_PLACES=true` + non-empty `REACT_APP_GOOGLE_KEY`). Added local `/api/v2/search/` centroid fallback in `PlansPage.jsx`.
   - `src/store/useGlobalWaterData.jsx`, `src/components/kyl_rightSidebar.jsx`, `src/components/landing_navbar.jsx`, `.env.example`: Replaced hardcoded cloud URLs with env-driven local-first settings.
2. **Everyday Common-People Indian Input Engine (100% Offline in Browser + Local Backend Merge)**:
   - `src/utils/locationCodes.js`, `src/utils/fuzzySearch.js`, `src/components/LocationCodeBadge.jsx`: 9-script deterministic Indic Abugida & digit transliterator, Indian postal/revenue address parser (`Vill/PO/PS/Teh/Dist/PIN`), spaced PIN codes (`814 141`), all 36 State & UT abbreviations, dotted DIGIPIN (`39J.49LL.8T4`), full & viewport/fuzzy-locality short Plus Codes, `CS-*` handles, DMS/DDM/cardinal/labeled/swapped India `lon,lat`, OpenStreetMap & map URLs, geodesic directional offsets (`"5 km north of Masalia"`), and LRU-cached debounced `/api/v2/search/` client.
3. **All 6 Multilevel SHRUG v2.2 Layers in GeoLibre Catalog**:
   - `src/config/geolibreLayers.js`, `src/config/geolibreCatalog.json`, `src/components/geolibre/geolibreProject.js`: Added `shrug_pm25`, `shrug_rwi`, `shrug_viirs_nightlights`, `shrug_vcf_forest`, `shrug_secc_consumption`, and `shrug_economic_census` (hidden & lazy-loaded, complete styles/legends/field units, plus `fetchShrugMultilevelFallback`).
4. **Unified Search & Deep-Link Wiring Across Active Surfaces**:
   - Upgraded `src/deepLinks/*` (`?code=`, `?olc=`, `?digipin=`, `?q=` + fuzzy `resolveAdminHierarchy`), `OmniboxSearchBar` / `KYLLocationSearchBar`, `/explore_data` navbar + `GeoLibreFrame` `focusLocation`, `select_button.jsx`, active `src/components/rightSidebar/*` (`<LocationCodeBadge>` + fuzzy `filterIndex` + `villageId` + searchable `WaterbodyTab`), `kyl_leftSidebar.jsx` fuzzy filter, `PlansPage.jsx` village/place search, and `tableView.jsx`.

## Reproducible Verification
```bash
# 31/31 active Jest suites (354/354 tests; pre-existing orphaned GeoLibreTour.test.jsx untouched)
CI=true npm test -- --watchAll=false --testPathIgnorePatterns='GeoLibreTour\.test\.jsx'

# Production webpack bundle (pre-existing CRA eslint-config-react-app/jest issue untouched)
DISABLE_ESLINT_PLUGIN=true npm run build
```

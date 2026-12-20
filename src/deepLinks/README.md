# Deep Linking Architecture (`src/deepLinks`)

A single, shared deep-linking contract for every route and level in **CoRE Stack Landscape Explorer**.

- **Zero new runtime dependencies** — built on standard `URLSearchParams` and `react-router-dom`.
- **Safe by default** — malformed, unknown, or out-of-range parameters fall back to defaults without throwing; unrelated query params (e.g., `utm_*`) are preserved.
- **Backwards-compatible** — accepts existing aliases (`block` ↔ `tehsil`, `lon` ↔ `lng`, `z` ↔ `zoom`, `mwsId` ↔ `mws`, `waterbodyId` ↔ `waterbody`, `view=steward` ↔ `view=stewards`, and numeric IDs `stateId`/`districtId`/`blockId`).

---

## Multi-Level URL Schema

| Level | Scope | Canonical Query Parameters (and Aliases) |
|---|---|---|
| **0. Route** | App surface | `/`, `/explore_data`, `/kyl_dashboard`, `/landscape-stewardship`, `/landscape-stewardship/plan-view`, `/landscape-stewardship/steward-view/:organization/:facilitator`, `/rwb`, `/agrohorticulture`, `/dashboard/:dashboardType` |
| **1. Scope** | Admin / Org / Project | `state`, `district`, `tehsil` (`block`), `stateId`, `districtId`, `blockId` (`tehsilId`), `orgId` (`org`), `orgName`, `projectId`, `project_name` (`projectName`) |
| **2. Entity** | Selected feature / record | `mws` (`mwsId`, comma-separated), `village` (`villageId`), `waterbody` (`waterbodyId`), `farm` (`farmId`), `id` (`planId`), `site` (`siteId`) |
| **3. Panel** | Active tab, sub-tab, view, language | `tab`, `subtab`, `view`, `lang` |
| **4. Map & Layers** | Camera, visible layers, overlays, year | `lat`, `lng` (`lon`), `zoom` (`z`), `bearing`, `pitch`, `bbox` (`w,s,e,n`), `layers` (comma-separated slugs or `none`), `layer`, `overlays`, `year`, `mwsBoundary`, `villagesBoundary` |
| **5. Presentation** | Interaction / basemap | `basemap` (`http(s)` URL only), `hover` (`1`/`0`) |

---

## Route Reference & Shareable Examples

### `/` — Home
Pre-selects the location dropdowns from URL params and forwards them to `/explore_data` and `/kyl_dashboard`:
```text
/?state=Bihar&district=Banka&tehsil=Banka
```

### `/explore_data` — GeoLibre Data Explorer
Full bidirectional deep linking across admin scope, visible catalog layers (including automatic WFS lazy hydration), camera/bbox, basemap, and hover toggle:
```text
/explore_data?state=Assam&district=Cachar&tehsil=Lakhipur
/explore_data?blockId=654
/explore_data?state=Bihar&district=Banka&tehsil=Banka&layers=terrain,hydrological_boundaries,demographics&lat=24.885&lng=86.921&zoom=12.25
/explore_data?state=Bihar&district=Banka&tehsil=Banka&bbox=86.75,24.72,87.05,24.98&layers=lulc_24_25_l3&hover=1
```
- `layers` accepts short catalog IDs (e.g., `terrain`, `demographics`, `lulc_24_25_l3`) or full `corestack-*` IDs, or `none` when all layers are hidden.
- Explicit `lat`/`lng`/`zoom` (or `bbox`) suppresses the default tehsil `fitBounds` on startup so the exact shared camera is preserved.
- **Copy link** in the header queries the live GeoLibre camera (`getView`) before copying so pure map pans are captured accurately.

### `/kyl_dashboard` — Know Your Landscape Dashboard
Bidirectional hydration and URL sync via `useKylDeepLinkSync`:
```text
/kyl_dashboard?state=Bihar&district=Banka&tehsil=Banka
/kyl_dashboard?state=Bihar&district=Banka&tehsil=Banka&mws=123_456&tab=mws&view=analyze
/kyl_dashboard?state=Bihar&district=Banka&tehsil=Banka&mws=123_456&village=245101&tab=village&overlays=waterbodies,farms&layer=terrainCluster_ID&year=23_24&lat=24.88&lng=86.92&zoom=12.5
```

### `/landscape-stewardship` & `/landscape-stewardship/plan-view`
- `/landscape-stewardship?view=steward&state=10&stateName=Bihar&district=56&districtName=Jamui` (drilling into a state preserves `view` and `org`).
- `/landscape-stewardship/plan-view?id=42&tab=works&subtab=gw&lang=hi` (URL `id` takes precedence over stale `sessionStorage`; `tab`, `subtab`, and `lang` stay synced in the URL).
- `/landscape-stewardship/steward-view/:organization/:facilitator?stateId=...&districtId=...`

### `/rwb` & `/agrohorticulture` & `/dashboard/:dashboardType`
- `/rwb?type=project&orgId=5&projectId=12&project_name=Demo&view=map`
- `/rwb?type=tehsil&state=Bihar&district=Banka&block=Banka&waterbody=WB_01` (also accepts `tehsil=`)
- `/agrohorticulture?orgId=5&projectId=18` (hydrates organization + project and opens the plantation dashboard on reload)
- `/dashboard/waterbody?orgId=5&orgName=Example`

---

## Adding Deep Links to Any New Page or Control (5-Line Recipe)

1. **Add the route/param keys** in [`schema.js`](./schema.js) and a parser/builder pair in [`codec.js`](./codec.js).
2. **Hydrate initial state** on mount from `location.search`, and **write changes** with `useDeepLinkWriter()`:

```jsx
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { CopyDeepLinkButton, toSearchParams, useDeepLinkWriter } from "../deepLinks";

function MyPage() {
  const location = useLocation();
  const { patchParams } = useDeepLinkWriter();
  const [tab, setTab] = useState(() => toSearchParams(location.search).get("tab") || "overview");

  useEffect(() => {
    patchParams({ tab: tab === "overview" ? "" : tab }, { replace: true });
  }, [patchParams, tab]);

  return <CopyDeepLinkButton />;
}
```

3. For high-frequency map camera updates (`moveend`), pass `{ replace: true, debounceMs: 300 }` to `patchParams`.
4. To resolve admin dropdowns from names, slugs, or numeric IDs, call `resolveAdminHierarchy(statesData, parseAdminScopeParams(location.search))`.

# AGENTS.md — CoRE Stack Landscape Explorer

Authoritative engineering and maintenance rules for AI coding agents (Antigravity, Claude Code, Codex, Cursor, Copilot, etc.) working in `core-stack-org/landscape-explorer`.

---

## 1. Mandatory GeoLibre Health & Drift Check (Run Whenever You Work Here)

Landscape Explorer's `/explore_data` workspace embeds [GeoLibre](https://github.com/opengeos/GeoLibre) and validates every generated `.geolibre.json` project against `@geolibre/core`. **GeoLibre evolves rapidly — never let this repository drift onto stale packages or frozen self-hosted snapshots.**

Whenever you begin a session in this repository (especially when touching `/explore_data`, `src/config/geolibre*`, `src/components/geolibre/`, dependencies, builds, or maintenance tasks):

1. **Check current alignment and upstream GeoLibre releases:**
   ```bash
   npm run geolibre:check
   ```
2. **Interpret the result responsibly:**
   - **`up-to-date`**: Proceed with the user's task.
   - **`update-available` (compatible `3.x` minor/patch release)**:
     - If you are performing maintenance or GeoLibre work (or the user asks to keep things updated), run:
       ```bash
       npm run geolibre:sync
       ```
     - This script bumps `@geolibre/core`, updates `GEOLIBRE_CONFIG.version` and `.env.example`, runs the build guard, zero-warning GeoLibre ESLint, full `npm run test:geolibre` (including `@geolibre/core`'s `parseProject()` schema validation across all KYL layers), and `CI=false npm run build`, appends an entry to `docs/GEOLIBRE_STATUS.md`, and rolls back automatically if any check fails.
     - If you are on an unrelated feature branch, mention the available GeoLibre update concisely in your final report to the user so CoRE Stack stays informed without polluting an unrelated PR.
   - **`major-upgrade-available` (e.g., `4.0.0+`)**:
     - **NEVER auto-bump `supportedMajorVersion`** or relax tests to force a major release through.
     - Review upstream release notes, record an advisory note in `docs/GEOLIBRE_STATUS.md` (or open a review issue), and ask CoRE Stack engineers for explicit sign-off after full live `/explore_data` verification.
   - **`policy-violation`**:
     - Stop and fix the policy violation before shipping (e.g., someone re-introduced a hardcoded static Docker URL or let `package.json` and `geolibre.config.js` drift apart).

---

## 2. Non-Negotiable Rolling + Fast-Failover Architecture (No Frozen Docker Snapshots)

**`DEFAULT_VIEWER_URL` in `src/config/geolibre.config.js` MUST remain `https://web.geolibre.app/`, backed by automatic 4-second hedged multi-host failover across CoRE Stack's continuously-updated mirror (`https://geolibre.core-stack.org/`) and the Cloudflare upstream mirror (`https://geolibre.app/demo/`).**

Why manual/frozen GeoLibre Docker deployments (such as the Oct 21, 2026 `https://geolibre.core-stack.org/` snapshot) are prohibited, and how CoRE Stack's mirror works properly:

1. **Fast automatic failover when the official platform lags ("Happy Eyeballs"):**
   - At `t = 0s`, `GeoLibreFrame` loads `https://web.geolibre.app/` (or a 15-minute `sessionStorage`-cached fast mirror if `web.geolibre.app` already lagged earlier in the user's tab session).
   - If the primary host has not completed a compatible `geolibre:ready` handshake within **4 seconds** (`REACT_APP_GEOLIBRE_HEDGE_DELAY_MS`), `GeoLibreFrame` races `https://geolibre.core-stack.org/` **in parallel** without aborting the primary load (and immediately promotes `https://geolibre.app/demo/` on Cloudflare if any candidate responds with a stale version `< 3.6.0` or lags another 4s).
   - The **first compatible `3.x` host wins immediately**, unmounts slower standby iframes, and loads the user's map in seconds instead of waiting 90 seconds.
   - Bonus protection: if upstream `web.geolibre.app` ever ships a breaking `v4.0.0` before CoRE Stack migrates, KYL rejects `4.0.0` immediately and fails over to CoRE Stack's verified `3.x` mirror with zero downtime.
2. **CoRE Stack's mirror MUST stay continuously updated (never a frozen Docker container):**
   - GeoLibre Web is a pure static client-side SPA (`opengeos/geolibre-web`, `gh-pages` branch, ~75 MB). KYL fetches all WFS/WMS/WCS directly from `geoserver.core-stack.org` in the browser and never requires GeoLibre's Python sidecar.
   - Keep `https://geolibre.core-stack.org/` synced automatically via `npm run geolibre:mirror-sync` (`scripts/geolibre-mirror-sync.mjs` — supports AWS S3 + CloudFront, static nginx `--local-dir`, or `rsync`, plus automated sync in `.github/workflows/geolibre-autoupdate.yml`). Run `node scripts/geolibre-mirror-sync.mjs --print-ops-setup` for turnkey ops commands.
3. **Multi-layer safeguards are enforced automatically:**
   - **Build time (`npm run prebuild` / `scripts/geolibre-build-guard.mjs`)**: Blocks builds if `src/config/geolibre.config.js` or a deployment `.env` hard-pins `REACT_APP_GEOLIBRE_URL=https://geolibre.core-stack.org/` (bypassing the automatic 3-host failover pool) without `REACT_APP_GEOLIBRE_ALLOW_SELF_HOSTED=true`.
   - **Important Ops Distinction (`SEFT`)**: `REACT_APP_ASK_CORE_STACK_URL` (e.g., `https://geolibre.core-stack.org/seft/`) is a separate reverse-proxied SEFT API path on that server and is **completely independent** of the GeoLibre viewer host. Never block or modify `REACT_APP_ASK_CORE_STACK_URL` when enforcing GeoLibre viewer rules.

If an air-gapped deployment ever genuinely requires a single-host pinned mirror:
- Deploy immutable versioned paths via CI (`REACT_APP_GEOLIBRE_URL_TEMPLATE=https://<host>/geolibre/{version}/` with `REACT_APP_GEOLIBRE_STRICT_VERSION=true` and `REACT_APP_GEOLIBRE_ALLOW_SELF_HOSTED=true`). Never hardcode a static single-host URL in `src/config/geolibre.config.js`.

---

## 3. Keeping the CoRE Stack Team Informed

People across CoRE Stack (frontend devs, ops/deployment engineers, researchers, and leadership) depend on knowing what changed and whether any deployment action is needed — without reading raw code diffs.

Whenever you upgrade GeoLibre or modify the `/explore_data` integration:

1. **Update `docs/GEOLIBRE_STATUS.md`** with:
   - The verified baseline version (`GeoLibre vX.Y.Z`, `@geolibre/core@X.Y.Z`, project format `0.2.0`).
   - Plain-language highlights of what the upstream GeoLibre upgrade actually improves for CoRE Stack users.
   - Explicit ops/deployment notes (e.g., whether any `.env` variable needs updating — normally **none**).
   - Exact verification commands run and their results.
2. **Write clear PR / commit summaries** stating:
   - What changed in Landscape Explorer vs upstream GeoLibre.
   - Which verification gates passed (never claim live WMS/WFS/WCS visual success from unit tests alone).
   - Any breaking change, compatibility alert, or manual follow-up needed from CoRE Stack maintainers.

---

## 4. Responsible Update Verification Gates

Before committing or opening a PR touching GeoLibre integration, config, scripts, or workflows, run **all** of these checks and confirm zero failures:

```bash
node scripts/geolibre-build-guard.mjs
npx eslint --max-warnings=0 src/config/basemaps.config.js src/config/geolibre.config.js src/config/geolibre.config.test.js src/theme/ src/components/PlatformViewControls.jsx src/components/geolibre/
npm run geolibre:check
npm run test:geolibre
CI=false npm run build
git diff --check
```

- **Why `CI=false npm run build`?** Pre-existing unrelated ESLint warnings exist in legacy non-GeoLibre KYL pages; CRA fails the entire build when `CI=true` on any warning. Zero warnings are strictly enforced on all GeoLibre files via the dedicated `eslint --max-warnings=0` gate above.
- **Never weaken assertions** in `geolibre.config.test.js`, `geolibreProject.test.js` (especially `@geolibre/core`'s `parseProject()` round-trip test), `geolibreReadiness.test.js`, or `GeoLibreFrame.test.jsx` to hide an upstream breaking change.

---

## 5. Repository & Domain References

- **Base branch for PRs:** `development` (do not commit directly to `main`).
- **GeoLibre integration status & upgrade ledger:** [`docs/GEOLIBRE_STATUS.md`](docs/GEOLIBRE_STATUS.md)
- **Layer catalog, styling, GeoServer, and lazy hydration rules:** [`src/components/geolibre/SKILL.md`](src/components/geolibre/SKILL.md)
- **GeoLibre architecture & runtime sequence:** [`src/components/geolibre/README.md`](src/components/geolibre/README.md)
- **CI workflows:**
  - `.github/workflows/geolibre-ci.yml` — PR/push policy guard, lint, contract tests, and build verification.
  - `.github/workflows/geolibre-autoupdate.yml` — Twice-weekly scheduled sync against upstream `opengeos/GeoLibre` and npm `@geolibre/core` with automated PRs and compatibility/major-release alerts.

#!/usr/bin/env node
/**
 * Continuous GeoLibre upstream drift checker and responsible updater for
 * core-stack-org/landscape-explorer.
 *
 * Usage:
 *   node scripts/geolibre-sync.mjs --check [--offline] [--json] [--fail-on-outdated] [--summary-file <path>]
 *   node scripts/geolibre-sync.mjs --apply [--target-version <x.y.z>] [--pr-body-file <path>] [--summary-file <path>] [--no-rollback]
 */

import fs from "node:fs";
import path from "node:path";
import { execSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

const PATHS = {
  packageJson: path.join(REPO_ROOT, "package.json"),
  packageLock: path.join(REPO_ROOT, "package-lock.json"),
  configJs: path.join(REPO_ROOT, "src/config/geolibre.config.js"),
  envExample: path.join(REPO_ROOT, ".env.example"),
  statusDoc: path.join(REPO_ROOT, "docs/GEOLIBRE_STATUS.md"),
  installedCorePkg: path.join(
    REPO_ROOT,
    "node_modules/@geolibre/core/package.json"
  ),
};

const OFFICIAL_ROLLING_URL = "https://web.geolibre.app/";
const CORESTACK_MIRROR_URL = "https://geolibre.core-stack.org/";
const CLOUDFLARE_MIRROR_URL = "https://geolibre.app/demo/";
const NPM_CORE_LATEST_URL = "https://registry.npmjs.org/@geolibre/core/latest";
const GITHUB_RELEASES_URL =
  "https://api.github.com/repos/opengeos/GeoLibre/releases?per_page=15";

function parseArgs(argv) {
  const args = {
    mode: "check",
    offline: false,
    json: false,
    failOnOutdated: false,
    noRollback: false,
    targetVersion: null,
    summaryFile: null,
    prBodyFile: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--check") args.mode = "check";
    else if (token === "--apply") args.mode = "apply";
    else if (token === "--offline") args.offline = true;
    else if (token === "--json") args.json = true;
    else if (token === "--fail-on-outdated") args.failOnOutdated = true;
    else if (token === "--no-rollback") args.noRollback = true;
    else if (token === "--target-version") args.targetVersion = argv[++i];
    else if (token === "--summary-file") args.summaryFile = argv[++i];
    else if (token === "--pr-body-file") args.prBodyFile = argv[++i];
  }
  return args;
}

function parseSemver(value) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(
    String(value || "").trim()
  );
  return match ? match.slice(1).map(Number) : null;
}

function compareSemver(a, b) {
  const left = Array.isArray(a) ? a : parseSemver(a);
  const right = Array.isArray(b) ? b : parseSemver(b);
  if (!left || !right) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return 0;
}

function stripRangePrefix(spec) {
  return String(spec || "").replace(/^[~^>=<\s]+/, "").trim();
}

function readLocalState() {
  const pkg = JSON.parse(fs.readFileSync(PATHS.packageJson, "utf8"));
  const configText = fs.readFileSync(PATHS.configJs, "utf8");
  const envExampleText = fs.existsSync(PATHS.envExample)
    ? fs.readFileSync(PATHS.envExample, "utf8")
    : "";

  const officialUrl =
    configText.match(
      /export\s+const\s+OFFICIAL_GEOLIBRE_VIEWER_URL\s*=\s*["']([^"']+)["']/
    )?.[1] || null;
  const defaultViewerExpr =
    configText.match(/const\s+DEFAULT_VIEWER_URL\s*=\s*([^;\n]+)/)?.[1]?.trim() ||
    null;
  const configVersion =
    configText.match(
      /version:\s*process\.env\.REACT_APP_GEOLIBRE_VERSION\s*\|\|\s*["']([^"']+)["']/
    )?.[1] || null;
  const minimumCompatibleVersion =
    configText.match(/minimumCompatibleVersion:\s*["']([^"']+)["']/)?.[1] ||
    null;
  const supportedMajorVersion = Number(
    configText.match(/supportedMajorVersion:\s*(\d+)/)?.[1] || NaN
  );
  const projectFormatVersion =
    configText.match(
      /export\s+const\s+GEOLIBRE_PROJECT_FORMAT_VERSION\s*=\s*["']([^"']+)["']/
    )?.[1] || null;

  const coreSpec = pkg.dependencies?.["@geolibre/core"] || null;
  const coreSpecVersion = stripRangePrefix(coreSpec);
  const installedCoreVersion = fs.existsSync(PATHS.installedCorePkg)
    ? JSON.parse(fs.readFileSync(PATHS.installedCorePkg, "utf8")).version
    : null;
  const envExampleVersion =
    envExampleText.match(/REACT_APP_GEOLIBRE_VERSION=([0-9]+\.[0-9]+\.[0-9]+)/)?.[1] ||
    null;

  const policyErrors = [];
  if (officialUrl !== OFFICIAL_ROLLING_URL) {
    policyErrors.push(
      `OFFICIAL_GEOLIBRE_VIEWER_URL must be "${OFFICIAL_ROLLING_URL}" (found ${officialUrl}).`
    );
  }
  const defaultOk =
    defaultViewerExpr === "OFFICIAL_GEOLIBRE_VIEWER_URL" ||
    defaultViewerExpr === `"${OFFICIAL_ROLLING_URL}"` ||
    defaultViewerExpr === `'${OFFICIAL_ROLLING_URL}'`;
  if (!defaultOk) {
    policyErrors.push(
      `DEFAULT_VIEWER_URL must point to ${OFFICIAL_ROLLING_URL} (found ${defaultViewerExpr}).`
    );
  }
  if (!parseSemver(configVersion)) {
    policyErrors.push(`GEOLIBRE_CONFIG.version is invalid (${configVersion}).`);
  }
  if (!parseSemver(coreSpecVersion)) {
    policyErrors.push(
      `package.json @geolibre/core version is invalid (${coreSpec}).`
    );
  }
  if (
    parseSemver(configVersion) &&
    parseSemver(coreSpecVersion) &&
    compareSemver(configVersion, coreSpecVersion) !== 0
  ) {
    policyErrors.push(
      `Local version drift: GEOLIBRE_CONFIG.version (${configVersion}) != package.json @geolibre/core (${coreSpec}).`
    );
  }
  if (
    installedCoreVersion &&
    parseSemver(configVersion) &&
    compareSemver(installedCoreVersion, configVersion) < 0
  ) {
    policyErrors.push(
      `Installed node_modules/@geolibre/core (${installedCoreVersion}) is older than GEOLIBRE_CONFIG.version (${configVersion}). Run npm install.`
    );
  }

  return {
    officialUrl,
    defaultViewerExpr,
    configVersion,
    minimumCompatibleVersion,
    supportedMajorVersion,
    projectFormatVersion,
    coreSpec,
    coreSpecVersion,
    installedCoreVersion,
    envExampleVersion,
    policyErrors,
  };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function extractReleaseBullets(body, maxBullets = 4) {
  if (!body) return [];
  return String(body)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^[-*]\s+\S/.test(line))
    .slice(0, maxBullets)
    .map((line) => {
      const cleaned = line.replace(/^[-*]\s+/, "").trim();
      return cleaned.length > 220 ? `${cleaned.slice(0, 217)}...` : cleaned;
    });
}

async function fetchUpstreamState(currentVersion) {
  const result = {
    online: true,
    latestNpmVersion: null,
    latestGithubVersion: null,
    latestReleaseUrl: null,
    missedReleases: [],
    rollingHost: { url: OFFICIAL_ROLLING_URL, ok: false, status: null, lastModified: null },
    corestackMirrorHost: { url: CORESTACK_MIRROR_URL, reachable: false, lastModified: null, staleDays: null },
    cloudflareMirrorHost: { url: CLOUDFLARE_MIRROR_URL, ok: false, status: null, lastModified: null },
    warnings: [],
  };

  try {
    const npmResp = await fetchWithTimeout(NPM_CORE_LATEST_URL, {
      headers: { Accept: "application/json", "User-Agent": "core-stack-landscape-explorer-sync" },
    });
    if (!npmResp.ok) throw new Error(`npm HTTP ${npmResp.status}`);
    const npmData = await npmResp.json();
    result.latestNpmVersion = npmData.version || null;
  } catch (error) {
    result.warnings.push(`Could not query npm @geolibre/core: ${error.message}`);
  }

  try {
    const headers = {
      Accept: "application/vnd.github+json",
      "User-Agent": "core-stack-landscape-explorer-sync",
    };
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
    if (token) headers.Authorization = `Bearer ${token}`;
    const ghResp = await fetchWithTimeout(GITHUB_RELEASES_URL, { headers });
    if (!ghResp.ok) throw new Error(`GitHub API HTTP ${ghResp.status}`);
    const releases = await ghResp.json();
    const stableReleases = (Array.isArray(releases) ? releases : []).filter(
      (r) => !r.draft && !r.prerelease && parseSemver(r.tag_name)
    );
    if (stableReleases.length > 0) {
      result.latestGithubVersion = stableReleases[0].tag_name.replace(/^v/, "");
      result.latestReleaseUrl = stableReleases[0].html_url;
      if (parseSemver(currentVersion)) {
        result.missedReleases = stableReleases
          .filter((r) => compareSemver(r.tag_name, currentVersion) > 0)
          .map((r) => ({
            tag: r.tag_name,
            version: r.tag_name.replace(/^v/, ""),
            publishedAt: r.published_at,
            url: r.html_url,
            highlights: extractReleaseBullets(r.body, 3),
          }));
      }
    }
  } catch (error) {
    result.warnings.push(`Could not query opengeos/GeoLibre releases: ${error.message}`);
  }

  try {
    const webResp = await fetchWithTimeout(OFFICIAL_ROLLING_URL, { method: "HEAD" });
    result.rollingHost = {
      url: OFFICIAL_ROLLING_URL,
      ok: webResp.ok,
      status: webResp.status,
      lastModified: webResp.headers.get("last-modified"),
    };
  } catch (error) {
    result.warnings.push(`Could not probe ${OFFICIAL_ROLLING_URL}: ${error.message}`);
  }

  try {
    const mirrorResp = await fetchWithTimeout(CORESTACK_MIRROR_URL, { method: "HEAD" }, 5000);
    const lastModified = mirrorResp.headers.get("last-modified");
    let staleDays = null;
    if (lastModified) {
      const diffMs = Date.now() - Date.parse(lastModified);
      if (Number.isFinite(diffMs) && diffMs >= 0) {
        staleDays = Math.floor(diffMs / 86400000);
      }
    }
    result.corestackMirrorHost = {
      url: CORESTACK_MIRROR_URL,
      reachable: mirrorResp.ok,
      lastModified,
      staleDays,
    };
  } catch {
    // Non-fatal: hedged failover falls back across official Fastly & Cloudflare hosts.
  }

  try {
    const cfResp = await fetchWithTimeout(CLOUDFLARE_MIRROR_URL, { method: "HEAD" }, 5000);
    result.cloudflareMirrorHost = {
      url: CLOUDFLARE_MIRROR_URL,
      ok: cfResp.ok,
      status: cfResp.status,
      lastModified: cfResp.headers.get("last-modified"),
    };
  } catch {
    // Non-fatal informational probe.
  }

  return result;
}

function classifyReport(local, upstream, targetOverride = null) {
  if (local.policyErrors.length > 0) {
    return { status: "policy-violation", targetVersion: null, majorUpgradeAvailable: false };
  }
  const latestPublished = targetOverride || upstream?.latestNpmVersion || null;
  if (!latestPublished || !parseSemver(latestPublished)) {
    return { status: "up-to-date", targetVersion: null, majorUpgradeAvailable: false };
  }
  const cmp = compareSemver(latestPublished, local.configVersion);
  if (cmp <= 0) {
    return { status: "up-to-date", targetVersion: null, majorUpgradeAvailable: false };
  }
  const targetMajor = parseSemver(latestPublished)[0];
  if (targetMajor > local.supportedMajorVersion) {
    return {
      status: "major-upgrade-available",
      targetVersion: latestPublished,
      majorUpgradeAvailable: true,
    };
  }
  return {
    status: "update-available",
    targetVersion: latestPublished,
    majorUpgradeAvailable: false,
  };
}

function renderSummaryMarkdown(report) {
  const { local, upstream, status, targetVersion } = report;
  const rows = [
    ["Status", `\`${status}\``],
    ["Default Viewer Host", `\`${local.officialUrl || "INVALID"}\` (rolling upstream)`],
    ["Configured Baseline (`GEOLIBRE_CONFIG.version`)", `\`${local.configVersion}\``],
    ["Compatibility Window", `\`>= ${local.minimumCompatibleVersion}\` through major \`${local.supportedMajorVersion}.x\``],
    ["`@geolibre/core` in `package.json`", `\`${local.coreSpec}\` (installed: \`${local.installedCoreVersion || "not installed"}\`)`],
    ["Project Schema Version", `\`${local.projectFormatVersion}\``],
  ];
  if (upstream) {
    rows.push(["Upstream npm `@geolibre/core@latest`", `\`${upstream.latestNpmVersion || "unavailable"}\``]);
    rows.push(["Upstream GitHub `opengeos/GeoLibre`", upstream.latestGithubVersion ? `\`v${upstream.latestGithubVersion}\`` : "`unavailable`"]);
    rows.push([
      "Live Primary (`https://web.geolibre.app/`)",
      upstream.rollingHost.ok
        ? `HTTP ${upstream.rollingHost.status} (Last-Modified: ${upstream.rollingHost.lastModified || "n/a"})`
        : `Unreachable (${upstream.rollingHost.status || "error"})`,
    ]);
    if (upstream.corestackMirrorHost?.reachable && upstream.corestackMirrorHost.lastModified) {
      const staleNote =
        upstream.corestackMirrorHost.staleDays !== null &&
        upstream.corestackMirrorHost.staleDays > 7
          ? `~${upstream.corestackMirrorHost.staleDays} days old — run \`npm run geolibre:mirror-sync\` to enable 4s failover`
          : `fresh (~${upstream.corestackMirrorHost.staleDays ?? 0} days old — ready for 4s failover)`;
      rows.push([
        "CoRE Stack Mirror (`geolibre.core-stack.org`)",
        `Last-Modified: ${upstream.corestackMirrorHost.lastModified} (${staleNote})`,
      ]);
    }
    rows.push([
      "Cloudflare Mirror (`https://geolibre.app/demo/`)",
      upstream.cloudflareMirrorHost?.ok
        ? `HTTP ${upstream.cloudflareMirrorHost.status} (Last-Modified: ${upstream.cloudflareMirrorHost.lastModified || "n/a"})`
        : `Unreachable (${upstream.cloudflareMirrorHost?.status || "error"})`,
    ]);
  }
  if (targetVersion) {
    rows.push(["Candidate Upstream Release", `\`${targetVersion}\``]);
  }

  const lines = [
    "## GeoLibre Continuous Integration Status",
    "",
    "| Check | Value |",
    "|---|---|",
    ...rows.map(([k, v]) => `| ${k} | ${v} |`),
    "",
  ];

  if (local.policyErrors.length > 0) {
    lines.push("### Policy Violations", "");
    for (const err of local.policyErrors) lines.push(`- ${err}`);
    lines.push("");
  }

  if (upstream?.missedReleases?.length > 0) {
    lines.push("### Pending Upstream GeoLibre Releases", "");
    for (const rel of upstream.missedReleases.slice(0, 8)) {
      const dateStr = rel.publishedAt ? rel.publishedAt.slice(0, 10) : "unknown";
      lines.push(`- [${rel.tag}](${rel.url}) (${dateStr})`);
      for (const bullet of rel.highlights.slice(0, 2)) {
        lines.push(`  - ${bullet}`);
      }
    }
    lines.push("");
  }

  return lines.join("\n");
}

function renderPrBody({ fromVersion, toVersion, missedReleases, verification, failedGate, majorUpgrade }) {
  if (majorUpgrade) {
    return [
      `## GeoLibre Major Release Advisory: \`v${toVersion}\``,
      "",
      `Upstream \`opengeos/GeoLibre\` published **\`v${toVersion}\`**, which crosses Landscape Explorer's current \`supportedMajorVersion\` ceiling.`,
      "",
      "Per `AGENTS.md`, automatic sync **never** bumps `supportedMajorVersion` without explicit compatibility review by CoRE Stack engineers.",
      "",
      "### Required Review Checklist",
      "- [ ] Review upstream breaking changes in the release notes below.",
      `- [ ] Run \`node scripts/geolibre-sync.mjs --apply --target-version ${toVersion} --no-rollback\` on a feature branch after updating \`supportedMajorVersion\` in \`src/config/geolibre.config.js\`.`,
      "- [ ] Confirm `parseProject()` in `src/components/geolibre/geolibreProject.test.js` passes for all KYL layers.",
      "- [ ] Manually verify `/explore_data` live on `https://web.geolibre.app/` (WFS lazy hydration, WMS styles, raster legends, WCS GeoTIFF export, hover/click popups).",
      "- [ ] Update `docs/GEOLIBRE_STATUS.md` so CoRE Stack maintainers and ops are informed.",
      "",
      "### Upstream Releases",
      ...(missedReleases || []).slice(0, 5).map((r) => `- [${r.tag}](${r.url}) (${(r.publishedAt || "").slice(0, 10)})`),
      "",
    ].join("\n");
  }

  if (failedGate) {
    return [
      `## GeoLibre Compatibility Alert: \`v${fromVersion}\` → \`v${toVersion}\``,
      "",
      `Automated GeoLibre sync attempted to upgrade \`@geolibre/core\` and the KYL baseline from \`${fromVersion}\` to \`${toVersion}\`, but verification failed at **${failedGate.name}**.`,
      "",
      "No broken PR was opened; the working tree was rolled back automatically.",
      "",
      "### Failure Output",
      "```text",
      failedGate.output.slice(-3500),
      "```",
      "",
      "### Next Steps for CoRE Stack Engineers",
      `1. Inspect upstream release notes for \`v${toVersion}\`.`,
      `2. Reproduce locally: \`node scripts/geolibre-sync.mjs --apply --target-version ${toVersion} --no-rollback\`.`,
      "3. Update any affected KYL contract or style adapter, verify `npm run test:geolibre` and `CI=false npm run build`, and record the resolution in `docs/GEOLIBRE_STATUS.md`.",
      "",
    ].join("\n");
  }

  const releaseSection =
    missedReleases && missedReleases.length > 0
      ? missedReleases
          .slice(0, 6)
          .flatMap((r) => [
            `- **[${r.tag}](${r.url})** (${(r.publishedAt || "").slice(0, 10)})`,
            ...r.highlights.slice(0, 2).map((b) => `  - ${b}`),
          ])
      : [`- Synced to \`@geolibre/core@${toVersion}\`.`];

  return [
    `## Summary`,
    "",
    `Responsibly syncs Landscape Explorer's GeoLibre integration from **\`v${fromVersion}\`** to **\`v${toVersion}\`** while keeping \`https://web.geolibre.app/\` as the rolling upstream viewer host.`,
    "",
    "### What Changed",
    `- Updated \`@geolibre/core\` in \`package.json\` and \`package-lock.json\` to \`^${toVersion}\` (\`${toVersion}\`).`,
    `- Updated \`GEOLIBRE_CONFIG.version\` in \`src/config/geolibre.config.js\` and \`.env.example\` to \`${toVersion}\`.`,
    `- Appended a plain-language team status entry to \`docs/GEOLIBRE_STATUS.md\`.`,
    "",
    "### Upstream GeoLibre Highlights",
    ...releaseSection,
    "",
    "### Automated Verification Gates",
    ...verification.map((step) => `- [x] \`${step.cmd}\` — passed`),
    "",
    "### Ops Note for CoRE Stack Deployers",
    "- No Docker rebuild is needed: `/explore_data` uses the rolling CDN-hosted `https://web.geolibre.app/` viewer.",
    "- Ensure `REACT_APP_GEOLIBRE_URL` is unset in deployment `.env` files (`REACT_APP_ASK_CORE_STACK_URL` for `/seft/` is unaffected).",
    "",
  ].join("\n");
}

function runCommand(cmd, envOverrides = {}) {
  const result = spawnSync(cmd, {
    cwd: REPO_ROOT,
    shell: true,
    encoding: "utf8",
    env: { ...process.env, ...envOverrides },
  });
  return {
    ok: result.status === 0,
    status: result.status,
    output: `${result.stdout || ""}\n${result.stderr || ""}`.trim(),
  };
}

function updateStatusLedger({ fromVersion, toVersion, missedReleases }) {
  if (!fs.existsSync(PATHS.statusDoc)) return;
  let content = fs.readFileSync(PATHS.statusDoc, "utf8");
  const today = new Date().toISOString().slice(0, 10);

  content = content.replace(
    /(\*\*Current Verified Baseline:\*\* )`[^`]+`/,
    `$1\`GeoLibre v${toVersion}\` (\`@geolibre/core@${toVersion}\`)`
  );
  content = content.replace(
    /(\*\*Last Verified:\*\* )`[^`]+`/,
    `$1\`${today}\``
  );

  const marker = "<!-- GEOLIBRE_LEDGER_START -->";
  const highlights =
    missedReleases && missedReleases.length > 0
      ? missedReleases
          .slice(0, 3)
          .map((r) => `[${r.tag}](${r.url})`)
          .join(", ")
      : `v${toVersion}`;
  const entry = `| ${today} | \`${fromVersion}\` → \`${toVersion}\` | Automated/agent sync (${highlights}) | Build guard, ESLint, \`test:geolibre\` (incl. \`parseProject\`), CRA build |`;

  if (content.includes(marker)) {
    content = content.replace(marker, `${marker}\n${entry}`);
  }
  fs.writeFileSync(PATHS.statusDoc, content, "utf8");
}

function writeIfRequested(filePath, content) {
  if (!filePath) return;
  const resolved = path.resolve(REPO_ROOT, filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, content, "utf8");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const log = (msg) => {
    if (args.json) console.error(msg);
    else console.log(msg);
  };

  const local = readLocalState();
  const upstream = args.offline
    ? null
    : await fetchUpstreamState(local.configVersion);
  const classification = classifyReport(local, upstream, args.targetVersion);

  const report = {
    checkedAt: new Date().toISOString(),
    mode: args.mode,
    offline: args.offline,
    ...classification,
    local,
    upstream,
  };

  const summaryMd = renderSummaryMarkdown(report);
  writeIfRequested(args.summaryFile, summaryMd);

  if (args.mode === "check") {
    if (args.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      log(summaryMd);
    }
    if (report.status === "policy-violation") process.exit(1);
    if (args.failOnOutdated && report.status === "update-available") {
      process.exit(2);
    }
    process.exit(0);
  }

  // --apply mode
  if (report.status === "policy-violation") {
    log("Refusing --apply because existing GeoLibre policy checks failed:");
    for (const err of local.policyErrors) log(`  - ${err}`);
    process.exit(1);
  }

  if (report.status === "up-to-date") {
    log(
      `[geolibre-sync] Already up to date at GeoLibre v${local.configVersion}. No edits needed.`
    );
    if (args.json) console.log(JSON.stringify({ ...report, applied: false }, null, 2));
    process.exit(0);
  }

  if (report.status === "major-upgrade-available") {
    const advisory = renderPrBody({
      fromVersion: local.configVersion,
      toVersion: report.targetVersion,
      missedReleases: upstream?.missedReleases || [],
      majorUpgrade: true,
    });
    writeIfRequested(args.prBodyFile, advisory);
    log(
      `[geolibre-sync] Major GeoLibre release v${report.targetVersion} detected (ceiling: ${local.supportedMajorVersion}.x). Holding auto-upgrade and emitting advisory.`
    );
    if (args.json) {
      console.log(JSON.stringify({ ...report, applied: false }, null, 2));
    }
    process.exit(0);
  }

  const targetVersion = report.targetVersion;
  const fromVersion = local.configVersion;
  log(`[geolibre-sync] Syncing GeoLibre from v${fromVersion} to v${targetVersion}...`);

  const managedFiles = [
    PATHS.packageJson,
    PATHS.packageLock,
    PATHS.configJs,
    PATHS.envExample,
    PATHS.statusDoc,
  ];
  const backups = new Map();
  for (const filePath of managedFiles) {
    if (fs.existsSync(filePath)) {
      backups.set(filePath, fs.readFileSync(filePath, "utf8"));
    }
  }

  const rollback = () => {
    if (args.noRollback) return;
    for (const [filePath, contents] of backups.entries()) {
      fs.writeFileSync(filePath, contents, "utf8");
    }
    try {
      execSync("npm ci --no-audit --no-fund", { cwd: REPO_ROOT, stdio: "ignore" });
    } catch {
      // Best-effort restore of node_modules if lockfile rollback is needed.
    }
  };

  try {
    // 1. Bump package.json and install target @geolibre/core
    const pkg = JSON.parse(fs.readFileSync(PATHS.packageJson, "utf8"));
    pkg.dependencies["@geolibre/core"] = `^${targetVersion}`;
    fs.writeFileSync(PATHS.packageJson, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");

    const installRes = runCommand(
      `npm install @geolibre/core@${targetVersion} --no-audit --no-fund`
    );
    if (!installRes.ok) {
      throw { name: "npm install @geolibre/core", output: installRes.output };
    }

    // 2. Update src/config/geolibre.config.js and .env.example
    const updatedConfig = fs
      .readFileSync(PATHS.configJs, "utf8")
      .replace(
        /(version:\s*process\.env\.REACT_APP_GEOLIBRE_VERSION\s*\|\|\s*["'])([^"']+)(["'])/,
        `$1${targetVersion}$3`
      );
    fs.writeFileSync(PATHS.configJs, updatedConfig, "utf8");

    if (fs.existsSync(PATHS.envExample)) {
      const updatedEnv = fs
        .readFileSync(PATHS.envExample, "utf8")
        .replace(
          /(#\s*REACT_APP_GEOLIBRE_VERSION=)([0-9]+\.[0-9]+\.[0-9]+)/,
          `$1${targetVersion}`
        );
      fs.writeFileSync(PATHS.envExample, updatedEnv, "utf8");
    }

    // 3. Run mandatory verification gates
    const gates = [
      { name: "Build Guard", cmd: "node scripts/geolibre-build-guard.mjs" },
      {
        name: "GeoLibre ESLint (0 warnings)",
        cmd: "npx eslint --max-warnings=0 src/config/basemaps.config.js src/config/geolibre.config.js src/config/geolibre.config.test.js src/theme/ src/components/PlatformViewControls.jsx src/components/geolibre/",
      },
      { name: "GeoLibre Contract & Bridge Tests", cmd: "npm run test:geolibre" },
      { name: "Production CRA Build", cmd: "npm run build", env: { CI: "false" } },
    ];

    for (const gate of gates) {
      log(`[geolibre-sync] Running gate: ${gate.name}...`);
      const res = runCommand(gate.cmd, gate.env || {});
      if (!res.ok) {
        throw { name: gate.name, output: res.output };
      }
    }

    // 4. Update team status ledger and generate PR body
    updateStatusLedger({
      fromVersion,
      toVersion: targetVersion,
      missedReleases: upstream?.missedReleases || [],
    });

    const prBody = renderPrBody({
      fromVersion,
      toVersion: targetVersion,
      missedReleases: upstream?.missedReleases || [],
      verification: gates,
    });
    writeIfRequested(args.prBodyFile, prBody);

    log(`[geolibre-sync] Successfully verified and synced GeoLibre to v${targetVersion}.`);
    if (args.json) {
      console.log(
        JSON.stringify({ ...report, applied: true, targetVersion }, null, 2)
      );
    }
    process.exit(0);
  } catch (failedGate) {
    const normalizedFailure =
      failedGate && failedGate.name
        ? failedGate
        : { name: "unexpected error", output: String(failedGate?.stack || failedGate) };
    log(`[geolibre-sync] Verification failed at "${normalizedFailure.name}". Rolling back...`);
    rollback();
    const alertBody = renderPrBody({
      fromVersion,
      toVersion: targetVersion,
      missedReleases: upstream?.missedReleases || [],
      failedGate: normalizedFailure,
    });
    writeIfRequested(args.prBodyFile, alertBody);
    if (args.json) {
      console.log(
        JSON.stringify(
          { ...report, applied: false, failedGate: normalizedFailure.name },
          null,
          2
        )
      );
    }
    process.exit(1);
  }
}

main().catch((error) => {
  console.error("[geolibre-sync] Fatal error:", error);
  process.exit(1);
});

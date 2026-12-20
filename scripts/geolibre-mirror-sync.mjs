#!/usr/bin/env node
/**
 * Continuously syncs CoRE Stack's GeoLibre mirror (https://geolibre.core-stack.org/)
 * from the official prebuilt static web deployment (`opengeos/geolibre-web`,
 * branch `gh-pages`) after verifying KYL's GeoLibre compatibility baseline.
 *
 * Replaces manually frozen Docker deployments with zero-build static mirroring
 * while leaving `/seft/` on the nginx host completely untouched.
 *
 * Usage:
 *   node scripts/geolibre-mirror-sync.mjs --dry-run
 *   node scripts/geolibre-mirror-sync.mjs --local-dir /var/www/geolibre
 *   node scripts/geolibre-mirror-sync.mjs --s3-bucket <bucket> [--cloudfront-id <id>]
 *   node scripts/geolibre-mirror-sync.mjs --rsync-target user@host:/var/www/geolibre
 *   node scripts/geolibre-mirror-sync.mjs --print-ops-setup
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const CONFIG_PATH = path.join(REPO_ROOT, "src/config/geolibre.config.js");

const UPSTREAM_WEB_REPO =
  process.env.GEOLIBRE_WEB_MIRROR_REPO ||
  "https://github.com/opengeos/geolibre-web.git";
const UPSTREAM_WEB_BRANCH =
  process.env.GEOLIBRE_WEB_MIRROR_BRANCH || "gh-pages";

function parseArgs(argv) {
  const args = {
    dryRun: false,
    skipCheck: false,
    printOpsSetup: false,
    localDir: process.env.GEOLIBRE_MIRROR_LOCAL_DIR || null,
    s3Bucket: process.env.GEOLIBRE_MIRROR_S3_BUCKET || null,
    cloudfrontId: process.env.GEOLIBRE_MIRROR_CF_DISTRIBUTION_ID || null,
    rsyncTarget: process.env.GEOLIBRE_MIRROR_RSYNC_TARGET || null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--dry-run") args.dryRun = true;
    else if (token === "--skip-check") args.skipCheck = true;
    else if (token === "--print-ops-setup") args.printOpsSetup = true;
    else if (token === "--local-dir") args.localDir = argv[++i];
    else if (token === "--s3-bucket") args.s3Bucket = argv[++i];
    else if (token === "--cloudfront-id") args.cloudfrontId = argv[++i];
    else if (token === "--rsync-target") args.rsyncTarget = argv[++i];
  }
  return args;
}

function runOrThrow(command, args, options = {}) {
  const res = spawnSync(command, args, {
    encoding: "utf8",
    stdio: options.capture ? "pipe" : "inherit",
    cwd: options.cwd || REPO_ROOT,
    env: { ...process.env, ...(options.env || {}) },
  });
  if (res.status !== 0) {
    const details = options.capture
      ? `\n${res.stdout || ""}\n${res.stderr || ""}`.trim()
      : "";
    throw new Error(
      `Command failed (${res.status}): ${command} ${args.join(" ")}${details}`
    );
  }
  return (res.stdout || "").trim();
}

function readKylBaselineVersion() {
  const src = fs.readFileSync(CONFIG_PATH, "utf8");
  return (
    src.match(
      /version:\s*process\.env\.REACT_APP_GEOLIBRE_VERSION\s*\|\|\s*["']([^"']+)["']/
    )?.[1] || "unknown"
  );
}

function measureDirectory(rootDir) {
  let files = 0;
  let bytes = 0;
  const stack = [rootDir];
  while (stack.length > 0) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(fullPath);
      else if (entry.isFile()) {
        files += 1;
        bytes += fs.statSync(fullPath).size;
      }
    }
  }
  return { files, sizeMb: Number((bytes / (1024 * 1024)).toFixed(2)) };
}

function printOpsSetup() {
  console.log(`
CoRE Stack GeoLibre Mirror Continuous Sync — Ops Setup Options
==============================================================

Landscape Explorer races https://web.geolibre.app/ (t=0s) against CoRE Stack's
mirror https://geolibre.core-stack.org/ (t=4s) and https://geolibre.app/demo/
(Cloudflare CDN). Keeping https://geolibre.core-stack.org/ continuously synced
gives Indian users fast automatic failover whenever web.geolibre.app lags,
without leaving /seft/ affected.

Option A (Recommended — GitHub Actions -> S3 + CloudFront, matching www.explorer.core-stack.org):
  Set repository Variables / Secrets on core-stack-org/landscape-explorer:
    vars.GEOLIBRE_MIRROR_S3_BUCKET          = <your-s3-bucket-name>
    vars.GEOLIBRE_MIRROR_CF_DISTRIBUTION_ID = <optional-cloudfront-dist-id>
    secrets.AWS_ACCESS_KEY_ID / secrets.AWS_SECRET_ACCESS_KEY / vars.AWS_REGION
  Then .github/workflows/geolibre-autoupdate.yml syncs automatically twice a week
  and on manual dispatch after passing KYL's 88-layer contract tests.

Option B (Zero-Docker static nginx on the geolibre.core-stack.org VM — keeps /seft/ intact):
  Add a cron / systemd timer on the VM running every 6 hours:
    node /path/to/landscape-explorer/scripts/geolibre-mirror-sync.mjs --local-dir /var/www/geolibre
  Point nginx "location /" at /var/www/geolibre (try_files $uri $uri/ /index.html;)
  while leaving "location /seft/" untouched.

Option C (If retaining Docker temporarily on geolibre.core-stack.org):
  Replace the frozen Oct 2026 container with ghcr.io/opengeos/geolibre:latest and
  run a daily pull/restart timer (or Watchtower scoped only to that container):
    docker pull ghcr.io/opengeos/geolibre:latest && docker compose up -d geolibre
`.trim());
}

function syncLocalDir(stagingDir, targetDir) {
  const resolvedTarget = path.resolve(targetDir);
  fs.mkdirSync(resolvedTarget, { recursive: true });
  const hasRsync =
    spawnSync("which", ["rsync"], { encoding: "utf8" }).status === 0;
  if (hasRsync) {
    runOrThrow("rsync", ["-a", "--delete", `${stagingDir}/`, `${resolvedTarget}/`]);
  } else {
    for (const entry of fs.readdirSync(resolvedTarget)) {
      fs.rmSync(path.join(resolvedTarget, entry), { recursive: true, force: true });
    }
    fs.cpSync(stagingDir, resolvedTarget, { recursive: true });
  }
  console.log(`[geolibre-mirror-sync] Synced static bundle to ${resolvedTarget}`);
}

function syncS3(stagingDir, bucket, cloudfrontId) {
  const bucketUri = bucket.startsWith("s3://") ? bucket : `s3://${bucket}`;
  // Sync immutable hashed assets first with long cache lifetime, then HTML/JSON with revalidation.
  runOrThrow("aws", [
    "s3",
    "sync",
    stagingDir,
    bucketUri,
    "--delete",
    "--exclude",
    "index.html",
    "--exclude",
    "corestack-mirror-meta.json",
    "--exclude",
    "geolibre-runtime-config.js",
    "--cache-control",
    "public, max-age=31536000, immutable",
  ]);
  for (const shortLived of [
    "index.html",
    "corestack-mirror-meta.json",
    "geolibre-runtime-config.js",
  ]) {
    const filePath = path.join(stagingDir, shortLived);
    if (!fs.existsSync(filePath)) continue;
    runOrThrow("aws", [
      "s3",
      "cp",
      filePath,
      `${bucketUri.replace(/\/+$/, "")}/${shortLived}`,
      "--cache-control",
      "no-cache, must-revalidate",
    ]);
  }
  if (cloudfrontId) {
    runOrThrow("aws", [
      "cloudfront",
      "create-invalidation",
      "--distribution-id",
      cloudfrontId,
      "--paths",
      "/index.html",
      "/corestack-mirror-meta.json",
      "/geolibre-runtime-config.js",
    ]);
  }
  console.log(`[geolibre-mirror-sync] Synced static bundle to ${bucketUri}`);
}

function syncRsync(stagingDir, rsyncTarget) {
  const normalizedTarget = rsyncTarget.endsWith("/")
    ? rsyncTarget
    : `${rsyncTarget}/`;
  runOrThrow("rsync", ["-az", "--delete", `${stagingDir}/`, normalizedTarget]);
  console.log(`[geolibre-mirror-sync] Synced static bundle to ${normalizedTarget}`);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.printOpsSetup) {
    printOpsSetup();
    return;
  }

  if (!args.skipCheck) {
    console.log("[geolibre-mirror-sync] Verifying KYL GeoLibre policy before mirror sync...");
    runOrThrow("node", ["scripts/geolibre-sync.mjs", "--check", "--offline"]);
  }

  const kylBaselineVersion = readKylBaselineVersion();
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "geolibre-mirror-"));
  const stagingDir = path.join(tempRoot, "site");

  try {
    console.log(
      `[geolibre-mirror-sync] Fetching prebuilt GeoLibre Web bundle (${UPSTREAM_WEB_REPO}#${UPSTREAM_WEB_BRANCH})...`
    );
    runOrThrow(
      "git",
      [
        "clone",
        "--quiet",
        "--depth",
        "1",
        "--single-branch",
        "--branch",
        UPSTREAM_WEB_BRANCH,
        UPSTREAM_WEB_REPO,
        stagingDir,
      ],
      { capture: true }
    );

    const upstreamCommit = runOrThrow("git", ["rev-parse", "HEAD"], {
      cwd: stagingDir,
      capture: true,
    });
    const upstreamMessage = runOrThrow("git", ["log", "-1", "--pretty=%s"], {
      cwd: stagingDir,
      capture: true,
    });

    // Remove Git metadata and upstream web.geolibre.app CNAME before mirroring.
    fs.rmSync(path.join(stagingDir, ".git"), { recursive: true, force: true });
    fs.rmSync(path.join(stagingDir, "CNAME"), { force: true });

    const indexPath = path.join(stagingDir, "index.html");
    const assetsDir = path.join(stagingDir, "assets");
    if (!fs.existsSync(indexPath) || !fs.existsSync(assetsDir)) {
      throw new Error(
        "Upstream opengeos/geolibre-web snapshot is missing index.html or assets/."
      );
    }

    const metadata = {
      syncedAt: new Date().toISOString(),
      upstreamCommit,
      upstreamMessage,
      kylBaselineVersion,
      source: `${UPSTREAM_WEB_REPO}#${UPSTREAM_WEB_BRANCH}`,
    };
    fs.writeFileSync(
      path.join(stagingDir, "corestack-mirror-meta.json"),
      `${JSON.stringify(metadata, null, 2)}\n`,
      "utf8"
    );

    const stats = measureDirectory(stagingDir);
    console.log(
      `[geolibre-mirror-sync] Validated upstream snapshot: commit=${upstreamCommit.slice(0, 12)} ("${upstreamMessage}"), files=${stats.files}, size=${stats.sizeMb} MB, KYL baseline=${kylBaselineVersion}`
    );

    const hasTarget = Boolean(args.localDir || args.s3Bucket || args.rsyncTarget);
    if (args.dryRun || !hasTarget) {
      if (!args.dryRun && !hasTarget) {
        console.log(
          "[geolibre-mirror-sync] Dry-run complete (no deploy target configured). Pass --local-dir, --s3-bucket, --rsync-target, or --print-ops-setup."
        );
      } else {
        console.log("[geolibre-mirror-sync] --dry-run OK — upstream static mirror bundle verified.");
      }
      return;
    }

    if (args.localDir) syncLocalDir(stagingDir, args.localDir);
    if (args.s3Bucket) syncS3(stagingDir, args.s3Bucket, args.cloudfrontId);
    if (args.rsyncTarget) syncRsync(stagingDir, args.rsyncTarget);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error("[geolibre-mirror-sync] FAILED:", error.message || error);
  process.exit(1);
}

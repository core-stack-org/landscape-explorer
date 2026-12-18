#!/usr/bin/env node
/**
 * Build-time and CI guard preventing Landscape Explorer from silently regressing
 * back onto a frozen, unmanaged self-hosted GeoLibre Docker snapshot
 * (e.g. https://geolibre.core-stack.org/).
 *
 * Note: REACT_APP_ASK_CORE_STACK_URL (such as https://geolibre.core-stack.org/seft/)
 * is an independent SEFT API endpoint and is intentionally never blocked here.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const CONFIG_PATH = path.join(REPO_ROOT, "src/config/geolibre.config.js");

const OFFICIAL_ROLLING_URL = "https://web.geolibre.app/";
const LEGACY_FROZEN_ORIGINS = new Set(["https://geolibre.core-stack.org"]);

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const entries = {};
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    entries[key] = value;
  }
  return entries;
}

function resolveEffectiveEnv() {
  // Mirror Create React App env precedence (lowest to highest):
  // .env -> .env.local -> .env.production -> .env.production.local -> process.env
  const nodeEnv = process.env.NODE_ENV || "production";
  const candidates = [
    ".env",
    ".env.local",
    `.env.${nodeEnv}`,
    `.env.${nodeEnv}.local`,
  ];
  const merged = {};
  for (const name of candidates) {
    Object.assign(merged, parseEnvFile(path.join(REPO_ROOT, name)));
  }
  for (const key of [
    "REACT_APP_GEOLIBRE_URL",
    "REACT_APP_GEOLIBRE_URL_TEMPLATE",
    "REACT_APP_GEOLIBRE_ALLOW_SELF_HOSTED",
    "REACT_APP_GEOLIBRE_STRICT_VERSION",
  ]) {
    if (process.env[key] !== undefined) {
      merged[key] = process.env[key];
    }
  }
  return merged;
}

function originOf(urlValue) {
  if (!urlValue) return null;
  try {
    return new URL(urlValue.replaceAll("{version}", "0.0.0")).origin;
  } catch {
    return null;
  }
}

function main() {
  const errors = [];
  const configSource = fs.readFileSync(CONFIG_PATH, "utf8");

  const officialMatch = configSource.match(
    /export\s+const\s+OFFICIAL_GEOLIBRE_VIEWER_URL\s*=\s*["']([^"']+)["']/
  );
  const mirrorMatch = configSource.match(
    /export\s+const\s+CORESTACK_GEOLIBRE_MIRROR_URL\s*=\s*["']([^"']+)["']/
  );
  const defaultMatch = configSource.match(
    /const\s+DEFAULT_VIEWER_URL\s*=\s*(OFFICIAL_GEOLIBRE_VIEWER_URL|["'][^"']+["'])/
  );

  if (!officialMatch || officialMatch[1] !== OFFICIAL_ROLLING_URL) {
    errors.push(
      `src/config/geolibre.config.js must keep OFFICIAL_GEOLIBRE_VIEWER_URL = "${OFFICIAL_ROLLING_URL}".`
    );
  }

  if (!mirrorMatch || mirrorMatch[1] !== "https://geolibre.core-stack.org/") {
    errors.push(
      `src/config/geolibre.config.js must expose CORESTACK_GEOLIBRE_MIRROR_URL = "https://geolibre.core-stack.org/" in the hedged failover pool.`
    );
  }

  const defaultValid =
    defaultMatch &&
    (defaultMatch[1] === "OFFICIAL_GEOLIBRE_VIEWER_URL" ||
      defaultMatch[1] === `"${OFFICIAL_ROLLING_URL}"` ||
      defaultMatch[1] === `'${OFFICIAL_ROLLING_URL}'`);

  if (!defaultValid) {
    errors.push(
      `src/config/geolibre.config.js must default DEFAULT_VIEWER_URL to "${OFFICIAL_ROLLING_URL}" (never hardcode a static Docker container URL).`
    );
  }

  const env = resolveEffectiveEnv();
  const allowSelfHosted = env.REACT_APP_GEOLIBRE_ALLOW_SELF_HOSTED === "true";
  const configuredTemplate = env.REACT_APP_GEOLIBRE_URL_TEMPLATE || "";
  const configuredUrl = env.REACT_APP_GEOLIBRE_URL || "";

  for (const [varName, rawValue] of [
    ["REACT_APP_GEOLIBRE_URL_TEMPLATE", configuredTemplate],
    ["REACT_APP_GEOLIBRE_URL", configuredUrl],
  ]) {
    if (!rawValue) continue;
    const origin = originOf(rawValue);
    if (!origin) {
      errors.push(`${varName}="${rawValue}" is not a valid HTTP(S) URL.`);
      continue;
    }
    const isVersionedTemplate = rawValue.includes("{version}");
    if (
      LEGACY_FROZEN_ORIGINS.has(origin) &&
      !isVersionedTemplate &&
      !allowSelfHosted
    ) {
      errors.push(
        [
          `${varName} is set to "${rawValue}", which overrides the primary viewer to ${origin}.`,
          `Why blocked: https://geolibre.core-stack.org/ is ALREADY configured automatically as Landscape Explorer's 4-second hedged failover mirror alongside ${OFFICIAL_ROLLING_URL} and https://geolibre.app/demo/. Hard-pinning ${varName} removes that automatic multi-host resilience if the mirror ever falls behind.`,
          `How to fix: remove ${varName} from your deployment .env, and keep https://geolibre.core-stack.org/ continuously updated via "npm run geolibre:mirror-sync" (see --print-ops-setup).`,
          `Note: REACT_APP_ASK_CORE_STACK_URL (e.g. https://geolibre.core-stack.org/seft/) is a separate SEFT API route and does not need to change.`,
          `If you intentionally require a single-host self-hosted mirror, either use a versioned REACT_APP_GEOLIBRE_URL_TEMPLATE containing "{version}" or explicitly set REACT_APP_GEOLIBRE_ALLOW_SELF_HOSTED=true.`,
        ].join("\n  ")
      );
    }
  }

  if (errors.length > 0) {
    console.error("[geolibre-build-guard] FAILED:\n");
    for (const err of errors) {
      console.error(`- ${err}\n`);
    }
    process.exit(1);
  }

  const effectiveViewer =
    configuredTemplate || configuredUrl || OFFICIAL_ROLLING_URL;
  console.log(
    `[geolibre-build-guard] OK — viewer target: ${effectiveViewer}`
  );
}

main();

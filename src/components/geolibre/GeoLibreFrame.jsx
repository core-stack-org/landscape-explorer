import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isHttpStyleUrl } from "../../config/basemaps.config";
import {
  GEOLIBRE_CONFIG,
  clearPreferredGeoLibreViewer,
  geoLibreVersionStatus,
  readPreferredGeoLibreViewer,
  rememberPreferredGeoLibreViewer,
  resolveGeoLibreViewerCandidates,
} from "../../config/geolibre.config";
import GeoLibreLegend from "./GeoLibreLegend";
import { GeoLibreReadiness, projectScopeKey } from "./geolibreReadiness";

const MAX_TECHNICAL_LOG_ENTRIES = 40;

const SUPPORT_EMAIL = "support@core-stack.org";

const COMMON_RECOVERY_STEPS =
  "If the problem continues, clear your browser cache and try again. Try using a different browser or device if the issue persists.";

export const USER_ISSUES = Object.freeze({
  preparation: {
    title: "We couldn’t prepare this tehsil’s map",
    message: [
      "Please try again. Start with freshly reloading your tab.",
      COMMON_RECOVERY_STEPS,
      `If you are a KYL partner, contact your KYL technical support representative for assistance; otherwise, contact support at ${SUPPORT_EMAIL}.`
    ].join(" "),
  },
  delayed: {
    title: "The map is taking longer than expected",
    message: `Check your internet connection and try again. ${COMMON_RECOVERY_STEPS}`,
  },
  unavailable: {
    title: "The map is temporarily unavailable",
    message: `Please try again in a moment. ${COMMON_RECOVERY_STEPS}`,
  },
});

export const formatGeoLibreLog = (entries) =>
  [
    "KYL GeoLibre technical log",
    `Generated: ${new Date().toISOString()}`,
    ...entries.map(
      ({ timestamp, event, details }) =>
        `${timestamp} ${event}${details ? ` ${JSON.stringify(details)}` : ""}`
    ),
  ].join("\n");

const rememberLayerHoverStates = (project, hoverStates, overwrite) => {
  for (const layer of project?.layers || []) {
    if (!layer.popup || (!overwrite && hoverStates.has(layer.id))) continue;
    hoverStates.set(layer.id, layer.popup.hover === true);
  }
};

// Keep the global switch UI-agnostic. The host can expose this later by
// controlling `hoverEnabled`; until then the default keeps every hover off.
export const applyGlobalHoverState = (project, enabled, hoverStates) => {
  if (!project?.layers) return project;
  let changed = false;
  const layers = project.layers.map((layer) => {
    if (!layer.popup) return layer;
    const hover = enabled
      ? hoverStates.get(layer.id) ?? layer.popup.hover === true
      : false;
    if (layer.popup.hover === hover) return layer;
    changed = true;
    return { ...layer, popup: { ...layer.popup, hover } };
  });
  return changed ? { ...project, layers } : project;
};

// Visibility and opacity are live viewer state. They must not cause a full
// project replacement, because GeoLibre would tear down and recreate native
// raster sources that are already resident in the map. Keep only fields that
// describe project structure, data, or styling in the load signature.
const geoLibreProjectStructureSignature = (project) =>
  project
    ? JSON.stringify({
        version: project.version,
        name: project.name,
        scope: project.metadata?.scope,
        bbox: project.mapView?.bbox,
        mapLayout: project.mapLayout,
        secondaryMapViews: project.secondaryMapViews,
        layerGroups: (project.layerGroups || []).map(({ id, name, parentId }) => ({ id, name, parentId })),
        layers: (project.layers || []).map((layer) => ({
          id: layer.id,
          name: layer.name,
          type: layer.type,
          source: layer.source,
          sourcePath: layer.sourcePath,
          groupId: layer.groupId,
          style: layer.style,
          popup: layer.popup,
          loadState: layer.metadata?.loadState,
          featureCount:
            layer.metadata?.featureCount ?? layer.geojson?.features?.length,
        })),
      })
    : "";

export const geoLibreProjectLoadSignature = (project) =>
  project
    ? JSON.stringify({
        structure: geoLibreProjectStructureSignature(project),
        basemapStyleUrl: project.basemapStyleUrl || "",
      })
    : "";

const GeoLibreFrame = ({
  project,
  preparationError,
  warning,
  legends,
  onRetry,
  onProjectState,
  onWorkspaceReady,
  hoverEnabled = false,
  viewerConfig = GEOLIBRE_CONFIG,
  viewReaderRef = null,
  commandRef = null,
}) => {
  const frameRefs = useRef(new Map());
  const bridgeRef = useRef(null);
  const sentSignatureRef = useRef("");
  const sentStructureSignatureRef = useRef("");
  const preservedFittedScopesRef = useRef(new Set());
  const technicalLogRef = useRef([]);
  const liveProjectRef = useRef(project);
  const hoverStatesRef = useRef(new Map());
  const hoverEnabledRef = useRef(hoverEnabled);
  const previousHoverEnabledRef = useRef(hoverEnabled);
  hoverEnabledRef.current = hoverEnabled;
  const callbacksRef = useRef({ onProjectState, onWorkspaceReady });
  callbacksRef.current = { onProjectState, onWorkspaceReady };

  const [viewerState, setViewerState] = useState("loading");
  const [viewerIssue, setViewerIssue] = useState("");
  const [viewerVersion, setViewerVersion] = useState("");
  const [backgroundIssue, setBackgroundIssue] = useState("");

  const candidateResolution = useMemo(() => {
    try {
      const preferredUrl = readPreferredGeoLibreViewer();
      const candidates = resolveGeoLibreViewerCandidates(viewerConfig, {
        preferredUrl,
      });
      return { candidates, error: "" };
    } catch (error) {
      return {
        candidates: [],
        error:
          error instanceof Error
            ? error.message
            : "The configured GeoLibre URL is invalid.",
      };
    }
  }, [viewerConfig]);

  const { candidates, error: configurationError } = candidateResolution;
  const candidateKey = candidates.map((candidate) => candidate.url).join("|");

  const [mountedUrls, setMountedUrls] = useState(() =>
    candidates.length ? [candidates[0].url] : []
  );
  const mountedUrlsRef = useRef(mountedUrls);
  mountedUrlsRef.current = mountedUrls;

  const [winningCandidate, setWinningCandidate] = useState(null);
  const winningCandidateRef = useRef(null);
  const rejectedUrlsRef = useRef(new Set());

  const addTechnicalLog = useCallback((event, details) => {
    const entry = {
      timestamp: new Date().toISOString(),
      event,
      ...(details ? { details } : {}),
    };
    technicalLogRef.current = [...technicalLogRef.current, entry].slice(
      -MAX_TECHNICAL_LOG_ENTRIES
    );
  }, []);

  // Reset the multi-host race when the configured candidate list changes.
  useEffect(() => {
    if (bridgeRef.current?.fittedScopes?.size) {
      const activeScope = projectScopeKey(liveProjectRef.current);
      if (activeScope && bridgeRef.current.fittedScopes.has(activeScope)) {
        preservedFittedScopesRef.current.add(activeScope);
      }
    }
    bridgeRef.current?.dispose();
    bridgeRef.current = null;
    sentSignatureRef.current = "";
    sentStructureSignatureRef.current = "";
    winningCandidateRef.current = null;
    rejectedUrlsRef.current = new Set();
    setWinningCandidate(null);
    setViewerVersion("");
    setViewerIssue("");
    setBackgroundIssue("");
    setViewerState("loading");
    const initial = candidates.length ? [candidates[0].url] : [];
    mountedUrlsRef.current = initial;
    setMountedUrls(initial);
  }, [candidateKey, candidates]);

  // Warm DNS/TLS connections for candidate origins so a 4s hedged mirror
  // starts transferring immediately if the primary platform lags.
  useEffect(() => {
    if (typeof document === "undefined" || !document.head) return;
    const origins = [...new Set(candidates.map((candidate) => candidate.origin))];
    for (const origin of origins) {
      if (
        document.head.querySelector(
          `link[data-geolibre-preconnect="${origin}"]`
        )
      ) {
        continue;
      }
      const link = document.createElement("link");
      link.rel = "preconnect";
      link.href = origin;
      link.crossOrigin = "anonymous";
      link.setAttribute("data-geolibre-preconnect", origin);
      document.head.appendChild(link);
    }
  }, [candidateKey, candidates]);

  useEffect(() => {
    addTechnicalLog("viewer_configured", {
      expectedVersion: viewerConfig.version,
      candidateUrls: candidates.map((candidate) => candidate.url),
      hedgeDelayMs: viewerConfig.hedgeDelayMs || 4000,
      configurationError: configurationError || null,
    });
  }, [
    addTechnicalLog,
    candidateKey,
    candidates,
    configurationError,
    viewerConfig.hedgeDelayMs,
    viewerConfig.version,
  ]);

  useEffect(() => {
    if (preparationError) {
      addTechnicalLog("project_preparation_failed", {
        message: String(preparationError),
      });
    }
  }, [addTechnicalLog, preparationError]);

  // Staggered hedged racing: if the active candidate(s) have not announced a
  // compatible `geolibre:ready` within `hedgeDelayMs` (4s), mount the next
  // continuously-updated mirror in parallel without aborting in-flight loads.
  useEffect(() => {
    if (winningCandidate || viewerIssue || candidates.length <= 1) {
      return undefined;
    }
    const nextCandidate = candidates.find(
      (candidate) =>
        !mountedUrls.includes(candidate.url) &&
        !rejectedUrlsRef.current.has(candidate.url)
    );
    if (!nextCandidate) return undefined;

    const hedgeDelayMs = viewerConfig.hedgeDelayMs || 4000;
    const timer = setTimeout(() => {
      if (
        winningCandidateRef.current ||
        rejectedUrlsRef.current.has(nextCandidate.url)
      ) {
        return;
      }
      addTechnicalLog("viewer_hedge_started", {
        candidateUrl: nextCandidate.url,
        hostLabel: nextCandidate.hostLabel,
        hedgeDelayMs,
      });
      setMountedUrls((prev) =>
        prev.includes(nextCandidate.url) ? prev : [...prev, nextCandidate.url]
      );
    }, hedgeDelayMs);
    return () => clearTimeout(timer);
  }, [
    addTechnicalLog,
    candidates,
    mountedUrls,
    viewerConfig.hedgeDelayMs,
    viewerIssue,
    winningCandidate,
  ]);

  // Overall handshake ceiling across all raced candidates (default 30s).
  useEffect(() => {
    if (winningCandidate || viewerIssue || candidates.length === 0) {
      return undefined;
    }
    const timeoutMs = viewerConfig.handshakeTimeoutMs || 30000;
    const timer = setTimeout(() => {
      if (winningCandidateRef.current) return;
      addTechnicalLog("iframe_handshake_timeout", {
        expectedVersion: viewerConfig.version,
        timeoutMs,
        triedUrls: mountedUrlsRef.current,
      });
      setViewerState("error");
      setViewerIssue("delayed");
    }, timeoutMs);
    return () => clearTimeout(timer);
  }, [
    addTechnicalLog,
    candidateKey,
    candidates.length,
    viewerConfig.handshakeTimeoutMs,
    viewerConfig.version,
    viewerIssue,
    winningCandidate,
  ]);

  // Unified postMessage bridge: races mounted candidates until the first
  // compatible `geolibre:ready` wins, then hands off synchronously to
  // GeoLibreReadiness and unmounts slower/losing iframes.
  useEffect(() => {
    if (candidates.length === 0) return undefined;

    if (viewReaderRef) {
      viewReaderRef.current = () =>
        bridgeRef.current
          ? bridgeRef.current.queryView()
          : Promise.resolve(liveProjectRef.current?.mapView ?? null);
    }
    if (commandRef) {
      commandRef.current = {
        focusLocation: (opts) =>
          bridgeRef.current ? bridgeRef.current.focusLocation(opts) : Promise.resolve(false),
        setVisibility: (layerId, visible) =>
          bridgeRef.current ? bridgeRef.current.setLayerVisibility(layerId, visible) : false,
        queryView: () =>
          bridgeRef.current
            ? bridgeRef.current.queryView()
            : Promise.resolve(liveProjectRef.current?.mapView ?? null),
      };
    }

    const rejectCandidate = (candidate, reason, reportedVersion, message) => {
      rejectedUrlsRef.current.add(candidate.url);
      addTechnicalLog("viewer_candidate_rejected", {
        candidateUrl: candidate.url,
        hostLabel: candidate.hostLabel,
        reason,
        reportedVersion: reportedVersion || null,
        message: message || null,
      });
      if (readPreferredGeoLibreViewer() === candidate.url) {
        clearPreferredGeoLibreViewer();
      }
      const remaining = candidates.filter(
        (item) => !rejectedUrlsRef.current.has(item.url)
      );
      if (remaining.length === 0) {
        addTechnicalLog("viewer_failed", {
          message: message || "No compatible GeoLibre host is available.",
        });
        setMountedUrls([]);
        setViewerState("error");
        setViewerIssue("unavailable");
        return;
      }
      setMountedUrls((prev) => {
        const filtered = prev.filter((url) => url !== candidate.url);
        const nextToMount = remaining.find((item) => !filtered.includes(item.url));
        if (nextToMount) {
          addTechnicalLog("viewer_immediate_failover", {
            fromUrl: candidate.url,
            toUrl: nextToMount.url,
            hostLabel: nextToMount.hostLabel,
            reason,
          });
          return [...filtered, nextToMount.url];
        }
        return filtered;
      });
    };

    const promoteWinner = (winner, readyMessage) => {
      winningCandidateRef.current = winner;
      setWinningCandidate(winner);
      const hadStandbyRace = mountedUrlsRef.current.length > 1;
      mountedUrlsRef.current = [winner.url];
      setMountedUrls([winner.url]);

      if (!winner.isPrimary) {
        rememberPreferredGeoLibreViewer(
          winner.url,
          viewerConfig.fastHostSessionTtlMs
        );
        addTechnicalLog("viewer_hedge_won", {
          winnerUrl: winner.url,
          hostLabel: winner.hostLabel,
          version: readyMessage.version,
        });
      } else if (hadStandbyRace) {
        clearPreferredGeoLibreViewer();
        addTechnicalLog("viewer_primary_won", {
          winnerUrl: winner.url,
          version: readyMessage.version,
        });
      }

      const bridge = new GeoLibreReadiness({
        post: (message) =>
          frameRefs.current
            .get(winner.url)
            ?.contentWindow?.postMessage(message, winner.origin),
        log: addTechnicalLog,
        versionConfig: viewerConfig,
        initialFittedScopes: preservedFittedScopesRef.current,
        update: ({ state, issue, version, backgroundIssue: layerIssue }) => {
          if (layerIssue !== undefined) setBackgroundIssue(layerIssue);
          if (state) setViewerState(state);
          if (issue !== undefined) setViewerIssue(issue);
          if (version) setViewerVersion(version);
        },
        onProjectState: (snapshot) => {
          rememberLayerHoverStates(
            snapshot,
            hoverStatesRef.current,
            hoverEnabledRef.current
          );
          const effectiveProject = applyGlobalHoverState(
            snapshot,
            hoverEnabledRef.current,
            hoverStatesRef.current
          );
          liveProjectRef.current = effectiveProject;
          if (effectiveProject !== snapshot) {
            sentSignatureRef.current =
              geoLibreProjectLoadSignature(effectiveProject);
            sentStructureSignatureRef.current =
              geoLibreProjectStructureSignature(effectiveProject);
            bridgeRef.current?.load(effectiveProject);
          }
          callbacksRef.current.onProjectState?.(effectiveProject);
        },
        onReady: (timing) => {
          const activeScope = projectScopeKey(liveProjectRef.current);
          if (activeScope) preservedFittedScopesRef.current.add(activeScope);
          callbacksRef.current.onWorkspaceReady?.(timing);
        },
      });
      bridgeRef.current = bridge;

      if (liveProjectRef.current) {
        sentSignatureRef.current = geoLibreProjectLoadSignature(
          liveProjectRef.current
        );
        sentStructureSignatureRef.current = geoLibreProjectStructureSignature(
          liveProjectRef.current
        );
        bridge.load(liveProjectRef.current);
      }
      bridge.receive(readyMessage);
    };

    const handleMessage = (event) => {
      if (!event.data || typeof event.data !== "object") return;

      const winner = winningCandidateRef.current;
      if (winner) {
        const winnerFrame = frameRefs.current.get(winner.url);
        if (
          event.origin !== winner.origin ||
          event.source !== winnerFrame?.contentWindow
        ) {
          return;
        }
        bridgeRef.current?.receive(event.data);
        return;
      }

      const matched = candidates.find(
        (candidate) =>
          mountedUrlsRef.current.includes(candidate.url) &&
          candidate.origin === event.origin &&
          frameRefs.current.get(candidate.url)?.contentWindow === event.source
      );
      if (!matched) return;

      if (event.data.type === "geolibre:ready") {
        const status = geoLibreVersionStatus(event.data.version, viewerConfig);
        if (!status.compatible) {
          rejectCandidate(
            matched,
            "incompatible_version",
            event.data.version,
            status.message
          );
          return;
        }
        promoteWinner(matched, event.data);
        return;
      }

      if (event.data.type === "geolibre:error") {
        rejectCandidate(
          matched,
          "viewer_error",
          null,
          event.data.message || "GeoLibre reported a startup error."
        );
      }
    };

    window.addEventListener("message", handleMessage);
    return () => {
      window.removeEventListener("message", handleMessage);
      if (viewReaderRef) viewReaderRef.current = null;
      if (commandRef) commandRef.current = null;
      bridgeRef.current?.dispose();
      bridgeRef.current = null;
      sentSignatureRef.current = "";
      sentStructureSignatureRef.current = "";
    };
  }, [addTechnicalLog, candidateKey, candidates, commandRef, viewReaderRef, viewerConfig]);

  useEffect(() => {
    const previousHoverEnabled = previousHoverEnabledRef.current;
    const hoverSettingChanged = previousHoverEnabled !== hoverEnabled;
    const sourceProject = hoverSettingChanged
      ? liveProjectRef.current || project
      : project;
    if (previousHoverEnabled && !hoverEnabled) {
      rememberLayerHoverStates(sourceProject, hoverStatesRef.current, true);
    }
    rememberLayerHoverStates(
      sourceProject,
      hoverStatesRef.current,
      hoverEnabled && !hoverSettingChanged
    );
    const effectiveProject = applyGlobalHoverState(
      sourceProject,
      hoverEnabled,
      hoverStatesRef.current
    );
    previousHoverEnabledRef.current = hoverEnabled;
    liveProjectRef.current = effectiveProject;
    const signature = geoLibreProjectLoadSignature(effectiveProject);
    const structureSignature =
      geoLibreProjectStructureSignature(effectiveProject);
    if (!bridgeRef.current || sentSignatureRef.current === signature) return;

    // Fast path: when only the basemap changed to an HTTPS MapLibre style on a
    // live workspace, send `setBasemap` directly so WMS/WFS sources stay intact.
    if (
      bridgeRef.current.bootComplete &&
      sentStructureSignatureRef.current === structureSignature &&
      isHttpStyleUrl(effectiveProject?.basemapStyleUrl)
    ) {
      sentSignatureRef.current = signature;
      addTechnicalLog("basemap_updated_live", {
        basemapStyleUrl: effectiveProject.basemapStyleUrl,
      });
      bridgeRef.current.command(
        "setBasemap",
        { url: effectiveProject.basemapStyleUrl },
        () => {}
      );
      return;
    }

    sentSignatureRef.current = signature;
    sentStructureSignatureRef.current = structureSignature;
    bridgeRef.current.load(effectiveProject);
  }, [addTechnicalLog, hoverEnabled, project, winningCandidate]);

  const activeIssue = configurationError
    ? "unavailable"
    : preparationError
      ? "preparation"
      : viewerIssue;
  const userIssue = activeIssue ? USER_ISSUES[activeIssue] : null;
  const showProgress = !userIssue && (!project || viewerState !== "loaded");
  const mountedCandidates = candidates.filter((candidate) =>
    mountedUrls.includes(candidate.url)
  );
  const activeHostLabel =
    winningCandidate?.hostLabel || candidates[0]?.hostLabel || "rolling host";

  const downloadTechnicalLog = () => {
    const blob = new Blob([formatGeoLibreLog(technicalLogRef.current)], {
      type: "text/plain;charset=utf-8",
    });
    const objectUrl = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = `kyl-geolibre-${new Date()
      .toISOString()
      .replace(/[:.]/g, "-")}.log`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 0);
  };

  return (
    <main className="relative min-h-0 flex-1 overflow-hidden bg-slate-100 dark:bg-slate-950">
      {mountedCandidates.map((candidate, index) => {
        const isPrimarySlot = winningCandidate
          ? candidate.url === winningCandidate.url
          : index === 0;
        return (
          <iframe
            key={candidate.url}
            ref={(node) => {
              if (node) frameRefs.current.set(candidate.url, node);
              else frameRefs.current.delete(candidate.url);
            }}
            src={candidate.url}
            title={
              isPrimarySlot
                ? "GeoLibre GIS workspace"
                : `GeoLibre standby mirror (${candidate.hostLabel})`
            }
            className={
              isPrimarySlot
                ? "h-full w-full border-0 bg-white dark:bg-slate-950"
                : "pointer-events-none absolute inset-0 h-full w-full border-0 bg-white opacity-0 dark:bg-slate-950"
            }
            allow="fullscreen; clipboard-read; clipboard-write"
            allowFullScreen
            data-geolibre-version={
              isPrimarySlot ? viewerVersion || undefined : undefined
            }
            data-geolibre-host={candidate.hostLabel}
            onLoad={() => {
              addTechnicalLog("iframe_loaded", {
                viewerUrl: candidate.url,
                hostLabel: candidate.hostLabel,
              });
              // The DOM load event can follow the app handshake; it is not map readiness.
            }}
          />
        );
      })}

      {!userIssue && viewerState === "loaded" && (
        <GeoLibreLegend legends={legends} />
      )}

      {!userIssue && viewerVersion && (
        <button
          type="button"
          className="absolute bottom-3 left-3 rounded-md border border-slate-300 bg-white/95 px-2 py-1 text-[11px] font-medium text-slate-700 shadow-sm dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200"
          title="Download map loading log"
          onClick={downloadTechnicalLog}
        >
          GeoLibre {viewerVersion} · {activeHostLabel}
        </button>
      )}

      {(showProgress || userIssue) && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/35 p-5 backdrop-blur-[1px] dark:bg-slate-950/60">
          <div
            className="w-full max-w-md rounded-2xl bg-white p-6 text-center shadow-2xl dark:border dark:border-slate-700 dark:bg-slate-900"
            role={userIssue ? "alert" : "status"}
          >
            {userIssue ? (
              <>
                <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {userIssue.title}
                </h1>
                <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
                  {userIssue.message}
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {onRetry && (
                    <button
                      type="button"
                      onClick={onRetry}
                      className="rounded-lg bg-purple-700 px-4 py-2 text-sm font-semibold text-white hover:bg-purple-800"
                    >
                      Try again
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={downloadTechnicalLog}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                  >
                    Download technical log
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-purple-100 border-t-purple-700 dark:border-purple-950 dark:border-t-purple-400" />
                <h1 className="mt-4 text-base font-semibold text-slate-900 dark:text-slate-100">
                  GeoLibre is loading
                </h1>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                  {!viewerVersion
                    ? mountedCandidates.length > 1
                      ? "Connecting to GeoLibre (racing fastest available mirror)…"
                      : "Connecting to GeoLibre. This may take a little longer while the service is busy."
                    : "Preparing your map…"}
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {!userIssue && (warning || backgroundIssue) && viewerState === "loaded" && (
        <div
          className="absolute bottom-4 left-1/2 max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-lg border border-amber-300 bg-amber-50/95 px-4 py-2 text-sm text-amber-950 shadow-lg dark:border-amber-700 dark:bg-amber-950/95 dark:text-amber-100"
          role="status"
        >
          {warning || backgroundIssue}
        </div>
      )}
    </main>
  );
};

export default GeoLibreFrame;

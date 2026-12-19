import { useCallback, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { mergeSearchParams } from "./codec";

/**
 * Updates the current route's query string without losing unrelated parameters
 * (e.g., UTM tags) and without triggering redundant navigation when the
 * serialized query string is unchanged.
 *
 * Supports optional debouncing for high-frequency updates such as map pan/zoom.
 */
export function useDeepLinkWriter() {
  const location = useLocation();
  const navigate = useNavigate();
  const locationRef = useRef(location);
  locationRef.current = location;

  const timerRef = useRef(null);
  const pendingPatchRef = useRef({});
  const pendingRemovalsRef = useRef(new Set());

  const commit = useCallback(
    (patch, { replace = true, removeKeys = [] } = {}) => {
      const current = locationRef.current;
      const nextParams = mergeSearchParams(current.search, patch, { removeKeys });
      const nextQuery = nextParams.toString();
      const nextSearch = nextQuery ? `?${nextQuery}` : "";
      if (nextSearch === (current.search || "")) {
        return nextSearch;
      }
      navigate(
        {
          pathname: current.pathname,
          search: nextSearch,
          hash: current.hash,
        },
        { replace, state: current.state }
      );
      return nextSearch;
    },
    [navigate]
  );

  const flush = useCallback(
    ({ replace = true } = {}) => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const patch = pendingPatchRef.current;
      const removeKeys = [...pendingRemovalsRef.current];
      pendingPatchRef.current = {};
      pendingRemovalsRef.current = new Set();
      if (Object.keys(patch).length === 0 && removeKeys.length === 0) {
        return locationRef.current.search || "";
      }
      return commit(patch, { replace, removeKeys });
    },
    [commit]
  );

  const patchParams = useCallback(
    (patch, { replace = true, debounceMs = 0, removeKeys = [] } = {}) => {
      if (debounceMs > 0) {
        Object.assign(pendingPatchRef.current, patch);
        for (const key of removeKeys) {
          pendingRemovalsRef.current.add(key);
        }
        if (timerRef.current !== null) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
          flush({ replace });
        }, debounceMs);
        return;
      }
      // Merge any queued debounced edits into this immediate write so nothing is lost.
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const combinedPatch = { ...pendingPatchRef.current, ...patch };
      const combinedRemovals = [
        ...new Set([...pendingRemovalsRef.current, ...removeKeys]),
      ];
      pendingPatchRef.current = {};
      pendingRemovalsRef.current = new Set();
      commit(combinedPatch, { replace, removeKeys: combinedRemovals });
    },
    [commit, flush]
  );

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    },
    []
  );

  return { patchParams, flush };
}

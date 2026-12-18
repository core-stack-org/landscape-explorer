import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Copies a deep link (by default the live `window.location.href`, or a URL
 * resolved asynchronously via `resolveUrl`) to the clipboard with a graceful
 * fallback when `navigator.clipboard` is unavailable.
 */
export function useCopyDeepLink({ resolveUrl, resetMs = 2000 } = {}) {
  const [status, setStatus] = useState("idle"); // "idle" | "copied" | "error"
  const timerRef = useRef(null);

  const copy = useCallback(async () => {
    try {
      const targetUrl = resolveUrl
        ? await resolveUrl()
        : typeof window !== "undefined"
          ? window.location.href
          : "";
      if (!targetUrl) return false;

      if (
        typeof navigator !== "undefined" &&
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === "function"
      ) {
        await navigator.clipboard.writeText(targetUrl);
      } else if (typeof document !== "undefined") {
        const textarea = document.createElement("textarea");
        textarea.value = targetUrl;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        textarea.remove();
      }

      setStatus("copied");
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setStatus("idle"), resetMs);
      return true;
    } catch {
      setStatus("error");
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setStatus("idle"), resetMs);
      return false;
    }
  }, [resetMs, resolveUrl]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  return { copy, copied: status === "copied", status };
}

import React from "react";
import { Check, Link2 } from "lucide-react";
import { useCopyDeepLink } from "./useCopyDeepLink";

/**
 * Drop-in "Copy link" button for any page or toolbar that supports deep links.
 * Accepts an optional async `resolveUrl` callback so pages with embedded views
 * (like GeoLibre on `/explore_data`) can snapshot live camera state before copying.
 */
export default function CopyDeepLinkButton({
  resolveUrl,
  disabled = false,
  label = "Copy link",
  copiedLabel = "Link copied",
  ariaLabel = "Copy shareable link to this view",
  className = "",
}) {
  const { copy, copied } = useCopyDeepLink({ resolveUrl });

  return (
    <button
      type="button"
      onClick={copy}
      disabled={disabled}
      aria-label={ariaLabel}
      className={
        className ||
        "flex items-center justify-center rounded-lg border border-purple-200 bg-purple-50 px-3 py-1.5 text-[13px] font-medium text-purple-700 transition-colors duration-200 hover:bg-purple-100 focus:outline-none disabled:cursor-not-allowed disabled:border-gray-300 disabled:bg-gray-100 disabled:text-gray-400"
      }
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
      ) : (
        <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      <span className="ml-1.5">{copied ? copiedLabel : label}</span>
    </button>
  );
}

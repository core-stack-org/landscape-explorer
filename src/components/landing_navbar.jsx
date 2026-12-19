import React, { useState } from "react";
import newLogo from "../assets/newlogoWhite.png";
import { useLocation } from "react-router-dom";
import { BookOpen, ExternalLink, FileSpreadsheet, Info, X } from "lucide-react";
import { downloadExcel } from "./landscape-explorer/utils/downloadHelper";
import PlatformViewControls from "./PlatformViewControls";
import CopyDeepLinkButton from "../deepLinks/CopyDeepLinkButton";
import { OmniboxSearchBar } from "./kyl_location";
import LocationCodeBadge from "./LocationCodeBadge";

const HeaderTooltip = ({ children, text }) => (
  <div className="group relative">
    {children}
    <div
      role="tooltip"
      className="pointer-events-none absolute right-0 top-full z-[100] mt-2 w-64 rounded-lg bg-slate-900 px-3 py-2 text-xs leading-5 text-white opacity-0 shadow-xl transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
    >
      {text}
    </div>
  </div>
);

const LandingNavbar = ({
  downloadScope = null,
  resolveShareUrl = null,
  exploreSearch = null,
  activeLocationCode = null,
  onClearLocationCode = null,
}) => {
  const location = useLocation();
  const isExploreDataPage = location.pathname === "/explore_data";
  const isHomePage = location.pathname === "/";
  const isKylDashboard = location.pathname === "/kyl_dashboard";
  const [showTooltip, setShowTooltip] = useState(false);
  const [isDownloadingDataSheet, setIsDownloadingDataSheet] = useState(false);

  const canDownloadDataSheet = Boolean(
    downloadScope?.state && downloadScope?.district && downloadScope?.tehsil
  );

  const handleIndicatorsClick = () => {
    window.open(
      "https://docs.core-stack.org/community/know-your-landscape/#overview",
      '_blank',
      'noopener,noreferrer'
    );
  };

  const handleDataSheetDownload = async () => {
    if (!canDownloadDataSheet || isDownloadingDataSheet) return;

    setIsDownloadingDataSheet(true);
    const query = new URLSearchParams({
      state: downloadScope.state,
      district: downloadScope.district,
      block: downloadScope.tehsil,
    });
    const apiBaseUrl = (
      process.env.REACT_APP_API_URL ||
      "https://geoserver.core-stack.org/api/v1"
    ).replace(/\/$/, "");

    try {
      await downloadExcel(
        `${apiBaseUrl}/download_excel_layer?${query.toString()}`,
        `${downloadScope.tehsil}_data.xlsx`
      );
    } finally {
      setIsDownloadingDataSheet(false);
    }
  };

  return (
    <nav className="sticky top-0 z-50 border-b border-slate-200/80 bg-white shadow-2xl transition-colors dark:border-slate-800 dark:bg-slate-900">
      <div className="w-full px-4 sm:px-6 md:px-10">
        <div className="flex flex-col sm:flex-row items-center justify-between h-auto sm:h-14 py-4 sm:py-0 gap-4 sm:gap-0">
          <a
            href="https://core-stack.org"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 cursor-pointer"
          >
            <img
              src={newLogo}
              alt="Corestack Logo"
              className="h-10 w-10 sm:h-[44px] sm:w-[44px] shrink-0"
            />
            <span className="text-base sm:text-lg font-semibold text-gray-800 dark:text-slate-100">
              CoRE Stack
            </span>
          </a>

          <div className="flex flex-wrap gap-2.5 items-center justify-center">
            {isExploreDataPage && exploreSearch && (
              <OmniboxSearchBar
                compact
                enableGooglePlaces={false}
                placeholder="Search place, OLC/DIGIPIN, lat,lon, layers…"
                {...exploreSearch}
              />
            )}

            <PlatformViewControls showBasemap={!isHomePage} />
            {isExploreDataPage && (
              <>
                <HeaderTooltip text="Learn how to use CoRE Stack STAC specs with Geolibre">
                  <a
                    href="https://docs.google.com/document/d/1Wxdmq2LfMZ1rmPFLR6YJXT4tR_XPEoIk6Er6jaug0z0/edit?pli=1&tab=t.0"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-center rounded-lg border border-[#F9AB00] bg-[#FFF7E0] px-3 py-1.5 text-[13px] font-medium text-[#9A5B00] transition-colors duration-200 hover:bg-[#FDE7B2] focus:outline-none"
                    aria-label="Open CoRE Stack STAC Usage Guide"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    <span className="ml-2">STAC Usage Guide</span>
                  </a>
                </HeaderTooltip>

                <HeaderTooltip text={canDownloadDataSheet ? "Download the Excel datasheet for the selected tehsil." : "Select a state, district, and tehsil to download its datasheet."}>
                  <button
                    type="button"
                    onClick={handleDataSheetDownload}
                    disabled={!canDownloadDataSheet || isDownloadingDataSheet}
                    className="flex items-center justify-center rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-[13px] font-medium text-emerald-800 transition-colors duration-200 hover:bg-emerald-100 focus:outline-none disabled:cursor-not-allowed disabled:border-gray-300 disabled:bg-gray-100 disabled:text-gray-400 disabled:hover:bg-gray-100"
                    aria-label="Download Excel for the selected tehsil"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    <span className="ml-2">
                      {isDownloadingDataSheet ? "Downloading…" : "Download Excel"}
                    </span>
                  </button>
                </HeaderTooltip>

                <HeaderTooltip text="Open the CoRE Stack notebooks in Google Colab.">
                  <a
                    href="https://drive.google.com/drive/u/3/folders/1QZ28euPmgq2tOdx8tvAei92nZ2MFHY7z"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-center rounded-lg border border-[#F9AB00] bg-[#FFF7E0] px-3 py-1.5 text-[13px] font-medium text-[#9A5B00] transition-colors duration-200 hover:bg-[#FDE7B2] focus:outline-none"
                    aria-label="Open CoRE Stack Notebooks in Google Colab"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    <span className="ml-2">CoRE Stack Notebooks</span>
                  </a>
                </HeaderTooltip>

                <HeaderTooltip text={canDownloadDataSheet ? "Copy a shareable link to this exact map view and active layers." : "Select a state, district, and tehsil to share a link."}>
                  <CopyDeepLinkButton
                    resolveUrl={resolveShareUrl}
                    disabled={!canDownloadDataSheet}
                  />
                </HeaderTooltip>

                <HeaderTooltip text="Learn how to use GeoLibre with CoRE Stack.">
                  <a
                    href="https://docs.google.com/document/d/11wW9kKSCGzXQk4WAvPsKXkOMLWVYuZX_BmxS7xLLaQg/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1.5 rounded-lg border border-purple-200 bg-purple-50 px-3 py-1.5 transition-all duration-200 hover:bg-purple-100"
                    aria-label="Open Geolibre Usage Guide in a new tab"
                  >
                    <span className="text-[13px] font-medium text-purple-700 sm:text-sm">
                      Geolibre Usage Guide
                    </span>
                    <ExternalLink className="h-3.5 w-3.5 text-purple-600" />
                  </a>
                </HeaderTooltip>
              </>
            )}

            {isHomePage && (
              <>
                <a
                  href="https://ee-corestackdev.projects.earthengine.app/view/core-stack-gee-app"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-50 hover:bg-purple-100 transition-all duration-200 border border-purple-200 group"
                >
                  <span className="text-[13px] font-medium text-purple-700 group-hover:text-purple-800">
                    GEE App
                  </span>
                  <ExternalLink className="h-3.5 w-3.5 text-purple-600 group-hover:scale-110 transition-transform" />
                </a>

                <a
                  href="https://tower.core-stack.org/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-50 hover:bg-purple-100 transition-all duration-200 border border-purple-200 group"
                >
                  <span className="text-[13px] font-medium text-purple-700 group-hover:text-purple-800">
                    Tower services 
                  </span>
                  <ExternalLink className="h-3.5 w-3.5 text-purple-600 group-hover:scale-110 transition-transform" />
                </a>

                <a
                  href="https://play.google.com/store/apps/details?id=com.corestack.commonsconnect&hl=en_IN"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-50 hover:bg-purple-100 transition-all duration-200 border border-purple-200 group"
                >
                  <span className="text-[13px] font-medium text-purple-700 group-hover:text-purple-800">
                    Download Commons Connect  
                  </span>
                  <ExternalLink className="h-3.5 w-3.5 text-purple-600 group-hover:scale-110 transition-transform" />
                </a>

                <a
                  href="https://dashboard.core-stack.org"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-50 hover:bg-purple-100 transition-all duration-200 border border-purple-200 group"
                >
                  <span className="text-[13px] font-medium text-purple-700 group-hover:text-purple-800">
                    Project Management Dashboard
                  </span>
                  <ExternalLink className="h-3.5 w-3.5 text-purple-600 group-hover:scale-110 transition-transform" />
                </a>
              </>
            )}

            {isKylDashboard && (
              <>
                <HeaderTooltip text="Copy a shareable link to this dashboard view.">
                  <CopyDeepLinkButton resolveUrl={resolveShareUrl} />
                </HeaderTooltip>
                <div className="relative">
                <button
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-purple-50 to-indigo-50 hover:from-purple-100 hover:to-indigo-100 transition-all duration-200 group border border-purple-200"
                  onClick={handleIndicatorsClick}
                  onMouseEnter={() => setShowTooltip(true)}
                  onMouseLeave={() => setShowTooltip(false)}
                >
                  <Info className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-purple-600 group-hover:scale-110 transition-transform" />
                  <span className="text-[13px] font-medium text-purple-700 group-hover:text-purple-800">
                    Know Your Landscape Playbook
                  </span>
                </button>

                {showTooltip && (
                  <div className="absolute top-full right-0 mt-2 w-56 bg-white border border-purple-100 rounded-lg shadow-xl p-3 z-50">
                    <p className="text-xs text-gray-600">
                      Click to learn more about the indicators used in the KYL dashboard
                    </p>
                  </div>
                )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      {isExploreDataPage && activeLocationCode && (
        <div className="flex items-center justify-between bg-slate-50 border-t border-slate-200 px-4">
          <LocationCodeBadge compact {...activeLocationCode} />
          {onClearLocationCode && (
            <button
              type="button"
              onClick={onClearLocationCode}
              aria-label="Dismiss active location code"
              className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </nav>
  );
};

export default LandingNavbar;

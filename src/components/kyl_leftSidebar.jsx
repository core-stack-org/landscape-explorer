import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import KYLIndicatorFilter from './kyl_indicatorFilter';
import KYLPatternDisplay from './kyl_patternDisplay';
import { ChevronRight, ChevronDown, AlertCircle, WifiOff, FileX, Loader2, X, Search } from 'lucide-react';
import { scoreFuzzyMatch } from '../utils/fuzzySearch';

import { getFiltersByCategory, CATEGORIES_BY_SECTION, FILTER_BY_NAME } from '../components/utils/filtersIndex.js';
import { hasPatternsCatalog, setPatternsCatalog } from '../components/utils/patternsIndex.js';
import { checkHealth, createBlockPatternsSession, getPatterns, getSession } from '../actions/askCoreStack';

const NAMESPACE_TO_SECTION = {
  MWS: 'Micro watershed',
  Village: 'Village',
  Waterbody: 'Waterbody',
};

const PATTERN_POLL_MS = 2000;
const PATTERN_POLL_TIMEOUT_MS = 180000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const extractMwsData = (mwsList) => {
  if (!Array.isArray(mwsList)) return { mwsIds: [], mwsIntensities: {} };
  const mwsIds = [];
  const mwsIntensities = {};
  for (const item of mwsList) {
    if (item?.id == null) continue;
    const id = String(item.id);
    mwsIds.push(id);
    if (item.intensity != null) mwsIntensities[id] = item.intensity;
  }
  return { mwsIds, mwsIntensities };
};

const EMPTY_MWS_DATA = { mwsIds: [], mwsIntensities: {} };

const buildBlockPatternsIndex = (blockPatterns) => {
  const byStressAndPattern = new Map();
  const byPattern = new Map();
  const byStress = new Map();

  // New schema: block_patterns.observed_stresses -> stresses -> pathways -> patterns -> mws
  if (Array.isArray(blockPatterns?.observed_stresses)) {
    for (const system of blockPatterns.observed_stresses) {
      for (const stress of system?.stresses || []) {
        for (const pathway of stress?.pathways || []) {
          for (const pat of pathway?.patterns || []) {
            if (!pat?.id) continue;
            const data = extractMwsData(pat.mws);
            if (stress?.id) {
              byStressAndPattern.set(`${stress.id}::${pat.id}`, data);
            }
            if (!byPattern.has(pat.id)) {
              byPattern.set(pat.id, data);
            }
          }
        }
      }
    }
  }

  // Legacy fallback: block_patterns.stresses -> mws
  if (Array.isArray(blockPatterns?.stresses)) {
    for (const stress of blockPatterns.stresses) {
      if (stress?.id) {
        byStress.set(stress.id, extractMwsData(stress.mws));
      }
    }
  }

  return { byStressAndPattern, byPattern, byStress };
};

const getSeftMwsForPattern = (pattern, index) => {
  if (!pattern || !index) return EMPTY_MWS_DATA;
  if (pattern.stressId && pattern.name) {
    const exact = index.byStressAndPattern.get(`${pattern.stressId}::${pattern.name}`);
    if (exact) return exact;
  }
  if (pattern.name && index.byPattern.has(pattern.name)) {
    return index.byPattern.get(pattern.name);
  }
  if (pattern.stressId && index.byStress.has(pattern.stressId)) {
    return index.byStress.get(pattern.stressId);
  }
  return EMPTY_MWS_DATA;
};

const formatCategoryLabel = (category) => category.replace(/_/g, ' ');

const FILTER_SECTION_ORDER = ['Micro watershed', 'Village', 'Waterbody'];
const FILTER_SECTION_DISPLAY = {
  'Micro watershed': 'Micro-watershed',
  Village: 'Village',
  Waterbody: 'Waterbody',
};
const ORDERED_FILTER_SECTIONS = [...CATEGORIES_BY_SECTION].sort(([a], [b]) => {
  const ia = FILTER_SECTION_ORDER.indexOf(a);
  const ib = FILTER_SECTION_ORDER.indexOf(b);
  return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
});

const DISABLED_REASON_META = {
  not_found: {
    Icon: FileX, bg: 'bg-amber-50', border: 'border-amber-200', iconCls: 'text-amber-500', textCls: 'text-amber-800',
    label: 'Oops. Data not yet generated for this location yet',
    detail: (
      <>
        Request data for the location via this form{' '}
        <a
          href="https://docs.google.com/forms/d/e/1FAIpQLSesYshZg_HmNc0FgF-JSBye-AeN6mdyrhF2cjGmqLYeD7WgZA/viewform"
          target="_blank" rel="noopener noreferrer"
          className="underline font-medium hover:opacity-70"
          onClick={(e) => e.stopPropagation()}
        >here</a>.
      </>
    )
  },
  network: { Icon: WifiOff, bg: 'bg-red-50', border: 'border-red-200', iconCls: 'text-red-500', textCls: 'text-red-800', label: 'Data taking time to load ?', detail: 'Use the Retry button in the error notification to reload MWS data.' },
  parse: { Icon: AlertCircle, bg: 'bg-red-50', border: 'border-red-200', iconCls: 'text-red-500', textCls: 'text-red-800', label: 'Malformed data response', detail: 'The server returned unexpected data. Try refreshing the page.' },
  loading: { Icon: Loader2, bg: 'bg-indigo-50', border: 'border-indigo-200', iconCls: 'text-indigo-400 animate-spin', textCls: 'text-indigo-700', label: 'Map is loading…', detail: 'Filters will be available once the map finishes loading.' },
};

const VILLAGE_REASON_META = {
  not_found: { Icon: FileX, bg: 'bg-amber-50', border: 'border-amber-200', iconCls: 'text-amber-500', textCls: 'text-amber-800', label: 'No village data for this block', detail: "Village attribute data hasn't been generated here yet." },
  network: { Icon: WifiOff, bg: 'bg-red-50', border: 'border-red-200', iconCls: 'text-red-500', textCls: 'text-red-800', label: 'Data taking time to load ?', detail: 'Use the Retry button in the error notification to reload.' },
  parse: { Icon: AlertCircle, bg: 'bg-red-50', border: 'border-red-200', iconCls: 'text-red-500', textCls: 'text-red-800', label: 'Malformed village data', detail: 'The server returned unexpected data. Try refreshing.' },
};

function resolveReasonKey(filtersEnabled, filtersDisabledReason) {
  if (filtersEnabled) return null;
  if (!filtersDisabledReason) return null;
  if (filtersDisabledReason.includes('No MWS data')) return 'not_found';
  if (filtersDisabledReason.includes('failed to load')) return 'network';
  if (filtersDisabledReason.includes('malformed')) return 'parse';
  if (filtersDisabledReason.includes('loading')) return 'loading';
  return null;
}

function resolveVillageReasonKey(villageFiltersDisabledReason) {
  if (!villageFiltersDisabledReason) return null;
  if (villageFiltersDisabledReason.includes('No village data')) return 'not_found';
  if (villageFiltersDisabledReason.includes('failed to load')) return 'network';
  if (villageFiltersDisabledReason.includes('malformed')) return 'parse';
  return null;
}

function FiltersDisabledBanner({ reasonKey }) {
  if (!reasonKey) return null;
  const { Icon, bg, border, iconCls, textCls, label, detail } = DISABLED_REASON_META[reasonKey];
  return (
    <div className={`flex items-start gap-2.5 px-3 py-2.5 rounded-lg border ${bg} ${border} mb-3`}>
      <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${iconCls}`} />
      <div>
        <p className={`text-xs font-semibold leading-snug ${textCls}`}>{label}</p>
        <p className={`text-[11px] leading-snug mt-0.5 ${textCls} opacity-80`}>{detail}</p>
      </div>
    </div>
  );
}

function VillageFiltersBanner({ reasonKey }) {
  if (!reasonKey) return null;
  const { Icon, bg, border, iconCls, textCls, label, detail } = VILLAGE_REASON_META[reasonKey];
  return (
    <div className={`flex items-start gap-2 px-2.5 py-2 rounded-lg border ${bg} ${border} mb-3`}>
      <Icon className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${iconCls}`} />
      <div>
        <p className={`text-[11px] font-semibold leading-snug ${textCls}`}>{label}</p>
        <p className={`text-[10px] leading-snug mt-0.5 ${textCls} opacity-80`}>{detail}</p>
      </div>
    </div>
  );
}

const KYLLeftSidebar = ({
  indicatorType,
  setIndicatorType,
  filterSelections,
  handleFilterSelection,
  toggleStates,
  handleLayerSelection,
  filtersEnabled,
  filtersDisabledReason,
  villageFiltersDisabledReason,
  getFormattedSelectedFilters,
  getAllPatternTypes,
  handlePatternRemoval,
  getSubcategoriesForCategory,
  getPathwaysForSubcategory,
  patternSelections,
  handlePatternSelection,
  isPatternSelected,
  isFilterProcessing,
  isLayerSelecting,
  showConnectivityRef,
  onVisualise,
  visualisedPattern,
  selectedLocation,
  blockPatternsData,
  onBlockPatternsLoaded,
}) => {
  const [activeTab, setActiveTab] = useState('Filters');
  const [sidebarQuery, setSidebarQuery] = useState('');
  const [patternsHealthStatus, setPatternsHealthStatus] = useState('idle'); // 'idle' | 'checking' | 'preparing' | 'ready' | 'no_location' | 'error'
  const [patternsHealthError, setPatternsHealthError] = useState(null);
  const healthRequestIdRef = useRef(0);
  const patternsAbortRef = useRef(null);
  const locationState = selectedLocation?.state || null;
  const locationDistrict = selectedLocation?.district || null;
  const locationBlock = selectedLocation?.block || null;
  const locationKey = `${locationState || ''}::${locationDistrict || ''}::${locationBlock || ''}`;
  const prevLocationKeyRef = useRef(locationKey);
  const blockPatternsIndex = useMemo(
    () => buildBlockPatternsIndex(blockPatternsData),
    [blockPatternsData]
  );
  const [activeFilterSection, setActiveFilterSection] = useState(
    ORDERED_FILTER_SECTIONS[0]?.[0] || 'Micro watershed'
  );
  const [openFilterCats, setOpenFilterCats] = useState({});
  const [openNodes, setOpenNodes] = useState({});
  const toggleNode = (key) => setOpenNodes((prev) => ({ ...prev, [key]: !prev[key] }));
  const [activeInfo, setActiveInfo] = useState(null); // { filter, anchorEl }
  const [popoverPos, setPopoverPos] = useState(null); // { top, left, arrowTop }
  const sidebarRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const popoverRef = useRef(null);

  const closeInfo = useCallback(() => {
    setActiveInfo(null);
    setPopoverPos(null);
  }, []);

  const toggleFilterCategory = (section, category) => {
    const key = `${section}::${category}`;
    setOpenFilterCats((prev) => ({ ...prev, [key]: !prev[key] }));
    closeInfo();
  };

  const updatePopoverPosition = useCallback((anchorEl) => {
    if (!anchorEl || !sidebarRef.current) return;
    const anchorRect = anchorEl.getBoundingClientRect();
    const sidebarRect = sidebarRef.current.getBoundingClientRect();

    // Close if scrolled outside the visible sidebar bounds
    if (anchorRect.bottom < sidebarRect.top || anchorRect.top > sidebarRect.bottom) {
      closeInfo();
      return;
    }

    const popoverWidth = 340;
    const estimatedHeight = popoverRef.current?.offsetHeight || 220;
    const left = Math.min(sidebarRect.right + 12, window.innerWidth - popoverWidth - 16);
    const idealTop = anchorRect.top + anchorRect.height / 2 - 29;
    const top = Math.max(16, Math.min(idealTop, window.innerHeight - estimatedHeight - 16));
    const arrowTop = Math.max(18, Math.min(anchorRect.top + anchorRect.height / 2 - top - 7, estimatedHeight - 28));

    setPopoverPos({ top, left, arrowTop });
  }, [closeInfo]);

  const handleToggleInfo = useCallback((filter, anchorEl) => {
    setActiveInfo((prev) => {
      if (prev?.filter?.name === filter.name) {
        setPopoverPos(null);
        return null;
      }
      return { filter, anchorEl };
    });
  }, []);

  useEffect(() => {
    if (!activeInfo?.anchorEl) return;
    updatePopoverPosition(activeInfo.anchorEl);
    const rafId = requestAnimationFrame(() => updatePopoverPosition(activeInfo.anchorEl));

    const handleScrollOrResize = () => updatePopoverPosition(activeInfo.anchorEl);
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') closeInfo();
    };
    const handleClickOutside = (e) => {
      if (popoverRef.current?.contains(e.target)) return;
      if (e.target.closest?.('[data-filter-info-btn="true"]')) return;
      closeInfo();
    };

    const scrollEl = scrollContainerRef.current;
    scrollEl?.addEventListener('scroll', handleScrollOrResize, { passive: true });
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);

    return () => {
      cancelAnimationFrame(rafId);
      scrollEl?.removeEventListener('scroll', handleScrollOrResize);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [activeInfo, updatePopoverPosition, closeInfo]);

  // Close popover when switching categories, sections, or tabs
  useEffect(() => {
    closeInfo();
  }, [indicatorType, activeTab, activeFilterSection, closeInfo]);

  useEffect(() => {
    setActiveTab('Filters');
    setIndicatorType(null);
  }, []);

  const combinedSelectedValues = {
    ...filterSelections.selectedMWSValues,
    ...filterSelections.selectedVillageValues,
    ...filterSelections.selectedWaterbodyValues,
  };

  useEffect(() => {
    return () => {
      patternsAbortRef.current?.abort();
    };
  }, []);

  const runBlockPatternsSession = useCallback(async ({ controller, requestId }) => {
    if (!locationState || !locationDistrict || !locationBlock) {
      setPatternsHealthStatus('no_location');
      setPatternsHealthError(null);
      return;
    }

    setPatternsHealthStatus('preparing');
    const [catalog, created] = await Promise.all([
      hasPatternsCatalog() ? Promise.resolve(null) : getPatterns({ signal: controller.signal }),
      createBlockPatternsSession(
        { state: locationState, district: locationDistrict, block: locationBlock },
        { signal: controller.signal },
      ),
    ]);
    if (healthRequestIdRef.current !== requestId) return;

    if (catalog) {
      setPatternsCatalog(catalog);
    }

    if (created?.status === 'ready') {
      onBlockPatternsLoaded?.(created.block_patterns || null);
      setPatternsHealthStatus('ready');
      return;
    }
    if (created?.status === 'failed') {
      setPatternsHealthStatus('error');
      setPatternsHealthError(created?.error || 'Failed to prepare block patterns.');
      return;
    }

    const sessionId = created?.session_id;
    if (!sessionId) {
      setPatternsHealthStatus('error');
      setPatternsHealthError('Session ID missing from SEFT response.');
      return;
    }

    const started = Date.now();
    while (healthRequestIdRef.current === requestId && !controller.signal.aborted) {
      await sleep(PATTERN_POLL_MS);
      if (healthRequestIdRef.current !== requestId || controller.signal.aborted) return;

      const view = await getSession(sessionId, { signal: controller.signal });
      if (healthRequestIdRef.current !== requestId) return;

      if (view?.status === 'ready') {
        onBlockPatternsLoaded?.(view.block_patterns || null);
        setPatternsHealthStatus('ready');
        return;
      }
      if (view?.status === 'failed') {
        setPatternsHealthStatus('error');
        setPatternsHealthError(view?.error || 'Failed to prepare block patterns.');
        return;
      }
      if (Date.now() - started > PATTERN_POLL_TIMEOUT_MS) {
        setPatternsHealthStatus('error');
        setPatternsHealthError('Preparing block patterns took too long. Please retry.');
        return;
      }
    }
  }, [locationState, locationDistrict, locationBlock, onBlockPatternsLoaded]);

  const verifyPatternsHealth = useCallback(async () => {
    patternsAbortRef.current?.abort();
    const controller = new AbortController();
    patternsAbortRef.current = controller;

    const requestId = ++healthRequestIdRef.current;
    setPatternsHealthStatus('checking');
    setPatternsHealthError(null);
    try {
      const res = await checkHealth({ signal: controller.signal });
      if (healthRequestIdRef.current !== requestId) return;
      const status = String(res?.status || '').toLowerCase();
      if (status !== 'ok' && status !== 'ready') {
        setPatternsHealthStatus('error');
        setPatternsHealthError(
          res?.status ? `Service is not ready (status: ${res.status}).` : 'Pattern service is not ready.'
        );
        return;
      }

      await runBlockPatternsSession({ controller, requestId });
    } catch (err) {
      if (controller.signal.aborted || healthRequestIdRef.current !== requestId) return;
      setPatternsHealthStatus('error');
      setPatternsHealthError(err?.message || 'Could not reach the SEFT service.');
    }
  }, [runBlockPatternsSession]);

  // When location changes while already on the Patterns tab, only re-run the session API.
  useEffect(() => {
    if (prevLocationKeyRef.current === locationKey) return;
    prevLocationKeyRef.current = locationKey;
    if (activeTab !== 'Patterns') return;

    patternsAbortRef.current?.abort();
    const controller = new AbortController();
    patternsAbortRef.current = controller;

    const requestId = ++healthRequestIdRef.current;
    setPatternsHealthError(null);
    runBlockPatternsSession({ controller, requestId }).catch((err) => {
      if (controller.signal.aborted || healthRequestIdRef.current !== requestId) return;
      setPatternsHealthStatus('error');
      setPatternsHealthError(err?.message || 'Could not reach the SEFT service.');
    });
  }, [activeTab, locationKey, runBlockPatternsSession]);

  const handleTabChange = (tab) => {
    setActiveTab(tab);
    setIndicatorType(null);
    if (tab === 'Patterns') {
      verifyPatternsHealth();
    } else {
      patternsAbortRef.current?.abort();
    }
  };

  const isDisabled = !filtersEnabled || isFilterProcessing;
  const reasonKey = resolveReasonKey(filtersEnabled, filtersDisabledReason);
  const trimmedSidebarQuery = sidebarQuery.trim();
  const normalizedSidebarQuery = trimmedSidebarQuery.toLowerCase();

  const doesFilterMatch = useCallback(
    (filter, category) => {
      if (!trimmedSidebarQuery) return true;
      const fields = [
        filter?.label,
        filter?.name,
        category,
        filter?.description,
        filter?.namespace,
        ...(Array.isArray(filter?.values) ? filter.values.map((v) => v.label) : []),
      ].filter(Boolean);
      if (fields.some((f) => String(f).toLowerCase().includes(normalizedSidebarQuery))) {
        return true;
      }
      return scoreFuzzyMatch(trimmedSidebarQuery, fields) >= 0.50;
    },
    [normalizedSidebarQuery, trimmedSidebarQuery]
  );

  const filterMatchesBySection = useMemo(() => {
    if (!trimmedSidebarQuery) return null;
    const map = {};
    for (const [section, categories] of ORDERED_FILTER_SECTIONS) {
      let total = 0;
      for (const category of categories) {
        const filters = getFiltersByCategory(category);
        total += filters.filter((f) => doesFilterMatch(f, category)).length;
      }
      map[section] = total;
    }
    return map;
  }, [doesFilterMatch, trimmedSidebarQuery]);

  const getActiveCategoryCount = (category) => {
    return getFiltersByCategory(category).reduce((count, f) => {
      const mwsVals = filterSelections.selectedMWSValues?.[f.name];
      const vilVals = filterSelections.selectedVillageValues?.[f.name];
      const wbVals = filterSelections.selectedWaterbodyValues?.[f.name];
      if (mwsVals?.length || vilVals?.length || wbVals?.length) return count + 1;
      return count;
    }, 0);
  };

  const showCategoryList = activeTab === 'Filters' || !indicatorType;

  const activeSectionCategories =
    ORDERED_FILTER_SECTIONS.find(([sec]) => sec === activeFilterSection)?.[1] || [];
  const isVillageSection = activeFilterSection === 'Village';
  const villageReasonKey = resolveVillageReasonKey(villageFiltersDisabledReason);

  const activeVisualizedName = Object.keys(toggleStates || {}).find((k) => toggleStates[k]);
  const activeVisualizedFilter = activeVisualizedName ? FILTER_BY_NAME.get(activeVisualizedName) : null;

  const handleJumpToVisualized = () => {
    if (!activeVisualizedFilter) return;
    const section = NAMESPACE_TO_SECTION[activeVisualizedFilter.namespace] || activeVisualizedFilter.namespace;
    setActiveFilterSection(section);
    const catKey = `${section}::${activeVisualizedFilter.category}`;
    setOpenFilterCats((prev) => ({ ...prev, [catKey]: true }));
    closeInfo();
  };

  return (
    <div ref={sidebarRef} className="w-[360px] shrink-0 bg-white rounded-xl border border-gray-100 shadow-sm flex flex-col h-full overflow-hidden">

      {isLayerSelecting && (
        <div
          className="absolute inset-0 z-50 flex flex-col items-center justify-center rounded-xl gap-3"
          style={{ background: 'rgba(255,255,255,0.85)', backdropFilter: 'blur(2px)', animation: 'fadeIn 0.15s ease-in-out' }}
        >
          <div className="w-8 h-8 border-[3px] border-indigo-200 border-t-indigo-600 rounded-full animate-spin" />
          <p className="text-xs font-semibold text-indigo-600">Adding layer to map…</p>
          <p className="text-[10px] text-gray-400">Please wait</p>
        </div>
      )}

      <style>{`@keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }`}</style>

      <div className="flex gap-2 p-3 pb-0 shrink-0">
        {['Filters', 'Patterns'].map(tab => (
          <button
            key={tab}
            onClick={() => handleTabChange(tab)}
            className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold text-center transition-colors
              ${activeTab === tab ? 'bg-indigo-600 text-white shadow-sm' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
          >
            {tab === 'Patterns' ? 'Patterns (Experimental)' : 'Filters'}
          </button>
        ))}
      </div>

      <div className="px-3 pt-2.5 shrink-0">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-gray-400" />
          <input
            type="text"
            value={sidebarQuery}
            onChange={(e) => setSidebarQuery(e.target.value)}
            placeholder={
              activeTab === 'Filters'
                ? 'Search indicators (typos ok)…'
                : 'Search patterns & stresses…'
            }
            aria-label="Filter indicators and stress patterns"
            className="w-full rounded-lg border border-gray-200 bg-[#FBFAFE] py-1.5 pl-8 pr-7 text-xs text-gray-700 placeholder:text-gray-400 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
          />
          {sidebarQuery && (
            <button
              type="button"
              onClick={() => setSidebarQuery('')}
              aria-label="Clear indicator filter search"
              className="absolute right-2 rounded p-0.5 text-gray-400 hover:bg-gray-200 hover:text-gray-600"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {activeTab === 'Filters' ? (
        <div className="flex items-center gap-2 px-3.5 mt-1.5 border-b border-[#DDD6FE] bg-white shrink-0">
          {ORDERED_FILTER_SECTIONS.map(([section]) => {
            const isActive = activeFilterSection === section;
            const matchCount = filterMatchesBySection?.[section];
            return (
              <button
                key={section}
                type="button"
                onClick={() => setActiveFilterSection(section)}
                className={`inline-flex items-center gap-1.5 py-2.5 px-1 text-xs border-b-2 -mb-px transition-colors whitespace-nowrap cursor-pointer focus:outline-none ${
                  isActive
                    ? 'border-[#8B5CF6] text-[#332E4A] font-bold'
                    : 'border-transparent text-[#645E75] font-medium hover:text-[#332E4A]'
                }`}
              >
                <span>{FILTER_SECTION_DISPLAY[section] || section}</span>
                {typeof matchCount === 'number' && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold leading-none ${
                      matchCount > 0
                        ? 'bg-indigo-100 text-indigo-700'
                        : 'bg-gray-100 text-gray-400'
                    }`}
                  >
                    {matchCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="w-full h-px bg-gray-100 mt-2 shrink-0" />
      )}

      {activeTab === 'Filters' && activeVisualizedFilter && (
        <div className="px-3 pt-2.5 pb-1 bg-[#F7F7FA] shrink-0">
          <div className="bg-[#EFF6FF] border border-[#BFDBFE] rounded-[10px] px-2.5 py-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0 shadow-[0_0_0_3px_rgba(37,99,235,0.2)]" />
              <div className="min-w-0">
                <div className="text-[9.5px] font-bold uppercase tracking-[0.05em] text-blue-700 truncate">
                  Visualizing · {formatCategoryLabel(activeVisualizedFilter.category)}
                </div>
                <div
                  className="text-[11.5px] font-bold text-blue-900 truncate"
                  title={activeVisualizedFilter.label}
                >
                  {activeVisualizedFilter.label}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleJumpToVisualized}
                className="px-2 py-0.5 rounded-md border border-[#BFDBFE] bg-white hover:bg-blue-100 text-blue-700 text-[10.5px] font-semibold transition-colors cursor-pointer"
              >
                Jump
              </button>
              <button
                type="button"
                onClick={() => handleLayerSelection(activeVisualizedFilter)}
                className="px-2 py-0.5 rounded-md border border-red-200 bg-white hover:bg-red-50 text-red-700 text-[10.5px] font-semibold transition-colors cursor-pointer"
              >
                Off
              </button>
            </div>
          </div>
        </div>
      )}

      <div
        ref={scrollContainerRef}
        className={`flex-1 overflow-y-auto overflow-x-hidden min-h-0 p-2.5 custom-scrollbar ${
          activeTab === 'Filters' ? 'bg-[#F7F7FA]' : ''
        }`}
      >

        {showCategoryList && (
          <div className={activeTab === 'Filters' ? 'space-y-2.5' : 'space-y-6'}>

            {isDisabled && reasonKey && <FiltersDisabledBanner reasonKey={reasonKey} />}

            {activeTab === 'Filters' && isVillageSection && villageReasonKey && !isDisabled && (
              <VillageFiltersBanner reasonKey={villageReasonKey} />
            )}

            {activeTab === 'Patterns' && patternsHealthStatus === 'ready' && (
              <p className="text-[11px] text-indigo-600 bg-indigo-50 px-3 py-2 rounded-lg mb-3 border border-indigo-100">
                Select a pattern category to explore
              </p>
            )}

            {activeTab === 'Filters' ? (
              activeSectionCategories.length === 1 &&
              activeSectionCategories[0].toLowerCase() === activeFilterSection.toLowerCase() ? (
                (() => {
                  const directFilters = getFiltersByCategory(activeSectionCategories[0]).filter((f) =>
                    doesFilterMatch(f, activeSectionCategories[0])
                  );
                  if (!directFilters.length && trimmedSidebarQuery) {
                    return (
                      <div className="rounded-lg border border-gray-200 bg-white p-4 text-center text-xs text-gray-500">
                        No {FILTER_SECTION_DISPLAY[activeFilterSection] || activeFilterSection} indicators match "{trimmedSidebarQuery}".
                      </div>
                    );
                  }
                  return directFilters.map((filter) => (
                    <div
                      key={filter.name}
                      className="bg-white rounded-[11px] border border-[#EDE9FE] p-2.5 shadow-[0_1px_2px_rgba(51,46,74,0.03)]"
                    >
                      <KYLIndicatorFilter
                        filter={{ ...filter, selectedValue: combinedSelectedValues[filter.name]?.[0] }}
                        onFilterChange={handleFilterSelection}
                        isDisabled={isDisabled}
                        getFormattedSelectedFilters={getFormattedSelectedFilters}
                        toggleStates={toggleStates}
                        handleLayerSelection={handleLayerSelection}
                        showConnectivityRef={showConnectivityRef}
                        isInfoOpen={activeInfo?.filter?.name === filter.name}
                        onToggleInfo={handleToggleInfo}
                      />
                    </div>
                  ));
                })()
              ) : (
                (() => {
                  const categoryBlocks = activeSectionCategories
                    .map((category) => ({
                      category,
                      categoryFilters: getFiltersByCategory(category).filter((f) =>
                        doesFilterMatch(f, category)
                      ),
                    }))
                    .filter((entry) => !trimmedSidebarQuery || entry.categoryFilters.length > 0);

                  if (!categoryBlocks.length && trimmedSidebarQuery) {
                    return (
                      <div className="rounded-lg border border-gray-200 bg-white p-4 text-center text-xs text-gray-500">
                        No {FILTER_SECTION_DISPLAY[activeFilterSection] || activeFilterSection} indicators match "{trimmedSidebarQuery}".
                      </div>
                    );
                  }

                  return categoryBlocks.map(({ category, categoryFilters }) => {
                    const catKey = `${activeFilterSection}::${category}`;
                    const isOpen = trimmedSidebarQuery ? true : !!openFilterCats[catKey];
                    const activeCount = getActiveCategoryCount(category);
                    const categoryDisabled = isDisabled || (isVillageSection && !!villageReasonKey);

                    return (
                      <div
                        key={category}
                        className="bg-white rounded-[11px] border border-[#EDE9FE] overflow-hidden shadow-[0_1px_2px_rgba(51,46,74,0.03)]"
                      >
                        <button
                          type="button"
                          onClick={() => toggleFilterCategory(activeFilterSection, category)}
                          disabled={isDisabled}
                          title={isDisabled && reasonKey ? DISABLED_REASON_META[reasonKey].label : undefined}
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors focus:outline-none ${
                            isDisabled
                              ? 'bg-gray-50 text-gray-400 cursor-not-allowed'
                              : 'bg-white hover:bg-[#FBFAFE] cursor-pointer'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[11.5px] font-bold uppercase tracking-[0.04em] text-[#332E4A] truncate">
                              {formatCategoryLabel(category)}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {activeCount > 0 && (
                              <span className="text-[10px] font-bold bg-[#4F46E5] text-white px-1.5 py-0.5 rounded-full leading-none">
                                {activeCount}
                              </span>
                            )}
                            {isOpen ? (
                              <ChevronDown className="w-4 h-4 text-[#6D28D9]" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-gray-400" />
                            )}
                          </div>
                        </button>

                        {isOpen && (
                          <div className="border-t border-[#F4F2FA] bg-[#FBFAFE] p-1.5 space-y-2">
                            {categoryFilters.map((filter) => (
                              <div
                                key={filter.name}
                                className="bg-white rounded-lg border border-[#EDE9FE] p-2"
                              >
                                <KYLIndicatorFilter
                                  filter={{ ...filter, selectedValue: combinedSelectedValues[filter.name]?.[0] }}
                                  onFilterChange={handleFilterSelection}
                                  isDisabled={categoryDisabled}
                                  getFormattedSelectedFilters={getFormattedSelectedFilters}
                                  toggleStates={toggleStates}
                                  handleLayerSelection={handleLayerSelection}
                                  showConnectivityRef={showConnectivityRef}
                                  isInfoOpen={activeInfo?.filter?.name === filter.name}
                                  onToggleInfo={handleToggleInfo}
                                />
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  });
                })()
              )
            
                ) : patternsHealthStatus === 'checking' || patternsHealthStatus === 'preparing' ? (
                  <div className="flex flex-col items-center justify-center py-8 px-4 text-center rounded-lg border border-indigo-100 bg-indigo-50/50 gap-2">
                    <Loader2 className="w-5 h-5 text-indigo-500 animate-spin" />
                    <p className="text-xs font-semibold text-indigo-700">
                      {patternsHealthStatus === 'checking' ? 'Checking pattern service…' : 'Preparing block patterns…'}
                    </p>
                    <p className="text-[11px] text-indigo-600/80">
                      {patternsHealthStatus === 'checking'
                        ? 'Verifying SEFT service health'
                        : 'Fetching active patterns and MWSs for this tehsil'}
                    </p>
                  </div>
                ) : patternsHealthStatus === 'no_location' ? (
                  <div className="flex flex-col items-start gap-1 px-3 py-3 rounded-lg border bg-indigo-50/70 border-indigo-100">
                    <p className="text-xs font-semibold leading-snug text-indigo-800">
                      Select a location to view patterns
                    </p>
                    <p className="text-[11px] leading-snug text-indigo-700/80">
                      Please select a state, district, and tehsil from the right panel.
                    </p>
                  </div>
                ) : patternsHealthStatus !== 'ready' ? (
                  <div className="flex flex-col items-start gap-2.5 px-3 py-3 rounded-lg border bg-red-50 border-red-200">
                    <div className="flex items-start gap-2">
                      <WifiOff className="w-4 h-4 mt-0.5 shrink-0 text-red-500" />
                      <div>
                        <p className="text-xs font-semibold leading-snug text-red-800">Pattern service unavailable</p>
                        <p className="text-[11px] leading-snug mt-0.5 text-red-800/80">
                          {patternsHealthError || 'SEFT service is not ready.'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={verifyPatternsHealth}
                      className="text-xs font-semibold px-3 py-1.5 rounded-md bg-red-600 text-white hover:bg-red-700 transition-colors"
                    >
                      Retry
                    </button>
                  </div>
                ) : (
              <div className="space-y-1.5">
                {(() => {
                  const renderedCategories = (getAllPatternTypes?.() || []).map((category) => {
                  const subcats = getSubcategoriesForCategory?.(category) || [];
                  const patternMatches = (pat, subcategory, groupLabel) => {
                    if (!trimmedSidebarQuery) return true;
                    const fields = [
                      category,
                      subcategory,
                      groupLabel,
                      pat?.patternCategory,
                      pat?.name,
                      pat?.characteristics,
                      ...(pat?.descriptions ? Object.values(pat.descriptions) : []),
                    ].filter(Boolean);
                    if (fields.some((f) => String(f).toLowerCase().includes(normalizedSidebarQuery))) {
                      return true;
                    }
                    return scoreFuzzyMatch(trimmedSidebarQuery, fields) >= 0.50;
                  };

                  const matchingSubcats = subcats
                    .map((subcategory) => {
                      const pathways = (getPathwaysForSubcategory?.(category, subcategory) || [])
                        .map((pw) => ({
                          ...pw,
                          patterns: (pw.patterns || []).filter((p) =>
                            patternMatches(p, subcategory, pw.groupLabel)
                          ),
                        }))
                        .filter((pw) => !trimmedSidebarQuery || pw.patterns.length > 0);
                      return { subcategory, pathways };
                    })
                    .filter((s) => !trimmedSidebarQuery || s.pathways.length > 0);

                  if (trimmedSidebarQuery && matchingSubcats.length === 0) return null;

                  const isCatOpen = trimmedSidebarQuery ? true : !!openNodes[category];
                  return (
                    <div key={category} className="rounded-lg border border-gray-200 bg-white overflow-hidden">
                      <button
                        onClick={() => toggleNode(category)}
                        disabled={isDisabled}
                        title={isDisabled && reasonKey ? DISABLED_REASON_META[reasonKey].label : undefined}
                        className={`w-full flex items-center justify-between px-4 py-3 text-sm font-medium text-left transition-all focus:outline-none
                        ${isDisabled
                            ? 'bg-gray-50 text-gray-400 cursor-not-allowed'
                            : 'text-gray-700 hover:bg-indigo-50 hover:text-indigo-700'}`}
                      >
                        <span className="text-left">{formatCategoryLabel(category)}</span>
                        {isCatOpen ? <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" /> : <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" />}
                      </button>

                      {isCatOpen && (
                        <div className="px-3 pb-3 space-y-2">
                          {matchingSubcats.map(({ subcategory, pathways }) => {
                            const subKey = `${category}::${subcategory}`;
                            const isSubOpen = trimmedSidebarQuery ? true : !!openNodes[subKey];
                            return (
                              <div key={subKey} className="rounded-lg border border-gray-200 bg-gray-50 overflow-hidden">
                                <button
                                  onClick={() => toggleNode(subKey)}
                                  disabled={isDisabled}
                                  className="w-full flex items-center justify-between px-3 py-2.5 text-xs font-medium text-left text-gray-600 hover:bg-indigo-50 hover:text-indigo-700 transition-all focus:outline-none"
                                >
                                  <span className="flex-1">{formatCategoryLabel(subcategory)}</span>
                                  {isSubOpen ? <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" /> : <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" />}
                                </button>

                                {isSubOpen && (
                                  <div className="px-3 pb-3 space-y-2">
                                    {pathways.map((pathway, pwIdx) => {
                                      const renderPatterns = (patterns) =>
                                        patterns.map((pattern, index) => {
                                          const { mwsIds, mwsIntensities } = getSeftMwsForPattern(pattern, blockPatternsIndex);
                                          return (
                                            <KYLPatternDisplay
                                              key={`${pattern.stressId || subcategory}::${pathway.group || 'direct'}::${pattern.name || index}`}
                                              pattern={{ ...pattern, mws_ids: mwsIds, mws_intensities: mwsIntensities }}
                                              isDisabled={isDisabled}
                                              isSelected={isPatternSelected?.(pattern.name, patternSelections)}
                                              onPatternSelect={handlePatternSelection}
                                              handlePatternRemoval={handlePatternRemoval}
                                              onVisualise={onVisualise}
                                              isVisualised={visualisedPattern === pattern.name}
                                            />
                                          );
                                        });

                                      if (!pathway.groupLabel) {
                                        return (
                                          <div key={`${subKey}::direct::${pwIdx}`} className="space-y-3">
                                            {renderPatterns(pathway.patterns || [])}
                                          </div>
                                        );
                                      }

                                      const pwKey = `${subKey}::${pathway.group || pathway.groupLabel}`;
                                      const isPwOpen = trimmedSidebarQuery ? true : !!openNodes[pwKey];
                                      return (
                                        <div key={pwKey} className="rounded-lg border border-gray-200 bg-white overflow-hidden">
                                          <button
                                            onClick={() => toggleNode(pwKey)}
                                            disabled={isDisabled}
                                            className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-left text-gray-600 hover:bg-indigo-50 hover:text-indigo-700 transition-all focus:outline-none"
                                          >
                                            <span className="flex-1">{pathway.groupLabel}</span>
                                            {isPwOpen ? <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" /> : <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" />}
                                          </button>
                                          {isPwOpen && (
                                            <div className="px-3 pb-3 space-y-3">
                                              {renderPatterns(pathway.patterns || [])}
                                            </div>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                }).filter(Boolean);

                if (trimmedSidebarQuery && renderedCategories.length === 0) {
                  return (
                    <div className="rounded-lg border border-gray-200 bg-white p-4 text-center text-xs text-gray-500">
                      No stress patterns match "{trimmedSidebarQuery}".
                    </div>
                  );
                }

                return renderedCategories;
                })()}
              </div>
            )}
          </div>
        )}

      </div>

      {activeInfo?.filter && popoverPos && createPortal(
        <div
          ref={popoverRef}
          role="dialog"
          aria-label={`About ${activeInfo.filter.label}`}
          style={{ top: popoverPos.top, left: popoverPos.left }}
          className="fixed z-[1000] w-[340px] max-w-[calc(100vw-32px)] bg-white border border-[#DDD6FE] rounded-[14px] px-[18px] py-4 shadow-[0_14px_36px_rgba(17,24,39,0.24)]"
        >
          <div
            aria-hidden="true"
            style={{ top: popoverPos.arrowTop }}
            className="absolute -left-[8px] w-[14px] h-[14px] bg-white border-l border-b border-[#DDD6FE] rotate-45"
          />

          <div className="flex items-start justify-between gap-2.5 mb-2">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-[0.06em] text-indigo-600 mb-[3px]">
                About this filter
              </div>
              <div className="text-sm font-bold text-[#1E1B4B] leading-[1.3]">
                {activeInfo.filter.label}
              </div>
            </div>
            <button
              type="button"
              onClick={closeInfo}
              aria-label="Close filter description"
              className="w-6 h-6 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 hover:text-gray-900 grid place-items-center shrink-0 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <p className="text-[12.5px] text-gray-600 leading-[1.55]">
            {activeInfo.filter.description}
          </p>

          <div className="mt-3 pt-2.5 border-t border-gray-100 flex items-center justify-between gap-2 text-[11px] text-gray-500">
            <span className="truncate">{activeInfo.filter.category?.replace(/_/g, ' ')}</span>
            <span className="bg-indigo-50 text-indigo-700 font-semibold px-2 py-0.5 rounded-full shrink-0">
              {activeInfo.filter.namespace} Indicator
            </span>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default KYLLeftSidebar;
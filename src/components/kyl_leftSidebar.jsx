import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import KYLIndicatorFilter from './kyl_indicatorFilter';
import KYLPatternDisplay from './kyl_patternDisplay';
import { ChevronRight, ChevronDown, ArrowLeft, AlertCircle, WifiOff, FileX, Loader2, X } from 'lucide-react';

import { getFiltersByCategory, CATEGORIES_BY_SECTION } from '../components/utils/filtersIndex.js';
import { checkHealth, createBlockPatternsSession, getSession } from '../actions/askCoreStack';

const PATTERN_POLL_MS = 2000;
const PATTERN_POLL_TIMEOUT_MS = 180000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const getSeftMwsIdsForPattern = (pattern, blockPatterns) => {
  if (!pattern?.stressId) return [];
  const stress = (blockPatterns?.stresses || []).find((s) => s.id === pattern.stressId);
  return stress?.mws_ids || [];
};

const formatCategoryLabel = (category) => category.replace(/_/g, ' ');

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
  getPatternsForSubcategory,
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
  const [selectedSubcategory, setSelectedSubcategory] = useState(null);
  const [openNodes, setOpenNodes] = useState({});
  const [patternsHealthStatus, setPatternsHealthStatus] = useState('idle'); // 'idle' | 'checking' | 'preparing' | 'ready' | 'error'
  const [patternsHealthError, setPatternsHealthError] = useState(null);
  const healthRequestIdRef = useRef(0);
  const patternsAbortRef = useRef(null);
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

  // Close popover when switching categories or tabs
  useEffect(() => {
    closeInfo();
  }, [indicatorType, activeTab, closeInfo]);

  useEffect(() => {
    setActiveTab('Filters');
    setSelectedSubcategory(null);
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

      const { state, district, block } = selectedLocation || {};
      if (!state || !district || !block) {
        setPatternsHealthStatus('error');
        setPatternsHealthError('Please select a state, district, and tehsil first.');
        return;
      }

      setPatternsHealthStatus('preparing');
      const created = await createBlockPatternsSession(
        { state, district, block },
        { signal: controller.signal },
      );
      if (healthRequestIdRef.current !== requestId) return;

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
    } catch (err) {
      if (controller.signal.aborted || healthRequestIdRef.current !== requestId) return;
      setPatternsHealthStatus('error');
      setPatternsHealthError(err?.message || 'Could not reach the SEFT service.');
    }
  }, [selectedLocation, onBlockPatternsLoaded]);

  const handleTabChange = (tab) => {
    setActiveTab(tab);
    setIndicatorType(null);
    setSelectedSubcategory(null);
    if (tab === 'Patterns') {
      verifyPatternsHealth();
    } else {
      patternsAbortRef.current?.abort();
    }
  };

  const isDisabled = !filtersEnabled || isFilterProcessing;
  const reasonKey = resolveReasonKey(filtersEnabled, filtersDisabledReason);

  const getActiveCategoryCount = (category) => {
    return getFiltersByCategory(category).reduce((count, f) => {
      const mwsVals = filterSelections.selectedMWSValues?.[f.name];
      const vilVals = filterSelections.selectedVillageValues?.[f.name];
      const wbVals = filterSelections.selectedWaterbodyValues?.[f.name];
      if (mwsVals?.length || vilVals?.length || wbVals?.length) return count + 1;
      return count;
    }, 0);
  };

  const showCategoryList = !indicatorType;
  const showFilterList = !!indicatorType && activeTab === 'Filters';
  const showSubcatList = !!indicatorType && activeTab === 'Patterns' && !selectedSubcategory;
  const showPatternList = !!indicatorType && activeTab === 'Patterns' && !!selectedSubcategory;

  const currentFilters = showFilterList ? getFiltersByCategory(indicatorType) : [];
  const isVillageSection = currentFilters[0]?.section === 'Village';
  const villageReasonKey = resolveVillageReasonKey(villageFiltersDisabledReason);

  return (
    <div ref={sidebarRef} className="w-[320px] shrink-0 bg-white rounded-xl border border-gray-100 shadow-sm flex flex-col h-full overflow-hidden">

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

      {indicatorType && (
        <div className="flex items-center gap-2 px-3 pt-3 pb-1 shrink-0">
          <button
            onClick={() => { setIndicatorType(null); setSelectedSubcategory(null); }}
            className="flex items-center gap-1 text-indigo-600 hover:text-indigo-800 text-xs font-medium transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>
          <span className="text-gray-300">|</span>
          <span className="text-xs text-gray-500 font-medium truncate">
            {selectedSubcategory
              ? <><span className="text-gray-400">{indicatorType}</span> › {selectedSubcategory}</>
              : indicatorType}
          </span>
          {selectedSubcategory && (
            <>
              <span className="text-gray-300">|</span>
              <button
                onClick={() => setSelectedSubcategory(null)}
                className="text-indigo-500 hover:text-indigo-700 text-xs font-medium ml-auto shrink-0"
              >
                Categories
              </button>
            </>
          )}
        </div>
      )}

      <div className="w-full h-px bg-gray-100 mt-2 shrink-0" />

      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto overflow-x-hidden min-h-0 p-3 custom-scrollbar">

        {showCategoryList && (
          <div className="space-y-6">

            {isDisabled && reasonKey
              ? <FiltersDisabledBanner reasonKey={reasonKey} />
              : activeTab === 'Filters' &&
              Object.keys(filterSelections.selectedMWSValues).length === 0 &&
              Object.keys(filterSelections.selectedVillageValues).length === 0 && (
                <p className="text-[11px] text-indigo-600 bg-indigo-50 px-3 py-2 rounded-lg mb-3 border border-indigo-100">
                  Select a category below to apply filters
                </p>
              )}

            {activeTab === 'Patterns' && patternsHealthStatus === 'ready' && (
              <p className="text-[11px] text-indigo-600 bg-indigo-50 px-3 py-2 rounded-lg mb-3 border border-indigo-100">
                Select a pattern category to explore
              </p>
            )}

            {activeTab === 'Filters' ? (
              CATEGORIES_BY_SECTION.map(([section, categories]) => (
                <div key={section}>
                  <div className="mb-4 flex items-center gap-3">
                    <h3 className="text-xs font-bold uppercase tracking-widest text-gray-600">{section}</h3>
                    <div className="flex-1 h-px bg-gradient-to-r from-gray-200 to-transparent" />
                  </div>

                  <div className="space-y-1.5 ml-1">
                    {categories.map((category) => {
                      const activeCount = getActiveCategoryCount(category);
                      return (
                        <button
                          key={category}
                          onClick={() => { setIndicatorType(category); setSelectedSubcategory(null); }}
                          disabled={isDisabled}
                          title={isDisabled && reasonKey ? DISABLED_REASON_META[reasonKey].label : undefined}
                          className={`w-full flex items-center justify-between px-4 py-3 rounded-lg
                            border text-sm font-medium text-left transition-all
                            ${isDisabled
                              ? 'bg-gray-50 text-gray-400 border-gray-100 cursor-not-allowed'
                              : 'bg-white text-gray-700 border-gray-200 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700'}`}
                        >
                          <span className="text-left">{formatCategoryLabel(category)}</span>
                          <div className="flex items-center gap-2 shrink-0">
                            {activeCount > 0 && (
                              <span className="text-[10px] font-bold bg-indigo-600 text-white px-1.5 py-0.5 rounded-full leading-none">
                                {activeCount}
                              </span>
                            )}
                            <ChevronRight className="w-4 h-4 text-gray-400" />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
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
                {(getAllPatternTypes?.() || []).map((category) => {
                  const isCatOpen = !!openNodes[category];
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
                          {(getSubcategoriesForCategory?.(category) || []).map((subcategory) => {
                            const subKey = `${category}::${subcategory}`;
                            const isSubOpen = !!openNodes[subKey];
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
                                  <div className="px-3 pb-3 space-y-3">
                                    {getPatternsForSubcategory?.(category, subcategory).map((pattern, index) => {
                                      const mwsIds = getSeftMwsIdsForPattern(pattern, blockPatternsData);
                                      return (
                                        <KYLPatternDisplay
                                          key={`${pattern.stressId || subcategory}::${pattern.name || index}`}
                                          pattern={{ ...pattern, mws_ids: mwsIds }}
                                          isDisabled={isDisabled}
                                          isSelected={isPatternSelected?.(pattern.name, patternSelections)}
                                          onPatternSelect={handlePatternSelection}
                                          handlePatternRemoval={handlePatternRemoval}
                                          onVisualise={onVisualise}
                                          isVisualised={visualisedPattern === pattern.name}
                                        />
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
                })}
              </div>
            )}
          </div>
        )}

        {showFilterList && (
          <div className="space-y-6 ml-1">
            {isVillageSection && villageReasonKey && !isDisabled && (
              <VillageFiltersBanner reasonKey={villageReasonKey} />
            )}

            {currentFilters.map((filter) => (
              <KYLIndicatorFilter
                key={filter.name}
                filter={{ ...filter, selectedValue: combinedSelectedValues[filter.name]?.[0] }}
                onFilterChange={handleFilterSelection}
                isDisabled={isDisabled || (isVillageSection && !!villageReasonKey)}
                getFormattedSelectedFilters={getFormattedSelectedFilters}
                toggleStates={toggleStates}
                handleLayerSelection={handleLayerSelection}
                showConnectivityRef={showConnectivityRef}
                isInfoOpen={activeInfo?.filter?.name === filter.name}
                onToggleInfo={handleToggleInfo}
              />
            ))}
          </div>
        )}

        {showSubcatList && (
          <div className="space-y-1.5">
            {getSubcategoriesForCategory?.(indicatorType).map(subcategory => (
              <button
                key={subcategory}
                onClick={() => setSelectedSubcategory(subcategory)}
                disabled={isDisabled}
                className="w-full flex items-center justify-between px-4 py-3 bg-white rounded-lg border border-gray-200 hover:border-indigo-300 hover:bg-indigo-50 transition-all text-sm font-medium text-left text-gray-700 hover:text-indigo-700"
              >
                <span className="text-left">{subcategory}</span>
                <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" />
              </button>
            ))}
          </div>
        )}

        {showPatternList && (
          <div className="space-y-4">
            {getPatternsForSubcategory?.(indicatorType, selectedSubcategory).map((pattern, index) => (
              <KYLPatternDisplay
                key={pattern.name || index}
                pattern={pattern}
                isDisabled={isDisabled}
                isSelected={isPatternSelected?.(pattern.name, patternSelections)}
                onPatternSelect={handlePatternSelection}
                handlePatternRemoval={handlePatternRemoval}
              />
            ))}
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
import React, { useState, useEffect, useRef, useCallback } from 'react';
import KYLIndicatorFilter from './kyl_indicatorFilter';
import KYLPatternDisplay from './kyl_patternDisplay';
import { ChevronRight, ChevronDown, ArrowLeft, AlertCircle, WifiOff, FileX, Loader2 } from 'lucide-react';
import { getFiltersByCategory, CATEGORIES_BY_SECTION } from '../components/utils/filtersIndex.js';
import { MOCK_SEFT_SESSION_PREPARING, MOCK_SEFT_SESSION_READY } from './data/seft_mock_response';

// Set REACT_APP_SEFT_API_URL in .env once the SEFT backend is hosted to hit live endpoints.
const SEFT_API_BASE = process.env.REACT_APP_SEFT_API_URL || '';
const USE_MOCK_SEFT_API = !SEFT_API_BASE;
const SEFT_API_KEY = process.env.REACT_APP_SEFT_API_KEY || 'local-dev-key';
const SEFT_USER_ID = process.env.REACT_APP_SEFT_USER_ID || 'postman-user';
const SEFT_POLL_MS = 3000;
const SEFT_MOCK_DELAY_MS = 1000;

// Maps (Production_system, observed_stress) in seft_patterns.json -> SEFT stress.id in /v1/sessions block_patterns.stresses
const SEFT_STRESS_ID_MAP = {
  'Agriculture::Water': 'agriculture.water_security',
  'Agriculture::Soil': 'agriculture.land_soil',
  'Agriculture::Yield': 'agriculture.land_soil',
  'Agriculture::Waterbodies': 'agriculture.waterbody',
  'Agriculture::Flood': 'agriculture.flood',
  'Livelihood::Livestock': 'livestock.fodder',
  'Livelihood::Fishery': 'livestock.fishery_opportunity',
  'Livelihood::Agroforestry': 'agriculture.agroforestry_opportunity',
  'Forest_Biodiversity::Forests': 'forest.forest_degradation',
  'Socio_economic::Socio-economic': 'socio_economic.vulnerability',
  'Socio_economic::Health': 'socio_economic.drinking_water',
  'Peri_urban::Land_pressure': 'peri_urban.land_pressure',
};

const getSeftMwsIdsForPattern = (category, subcategory, patternName, blockPatterns) => {
  const stresses = blockPatterns?.stresses || [];
  const byId = new Map(stresses.map((s) => [s.id, s.mws_ids || []]));
  if (patternName === 'water_scarcity' && byId.has('livestock.water')) {
    return byId.get('livestock.water');
  }
  const stressId = SEFT_STRESS_ID_MAP[`${category}::${subcategory}`];
  return (stressId && byId.get(stressId)) || [];
};

const getSeftHeaders = (includeJson = false) => {
  const headers = new Headers();
  headers.append('X-API-Key', SEFT_API_KEY);
  headers.append('X-User-Id', SEFT_USER_ID);
  if (includeJson) headers.append('Content-Type', 'application/json');
  return headers;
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
}) => {
  const [activeTab, setActiveTab] = useState('Filters');
  const [selectedSubcategory, setSelectedSubcategory] = useState(null);
  const [openNodes, setOpenNodes] = useState({});
  // SEFT patterns health & session state: 'idle' | 'preparing' | 'ready' | 'failed'
  const [patternHealthStatus, setPatternHealthStatus] = useState('idle');
  const [seftBlockPatterns, setSeftBlockPatterns] = useState(null);
  const seftSessionIdRef = useRef(null);
  const healthPollTimerRef = useRef(null);
  const healthAbortRef = useRef(null);
  const toggleNode = (key) => setOpenNodes((prev) => ({ ...prev, [key]: !prev[key] }));

  const clearHealthPolling = useCallback(() => {
    if (healthPollTimerRef.current) {
      clearTimeout(healthPollTimerRef.current);
      healthPollTimerRef.current = null;
    }
    if (healthAbortRef.current) {
      healthAbortRef.current.abort();
      healthAbortRef.current = null;
    }
  }, []);

  const fetchSessionById = useCallback(async (sessionId, signal) => {
    if (!sessionId) {
      setPatternHealthStatus('failed');
      return;
    }
    try {
      const res = await fetch(`${SEFT_API_BASE}/v1/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'GET',
        headers: getSeftHeaders(false),
        redirect: 'follow',
        signal,
      });
      if (!res.ok) {
        setPatternHealthStatus('failed');
        return;
      }
      const data = await res.json();
      if (data?.session_id) seftSessionIdRef.current = data.session_id;
      const status = typeof data?.status === 'string' ? data.status.toLowerCase() : 'failed';

      if (status === 'ready') {
        setSeftBlockPatterns(data?.block_patterns ?? null);
        setPatternHealthStatus('ready');
      } else if (status === 'preparing') {
        setPatternHealthStatus('preparing');
        healthPollTimerRef.current = setTimeout(() => {
          fetchSessionById(data?.session_id || sessionId, signal);
        }, SEFT_POLL_MS);
      } else {
        setPatternHealthStatus('failed');
      }
    } catch (err) {
      if (err.name === 'AbortError') return;
      console.warn('SEFT session poll failed:', err);
      setPatternHealthStatus('failed');
    }
  }, []);

  const createOrResumeSeftSession = useCallback(async (signal) => {
    try {
      const res = await fetch(`${SEFT_API_BASE}/v1/sessions`, {
        method: 'POST',
        headers: getSeftHeaders(true),
        redirect: 'follow',
        body: JSON.stringify({
          entity: {
            kind: 'tehsil',
            state: selectedLocation?.state || null,
            district: selectedLocation?.district || null,
            block: selectedLocation?.block || null,
            mws_id: null,
            waterbody_id: null,
            village_id: null,
            type: 'patterns',
          },
          language: 'en',
        }),
        signal,
      });

      if (!res.ok) {
        // If /v1/sessions failed and we already have a session_id, fall back to GET /v1/sessions/{session_id}
        if (seftSessionIdRef.current) {
          await fetchSessionById(seftSessionIdRef.current, signal);
        } else {
          setPatternHealthStatus('failed');
        }
        return;
      }

      const data = await res.json();
      const sessionId = data?.session_id || seftSessionIdRef.current;
      if (sessionId) seftSessionIdRef.current = sessionId;
      const status = typeof data?.status === 'string' ? data.status.toLowerCase() : 'preparing';

      if (status === 'ready') {
        setSeftBlockPatterns(data?.block_patterns ?? null);
        setPatternHealthStatus('ready');
      } else if (status === 'preparing' && sessionId) {
        setPatternHealthStatus('preparing');
        healthPollTimerRef.current = setTimeout(() => {
          fetchSessionById(sessionId, signal);
        }, SEFT_POLL_MS);
      } else {
        setPatternHealthStatus('failed');
      }
    } catch (err) {
      if (err.name === 'AbortError') return;
      console.warn('SEFT session creation failed:', err);
      if (seftSessionIdRef.current) {
        await fetchSessionById(seftSessionIdRef.current, signal);
      } else {
        setPatternHealthStatus('failed');
      }
    }
  }, [selectedLocation?.state, selectedLocation?.district, selectedLocation?.block, fetchSessionById]);

  const checkPatternsHealth = useCallback(async () => {
    clearHealthPolling();
    const controller = new AbortController();
    healthAbortRef.current = controller;
    setPatternHealthStatus('preparing');

    // Mock mode while SEFT APIs are not yet hosted:
    // simulates /health (ok) -> /v1/sessions (preparing) -> /v1/sessions/{id} (ready + block_patterns)
    if (USE_MOCK_SEFT_API) {
      seftSessionIdRef.current = MOCK_SEFT_SESSION_PREPARING.session_id;
      healthPollTimerRef.current = setTimeout(() => {
        if (controller.signal.aborted) return;
        seftSessionIdRef.current = MOCK_SEFT_SESSION_READY.session_id;
        setSeftBlockPatterns(MOCK_SEFT_SESSION_READY.block_patterns);
        setPatternHealthStatus(MOCK_SEFT_SESSION_READY.status);
      }, SEFT_MOCK_DELAY_MS);
      return;
    }

    try {
      // 1. /health checks whether the SEFT server is up
      const res = await fetch(`${SEFT_API_BASE}/health`, {
        method: 'GET',
        headers: getSeftHeaders(false),
        redirect: 'follow',
        signal: controller.signal,
      });
      if (!res.ok) {
        setPatternHealthStatus('failed');
        return;
      }

      // 2. Server is running -> create session via /v1/sessions (which returns preparing / ready / failed)
      await createOrResumeSeftSession(controller.signal);
    } catch (err) {
      if (err.name === 'AbortError') return;
      console.warn('SEFT health check failed:', err);
      setPatternHealthStatus('failed');
    }
  }, [clearHealthPolling, createOrResumeSeftSession]);

  // Reset stored session when the selected tehsil changes
  useEffect(() => {
    seftSessionIdRef.current = null;
    setSeftBlockPatterns(null);
  }, [selectedLocation?.state, selectedLocation?.district, selectedLocation?.block]);

  useEffect(() => {
    return () => clearHealthPolling();
  }, [clearHealthPolling]);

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

  const handleTabChange = (tab) => {
    setActiveTab(tab);
    setIndicatorType(null);
    setSelectedSubcategory(null);
    if (tab === 'Patterns') {
      checkPatternsHealth();
    } else {
      clearHealthPolling();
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
    <div className="relative w-[320px] shrink-0 bg-white rounded-xl border border-gray-100 shadow-sm flex flex-col h-full overflow-hidden">

      {(isLayerSelecting || (activeTab === 'Patterns' && patternHealthStatus === 'preparing')) && (
        <div
          className="absolute inset-0 z-50 flex flex-col items-center justify-center rounded-xl gap-3"
          style={{ background: 'rgba(255,255,255,0.85)', backdropFilter: 'blur(2px)', animation: 'fadeIn 0.15s ease-in-out' }}
        >
          <div className="w-8 h-8 border-[3px] border-indigo-200 border-t-indigo-600 rounded-full animate-spin" />
          <p className="text-xs font-semibold text-indigo-600">
            {isLayerSelecting ? 'Adding layer to map…' : 'Preparing patterns…'}
          </p>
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

      <div className="flex-1 overflow-y-auto overflow-x-hidden min-h-0 p-3 custom-scrollbar">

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

            {activeTab === 'Patterns' && patternHealthStatus === 'ready' && (
              <p className="text-[11px] text-indigo-600 bg-indigo-50 px-3 py-2 rounded-lg mb-3 border border-indigo-100">
                Select a pattern category to explore
              </p>
            )}

            {activeTab === 'Patterns' && patternHealthStatus === 'failed' && (
              <div className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg border bg-red-50 border-red-200 mb-3">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-500" />
                <div className="flex-1">
                  <p className="text-xs font-semibold leading-snug text-red-800">Patterns service unavailable</p>
                  <p className="text-[11px] leading-snug mt-0.5 text-red-800 opacity-80">
                    Could not prepare patterns right now.
                  </p>
                  <button
                    type="button"
                    onClick={checkPatternsHealth}
                    className="mt-2 px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold transition-colors"
                  >
                    Retry
                  </button>
                </div>
              </div>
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
            ) : patternHealthStatus === 'ready' ? (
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
                                      const mwsIds = getSeftMwsIdsForPattern(
                                        category,
                                        subcategory,
                                        pattern.name,
                                        seftBlockPatterns
                                      );
                                      return (
                                        <KYLPatternDisplay
                                          key={pattern.name || index}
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
            ) : null}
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
    </div>
  );
};

export default KYLLeftSidebar;
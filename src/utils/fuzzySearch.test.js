import {
  INDIA_PLACE_ALIASES,
  buildCatalogSearchIndex,
  buildStatesIndex,
  buildTehsilEntitiesIndex,
  clearOmniboxSearchCache,
  compactKey,
  consonantSkeleton,
  damerauLevenshtein,
  evaluateFuzzyMatch,
  expandStateAbbreviationsInQuery,
  extractNumericTokens,
  foldIndianSuffix,
  foldIndicPhonetic,
  haversineKm,
  mergeOmniboxResults,
  normalizeIndicToponym,
  resolveApiRoot,
  resolveFuzzyLocality,
  scoreFuzzyMatch,
  scoreSpatialFuzzyMatch,
  searchBackendOmnibox,
  searchCatalogIndex,
  searchStatesIndex,
  searchTehsilEntities,
  trigramSimilarity,
} from "./fuzzySearch";
import { parseLocationSearchInput } from "./locationCodes";

const STATES_SAMPLE = [
  {
    label: "Andhra Pradesh",
    state_id: "31",
    district: [
      {
        label: "Ananthapur",
        district_id: "441",
        latitude: 14.6819,
        longitude: 77.6006,
        blocks: [{ label: "Talupula", block_id: "11129", latitude: 14.24, longitude: 78.25 }],
      },
    ],
  },
  {
    label: "Odisha",
    state_id: "21",
    district: [
      {
        label: "Bargarh",
        district_id: "380",
        blocks: [{ label: "Bhatli", block_id: "3801" }],
      },
    ],
  },
  {
    label: "West Bengal",
    state_id: "19",
    district: [
      {
        label: "Darjiling",
        district_id: "327",
        blocks: [{ label: "Karsiyang", block_id: "3271" }],
      },
    ],
  },
  {
    label: "Rajasthan",
    state_id: "8",
    district: [
      {
        label: "Bhilwara",
        district_id: "120",
        blocks: [{ label: "Mandalgarh", block_id: "1201", latitude: 25.199, longitude: 75.099 }],
      },
    ],
  },
  {
    label: "Bihar",
    state_id: "10",
    district: [
      {
        label: "Jamui",
        district_id: "56",
        blocks: [{ label: "Jamui", block_id: "654" }],
      },
    ],
  },
];

describe("fuzzySearch utilities", () => {
  beforeEach(() => {
    clearOmniboxSearchCache();
  });

  test("normalizes Indic toponyms, folds Romanized phonetics, and enforces ordinal guards", () => {
    expect(normalizeIndicToponym("Baghmara (Gāsuapāra)")).toBe("baghmara gasuapara");
    expect(compactKey("South-Garo   Hills")).toBe("southgarohills");

    // Romanized Indic aspiration and long-vowel variants collapse identically
    expect(foldIndicPhonetic("Ananthapur")).toBe(foldIndicPhonetic("Anantapur"));
    expect(foldIndicPhonetic("Darjiling")).toBe(foldIndicPhonetic("Darjeeling"));
    expect(foldIndicPhonetic("Jharkhand")).toBe(foldIndicPhonetic("Jarkhand"));

    // Ordinal tokens extracted cleanly
    expect(extractNumericTokens("Ward 02")).toEqual(["2"]);
    expect(extractNumericTokens("Rampur II")).toEqual(["2"]);
    expect(extractNumericTokens("12_1001")).toEqual(["12", "1001"]);

    // Ordinal guard suppresses wrong numbered match vs exact numbered match
    expect(scoreFuzzyMatch("Ward 2", "Ward 2")).toBe(1);
    expect(scoreFuzzyMatch("Ward 2", "Ward 1")).toBeLessThan(0.5);
    expect(scoreFuzzyMatch("12_1002", "12_1001")).toBeLessThan(0.5);
  });

  test("handles historical Indian place aliases and Damerau-Levenshtein typos", () => {
    expect(INDIA_PLACE_ALIASES.orissa).toBe("odisha");
    expect(INDIA_PLACE_ALIASES.bangalore).toBe("bengaluru");
    expect(INDIA_PLACE_ALIASES.allahabad).toBe("prayagraj");
    expect(INDIA_PLACE_ALIASES.gurgaon).toBe("gurugram");
    expect(INDIA_PLACE_ALIASES.karsiyang).toBe("kurseong");

    expect(damerauLevenshtein("mandalgarh", "mandlagarh")).toBe(1);
    expect(trigramSimilarity("darjiling", "darjeeling")).toBeGreaterThan(0.5);

    expect(evaluateFuzzyMatch("Orissa", "Odisha").tier).toBe("alias");
    expect(scoreFuzzyMatch("Anantapur", "Ananthapur")).toBeGreaterThan(0.9);
    expect(scoreFuzzyMatch("Kurseong", "Karsiyang")).toBeGreaterThan(0.9);
    expect(scoreFuzzyMatch("Ahmadabad", "Ahmedabad")).toBeGreaterThan(0.9);
    expect(scoreFuzzyMatch("Ahamadnagar", "Ahmednagar")).toBeGreaterThan(0.9);
    expect(scoreFuzzyMatch("Darjeeling", "Darjiling")).toBeGreaterThan(0.85);
    expect(scoreFuzzyMatch("Aizwal", "Aizawl")).toBeGreaterThan(0.8);
    expect(scoreFuzzyMatch("Baragarh", "Bargarh")).toBeGreaterThan(0.85);
    expect(scoreFuzzyMatch("Bandipura", "Bandipora")).toBeGreaterThan(0.85);
    expect(scoreFuzzyMatch("Mandlgarh", "Mandalgarh")).toBeGreaterThan(0.75);
  });

  test("scores spatial Haversine proximity without letting distance overwhelm relevance", () => {
    const refCenter = { lat: 25.199, lon: 75.099 }; // Mandalgarh
    const dist = haversineKm(25.199, 75.099, 25.3407, 74.6313);
    expect(dist).toBeGreaterThan(45);
    expect(dist).toBeLessThan(55);

    const nearCand = { name: "Rampura", latitude: 25.21, longitude: 75.11 };
    const farCand = { name: "Rampura", latitude: 15.21, longitude: 77.11 };
    const nearScore = scoreSpatialFuzzyMatch("Rampura", nearCand, refCenter);
    const farScore = scoreSpatialFuzzyMatch("Rampura", farCand, refCenter);

    expect(nearScore.score).toBeGreaterThan(farScore.score);
    expect(nearScore.distanceKm).toBeLessThan(5);
    expect(nearScore.relativePhrase).toMatch(/km (N|NE|E|SE|S|SW|W|NW)/);
  });

  test("indexes and ranks statesData by spelling variant, typo, and numeric ID", () => {
    const index = buildStatesIndex(STATES_SAMPLE);
    expect(searchStatesIndex(index, "Orissa")[0].label).toBe("Odisha");
    expect(searchStatesIndex(index, "Kurseong")[0].label).toBe("Karsiyang");
    expect(searchStatesIndex(index, "Anantapur")[0].label).toBe("Ananthapur");
    expect(searchStatesIndex(index, "654")[0].label).toBe("Jamui");
    expect(searchStatesIndex(index, "Mandlgarh")[0].label).toBe("Mandalgarh");

    // Fuzzy locality resolver integrates cleanly with short OLC recovery
    const parsed = parseLocationSearchInput("J6F7+46, Dilli", (txt) =>
      resolveFuzzyLocality(index, txt)
    );
    expect(parsed.scheme).toBe("olc");
    expect(parsed.canonicalCode).toBe("7JWVJ6F7+46");
  });

  test("indexes and queries tehsil MWS, villages, and waterbodies", () => {
    const entityIndex = buildTehsilEntitiesIndex({
      dataJson: [{ uid: "12_1001", gp_name: "Kachhola", DeltaG: -12.3 }],
      villageJson: [
        { village_id: 901, village_name: "Sugapahari", gp_name: "Goasol", shrid2: "20-355-02510-000901" },
        { village_id: 902, village_name: "Phulberia", gp_name: "Bansjori" },
      ],
      waterbodyJson: [
        { UID: "WB_77", waterbody_type_name: "Numbil Oraumil", intersecting_villages: '["Sugapahari"]', basin: "lower_ganga" },
      ],
    });

    expect(searchTehsilEntities(entityIndex, "Sugapahri")[0].entityId).toBe("901");
    expect(searchTehsilEntities(entityIndex, "mws:12_1001")[0].entityType).toBe("mws");
    expect(searchTehsilEntities(entityIndex, "wb:WB_77")[0].entityType).toBe("waterbody");
    expect(searchTehsilEntities(entityIndex, "gp:Goasol")[0].entityId).toBe("901");
    expect(searchTehsilEntities(entityIndex, "20-355-02510-000901")[0].entityId).toBe("901");
  });

  test("indexes GeoLibre catalog layers, KYL filters, and SEFT patterns", () => {
    const catalogIndex = buildCatalogSearchIndex({
      layers: [
        { id: "shrug_pm25", label: "PM2.5 Air Pollution (1998–2020)", workspace: "pm25", groupName: "Socio-Environmental (SHRUG)" },
        { id: "shrug_rwi", label: "Relative Wealth & Population (RWI)", workspace: "rwi", groupName: "Socio-Environmental (SHRUG)" },
      ],
      filters: [{ name: "drought_severity", label: "Drought Severity", category: "Drought", namespace: "MWS" }],
      patterns: [{ name: "pat_1", patternCategory: "Over-Exploited Groundwater Stress", category: "Irrigated Crops", subcategory: "Water Stress" }],
    });

    expect(searchCatalogIndex(catalogIndex, "pm2.5")[0].entityId).toBe("shrug_pm25");
    expect(searchCatalogIndex(catalogIndex, "relative wealth")[0].entityId).toBe("shrug_rwi");
    expect(searchCatalogIndex(catalogIndex, "drought severity")[0].entityType).toBe("indicator_filter");
    expect(searchCatalogIndex(catalogIndex, "groundwater stress")[0].entityType).toBe("seft_pattern");
  });

  test("resolves API v2 root, caches /api/v2/search/ in LRU, merges results, and degrades gracefully offline", async () => {
    expect(resolveApiRoot("https://geoserver.core-stack.org/api/v1")).toBe("https://geoserver.core-stack.org");
    expect(resolveApiRoot("https://geoserver.core-stack.org/")).toBe("https://geoserver.core-stack.org");

    const offline = await searchBackendOmnibox("Jamui", {}, { apiUrl: "" });
    expect(offline.status).toBe("offline");
    expect(offline.results).toEqual([]);

    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "success",
        data: {
          results: [
            {
              entity_type: "village",
              entity_id: "345001",
              name: "Sugapahari",
              display_title: "Sugapahari (Village)",
              hierarchy: { state: "Jharkhand", district: "Godda", tehsil: "Basantrai" },
              centroid: { lat: 24.85, lon: 87.22 },
              location_codes: { olc: "7MP9VC2C+2X" },
              match_meta: { score: 0.91, tier: "fuzzy" },
            },
          ],
          nearby: [],
          pipeline_matches: [],
        },
      }),
    });

    const first = await searchBackendOmnibox(
      "Sugapahri",
      { biasLat: 24.82, biasLon: 87.21 },
      { apiUrl: "https://geoserver.core-stack.org/api/v1", fetch: mockFetch }
    );
    expect(first.status).toBe("success");
    expect(first.fromCache).toBe(false);
    expect(first.results).toHaveLength(1);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][0]).toContain("https://geoserver.core-stack.org/api/v2/search/");

    const second = await searchBackendOmnibox(
      "Sugapahri",
      { biasLat: 24.82, biasLon: 87.21 },
      { apiUrl: "https://geoserver.core-stack.org/api/v1", fetch: mockFetch }
    );
    expect(second.fromCache).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Graceful HTTP/network failure handling
    const failingFetch = jest.fn().mockRejectedValue(new Error("Network down"));
    const fallback = await searchBackendOmnibox(
      "Basantrai",
      {},
      { apiUrl: "https://geoserver.core-stack.org/api/v1", fetch: failingFetch }
    );
    expect(fallback.status).toBe("fallback");
    expect(fallback.results).toEqual([]);

    const merged = mergeOmniboxResults([], first, { lat: 24.82, lon: 87.21 });
    expect(merged).toHaveLength(1);
    expect(merged[0].source).toBe("remote");
    expect(merged[0].matchMeta.distanceKm).toBeCloseTo(3.49, 1);
  });

  test("supports Indian suffix folding, consonant-skeleton matching, state abbreviations & Indic script search", () => {
    expect(foldIndianSuffix("Mandal gadh")).toBe("mandal garh");
    expect(foldIndianSuffix("Shivgunj")).toBe("shivganj");
    expect(foldIndianSuffix("Kothapalli")).toBe("kothahalli");
    expect(foldIndianSuffix("Rampura")).toBe("rampur");
    expect(foldIndianSuffix("Devgram")).toBe("devgaon");

    expect(scoreFuzzyMatch("Shivgunj", "Shivganj")).toBeGreaterThanOrEqual(0.9);
    expect(scoreFuzzyMatch("Mandalgadh", "Mandalgarh")).toBeGreaterThanOrEqual(0.9);
    expect(scoreFuzzyMatch("Rampura", "Rampur")).toBeGreaterThanOrEqual(0.9);

    expect(consonantSkeleton("Sugapahri")).toBe(consonantSkeleton("Sugapahari"));
    expect(evaluateFuzzyMatch("Sugapahri", "Sugapahari").tier).toBe("consonant_skeleton");

    // State abbreviations (comma, space, dotted, informal, J&K)
    expect(expandStateAbbreviationsInQuery("Dumka, JH")).toBe("Dumka, jharkhand");
    expect(expandStateAbbreviationsInQuery("Jamkhed, Ahmednagar, MH")).toBe("Jamkhed, Ahmednagar, maharashtra");
    expect(expandStateAbbreviationsInQuery("Badlapur UP")).toBe("Badlapur uttar pradesh");
    expect(expandStateAbbreviationsInQuery("Mandalgarh Raj")).toBe("Mandalgarh rajasthan");
    expect(expandStateAbbreviationsInQuery("Srinagar, J&K")).toBe("Srinagar, jammu and kashmir");
    expect(expandStateAbbreviationsInQuery("M.H.")).toBe("maharashtra");
    expect(expandStateAbbreviationsInQuery("W.B.")).toBe("west bengal");

    const index = buildStatesIndex([
      ...STATES_SAMPLE,
      {
        label: "Jharkhand",
        state_id: "20",
        district: [
          {
            label: "Dumka",
            district_id: "355",
            blocks: [{ label: "Masalia", block_id: "3551" }],
          },
        ],
      },
      {
        label: "Maharashtra",
        state_id: "27",
        district: [
          {
            label: "Ahmednagar",
            district_id: "522",
            blocks: [{ label: "Jamkhed", block_id: "5221" }],
          },
        ],
      },
      {
        label: "Gujarat",
        state_id: "24",
        district: [{ label: "Ahmedabad", district_id: "474", blocks: [] }],
      },
    ]);

    expect(searchStatesIndex(index, "M.H.")[0].label).toBe("Maharashtra");
    expect(searchStatesIndex(index, "W.B.")[0].label).toBe("West Bengal");
    expect(searchStatesIndex(index, "Mandalgarh Raj")[0].label).toBe("Mandalgarh");
    expect(searchStatesIndex(index, "Jamkhed, Ahmednagar, MH")[0].label).toBe("Jamkhed");
    expect(searchStatesIndex(index, "Dumka, JH")[0].label).toBe("Dumka");
    expect(searchStatesIndex(index, "मासलिया, दुमका")[0].label).toBe("Masalia");
    expect(searchStatesIndex(index, "अहमदनगर")[0].label).toBe("Ahmednagar");
    expect(searchStatesIndex(index, "અમદાવાદ")[0].label).toBe("Ahmedabad");
    expect(searchStatesIndex(index, "দার্জিলিং")[0].label).toBe("Darjiling");

    // Additional Indian suffix/honorific parity & UT abbreviations (36 States & UTs)
    expect(foldIndianSuffix("Nallapeta")).toBe("nallapet");
    expect(foldIndianSuffix("Shri Rampur")).toBe("sri rampur");
    expect(foldIndianSuffix("Khera Buzurg")).toBe("khera bujurg");
    expect(expandStateAbbreviationsInQuery("Port Blair, AN")).toBe("Port Blair, andaman and nicobar islands");
    expect(expandStateAbbreviationsInQuery("Sector 17, CH")).toBe("Sector 17, chandigarh");
    expect(expandStateAbbreviationsInQuery("Silvassa, DNH")).toBe("Silvassa, dadra and nagar haveli and daman and diu");
    expect(expandStateAbbreviationsInQuery("Kavaratti, LD")).toBe("Kavaratti, lakshadweep");
  });

  it("indexes MWS/village/waterbody OLC, DIGIPIN & CS-* handles and ranks/filters by active map viewport", async () => {
    const entityIdx = buildTehsilEntitiesIndex({
      mwsFeatures: [
        {
          type: "Feature",
          properties: { uid: "12_312558", gp_name: "Masalia" },
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [87.24, 24.27],
                [87.26, 24.27],
                [87.26, 24.29],
                [87.24, 24.29],
                [87.24, 24.27],
              ],
            ],
          },
        },
        {
          type: "Feature",
          properties: { uid: "12_999001", gp_name: "Far Block" },
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [87.80, 24.80],
                [87.82, 24.80],
                [87.82, 24.82],
                [87.80, 24.82],
                [87.80, 24.80],
              ],
            ],
          },
        },
      ],
    });

    const mwsEntry = entityIdx.find((e) => e.entityId === "12_312558");
    expect(mwsEntry.bbox).toEqual([87.24, 24.27, 87.26, 24.29]);
    expect(mwsEntry.locationCodes.olc).toBeTruthy();
    expect(mwsEntry.locationCodes.digipinDisplay).toBeTruthy();
    expect(mwsEntry.locationCodes.coreStackCode).toMatch(/^CS-MWS:12_312558@/);

    // Direct search by generated DIGIPIN or CS-MWS handle finds the loaded MWS offline
    const byCsCode = searchTehsilEntities(entityIdx, mwsEntry.locationCodes.coreStackCode);
    expect(byCsCode[0].entityId).toBe("12_312558");

    // Viewport-scoped bare category query ("mws") ranks in-view MWS first and filters in "view" mode
    const vpRef = {
      lat: 24.28,
      lon: 87.25,
      zoom: 13,
      bbox: [87.20, 24.24, 87.30, 24.32],
      searchScope: "view",
    };
    const inViewMws = searchTehsilEntities(entityIdx, "mws", { referenceCenter: vpRef });
    expect(inViewMws.map((r) => r.entityId)).toEqual(["12_312558"]);
    expect(inViewMws[0].matchMeta.inView).toBe(true);

    // Backend omnibox request serializes quantized view_bbox, zoom, search_scope, and soft_scope=true
    clearOmniboxSearchCache();
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ status: "success", data: { results: [], nearby: [], pipeline_matches: [] } }),
    });
    await searchBackendOmnibox(
      "schools",
      {
        biasLat: 24.28123,
        biasLon: 87.25123,
        zoom: 13.4,
        viewBbox: [87.2011, 24.2411, 87.3011, 24.3211],
        searchScope: "nearby",
        softScope: true,
        state: "Jharkhand",
      },
      { apiUrl: "https://api.example.org/api/v1", fetch: mockFetch }
    );
    const calledUrl = mockFetch.mock.calls[0][0];
    expect(calledUrl).toContain("view_bbox=87.201%2C24.241%2C87.301%2C24.321");
    expect(calledUrl).toContain("zoom=13.5");
    expect(calledUrl).toContain("search_scope=nearby");
    expect(calledUrl).toContain("soft_scope=true");
  });
});

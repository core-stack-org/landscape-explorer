import {
  buildAgroHorticultureUrl,
  buildEmbedDashboardUrl,
  buildExploreDataUrl,
  buildHomeUrl,
  buildKylDashboardUrl,
  buildPlanViewUrl,
  buildRwbUrl,
  buildStewardViewUrl,
  buildStewardshipUrl,
  mergeSearchParams,
  parseAgroHorticultureDeepLink,
  parseCameraParams,
  parseExploreDataDeepLink,
  parseKylDashboardDeepLink,
  parsePlanViewDeepLink,
  parseRwbDeepLink,
  parseSafeHttpUrl,
  parseStewardshipDeepLink,
} from "./codec";

describe("Explore Data deep links (/explore_data)", () => {
  it("round-trips scope, layers, camera, basemap, and hover cleanly", () => {
    const url = buildExploreDataUrl({
      state: "Assam",
      district: "Cachar",
      tehsil: "Lakhipur",
      layers: ["corestack-terrain", "hydrological_boundaries", "demographics"],
      camera: { lat: 24.8412345, lng: 93.0456789, zoom: 11.456, bearing: 15.24, pitch: 30 },
      basemap: "https://example.org/style.json",
      hover: true,
    });

    expect(url).toBe(
      "/explore_data?state=Assam&district=Cachar&tehsil=Lakhipur&layers=terrain%2Chydrological_boundaries%2Cdemographics&lat=24.84123&lng=93.04568&zoom=11.46&bearing=15.2&pitch=30&basemap=https%3A%2F%2Fexample.org%2Fstyle.json&hover=1"
    );

    const parsed = parseExploreDataDeepLink(url);
    expect(parsed.scope).toMatchObject({
      state: "Assam",
      district: "Cachar",
      tehsil: "Lakhipur",
    });
    expect(parsed.hasExplicitLayers).toBe(true);
    expect(parsed.layers).toEqual([
      "terrain",
      "hydrological_boundaries",
      "demographics",
    ]);
    expect(parsed.camera).toMatchObject({
      mode: "camera",
      lat: 24.84123,
      lng: 93.04568,
      center: [93.04568, 24.84123],
      zoom: 11.46,
      bearing: 15.2,
      pitch: 30,
    });
    expect(parsed.basemap).toBe("https://example.org/style.json");
    expect(parsed.hover).toBe(true);
  });

  it("encodes and decodes empty explicit layer list (`layers=none`) and bbox mode", () => {
    const url = buildExploreDataUrl({
      state: "Bihar",
      district: "Banka",
      tehsil: "Banka",
      layers: [],
      camera: { mode: "bbox", bbox: [86.75, 24.72, 87.05, 24.98] },
    });
    const parsed = parseExploreDataDeepLink(url);
    expect(parsed.hasExplicitLayers).toBe(true);
    expect(parsed.layers).toEqual([]);
    expect(parsed.camera).toMatchObject({
      mode: "bbox",
      bbox: [86.75, 24.72, 87.05, 24.98],
    });
  });

  it("supports aliases (`block`, `lon`, `z`, `corestack-*`) and rejects unsafe/malformed params", () => {
    const parsed = parseExploreDataDeepLink(
      "?state=Bihar&district=Banka&block=Banka&lon=86.92&lat=24.88&z=12&layers=corestack-terrain&basemap=javascript:alert(1)&hover=false"
    );
    expect(parsed.scope.tehsil).toBe("Banka");
    expect(parsed.camera).toMatchObject({ mode: "camera", lng: 86.92, lat: 24.88, zoom: 12 });
    expect(parsed.layers).toEqual(["terrain"]);
    expect(parsed.basemap).toBe("");
    expect(parsed.hover).toBe(false);

    // Out-of-range coordinates or inverted bbox safely return null
    expect(parseCameraParams("?lat=999&lng=86&zoom=10")).toBeNull();
    expect(parseCameraParams("?bbox=87,25,86,24")).toBeNull();
    expect(parseSafeHttpUrl("data:text/html,<script>1</script>")).toBe("");
  });
});

describe("KYL Dashboard deep links (/kyl_dashboard)", () => {
  it("round-trips admin scope, entities, tab/view, overlays, layer, year, and camera", () => {
    const url = buildKylDashboardUrl({
      state: { label: "Bihar" },
      district: { label: "Banka" },
      block: { label: "Banka" },
      mwsIds: ["12_34", "12_35"],
      villageId: "245101",
      waterbodyId: "WB_9",
      tab: "village",
      view: "analyze",
      year: "23_24",
      layer: "terrainCluster_ID",
      overlays: ["wb", "farms", "plans"],
      mwsBoundary: false,
      camera: { lat: 24.88, lng: 86.92, zoom: 12.5 },
    });

    const parsed = parseKylDashboardDeepLink(url);
    expect(parsed).toMatchObject({
      scope: { state: "Bihar", district: "Banka", tehsil: "Banka" },
      mwsIds: ["12_34", "12_35"],
      villageId: "245101",
      waterbodyId: "WB_9",
      tab: "village",
      view: "analyze",
      year: "23_24",
      layer: "terrainCluster_ID",
      overlays: ["waterbodies", "farms", "plans"],
      mwsBoundary: false,
      villagesBoundary: null,
      camera: { mode: "camera", lat: 24.88, lng: 86.92, zoom: 12.5 },
    });
  });

  it("ignores invalid enum/year values cleanly and accepts legacy ID aliases", () => {
    const parsed = parseKylDashboardDeepLink(
      "?blockId=654&mwsId=10_1&villageId=55&waterbodyId=7&tab=unknown&view=bad&year=invalid"
    );
    expect(parsed.scope.blockId).toBe("654");
    expect(parsed.mwsIds).toEqual(["10_1"]);
    expect(parsed.villageId).toBe("55");
    expect(parsed.waterbodyId).toBe("7");
    expect(parsed.tab).toBeNull();
    expect(parsed.view).toBeNull();
    expect(parsed.year).toBe("");
  });
});

describe("Other routes deep links", () => {
  it("builds and parses Home, Stewardship, Plan View, Steward View, RWB, AgroHorticulture, and Embed URLs", () => {
    expect(buildHomeUrl({ state: "Bihar", district: "Banka", block: "Banka" })).toBe(
      "/?state=Bihar&district=Banka&tehsil=Banka"
    );

    const stewardshipUrl = buildStewardshipUrl({
      view: "stewards",
      orgId: "4",
      state: "10",
      stateName: "Bihar",
      district: "56",
      districtName: "Jamui",
    });
    expect(parseStewardshipDeepLink(stewardshipUrl)).toEqual({
      view: "stewards",
      orgId: "4",
      state: "10",
      stateName: "Bihar",
      district: "56",
      districtName: "Jamui",
    });

    const planUrl = buildPlanViewUrl({
      id: "42",
      tab: "works",
      subtab: "gw",
      lang: "hi",
      completed: true,
      dprReviewed: true,
    });
    expect(parsePlanViewDeepLink(planUrl)).toMatchObject({
      planId: "42",
      tab: "works",
      subtab: "gw",
      lang: "hi",
      completed: true,
      dprReviewed: true,
    });

    expect(
      buildStewardViewUrl({
        organizationId: 7,
        facilitatorName: "Asha Devi (Block)",
        stateId: "10",
        stateName: "Bihar",
      })
    ).toBe(
      "/landscape-stewardship/steward-view/7/asha-devi-block?stateId=10&stateName=Bihar"
    );

    const rwbUrl = buildRwbUrl({
      type: "tehsil",
      state: "Bihar",
      district: "Banka",
      tehsil: "Banka",
      waterbody: "WB_1",
      view: "map",
    });
    expect(parseRwbDeepLink(rwbUrl)).toMatchObject({
      type: "tehsil",
      scope: { state: "Bihar", district: "Banka", tehsil: "Banka" },
      waterbodyId: "WB_1",
      view: "map",
    });

    const agroUrl = buildAgroHorticultureUrl({
      orgId: "5",
      projectId: "18",
      siteId: "S_3",
      view: "map",
    });
    expect(parseAgroHorticultureDeepLink(agroUrl)).toEqual({
      orgId: "5",
      projectId: "18",
      siteId: "S_3",
      view: "map",
    });

    expect(
      buildEmbedDashboardUrl({
        dashboardType: "waterbody",
        orgId: "5",
        orgName: "PRADAN",
      })
    ).toBe("/dashboard/waterbody?orgId=5&orgName=PRADAN");
  });

  it("preserves unknown third-party query params when merging patches", () => {
    const merged = mergeSearchParams(
      "?utm_source=report&state=Bihar&block=Banka",
      { tehsil: "Banka", zoom: "12" },
      { removeKeys: ["block"] }
    );
    expect(merged.get("utm_source")).toBe("report");
    expect(merged.get("state")).toBe("Bihar");
    expect(merged.get("tehsil")).toBe("Banka");
    expect(merged.get("zoom")).toBe("12");
    expect(merged.has("block")).toBe(false);
  });

  it("parses and preserves spatial query params (code, olc, digipin, q) on /explore_data and /kyl_dashboard", () => {
    const exploreUrl = buildExploreDataUrl({
      state: "Bihar",
      district: "Banka",
      tehsil: "Banka",
      code: "7MQ8VWCJ+2X",
      olc: "7MQ8VWCJ+2X",
      digipin: "39J49LL8T4",
      q: "Sugapahari",
    });
    const parsedExplore = parseExploreDataDeepLink(exploreUrl);
    expect(parsedExplore).toMatchObject({
      code: "7MQ8VWCJ+2X",
      olc: "7MQ8VWCJ+2X",
      digipin: "39J49LL8T4",
      q: "Sugapahari",
    });
    expect(parsedExplore.parsedCode?.scheme).toBe("olc");

    const kylUrl = buildKylDashboardUrl({
      state: "Bihar",
      district: "Banka",
      tehsil: "Banka",
      digipin: "4T3 96F4 2L7",
      q: "mws:12_1001",
    });
    const parsedKyl = parseKylDashboardDeepLink(kylUrl);
    expect(parsedKyl.digipin).toBe("4T3 96F4 2L7");
    expect(parsedKyl.q).toBe("mws:12_1001");
    expect(parsedKyl.parsedCode?.scheme).toBe("digipin");
  });
});

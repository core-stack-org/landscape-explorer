import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RecoilRoot, useRecoilValue } from "recoil";
import KYLLocationSearchBar, { OmniboxSearchBar } from "./kyl_location";
import { blockAtom, districtAtom, stateAtom } from "../store/locationStore";
import { GEOLIBRE_LAYERS } from "../config/geolibreLayers";
import { clearOmniboxSearchCache } from "../utils/fuzzySearch";

const STATES_FIXTURE = [
  {
    label: "West Bengal",
    state_id: "19",
    district: [
      {
        label: "Darjeeling",
        district_id: "327",
        blocks: [{ label: "Kurseong", block_id: "2910" }],
      },
    ],
  },
  {
    label: "Odisha",
    state_id: "21",
    district: [
      {
        label: "Bargarh",
        district_id: "370",
        blocks: [{ label: "Attabira", block_id: "3301" }],
      },
    ],
  },
  {
    label: "Meghalaya",
    state_id: "17",
    district: [
      {
        label: "South Garo Hills",
        district_id: "276",
        blocks: [
          {
            label: "Baghmara",
            block_id: "2041",
            latitude: 25.1973,
            longitude: 90.6352,
          },
        ],
      },
    ],
  },
];

const ENTITY_DATA_FIXTURE = {
  dataJson: [{ uid: "12_355341", gp_name: "Sugapahari GP" }],
  villageJson: [
    {
      village_id: "901",
      vill_name: "Sugapahari",
      gp_name: "Sugapahari GP",
      shrid2: "20-355-02510-000901",
    },
  ],
  waterbodyJson: [
    {
      UID: "WB_77",
      waterbody_type: "Tank",
      intersecting_villages: "Sugapahari, Goasol",
      latitude: 24.28,
      longitude: 87.25,
    },
  ],
};

function RecoilObserver({ onScope }) {
  const state = useRecoilValue(stateAtom);
  const district = useRecoilValue(districtAtom);
  const block = useRecoilValue(blockAtom);
  React.useEffect(() => {
    onScope({ state: state?.label, district: district?.label, block: block?.label });
  }, [state, district, block, onScope]);
  return null;
}

describe("KYLLocationSearchBar & OmniboxSearchBar", () => {
  const originalFetch = global.fetch;
  const originalApiUrl = process.env.REACT_APP_API_URL;

  beforeEach(() => {
    clearOmniboxSearchCache();
    delete process.env.REACT_APP_API_URL;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalApiUrl !== undefined) {
      process.env.REACT_APP_API_URL = originalApiUrl;
    } else {
      delete process.env.REACT_APP_API_URL;
    }
    jest.useRealTimers();
  });

  it("opens dropdown on live input and matches Indic aliases & typos (Orissa, Karsiyang)", () => {
    const onScope = jest.fn();
    const onLocationSelect = jest.fn();

    render(
      <RecoilRoot>
        <RecoilObserver onScope={onScope} />
        <KYLLocationSearchBar
          statesData={STATES_FIXTURE}
          onLocationSelect={onLocationSelect}
          enableGooglePlaces={false}
        />
      </RecoilRoot>
    );

    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "Orissa" } });

    const odishaOption = screen.getByRole("option", { name: /Odisha/i });
    expect(odishaOption).toBeTruthy();

    fireEvent.change(input, { target: { value: "Karsiyang" } });
    const kurseongOption = screen.getByRole("option", { name: /Kurseong/i });
    fireEvent.click(kurseongOption);

    expect(onLocationSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "block",
        state: expect.objectContaining({ label: "West Bengal" }),
        block: expect.objectContaining({ label: "Kurseong" }),
      })
    );
    expect(onScope).toHaveBeenLastCalledWith({
      state: "West Bengal",
      district: "Darjeeling",
      block: "Kurseong",
    });
  });

  it("recovers short OLC from active viewport center and supports DMS & swapped coordinates", () => {
    const onCodeSelect = jest.fn();

    render(
      <OmniboxSearchBar
        statesData={STATES_FIXTURE}
        referenceCenter={{ lat: 28.6139, lon: 77.209, label: "New Delhi" }}
        onCodeSelect={onCodeSelect}
        enableGooglePlaces={false}
      />
    );

    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "J6F7+46" } });

    expect(screen.getByText(/VIEWPORT RECOVERED/i)).toBeTruthy();
    fireEvent.click(screen.getAllByRole("option")[0]);

    expect(onCodeSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        scheme: "olc",
        recoveredFromViewport: true,
        canonicalCode: "7JWVJ6F7+46",
      })
    );

    onCodeSelect.mockClear();
    fireEvent.change(input, { target: { value: "87.25, 24.28" } });
    fireEvent.click(screen.getAllByRole("option")[0]);

    expect(onCodeSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        scheme: "latlon",
        swappedLonLat: true,
        latitude: 24.28,
        longitude: 87.25,
      })
    );

    onCodeSelect.mockClear();
    fireEvent.change(input, { target: { value: '24°16\'48"N 87°15\'00"E' } });
    fireEvent.click(screen.getAllByRole("option")[0]);

    expect(onCodeSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        scheme: "latlon",
        sourceFormat: "dms",
      })
    );
  });

  it("searches loaded tehsil features (MWS, Villages, Waterbodies) & GeoLibre SHRUG layers", () => {
    const onEntitySelect = jest.fn();
    const onLayerSelect = jest.fn();

    render(
      <OmniboxSearchBar
        statesData={STATES_FIXTURE}
        entityData={ENTITY_DATA_FIXTURE}
        layers={GEOLIBRE_LAYERS}
        onEntitySelect={onEntitySelect}
        onLayerSelect={onLayerSelect}
        enableGooglePlaces={false}
      />
    );

    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "Sugapahri" } });
    fireEvent.click(screen.getByRole("option", { name: /Sugapahari.*VILLAGE/i }));
    expect(onEntitySelect).toHaveBeenCalledWith(
      expect.objectContaining({ entityType: "village", entityId: "901" })
    );

    fireEvent.change(input, { target: { value: "PM2.5" } });
    fireEvent.click(screen.getByRole("option", { name: /PM2\.5 Air Pollution/i }));
    expect(onLayerSelect).toHaveBeenCalledWith(
      expect.objectContaining({ entityType: "layer", layerId: "shrug_pm25" })
    );
  });

  it("supports keyboard navigation (ArrowDown, Enter, Escape) and merges pan-India /api/v2/search/ results", async () => {
    jest.useFakeTimers();
    process.env.REACT_APP_API_URL = "https://api.example.org/api/v1";
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "success",
        data: {
          results: [
            {
              entity_type: "village",
              entity_id: "55102",
              name: "Pipaliya",
              display_title: "Pipaliya (MP)",
              hierarchy: { state: "Madhya Pradesh", district: "Sehore", tehsil: "Ashta" },
              centroid: { lat: 23.02, lon: 76.72 },
              location_codes: { olc: "7JMJ2P9C+22" },
              match_meta: { score: 0.91, distance_km: 4.5, relative_phrase: "4.5 km N" },
            },
          ],
          nearby: [],
          pipeline_matches: [],
        },
      }),
    });

    const onCodeSelect = jest.fn();
    render(
      <OmniboxSearchBar
        statesData={STATES_FIXTURE}
        referenceCenter={{ lat: 22.98, lon: 76.72 }}
        onCodeSelect={onCodeSelect}
        enableGooglePlaces={false}
      />
    );

    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "Pipaliya" } });

    await act(async () => {
      jest.advanceTimersByTime(250);
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(screen.getByRole("option", { name: /Pipaliya \(MP\)/i })).toBeTruthy()
    );

    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCodeSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        latitude: 23.02,
        longitude: 76.72,
      })
    );

    fireEvent.change(input, { target: { value: "Orissa" } });
    expect(screen.getByRole("listbox")).toBeTruthy();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("renders parse-trace chips for Indic script, OSM URLs, directional offsets & short URL warnings, with Google Places off by default", () => {
    const onCodeSelect = jest.fn();
    render(
      <OmniboxSearchBar
        statesData={[
          ...STATES_FIXTURE,
          {
            label: "Jharkhand",
            state_id: "20",
            district: [
              {
                label: "Dumka",
                district_id: "355",
                blocks: [{ label: "Masalia", block_id: "3551", latitude: 24.28, longitude: 87.25 }],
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
                blocks: [{ label: "Jamkhed", block_id: "5221", latitude: 18.728, longitude: 75.323 }],
              },
            ],
          },
        ]}
        onCodeSelect={onCodeSelect}
      />
    );

    const input = screen.getByRole("combobox");

    // Devanagari query shows parse-trace chip AND matches Masalia locally
    fireEvent.change(input, { target: { value: "मासलिया, दुमका" } });
    expect(screen.getByTestId("omnibox-parse-trace").textContent).toMatch(/Devanagari/i);
    expect(screen.getByRole("option", { name: /Masalia/i })).toBeTruthy();

    // Short WhatsApp/Google Maps URL shows helpful offline warning
    fireEvent.change(input, { target: { value: "https://maps.app.goo.gl/xyz123" } });
    expect(screen.getByRole("alert").textContent).toMatch(/cannot be expanded offline/i);

    // Directional geodesic offset resolves locally and selects destination coords
    fireEvent.change(input, { target: { value: "5 km north of Jamkhed" } });
    expect(screen.getByTestId("omnibox-parse-trace").textContent).toMatch(/5 km N of Jamkhed/i);
    fireEvent.click(screen.getAllByRole("option")[0]);
    expect(onCodeSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        scheme: "directional_offset",
        compass: "N",
      })
    );

    // OpenStreetMap URL parses cleanly
    onCodeSelect.mockClear();
    fireEvent.change(input, {
      target: {
        value: "https://www.openstreetmap.org/?mlat=24.2812&mlon=87.2534#map=15/24.2812/87.2534",
      },
    });
    expect(screen.getByTestId("omnibox-parse-trace").textContent).toMatch(/OpenStreetMap URL/i);
    fireEvent.click(screen.getAllByRole("option")[0]);
    expect(onCodeSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        scheme: "latlon",
        sourceFormat: "osm_url",
        zoom: 15,
      })
    );
  });

  it("keeps Google Places disabled unless REACT_APP_ENABLE_GOOGLE_PLACES=true and REACT_APP_GOOGLE_KEY is non-empty", () => {
    const prevEnable = process.env.REACT_APP_ENABLE_GOOGLE_PLACES;
    const prevKey = process.env.REACT_APP_GOOGLE_KEY;
    const prevLocal = process.env.REACT_APP_LOCAL_ONLY;
    try {
      process.env.REACT_APP_ENABLE_GOOGLE_PLACES = "true";
      delete process.env.REACT_APP_GOOGLE_KEY;
      delete process.env.REACT_APP_LOCAL_ONLY;

      render(
        <OmniboxSearchBar
          statesData={STATES_FIXTURE}
          enableGooglePlaces={true}
          placeholder="No key local-first"
        />
      );
      const input = screen.getByPlaceholderText("No key local-first");
      fireEvent.change(input, { target: { value: "Orissa" } });
      expect(screen.getByRole("option", { name: /Odisha/i })).toBeTruthy();
      expect(screen.queryByText(/Suggested Places/i)).toBeNull();
    } finally {
      if (prevEnable !== undefined) process.env.REACT_APP_ENABLE_GOOGLE_PLACES = prevEnable;
      else delete process.env.REACT_APP_ENABLE_GOOGLE_PLACES;
      if (prevKey !== undefined) process.env.REACT_APP_GOOGLE_KEY = prevKey;
      else delete process.env.REACT_APP_GOOGLE_KEY;
      if (prevLocal !== undefined) process.env.REACT_APP_LOCAL_ONLY = prevLocal;
      else delete process.env.REACT_APP_LOCAL_ONLY;
    }
  });

  it("exposes viewport scope pills, quick-explore nearby button, IN VIEW badge, and passes view_bbox + zoom + soft_scope", async () => {
    jest.useFakeTimers();
    process.env.REACT_APP_API_URL = "https://api.example.org/api/v1";
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "success",
        data: {
          results: [
            {
              entity_type: "facility",
              entity_id: "FAC_1",
              name: "Primary School Masalia",
              display_title: "Primary School Masalia (school)",
              hierarchy: { state: "Jharkhand", district: "Dumka", tehsil: "Masalia" },
              centroid: { lat: 24.281, lon: 87.251 },
              location_codes: { olc: "7MP977J2+CC", digipin: "252-J83-9L84" },
              match_meta: { score: 95, distance_km: 0.4, relative_phrase: "0.4 km NE", in_view: true },
            },
          ],
          nearby: [],
          pipeline_matches: [],
        },
      }),
    });

    render(
      <OmniboxSearchBar
        statesData={STATES_FIXTURE}
        referenceCenter={{
          lat: 24.28,
          lon: 87.25,
          zoom: 13.5,
          bbox: [87.2, 24.24, 87.3, 24.32],
          label: "Masalia",
        }}
        enableGooglePlaces={false}
      />
    );

    // Clicking the nearby compass button opens scope bar + quick-explore chips without adding role=option items
    fireEvent.click(screen.getByRole("button", { name: /Explore nearby in map view/i }));
    expect(screen.getByTestId("omnibox-scope-bar")).toBeTruthy();
    expect(screen.getByTestId("omnibox-quick-explore")).toBeTruthy();

    // Clicking "Schools" chip searches schools with view_bbox, zoom, and soft_scope=true
    fireEvent.click(screen.getByRole("button", { name: "Schools" }));
    await act(async () => {
      jest.advanceTimersByTime(250);
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(screen.getByRole("option", { name: /Primary School Masalia/i })).toBeTruthy()
    );
    expect(screen.getByText("IN VIEW")).toBeTruthy();
    expect(global.fetch.mock.calls[0][0]).toContain("view_bbox=87.200%2C24.240%2C87.300%2C24.320");
    expect(global.fetch.mock.calls[0][0]).toContain("soft_scope=true");

    // Switching scope pill to "In View" re-queries with search_scope=view
    fireEvent.click(screen.getByRole("button", { name: "In View" }));
    await act(async () => {
      jest.advanceTimersByTime(250);
      await Promise.resolve();
    });
    expect(global.fetch.mock.calls.some((call) => String(call[0]).includes("search_scope=view"))).toBe(true);
  });
});

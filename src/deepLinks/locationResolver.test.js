import {
  adminLabelsFromSelection,
  normalizePlaceKey,
  resolveAdminHierarchy,
} from "./locationResolver";

const STATES_FIXTURE = [
  {
    label: "Bihar",
    value: "1235",
    state_id: "10",
    district: [
      {
        label: "Jamui",
        value: "1",
        district_id: "56",
        blocks: [{ label: "Jamui", value: "1", block_id: "654" }],
      },
      {
        label: "Aurangabad",
        value: "2",
        district_id: "57",
        blocks: [{ label: "Deo", value: "1", block_id: "701" }],
      },
    ],
  },
  {
    label: "Meghalaya",
    value: "1236",
    state_id: "17",
    district: [
      {
        label: "South Garo Hills",
        value: "1",
        district_id: "290",
        blocks: [{ label: "Baghmara (Gasuapara)", value: "1", block_id: "3110" }],
      },
    ],
  },
  {
    label: "Maharashtra",
    value: "1237",
    state_id: "27",
    district: [
      {
        label: "Aurangabad",
        value: "1",
        district_id: "515",
        blocks: [{ label: "Paithan", value: "1", block_id: "4201" }],
      },
    ],
  },
];

describe("normalizePlaceKey", () => {
  it("normalizes spacing, underscores, hyphens, punctuation, and casing", () => {
    expect(normalizePlaceKey("South Garo Hills")).toBe("south_garo_hills");
    expect(normalizePlaceKey("south_garo_hills")).toBe("south_garo_hills");
    expect(normalizePlaceKey("South-Garo   Hills")).toBe("south_garo_hills");
    expect(normalizePlaceKey("Baghmara (Gasuapara)")).toBe("baghmara_gasuapara");
    expect(normalizePlaceKey(null)).toBe("");
  });
});

describe("resolveAdminHierarchy", () => {
  it("resolves exact and normalized case/snake_case names across all 3 levels", () => {
    const resolved = resolveAdminHierarchy(STATES_FIXTURE, {
      state: "meghalaya",
      district: "south_garo_hills",
      tehsil: "baghmara_gasuapara",
    });

    expect(resolved.state?.label).toBe("Meghalaya");
    expect(resolved.district?.label).toBe("South Garo Hills");
    expect(resolved.block?.label).toBe("Baghmara (Gasuapara)");
  });

  it("supports the legacy `block` alias and partial hierarchies", () => {
    const stateOnly = resolveAdminHierarchy(STATES_FIXTURE, { state: "Bihar" });
    expect(stateOnly.state?.label).toBe("Bihar");
    expect(stateOnly.district).toBeNull();
    expect(stateOnly.block).toBeNull();

    const fullWithAlias = resolveAdminHierarchy(STATES_FIXTURE, {
      state: "BIHAR",
      district: "JAMUI",
      block: "jamui",
    });
    expect(fullWithAlias.block?.block_id).toBe("654");
  });

  it("resolves by numeric IDs including blockId-only reverse lookup", () => {
    const byIds = resolveAdminHierarchy(STATES_FIXTURE, {
      stateId: "10",
      districtId: "56",
      blockId: "654",
    });
    expect(byIds.state?.label).toBe("Bihar");
    expect(byIds.district?.label).toBe("Jamui");
    expect(byIds.block?.label).toBe("Jamui");

    const byBlockIdOnly = resolveAdminHierarchy(STATES_FIXTURE, {
      blockId: "3110",
    });
    expect(byBlockIdOnly.state?.label).toBe("Meghalaya");
    expect(byBlockIdOnly.district?.label).toBe("South Garo Hills");
    expect(byBlockIdOnly.block?.label).toBe("Baghmara (Gasuapara)");
  });

  it("resolves unambiguous district+tehsil pairs without state, and stays safe on ambiguous district collisions", () => {
    // Aurangabad exists in Bihar & Maharashtra, so district-only is ambiguous -> null
    const ambiguous = resolveAdminHierarchy(STATES_FIXTURE, {
      district: "Aurangabad",
    });
    expect(ambiguous).toEqual({ state: null, district: null, block: null });

    // Adding the tehsil disambiguates cleanly
    const disambiguated = resolveAdminHierarchy(STATES_FIXTURE, {
      district: "Aurangabad",
      tehsil: "Paithan",
    });
    expect(disambiguated.state?.label).toBe("Maharashtra");
    expect(disambiguated.district?.label).toBe("Aurangabad");
    expect(disambiguated.block?.label).toBe("Paithan");
  });

  it("returns empty nulls safely on missing or unknown inputs", () => {
    expect(resolveAdminHierarchy(null, { state: "Bihar" })).toEqual({
      state: null,
      district: null,
      block: null,
    });
    expect(resolveAdminHierarchy(STATES_FIXTURE, { state: "Unknown" })).toEqual({
      state: null,
      district: null,
      block: null,
    });
  });

  it("resolves historical India place aliases and Indic spelling typos while keeping ambiguity safe", () => {
    const richStates = [
      ...STATES_FIXTURE,
      {
        label: "Andhra Pradesh",
        state_id: "31",
        district: [
          {
            label: "Ananthapur",
            district_id: "441",
            blocks: [{ label: "Talupula", block_id: "11129" }],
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
    ];

    const orissaAlias = resolveAdminHierarchy(richStates, {
      state: "Orissa",
      district: "Baragarh",
      tehsil: "Bhatli",
    });
    expect(orissaAlias.state?.label).toBe("Odisha");
    expect(orissaAlias.district?.label).toBe("Bargarh");
    expect(orissaAlias.block?.label).toBe("Bhatli");

    const wbAlias = resolveAdminHierarchy(richStates, {
      state: "West Bengal",
      district: "Darjeeling",
      tehsil: "Kurseong",
    });
    expect(wbAlias.district?.label).toBe("Darjiling");
    expect(wbAlias.block?.label).toBe("Karsiyang");

    const apAlias = resolveAdminHierarchy(richStates, {
      district: "Anantapur",
      tehsil: "Talupula",
    });
    expect(apAlias.state?.label).toBe("Andhra Pradesh");
    expect(apAlias.district?.label).toBe("Ananthapur");

    const typoMatch = resolveAdminHierarchy(richStates, {
      state: "Meghalya",
      district: "Souht Garo Hills",
      tehsil: "Baghmara",
    });
    expect(typoMatch.state?.label).toBe("Meghalaya");
    expect(typoMatch.district?.label).toBe("South Garo Hills");
    expect(typoMatch.block?.label).toBe("Baghmara (Gasuapara)");

    // Fuzzy duplicate "Aurangbaad" without state remains ambiguous -> null
    expect(
      resolveAdminHierarchy(richStates, { district: "Aurangbaad" })
    ).toEqual({ state: null, district: null, block: null });
  });
});

describe("adminLabelsFromSelection", () => {
  it("extracts trimmed labels from either Recoil selection objects or plain strings", () => {
    expect(
      adminLabelsFromSelection({
        state: { label: "Bihar" },
        district: { label: "Banka" },
        block: { label: "Banka" },
      })
    ).toEqual({ state: "Bihar", district: "Banka", tehsil: "Banka" });

    expect(
      adminLabelsFromSelection({
        state: " Assam ",
        district: "Cachar",
        tehsil: "Lakhipur",
      })
    ).toEqual({ state: "Assam", district: "Cachar", tehsil: "Lakhipur" });
  });
});

import {
  buildCoreStackCode,
  buildLocationCodeBundle,
  computeDestinationPoint,
  coverGeoJsonPolygon,
  decodeDigipin,
  decodeOlc,
  detectIndicScript,
  encodeDigipin,
  encodeDigipinResolutions,
  encodeOlc,
  encodeOlcResolutions,
  formatDigipinDisplay,
  parseDmsCoordinates,
  parseIndianAddressTokens,
  parseLocationSearchInput,
  recoverNearestOlc,
  shortenOlc,
  translateIndicDigits,
  transliterateIndicScript,
} from "./locationCodes";

describe("locationCodes (OLC, DIGIPIN, Coordinates & Handles)", () => {
  test("matches official India Post DIGIPIN reference vectors", () => {
    expect(encodeDigipin(13.11179621, 80.20264269, 10)).toBe("4T396F42L7");
    expect(formatDigipinDisplay("4T396F42L7")).toBe("4T3 96F4 2L7");
    expect(formatDigipinDisplay("4T396F")).toBe("4T3 96F");

    const decoded = decodeDigipin("4P3JK852C9");
    expect(decoded.latitudeCenter).toBeCloseTo(12.971601, 5);
    expect(decoded.longitudeCenter).toBeCloseTo(77.594584, 5);
    expect(decoded.display).toBe("4P3 JK85 2C9");

    // Outside India bounds gracefully returns null
    expect(encodeDigipin(47.36559, 8.524997, 10)).toBeNull();
    expect(encodeDigipinResolutions(47.36559, 8.524997)).toBeNull();
  });

  test("encodes and decodes all 10 DIGIPIN levels hierarchically", () => {
    const lat = 28.622788;
    const lon = 77.213033;
    const levels = encodeDigipinResolutions(lat, lon);
    expect(Object.keys(levels)).toHaveLength(10);
    for (let lvl = 1; lvl <= 10; lvl += 1) {
      const code = levels[String(lvl)];
      expect(code).toBe(levels["10"].slice(0, lvl));
      const area = decodeDigipin(code);
      expect(area.south).toBeLessThanOrEqual(lat);
      expect(area.north).toBeGreaterThanOrEqual(lat);
      expect(area.west).toBeLessThanOrEqual(lon);
      expect(area.east).toBeGreaterThanOrEqual(lon);
    }
  });

  test("encodes, decodes, shortens, and recovers Open Location Codes", () => {
    const lat = 28.622788;
    const lon = 77.213033;
    expect(encodeOlc(lat, lon, 10)).toBe("7JWVJ6F7+46");
    expect(encodeOlc(lat, lon, 8)).toBe("7JWVJ6F7+");
    expect(encodeOlc(lat, lon, 6)).toBe("7JWVJ600+");
    expect(encodeOlc(lat, lon, 4)).toBe("7JWV0000+");
    expect(encodeOlc(lat, lon, 2)).toBe("7J000000+");

    const allRes = encodeOlcResolutions(lat, lon, [2, 4, 6, 8, 10, 11, 12, 15]);
    Object.entries(allRes).forEach(([lenStr, code]) => {
      const area = decodeOlc(code);
      expect(area.codeLength).toBe(Number(lenStr));
      expect(area.south - 1e-9).toBeLessThanOrEqual(lat);
      expect(area.north + 1e-9).toBeGreaterThanOrEqual(lat);
      expect(area.west - 1e-9).toBeLessThanOrEqual(lon);
      expect(area.east + 1e-9).toBeGreaterThanOrEqual(lon);
    });

    const full = encodeOlc(25.1234, 75.0812, 10);
    const short = shortenOlc(full, 25.1, 75.1, 4);
    expect(short).toHaveLength(7);
    expect(recoverNearestOlc(short, 25.1, 75.1)).toBe(full);
  });

  test("covers a GeoJSON polygon with ordered, area-weighted cells", () => {
    const poly = {
      type: "Polygon",
      coordinates: [
        [
          [75.02, 25.02],
          [75.08, 25.02],
          [75.08, 25.08],
          [75.02, 25.08],
          [75.02, 25.02],
        ],
      ],
    };
    const cover = coverGeoJsonPolygon(poly, { scheme: "digipin", resolution: 5, maxCells: 16 });
    expect(cover.cells.length).toBeGreaterThan(0);
    const sumW = cover.cells.reduce((acc, c) => acc + c.weight, 0);
    expect(sumW).toBeCloseTo(1.0, 2);
    for (let i = 1; i < cover.cells.length; i += 1) {
      expect(cover.cells[i - 1].weight).toBeGreaterThanOrEqual(cover.cells[i].weight);
    }

    const bundle = buildLocationCodeBundle({
      geometry: poly,
      entityType: "mws",
      entityId: "12_1001",
      state: "Rajasthan",
      district: "Bhilwara",
      tehsil: "Mandalgarh",
      refLat: 25.1,
      refLon: 75.1,
    });
    expect(bundle.coreStackCode).toMatch(/^CS-MWS:12_1001@/);
    expect(bundle.olcLocality).toContain("Mandalgarh, Rajasthan");
    expect(bundle.naturalCoverage.digipin.cells.length).toBeGreaterThan(0);
  });

  test("parses OLC, short OLC + locality, DIGIPIN, CoRE Stack handles, and lat/lon", () => {
    const full = parseLocationSearchInput("7JWVJ6F7+46");
    expect(full.scheme).toBe("olc");
    expect(full.latitude).toBeCloseTo(28.6228, 3);

    const short = parseLocationSearchInput("J6F7+46, New Delhi", () => ({
      latitude: 28.6139,
      longitude: 77.209,
      label: "New Delhi",
    }));
    expect(short.canonicalCode).toBe("7JWVJ6F7+46");

    const dp = parseLocationSearchInput("4T3 96F4 2L7");
    expect(dp.scheme).toBe("digipin");
    expect(dp.canonicalCode).toBe("4T396F42L7");

    const cs = parseLocationSearchInput(buildCoreStackCode("7JWVJ6F7+46", "mws", "12_1001"));
    expect(cs.entityType).toBe("mws");
    expect(cs.entityId).toBe("12_1001");
    expect(cs.canonicalCode).toBe("7JWVJ6F7+46");

    const ll = parseLocationSearchInput("25.12, 75.08");
    expect(ll.scheme).toBe("latlon");
    expect(ll.latitude).toBeCloseTo(25.12, 4);

    // Normal text search must not be misclassified as a location code
    expect(parseLocationSearchInput("Mandalgarh")).toBeNull();
    expect(parseLocationSearchInput("MP")).toBeNull();
  });

  test("parses DMS, geo: URIs, Google Maps URLs, India lon/lat swaps, and viewport short OLC", () => {
    const dms = parseDmsCoordinates(`24°16'48"N 87°15'00"E`);
    expect(dms.latitude).toBeCloseTo(24.28, 4);
    expect(dms.longitude).toBeCloseTo(87.25, 4);

    const parsedDms = parseLocationSearchInput(`24°16'48"N 87°15'00"E`);
    expect(parsedDms.scheme).toBe("latlon");
    expect(parsedDms.sourceFormat).toBe("dms");
    expect(parsedDms.latitude).toBeCloseTo(24.28, 4);

    const geo = parseLocationSearchInput("geo:24.28,87.25?z=15");
    expect(geo.scheme).toBe("latlon");
    expect(geo.sourceFormat).toBe("geo_uri");
    expect(geo.zoom).toBe(15);

    const gmaps = parseLocationSearchInput("https://www.google.com/maps/@24.2812,87.2534,14z");
    expect(gmaps.scheme).toBe("latlon");
    expect(gmaps.sourceFormat).toBe("gmaps");
    expect(gmaps.latitude).toBeCloseTo(24.2812, 4);
    expect(gmaps.longitude).toBeCloseTo(87.2534, 4);
    expect(gmaps.zoom).toBe(14);

    // India lon, lat swap detection
    const swapped = parseLocationSearchInput("87.25, 24.28");
    expect(swapped.scheme).toBe("latlon");
    expect(swapped.swappedLonLat).toBe(true);
    expect(swapped.latitude).toBeCloseTo(24.28, 4);
    expect(swapped.longitude).toBeCloseTo(87.25, 4);

    // Viewport-relative short OLC recovery (no locality suffix typed)
    const viewportShort = parseLocationSearchInput("J6F7+46", null, {
      referenceCenter: { lat: 28.6139, lon: 77.209, label: "New Delhi" },
    });
    expect(viewportShort.scheme).toBe("olc");
    expect(viewportShort.recoveredFromViewport).toBe(true);
    expect(viewportShort.canonicalCode).toBe("7JWVJ6F7+46");
  });

  test("parses SHRID2, PIN codes, prefixed IDs, and inline spatial phrases", () => {
    const shrid = parseLocationSearchInput("10-056-00412-245101");
    expect(shrid.scheme).toBe("shrid2");
    expect(shrid.entityId).toBe("10-056-00412-245101");

    const pin = parseLocationSearchInput("pin:560001");
    expect(pin.scheme).toBe("pincode");
    expect(pin.identifier).toBe("560001");
    expect(parseLocationSearchInput("811307").scheme).toBe("pincode");

    const mwsPref = parseLocationSearchInput("mws:12_1001");
    expect(mwsPref.scheme).toBe("entity_id");
    expect(mwsPref.entityType).toBe("mws");
    expect(mwsPref.entityId).toBe("12_1001");

    const vilPref = parseLocationSearchInput("vil:245101");
    expect(vilPref.scheme).toBe("entity_id");
    expect(vilPref.entityType).toBe("village");

    const nearPhrase = parseLocationSearchInput(
      "waterbodies near Banka",
      (q) =>
        q.toLowerCase() === "banka"
          ? { latitude: 24.88, longitude: 86.92, label: "Banka, Bihar" }
          : null
    );
    expect(nearPhrase.scheme).toBe("spatial_phrase");
    expect(nearPhrase.targetQuery).toBe("waterbodies");
    expect(nearPhrase.anchorQuery).toBe("Banka");
    expect(nearPhrase.latitude).toBeCloseTo(24.88, 2);
  });

  test("translates Indic digits & transliterates 9 Indic scripts deterministically offline", () => {
    expect(translateIndicDigits("८१४१०१")).toBe("814101");
    expect(translateIndicDigits("२४.२८, ८७.२५")).toBe("24.28, 87.25");
    expect(translateIndicDigits("০১২৩৪৫৬৭৮৯")).toBe("0123456789");
    expect(translateIndicDigits("੦੧੨੩੪੫੬੭੮੯")).toBe("0123456789");
    expect(translateIndicDigits("૦૧૨૩૪૫૬૭૮૯")).toBe("0123456789");
    expect(translateIndicDigits("୦୧୨୩୪୫୬୭୮୯")).toBe("0123456789");
    expect(translateIndicDigits("௦௧௨௩௪௫௬௭௮௯")).toBe("0123456789");
    expect(translateIndicDigits("౦౧౨౩౪౫౬౭౮౯")).toBe("0123456789");
    expect(translateIndicDigits("೦೧೨೩೪೫೬೭೮೯")).toBe("0123456789");
    expect(translateIndicDigits("൦൧൨൩൪൫൬൭൮൯")).toBe("0123456789");

    expect(detectIndicScript("मासलिया, दुमका")).toBe("Devanagari");
    expect(transliterateIndicScript("मासलिया, दुमका")).toMatch(/masl?i?ya,\s*dumka/i);
    expect(transliterateIndicScript("अहमदनगर")).toMatch(/ahm?adnagar/i);
    expect(transliterateIndicScript("અમદાવાદ")).toMatch(/ama?davad/i);
    expect(transliterateIndicScript("দার্জিলিং")).toMatch(/darjiling/i);

    const indicPin = parseLocationSearchInput("८१४१०१");
    expect(indicPin.scheme).toBe("pincode");
    expect(indicPin.pincode).toBe("814101");
    expect(indicPin.parseTrace.join(" ")).toContain("Indic digits");

    const indicCoords = parseLocationSearchInput("२४.२८, ८७.२५");
    expect(indicCoords.scheme).toBe("latlon");
    expect(indicCoords.latitude).toBeCloseTo(24.28, 3);
    expect(indicCoords.longitude).toBeCloseTo(87.25, 3);
    expect(indicCoords.parseTrace.join(" ")).toContain("Indic digits");

    const indicPlace = parseLocationSearchInput("मासलिया, दुमका");
    expect(indicPlace.scheme).toBe("transliterated_query");
    expect(indicPlace.script).toBe("Devanagari");
    expect(indicPlace.parseTrace.join(" ")).toContain("Devanagari");
  });

  test("parses everyday Indian address tokens, spaced PINs, labelled/cardinal/DDM coords, dotted DIGIPIN, OSM URLs, short URLs & geodesic offsets", () => {
    const addr = parseIndianAddressTokens("Vill. Masalia, PO Masalia, Teh. Masalia, Distt. Dumka, JH 814 141");
    expect(addr.village).toBe("Masalia");
    expect(addr.tehsil).toBe("Masalia");
    expect(addr.district).toBe("Dumka");
    expect(addr.stateNormalized).toBe("Jharkhand");
    expect(addr.pincode).toBe("814141");

    const addrParsed = parseLocationSearchInput("VPO Jamkhed, Tal. Jamkhed, Dist. Ahmednagar, M.H.");
    expect(addrParsed.scheme).toBe("indian_address");
    expect(addrParsed.addressTokens.stateNormalized).toBe("Maharashtra");
    expect(addrParsed.parseTrace.length).toBeGreaterThan(0);

    // Spaced & hyphenated PIN codes
    expect(parseLocationSearchInput("814 141").pincode).toBe("814141");
    expect(parseLocationSearchInput("110-001").pincode).toBe("110001");
    expect(parseLocationSearchInput("PIN: 814 141").pincode).toBe("814141");

    // Labelled lat/lon & prefix cardinal
    const lbl1 = parseLocationSearchInput("lat 24.28 lon 87.25");
    expect(lbl1.scheme).toBe("latlon");
    expect(lbl1.latitude).toBeCloseTo(24.28, 4);
    expect(lbl1.longitude).toBeCloseTo(87.25, 4);

    const lbl2 = parseLocationSearchInput("lat: 24.28, lon: 87.25");
    expect(lbl2.scheme).toBe("latlon");
    expect(lbl2.sourceFormat).toBe("labelled_latlon");

    const prefCard = parseLocationSearchInput("N 24.28 E 87.25");
    expect(prefCard.scheme).toBe("latlon");
    expect(prefCard.latitude).toBeCloseTo(24.28, 4);
    expect(prefCard.longitude).toBeCloseTo(87.25, 4);

    // DDM (degrees & decimal minutes)
    const ddm = parseLocationSearchInput("24° 16.98' N, 87° 15.08' E");
    expect(ddm.scheme).toBe("latlon");
    expect(ddm.sourceFormat).toBe("ddm");
    expect(ddm.latitude).toBeCloseTo(24.283, 3);
    expect(ddm.longitude).toBeCloseTo(87.2513, 3);

    // Dotted DIGIPIN
    const dottedDp = parseLocationSearchInput("39J.49LL.8T4");
    expect(dottedDp.scheme).toBe("digipin");
    expect(dottedDp.canonicalCode).toBe("39J49LL8T4");

    // OpenStreetMap URL
    const osm = parseLocationSearchInput(
      "https://www.openstreetmap.org/?mlat=24.2812&mlon=87.2534#map=15/24.2812/87.2534"
    );
    expect(osm.scheme).toBe("latlon");
    expect(osm.sourceFormat).toBe("osm_url");
    expect(osm.latitude).toBeCloseTo(24.2812, 4);
    expect(osm.longitude).toBeCloseTo(87.2534, 4);
    expect(osm.zoom).toBe(15);

    // Short WhatsApp/Google Maps URL hint
    const shortUrl = parseLocationSearchInput("https://maps.app.goo.gl/abc123XYZ");
    expect(shortUrl.scheme).toBe("short_url_hint");
    expect(shortUrl.warning).toMatch(/offline/i);
    expect(shortUrl.parseTrace.length).toBeGreaterThan(0);

    // Directional geodesic offsets
    const north = computeDestinationPoint(18.728, 75.323, 5, 0);
    expect(north.latitude).toBeGreaterThan(18.77);
    expect(north.longitude).toBeCloseTo(75.323, 3);

    const offsetNamed = parseLocationSearchInput(
      "5 km north of Jamkhed",
      (q) =>
        q.toLowerCase() === "jamkhed"
          ? { latitude: 18.728, longitude: 75.323, label: "Jamkhed, Maharashtra" }
          : null
    );
    expect(offsetNamed.scheme).toBe("directional_offset");
    expect(offsetNamed.latitude).toBeCloseTo(north.latitude, 4);
    expect(offsetNamed.compass).toBe("N");
    expect(offsetNamed.parseTrace.join(" ")).toContain("5 km N of Jamkhed");

    const offsetNe = parseLocationSearchInput(
      "10 km NE of Masalia",
      (q) =>
        q.toLowerCase() === "masalia"
          ? { latitude: 24.28, longitude: 87.25, label: "Masalia" }
          : null
    );
    expect(offsetNe.scheme).toBe("directional_offset");
    expect(offsetNe.latitude).toBeGreaterThan(24.28);
    expect(offsetNe.longitude).toBeGreaterThan(87.25);

    const offsetDigipin = parseLocationSearchInput("3 km east of 39J-49L-L8T4");
    expect(offsetDigipin.scheme).toBe("directional_offset");
    expect(offsetDigipin.longitude).toBeGreaterThan(offsetDigipin.anchorLongitude);
  });
});

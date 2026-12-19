import getStates from "./getStates";
import locations from "../locations.json";

describe("getStates", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("returns the API array when proposed_blocks succeeds with an array", async () => {
    const payload = [{ label: "Bihar", state_id: "30", district: [] }];
    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(payload),
      })
    );

    await expect(getStates()).resolves.toEqual(payload);
  });

  it("falls back to bundled locations.json when proposed_blocks returns HTTP 500 JSON error", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: false,
        status: 500,
        json: () => Promise.resolve({ Exception: "no such table: geoadmin_statesoi" }),
      })
    );

    const result = await getStates();
    expect(Array.isArray(result)).toBe(true);
    expect(result).toBe(locations);
    expect(warnSpy).toHaveBeenCalled();
  });

  it("falls back to bundled locations.json when proposed_blocks returns a non-array 200 JSON payload", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ detail: "unexpected shape" }),
      })
    );

    const result = await getStates();
    expect(result).toBe(locations);
    expect(warnSpy).toHaveBeenCalled();
  });
});

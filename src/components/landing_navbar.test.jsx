import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import LandingNavbar from "./landing_navbar";
import { downloadExcel } from "./landscape-explorer/utils/downloadHelper";

jest.mock(
  "react-router-dom",
  () => ({ useLocation: () => ({ pathname: "/explore_data" }) }),
  { virtual: true }
);

jest.mock("./landscape-explorer/utils/downloadHelper", () => ({
  downloadExcel: jest.fn(() => Promise.resolve(true)),
}));

describe("Explore Data navigation help", () => {
  it("shows datasheet download, STAC guide, notebooks, share link, and Geolibre usage guide", async () => {
    render(
      <LandingNavbar
        downloadScope={{ state: "BIHAR", district: "BANKA", tehsil: "BANKA" }}
      />
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /Download Excel for the selected tehsil/i,
      })
    );
    await waitFor(() =>
      expect(downloadExcel).toHaveBeenCalledWith(
        "https://geoserver.core-stack.org/api/v1/download_excel_layer?state=BIHAR&district=BANKA&block=BANKA",
        "BANKA_data.xlsx"
      )
    );
    expect(
      screen
        .getByRole("link", { name: /Open Geolibre Usage Guide/i })
        .getAttribute("href")
    ).toBe(
      "https://docs.google.com/document/d/11wW9kKSCGzXQk4WAvPsKXkOMLWVYuZX_BmxS7xLLaQg/"
    );
    expect(
      screen.getByRole("tooltip", {
        name: /Learn how to use GeoLibre with CoRE Stack/i,
      })
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: /Open CoRE Stack Notebooks in Google Colab/i })
        .getAttribute("href")
    ).toBe(
      "https://drive.google.com/drive/u/3/folders/1QZ28euPmgq2tOdx8tvAei92nZ2MFHY7z"
    );
    expect(
      screen.getByRole("link", { name: /Open CoRE Stack STAC Usage Guide/i })
    ).toBeTruthy();
  });

  it("renders compact omnibox search and compact LocationCodeBadge when active", () => {
    const onCodeSelect = jest.fn();
    render(
      <LandingNavbar
        downloadScope={{ state: "Bihar", district: "Jamui", tehsil: "Jamui" }}
        exploreSearch={{
          statesData: [],
          referenceCenter: { lat: 24.92, lon: 86.22 },
          onCodeSelect,
        }}
        activeLocationCode={{
          latitude: 24.92,
          longitude: 86.22,
          entityName: "Jamui",
          state: "Bihar",
          district: "Jamui",
          tehsil: "Jamui",
        }}
      />
    );

    const searchInput = screen.getByRole("combobox");
    fireEvent.change(searchInput, { target: { value: "7JWVJ6F7+46" } });
    fireEvent.click(screen.getAllByRole("option")[0]);
    expect(onCodeSelect).toHaveBeenCalledWith(
      expect.objectContaining({ scheme: "olc", canonicalCode: "7JWVJ6F7+46" })
    );

    expect(screen.getByTestId("location-code-badge-compact")).toBeTruthy();
    expect(screen.getByText(/DIGIPIN:/i)).toBeTruthy();
  });
});

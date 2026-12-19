import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import SelectButton from "./buttons/select_button";
import TableView from "./tableView";
import KYLLeftSidebar from "./kyl_leftSidebar";

describe("Fuzzy search integrations across SelectButton, TableView, and KYLLeftSidebar", () => {
  it("SelectButton matches Indic aliases, typos, and numeric IDs via custom filterOption", () => {
    const stateOptions = [
      { label: "Odisha", value: "21", state_id: "21" },
      { label: "Karsiyang", value: "2101", block_id: "2101" },
      { label: "Jharkhand", value: "20", state_id: "20" },
    ];
    render(
      <SelectButton
        stateData={stateOptions}
        handleItemSelect={jest.fn()}
        setState={jest.fn()}
        currVal={null}
      />
    );

    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "Orissa" } });
    expect(screen.getByText("Odisha")).toBeTruthy();

    fireEvent.change(input, { target: { value: "Kurseong" } });
    expect(screen.getByText("Karsiyang")).toBeTruthy();

    fireEvent.change(input, { target: { value: "20" } });
    expect(screen.getByText("Jharkhand")).toBeTruthy();
  });

  it("TableView filters rows with fuzzy & global matching on typos", () => {
    const headers = [
      { key: "village", label: "Village", search: true },
      { key: "block", label: "Block" },
    ];
    const rows = [
      { id: 1, village: "Sugapahari", block: "Masalia" },
      { id: 2, village: "Bhurkunda", block: "Chakai" },
    ];

    render(<TableView headers={headers} rows={rows} onRowClick={jest.fn()} />);

    const colSearch = screen.getByPlaceholderText("Search Village");
    fireEvent.change(colSearch, { target: { value: "Sugapahri" } });
    expect(screen.getByText("Sugapahari")).toBeTruthy();
    expect(screen.queryByText("Bhurkunda")).toBeNull();

    fireEvent.change(colSearch, { target: { value: "" } });
    const globalSearch = screen.getByLabelText("Filter table rows");
    fireEvent.change(globalSearch, { target: { value: "Chakay" } });
    expect(screen.getByText("Bhurkunda")).toBeTruthy();
    expect(screen.queryByText("Sugapahari")).toBeNull();
  });

  it("KYLLeftSidebar filters indicator categories on fuzzy queries and restores on clear", () => {
    render(
      <KYLLeftSidebar
        indicatorType={null}
        setIndicatorType={jest.fn()}
        filterSelections={{
          selectedMWSValues: {},
          selectedVillageValues: {},
          selectedWaterbodyValues: {},
        }}
        handleFilterSelection={jest.fn()}
        toggleStates={{}}
        handleLayerSelection={jest.fn()}
        filtersEnabled={true}
        filtersDisabledReason={null}
        villageFiltersDisabledReason={null}
        getFormattedSelectedFilters={() => []}
        getAllPatternTypes={() => []}
        handlePatternRemoval={jest.fn()}
        getSubcategoriesForCategory={() => []}
        getPathwaysForSubcategory={() => []}
        patternSelections={{ selectedMWSPatterns: {}, selectedVillagePatterns: {} }}
        handlePatternSelection={jest.fn()}
        isPatternSelected={() => false}
        isFilterProcessing={false}
        isLayerSelecting={false}
        showConnectivityRef={{ current: false }}
        onVisualise={jest.fn()}
        visualisedPattern={null}
        selectedLocation={{ state: "Bihar", district: "Jamui", block: "Jamui" }}
      />
    );

    const filterInput = screen.getByLabelText("Filter indicators and stress patterns");
    fireEvent.change(filterInput, { target: { value: "Terain" } });
    expect(screen.getByText("Terrain Type")).toBeTruthy();
    expect(screen.getByText("Microwatershed Relief")).toBeTruthy();

    fireEvent.change(filterInput, { target: { value: "qqzzxxnonexistent" } });
    expect(screen.getByText(/No Micro-watershed indicators match/i)).toBeTruthy();

    fireEvent.click(screen.getByLabelText("Clear indicator filter search"));
    expect(filterInput.value).toBe("");
  });
});

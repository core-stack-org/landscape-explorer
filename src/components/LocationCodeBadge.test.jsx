import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import LocationCodeBadge from "./LocationCodeBadge";

describe("LocationCodeBadge", () => {
  test("renders copyable OLC, DIGIPIN, CoRE Stack code, and expandable weighted grid", () => {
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

    render(
      <LocationCodeBadge
        geometry={poly}
        entityType="mws"
        entityId="12_1001"
        state="Rajasthan"
        district="Bhilwara"
        tehsil="Mandalgarh"
      />
    );

    expect(screen.getByTestId("location-code-badge")).toBeInTheDocument();
    expect(screen.getByText(/Plus Code \(OLC\):/i)).toBeInTheDocument();
    expect(screen.getByText(/DIGIPIN:/i)).toBeInTheDocument();
    expect(screen.getByText(/CS-MWS:12_1001@/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Resolutions & Grid/i }));
    expect(screen.getByText(/OLC Resolutions/i)).toBeInTheDocument();
    expect(screen.getByText(/DIGIPIN Hierarchy/i)).toBeInTheDocument();
    expect(screen.getByText(/Weighted Grid Coverage/i)).toBeInTheDocument();
  });

  test("renders compact bar variant cleanly", () => {
    render(
      <LocationCodeBadge
        compact
        latitude={28.622788}
        longitude={77.213033}
        entityType="tehsil"
        entityId="delhi.central"
        state="Delhi"
      />
    );

    expect(screen.getByTestId("location-code-badge-compact")).toBeInTheDocument();
    expect(screen.getByText(/OLC:\s*7JWVJ6F7\+46/)).toBeInTheDocument();
    expect(screen.getByText(/DIGIPIN:\s*39J 49LL 8T4/)).toBeInTheDocument();
    expect(screen.getByText(/CS-TEH:delhi\.central@7JWVJ6F7\+46/)).toBeInTheDocument();
  });

  test("returns null when coordinates and geometry are missing", () => {
    const { container } = render(<LocationCodeBadge />);
    expect(container.firstChild).toBeNull();
  });
});

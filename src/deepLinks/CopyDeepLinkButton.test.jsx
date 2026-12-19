import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import CopyDeepLinkButton from "./CopyDeepLinkButton";

describe("CopyDeepLinkButton", () => {
  beforeEach(() => {
    Object.assign(navigator, {
      clipboard: {
        writeText: jest.fn(() => Promise.resolve()),
      },
    });
  });

  it("copies the resolved deep-link URL and shows transient copied feedback", async () => {
    const resolveUrl = jest.fn(() =>
      Promise.resolve(
        "https://www.explorer.core-stack.org/explore_data?state=Bihar&district=Banka&tehsil=Banka&layers=terrain"
      )
    );

    render(<CopyDeepLinkButton resolveUrl={resolveUrl} />);

    const button = screen.getByRole("button", {
      name: /Copy shareable link to this view/i,
    });
    expect(button.textContent).toContain("Copy link");

    await act(async () => {
      fireEvent.click(button);
    });

    await waitFor(() =>
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        "https://www.explorer.core-stack.org/explore_data?state=Bihar&district=Banka&tehsil=Banka&layers=terrain"
      )
    );
    expect(button.textContent).toContain("Link copied");
  });

  it("respects the disabled prop", () => {
    render(<CopyDeepLinkButton disabled />);
    expect(
      screen.getByRole("button", { name: /Copy shareable link to this view/i })
        .disabled
    ).toBe(true);
  });
});

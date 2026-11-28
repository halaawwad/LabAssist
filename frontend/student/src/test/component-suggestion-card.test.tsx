import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ComponentSuggestionCard } from "@/components/ComponentSuggestionCard";
describe("component card details", () => {
  it("reveals details on focus and on a touch-style click", () => {
    render(
      <ComponentSuggestionCard
        part={{
          name: "Board",
          quantity: 1,
          role: "Controls the pump",
          reason: "Automates watering",
        }}
        catalog
        image="/board.png"
        category="Controllers"
        priceLoading={false}
        arabic={false}
        onDetails={vi.fn()}
        onQuantity={vi.fn()}
        onRemove={vi.fn()}
      />,
    );
    expect(screen.queryByText(/Controls the pump/)).toBeNull();
    const trigger = screen.getByRole("button", { name: "Show component details" });
    fireEvent.focus(trigger);
    expect(screen.getByText(/Controls the pump/)).toBeTruthy();
    expect(
      trigger
        .closest("article")
        ?.contains(screen.getByRole("region", { name: "Component details" })),
    ).toBe(false);
    expect(screen.getByRole("img", { name: "Board" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Close details" }));
    expect(screen.queryByText(/Controls the pump/)).toBeNull();
    fireEvent.click(trigger);
    expect(screen.getByText(/Automates watering/)).toBeTruthy();
  });
});

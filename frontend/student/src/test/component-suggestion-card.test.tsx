import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ComponentSuggestionCard } from "@/components/ComponentSuggestionCard";
function Example() {
  const [open, setOpen] = useState(false);
  return (
    <ComponentSuggestionCard
      part={{ name: "Board", quantity: 2, role: "Controls the pump", reason: "Automates watering" }}
      catalog
      image="/board.png"
      category="Controllers"
      price={{
        kind: "verified",
        amount: 10,
        currency: "ILS",
        source: "Technolab",
        observedAt: null,
        checkedAt: null,
        stale: false,
        url: null,
        variant: {
          id: "v",
          partKey: "board",
          manufacturer: "Maker",
          modelNumber: "X",
          packageOrRevision: null,
          sourceUrl: null,
          exact: true,
          createdAt: "",
        },
      }}
      priceLoading={false}
      arabic={false}
      open={open}
      onToggle={() => setOpen(!open)}
      onDetails={vi.fn()}
      onQuantity={vi.fn()}
      onRemove={vi.fn()}
    />
  );
}
describe("component card details", () => {
  it("opens and closes information inside the card without a floating panel", () => {
    render(<Example />);
    const trigger = screen.getByRole("button", { name: "Show component details Board" });
    fireEvent.focus(trigger);
    expect(screen.queryByText(/Controls the pump/)).toBeNull();
    fireEvent.click(trigger);
    const region = screen.getByRole("region", { name: "Board details" });
    expect(trigger.closest("article")?.contains(region)).toBe(true);
    expect(screen.getByText(/Controls the pump/)).toBeVisible();
    expect(screen.getByText("20.00 ILS")).toBeVisible();
    fireEvent.click(trigger);
    expect(screen.queryByText(/Controls the pump/)).toBeNull();
  });
});

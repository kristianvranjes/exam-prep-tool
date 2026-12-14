import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ReviewRatingRow } from "../src/components/review-rating";
import type { ReviewRating } from "../src/lib/api";

it("saves a rating, lets it be changed, and clears it on a second press", async () => {
  const saved = vi.fn();
  function Session() {
    const [value, setValue] = useState<ReviewRating | null>(null);
    return <ReviewRatingRow value={value} save={async rating => { saved(rating); setValue(rating); }} />;
  }
  render(<Session />);
  expect(screen.getAllByRole("button").map(button => button.textContent)).toEqual(["Ponovno", "Teško", "Dobro", "Lako"]);
  fireEvent.click(screen.getByRole("button", { name: "Dobro" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Spremljeno: dobro."));
  fireEvent.click(screen.getByRole("button", { name: "Teško" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Spremljeno: teško."));
  expect(screen.getByRole("button", { name: "Dobro" })).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(screen.getByRole("button", { name: "Teško" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Ocjena je poništena."));
  expect(saved.mock.calls).toEqual([["GOOD"], ["HARD"], [null]]);
});

it("reports a failed rating without claiming it was saved", async () => {
  render(<ReviewRatingRow value={null} save={async () => { throw new Error("nope"); }} />);
  fireEvent.click(screen.getByRole("button", { name: "Ponovno" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Ocjena nije spremljena");
  expect(screen.getByRole("button", { name: "Ponovno" })).toHaveAttribute("aria-pressed", "false");
});

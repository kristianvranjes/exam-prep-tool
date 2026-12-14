import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import ErrorScreen from "../src/app/error";

it("explains a crash in Croatian, without the technical message, and offers a way on", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  render(<ErrorScreen error={new Error("Cannot read properties of undefined")} />);
  expect(screen.getByRole("alert")).toHaveTextContent("Nešto je pošlo po zlu.");
  expect(screen.queryByText(/Cannot read/)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Učitaj ponovno" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Na početnu" })).toHaveAttribute("href", "/");
  expect(log).toHaveBeenCalled();
});

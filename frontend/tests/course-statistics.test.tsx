import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CourseStatisticsView } from "../src/components/course-statistics";
import type { CourseStatistics } from "../src/lib/api";

const mock = vi.hoisted(() => ({ courseStatistics: vi.fn() }));
vi.mock("../src/lib/api", () => ({ api: mock }));

const weeks = ["2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"];
const data: CourseStatistics = {
  min_students: 5, students: 42, active_students: 12, answers: 300, percent: 64,
  weeks: weeks.map((week, index) => ({ week, sessions: index })),
  topics: [
    { unit_id: "a", title: "Automati", approved_questions: 1, answers: 200, percent: 48 },
    { unit_id: "b", title: "Gramatike", approved_questions: 12, answers: 3, percent: null },
    { unit_id: "c", title: "Jezici", approved_questions: 0, answers: 0, percent: null },
  ],
};

it("shows totals, sessions per week and topics, and says why a share is missing", async () => {
  mock.courseStatistics.mockRejectedValueOnce(new Error("Nema veze s poslužiteljem")).mockResolvedValueOnce(data);
  render(<CourseStatisticsView courseId="course" />);
  expect(await screen.findByText("Nema veze s poslužiteljem")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Pokušaj ponovno" }));
  const region = await screen.findByRole("region", { name: "Statistika" });
  expect(within(region).getAllByRole("definition").map(node => node.textContent)).toEqual(["42", "12", "28", "64 %"]);
  expect(within(screen.getByRole("list", { name: "Predane vježbe po tjednima" })).getAllByRole("listitem").at(-1)).toHaveTextContent("Tjedan od 14. 12.: 7 vježbi");
  const topics = within(screen.getByRole("region", { name: "Točnost po cjelinama, od najslabije" })).getAllByRole("listitem");
  expect(topics[0]).toHaveTextContent("Automati48 %1 pitanje za vježbu · 200 odgovora");
  expect(topics[1]).toHaveTextContent("premalo studenata");
  expect(topics[2]).toHaveTextContent("nema odgovora");
});

it("does not give the exact number of a handful of students", async () => {
  mock.courseStatistics.mockResolvedValue({ ...data, active_students: null, percent: null, weeks: weeks.map(week => ({ week, sessions: 0 })), topics: [] });
  render(<CourseStatisticsView courseId="course" />);
  const region = await screen.findByRole("region", { name: "Statistika" });
  expect(within(region).getAllByRole("definition").map(node => node.textContent)).toEqual(["42", "manje od 5", "0", "—"]);
  expect(region).toHaveTextContent("nijedan student nije predao vježbu");
});

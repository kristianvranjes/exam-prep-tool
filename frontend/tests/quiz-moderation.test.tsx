import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { QuizModeration } from "../src/components/quiz-moderation";
import type { UnitModerationRow, UnitQuestionRow } from "../src/lib/api";

const mock = vi.hoisted(() => ({ unitModeration: vi.fn(), unitModerationDetail: vi.fn() }));
vi.mock("../src/lib/api", () => ({ api: mock }));

const row = (id: string, title: string, fields: Partial<UnitModerationRow> = {}): UnitModerationRow => ({
  id, course_id: "course", position: 0, title, description: null, is_archived: false, approved_question_count: 4, created_at: "2026-10-01", updated_at: "2026-11-10",
  author: { id: "a", display_name: "Marko K." },
  question_count: 5, draft_count: 0, rejected_count: 0, pending_review_count: 0, without_explanation_count: 0, open_report_count: 0, open_suggestion_count: 0,
  last_changed_at: "2026-11-12T10:00:00Z", ...fields,
});
const question = (id: string, stem: string, fields: Partial<UnitQuestionRow> = {}): UnitQuestionRow => ({
  id, type: "MULTIPLE_CHOICE", status: "APPROVED", source: "Rok 2024.", stem, difficulty: null, has_explanation: true, author: null,
  open_report_count: 0, open_suggestion_count: 0, updated_at: "2026-11-12T10:00:00Z", ...fields,
});

beforeEach(() => {
  vi.resetAllMocks();
  mock.unitModeration.mockResolvedValue([
    row("u1", "Bistabili", { without_explanation_count: 2 }),
    row("u2", "Logička vrata", { pending_review_count: 1, open_report_count: 1 }),
    row("u3", "Brojila"),
  ]);
});

it("lists the quizzes with what needs attention, in words", async () => {
  render(<QuizModeration courseId="course" />);
  const table = await screen.findByRole("table", { name: "Pregled cjelina kolegija" });
  const rows = within(table).getAllByRole("row").slice(1);
  expect(rows.map(item => within(item).getByRole("rowheader").firstChild?.textContent)).toEqual(["Bistabili", "Logička vrata", "Brojila"]);
  expect(within(rows[0]).getByText("2 bez objašnjenja")).toBeVisible();
  expect(within(rows[1]).getByText("1 pitanje čeka pregled · 1 prijava greške")).toBeVisible();
  expect(within(rows[2]).getByText("Ništa za pregledati")).toBeVisible();
});

it("opens a quiz page with its questions, flags and properties, and edits a question from it", async () => {
  mock.unitModerationDetail.mockResolvedValue({
    unit: row("u2", "Logička vrata"),
    questions: [question("q1", "Prvo pitanje", { open_report_count: 2, has_explanation: false }), question("q2", "Drugo pitanje", { status: "DRAFT" })],
  });
  const onOpenQuestion = vi.fn();
  render(<QuizModeration courseId="course" onOpenQuestion={onOpenQuestion} />);
  fireEvent.click(await screen.findByRole("button", { name: "Otvori cjelinu: Logička vrata" }));
  expect(await screen.findByRole("heading", { name: "Logička vrata" })).toBeVisible();
  const list = screen.getByRole("list", { name: "Pitanja cjeline" });
  const items = within(list).getAllByRole("listitem");
  expect(within(items[0]).getByText("2 prijave greške")).toBeVisible();
  expect(within(items[0]).getByText("Nema objašnjenja")).toBeVisible();
  expect(within(items[1]).getByText("Skica")).toBeVisible();
  expect(within(screen.getByRole("complementary", { name: "Svojstva cjeline" })).getByText("Marko K.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Uredi pitanje 2" }));
  expect(onOpenQuestion).toHaveBeenCalledExactlyOnceWith("q2");
});

it("explains an empty course and a failed load", async () => {
  mock.unitModeration.mockResolvedValueOnce([]);
  const view = render(<QuizModeration courseId="course" />);
  expect(await screen.findByText("Još nema cjelina")).toBeVisible();
  view.unmount();
  mock.unitModeration.mockRejectedValueOnce(new Error("boom"));
  render(<QuizModeration courseId="course" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Cjeline nisu učitane");
});

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FacultyModeration } from "../src/components/faculty-moderation";
import type { Course, Faculty, ModeratorReport, ModeratorSuggestion, OwnerQuestion } from "../src/lib/api";
import { UnsavedChangesProvider } from "../src/components/unsaved-changes";

const apiMock = vi.hoisted(() => ({
  facultyCourses: vi.fn(),
  units: vi.fn(async () => []),
  similarQuestions: vi.fn(async () => []),
  questionReview: vi.fn(),
  questionReports: vi.fn(),
  dismissQuestionReport: vi.fn(),
  transitionQuestion: vi.fn(),
  questionSuggestions: vi.fn(),
  approveQuestionSuggestion: vi.fn(),
  rejectQuestionSuggestion: vi.fn(),
}));

vi.mock("../src/lib/api", () => ({ api: apiMock }));

const faculties: Faculty[] = [
  { id: "faculty-1", name: "Engineering", slug: "engineering", university_name: null },
  { id: "faculty-2", name: "Humanities", slug: "humanities", university_name: null },
];

const makeCourse = (id: string, facultyId = "faculty-1", name = "Algorithms"): Course => ({
  id, faculty_id: facultyId, name, is_active: true, code: null, description: null,
  created_by_user_id: "user-1", created_at: "2026-01-01", updated_at: "2026-01-01",
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

const makeQuestion = (overrides: Partial<OwnerQuestion> = {}): OwnerQuestion => ({
  id: "question-1",
  course_id: "course-1",
  type: "MULTIPLE_CHOICE",
  stem: "What is 2 + 2?",
  difficulty: 3,
  visibility: "OWNER",
  status: "PENDING_REVIEW",
  source: "AI",
  created_by_user_id: "user-2",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  explanation: "Basic arithmetic.",
  correct_boolean: null,
  reference_answer: null,
  reviewed_by_user_id: null,
  reviewed_at: null,
  rejection_reason: null,
  options: [
    { position: 0, text: "3", is_correct: false },
    { position: 1, text: "4", is_correct: true },
  ],
  ...overrides,
});

describe("FacultyModeration", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    apiMock.units.mockResolvedValue([]);
    apiMock.similarQuestions.mockResolvedValue([]);
    apiMock.facultyCourses.mockResolvedValue([]);
    apiMock.questionReview.mockResolvedValue([]);
    apiMock.questionReports.mockResolvedValue([]);
    apiMock.dismissQuestionReport.mockResolvedValue({});
    apiMock.transitionQuestion.mockResolvedValue(makeQuestion());
  });

  const report = (id: string, question: OwnerQuestion): ModeratorReport => ({ id, question_id: question.id, reason: "UNCLEAR", details: "Wording needs review", status: "OPEN", created_at: "2026-01-01T00:00:00Z", resolution: null, resolved_by_user_id: null, resolved_at: null, question });

  it("lists what waits in every course by the course's name, and narrows it to one course", async () => {
    apiMock.facultyCourses.mockResolvedValue([makeCourse("course-1"), makeCourse("course-2", "faculty-1", "Literature")]);
    apiMock.questionReview.mockResolvedValue([makeQuestion(), makeQuestion({ id: "q2", course_id: "course-2", stem: "Who wrote it?" })]);
    render(<FacultyModeration currentUserId="user-1" moderatedFaculties={faculties.slice(0, 1)} />);
    const rows = within(await screen.findByRole("list", { name: "Prijedlozi pitanja" })).getAllByRole("button");
    await waitFor(() => expect(rows[1]).toHaveTextContent("Literature"));
    expect(rows[0]).toHaveTextContent("Algorithms");
    expect(apiMock.questionReview).toHaveBeenCalledWith("faculty-1", { course_id: undefined, status: "PENDING_REVIEW", limit: 50 });
    // The units belong to the course of the question under review; editing lives in the course.
    expect(apiMock.units).toHaveBeenLastCalledWith("course-1");
    fireEvent.click(rows[1]);
    await waitFor(() => expect(apiMock.units).toHaveBeenLastCalledWith("course-2"));
    expect(screen.queryByRole("button", { name: "Uredi pa prihvati" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Kolegij"), { target: { value: "course-2" } });
    await waitFor(() => expect(apiMock.questionReview).toHaveBeenLastCalledWith("faculty-1", expect.objectContaining({ course_id: "course-2" })));
  });

  it("starts again on all courses of another faculty and ignores the previous one's late answer", async () => {
    const late = deferred<OwnerQuestion[]>();
    apiMock.facultyCourses.mockImplementation(async (id: string) => [id === "faculty-1" ? makeCourse("course-1") : makeCourse("course-2", "faculty-2", "Literature")]);
    apiMock.questionReview.mockImplementation((id: string) => id === "faculty-1" ? late.promise : Promise.resolve([makeQuestion({ id: "q2", course_id: "course-2", stem: "Who wrote it?" })]));
    render(<FacultyModeration currentUserId="user-1" moderatedFaculties={faculties} />);
    await screen.findByRole("option", { name: "Algorithms" });
    fireEvent.change(screen.getByLabelText("Kolegij"), { target: { value: "course-1" } });
    fireEvent.change(screen.getByLabelText("Fakultet"), { target: { value: "faculty-2" } });
    expect(await screen.findByRole("article", { name: "Prijedlog: Who wrote it?" })).toBeVisible();
    expect(screen.getByLabelText("Kolegij")).toHaveValue("");
    await act(async () => late.resolve([makeQuestion()]));
    expect(screen.queryByText("What is 2 + 2?")).not.toBeInTheDocument();
  });

  it("guards an unsent rejection reason and reads the next page once this one is done", async () => {
    const dirty = vi.fn();
    apiMock.questionReview.mockResolvedValueOnce(Array.from({ length: 50 }, (_, index) => makeQuestion({ id: `q${index}` }))).mockResolvedValue([makeQuestion({ id: "last", stem: "Next page" })]);
    render(<UnsavedChangesProvider onDirtyChange={dirty}><FacultyModeration currentUserId="user-1" moderatedFaculties={faculties.slice(0, 1)} /></UnsavedChangesProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Odbij uz obrazloženje" }));
    fireEvent.change(screen.getByLabelText("Obrazloženje za autora"), { target: { value: "Check this" } });
    await waitFor(() => expect(dirty).toHaveBeenLastCalledWith(true));
    fireEvent.click(screen.getByRole("button", { name: "Odbij prijedlog" }));
    await waitFor(() => expect(dirty).toHaveBeenLastCalledWith(false));
    expect(apiMock.transitionQuestion).toHaveBeenCalledWith("q0", "reject", "Check this");
    for (let done = 1; done < 50; done++) await act(async () => { fireEvent.click(screen.getByText("Prihvati u banku")); });
    expect(await screen.findByRole("article", { name: "Prijedlog: Next page" })).toBeVisible();
  });

  it("reviews reports across courses and says when course names are missing", async () => {
    apiMock.facultyCourses.mockRejectedValueOnce(new Error("offline")).mockResolvedValue([makeCourse("course-1")]);
    apiMock.questionReports.mockResolvedValue([report("r1", makeQuestion({ status: "APPROVED" }))]);
    render(<FacultyModeration currentUserId="user-1" moderatedFaculties={faculties.slice(0, 1)} />);
    fireEvent.click(screen.getByRole("button", { name: "Prijave grešaka" }));
    const list = await screen.findByRole("list", { name: "Otvorene prijave" });
    expect(await screen.findByRole("alert")).toHaveTextContent("Popis kolegija nije učitan");
    expect(list).toHaveTextContent("Nepoznat kolegij");
    fireEvent.click(screen.getByRole("button", { name: "Osvježi" }));
    await waitFor(() => expect(screen.getByRole("list", { name: "Otvorene prijave" })).toHaveTextContent("Algorithms"));
    fireEvent.click(screen.getByRole("button", { name: "Odbaci prijavu" }));
    await waitFor(() => expect(apiMock.dismissQuestionReport).toHaveBeenCalledWith("r1"));
    expect(await screen.findByText("Nema otvorenih prijava")).toBeVisible();
  });
});

const makeSuggestion = (overrides: Partial<ModeratorSuggestion> = {}): ModeratorSuggestion => ({
  id: "suggestion-1", question_id: "question-1", suggested_by_user_id: "user-2", base_version_number: 3,
  status: "OPEN", note: "Please review this difficulty", created_at: "2026-01-02T00:00:00Z",
  resolution: null, resolution_reason: null, resolved_by_user_id: null, resolved_at: null, applied_version_number: null,
  base_snapshot: makeQuestion({ status: "APPROVED" }), question: makeQuestion({ status: "APPROVED" }),
  proposed_content: { type: "MULTIPLE_CHOICE", stem: "What is 2 + 2?", difficulty: 5, explanation: "Expanded explanation.", options: [{ text: "3", is_correct: false }, { text: "4", is_correct: true }] },
  ...overrides,
});

async function openSuggestions() {
  render(<FacultyModeration currentUserId="user-1" moderatedFaculties={faculties} />);
  fireEvent.click(screen.getByRole("button", { name: "Izmjene pitanja" }));
  await waitFor(() => expect(apiMock.questionSuggestions).toHaveBeenCalled());
}

const suggestionCard = () => screen.getByRole("article", { name: "Prijedlog: What is 2 + 2?" });

describe("FacultyModeration suggestions", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    apiMock.units.mockResolvedValue([]);
    apiMock.similarQuestions.mockResolvedValue([]);
    apiMock.facultyCourses.mockResolvedValue([makeCourse("course-1")]);
    apiMock.questionReview.mockResolvedValue([]);
    apiMock.questionReports.mockResolvedValue([]);
    apiMock.questionSuggestions.mockResolvedValue([makeSuggestion()]);
    apiMock.approveQuestionSuggestion.mockResolvedValue(makeSuggestion({ status: "RESOLVED", resolution: "APPLIED", applied_version_number: 4 }));
    apiMock.rejectQuestionSuggestion.mockResolvedValue(makeSuggestion({ status: "RESOLVED", resolution: "REJECTED", resolution_reason: "Needs rework" }));
  });

  it("shows full base/proposed comparisons and retains existing review and report modes", async () => {
    await openSuggestions();
    const card = await screen.findByRole("article", { name: "Prijedlog: What is 2 + 2?" });
    expect(apiMock.questionSuggestions).toHaveBeenCalledWith("faculty-1", { course_id: undefined, status: "OPEN", limit: 20, offset: 0 });
    expect(card).toHaveTextContent("Osnovna verzija 3");
    expect(card).toHaveTextContent("Please review this difficulty");
    const comparison = within(card).getByRole("group", { name: "Usporedba: Težina" });
    expect(comparison).toHaveTextContent("Prije · verzija 33");
    expect(comparison).toHaveTextContent("Predloženo5");
    expect(comparison).toHaveTextContent("Promijenjeno");
    expect(within(card).getByRole("group", { name: "Usporedba: Objašnjenje" })).toHaveTextContent("Basic arithmetic.");
    expect(within(card).getByRole("group", { name: "Usporedba: Objašnjenje" })).toHaveTextContent("Expanded explanation.");
    expect(within(card).getByRole("group", { name: "Usporedba: Točna opcija" })).toHaveTextContent("Predloženo2");
    fireEvent.click(screen.getByRole("button", { name: "Prijave grešaka" }));
    expect(await screen.findByText("Nema otvorenih prijava")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Nova pitanja" }));
    expect(await screen.findByText("Nema prijedloga")).toBeInTheDocument();
  });

  it.each(["TRUE_FALSE", "SHORT_ANSWER"] as const)("renders moderator-only %s answer changes", async type => {
    const base = makeQuestion({ type, options: [], correct_boolean: false, reference_answer: type === "SHORT_ANSWER" ? "Base reference" : null });
    const common = { stem: base.stem, explanation: base.explanation, difficulty: base.difficulty };
    const proposed = type === "TRUE_FALSE" ? { ...common, type, correct_answer: true } : { ...common, type, reference_answer: "Proposed reference" };
    apiMock.questionSuggestions.mockResolvedValue([makeSuggestion({ base_snapshot: base, question: base, proposed_content: proposed })]);
    await openSuggestions();
    const comparison = within(suggestionCard()).getByRole("group", { name: type === "TRUE_FALSE" ? "Usporedba: Točan odgovor" : "Usporedba: Referentni odgovor" });
    expect(comparison).toHaveTextContent(type === "TRUE_FALSE" ? "Netočno" : "Base reference");
    expect(comparison).toHaveTextContent(type === "TRUE_FALSE" ? "Točno" : "Proposed reference");
  });

  it("shows a proposed relative tolerance as the percentage the student entered", async () => {
    const base = makeQuestion({ type: "NUMERIC", options: [], correct_value: "9.81", absolute_tolerance: null, relative_tolerance: null, unit: "m/s²" });
    const proposed = { type: "NUMERIC" as const, stem: base.stem, explanation: base.explanation, difficulty: base.difficulty, correct_value: "9.81", absolute_tolerance: null, relative_tolerance: "0.025", unit: "m/s²" };
    apiMock.questionSuggestions.mockResolvedValue([makeSuggestion({ base_snapshot: base, question: base, proposed_content: proposed })]);
    await openSuggestions();
    const comparison = within(suggestionCard()).getByRole("group", { name: "Usporedba: Relativna tolerancija" });
    expect(comparison).toHaveTextContent("Prije · verzija 3Nema");
    expect(comparison).toHaveTextContent("Predloženo2.5 %");
    expect(comparison).not.toHaveTextContent("0.025");
    expect(comparison).toHaveTextContent("Promijenjeno");
  });

  it("requires another moderator to review their own suggestion", async () => {
    apiMock.questionSuggestions.mockResolvedValue([makeSuggestion({ suggested_by_user_id: "user-1" })]);
    await openSuggestions();
    expect(await screen.findByText("Ovaj prijedlog mora pregledati drugi moderator fakulteta.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Odobri i primijeni" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Odbij prijedlog" })).not.toBeInTheDocument();
  });

  it("deduplicates approval, disables siblings and removes only that question's open suggestions", async () => {
    const sibling = makeSuggestion({ id: "sibling", suggested_by_user_id: "user-3" });
    const other = makeSuggestion({ id: "other", question_id: "question-2", base_snapshot: makeQuestion({ id: "question-2", stem: "Other question" }), question: makeQuestion({ id: "question-2", stem: "Other question" }) });
    apiMock.questionSuggestions.mockResolvedValue([makeSuggestion(), sibling, other]);
    const pending = deferred<ModeratorSuggestion>();
    apiMock.approveQuestionSuggestion.mockReturnValueOnce(pending.promise);
    await openSuggestions();
    const cards = await screen.findAllByRole("article", { name: "Prijedlog: What is 2 + 2?" });
    fireEvent.click(within(cards[0]).getByRole("button", { name: "Odobri i primijeni" }));
    fireEvent.click(within(cards[0]).getByRole("button", { name: "Primjenjivanje…" }));
    expect(within(cards[1]).getByRole("button", { name: "Odobri i primijeni" })).toBeDisabled();
    expect(apiMock.approveQuestionSuggestion).toHaveBeenCalledExactlyOnceWith("suggestion-1");
    await act(async () => pending.resolve(makeSuggestion({ resolution: "APPLIED", applied_version_number: 4 })));
    expect(screen.queryAllByRole("article", { name: "Prijedlog: What is 2 + 2?" })).toHaveLength(0);
    expect(screen.getByRole("article", { name: "Prijedlog: Other question" })).toBeInTheDocument();
    expect(screen.getByText("Prijedlog je primijenjen. Ostali otvoreni prijedlozi za ovo pitanje zamijenjeni su.")).toBeInTheDocument();
  });

  it("keeps failed approval available for retry", async () => {
    apiMock.approveQuestionSuggestion.mockRejectedValueOnce(new Error("Question changed since this suggestion"));
    await openSuggestions();
    fireEvent.click(await screen.findByRole("button", { name: "Odobri i primijeni" }));
    expect(await screen.findByText("Question changed since this suggestion")).toBeInTheDocument();
    expect(suggestionCard()).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Odobri i primijeni" }));
    expect(await screen.findByText("Nema otvorenih prijedloga")).toBeInTheDocument();
    expect(apiMock.approveQuestionSuggestion).toHaveBeenCalledTimes(2);
  });

  it("requires a reason, preserves it after failed rejection and removes only the rejected row", async () => {
    apiMock.questionSuggestions.mockResolvedValue([makeSuggestion(), makeSuggestion({ id: "sibling" })]);
    const pending = deferred<ModeratorSuggestion>();
    apiMock.rejectQuestionSuggestion.mockReturnValueOnce(pending.promise);
    await openSuggestions();
    const cards = await screen.findAllByRole("article", { name: "Prijedlog: What is 2 + 2?" });
    const card = cards[0];
    const input = within(card).getByLabelText("Razlog odbijanja prijedloga");
    const form = within(card).getByRole("button", { name: "Odbij prijedlog" }).closest("form")!;
    fireEvent.change(input, { target: { value: "   " } }); fireEvent.submit(form);
    expect(apiMock.rejectQuestionSuggestion).not.toHaveBeenCalled();
    expect(input).toHaveAttribute("maxlength", "1000");
    fireEvent.change(input, { target: { value: "  Needs rework  " } });
    fireEvent.submit(form); fireEvent.submit(form);
    expect(apiMock.rejectQuestionSuggestion).toHaveBeenCalledExactlyOnceWith("suggestion-1", "Needs rework");
    expect(within(card).getByRole("button", { name: "Odbijanje prijedloga…" })).toBeDisabled();
    await act(async () => pending.reject(new Error("Temporary rejection failure")));
    expect(await screen.findByText("Temporary rejection failure")).toBeInTheDocument();
    expect(input).toHaveValue("  Needs rework  ");
    fireEvent.submit(form);
    expect(await screen.findByText("Prijedlog je odbijen.")).toBeInTheDocument();
    expect(screen.getAllByRole("article", { name: "Prijedlog: What is 2 + 2?" })).toHaveLength(1);
  });

  it("ignores stale queue and decision responses after changing faculty and course", async () => {
    const stale = deferred<ModeratorSuggestion[]>();
    const decision = deferred<ModeratorSuggestion>();
    apiMock.questionSuggestions.mockResolvedValueOnce([makeSuggestion()]).mockReturnValueOnce(stale.promise).mockResolvedValue([]);
    apiMock.approveQuestionSuggestion.mockReturnValueOnce(decision.promise);
    await openSuggestions();
    fireEvent.click(await screen.findByRole("button", { name: "Odobri i primijeni" }));
    fireEvent.click(screen.getByRole("button", { name: "Osvježi prijedloge" }));
    fireEvent.change(screen.getByLabelText("Fakultet"), { target: { value: "faculty-2" } });
    expect(await screen.findByText("Nema otvorenih prijedloga")).toBeInTheDocument();
    await act(async () => { stale.resolve([makeSuggestion()]); decision.resolve(makeSuggestion({ applied_version_number: 4 })); });
    expect(screen.queryByRole("article", { name: "Prijedlog: What is 2 + 2?" })).not.toBeInTheDocument();
    expect(screen.queryByText("Prijedlog je primijenjen. Ostali otvoreni prijedlozi za ovo pitanje zamijenjeni su.")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Kolegij"), { target: { value: "course-1" } });
    await waitFor(() => expect(apiMock.questionSuggestions).toHaveBeenLastCalledWith("faculty-2", expect.objectContaining({ course_id: "course-1", offset: 0 })));
  });

  it("filters out applied suggestions from an in-flight refresh, allowing new-base proposals", async () => {
    const refresh = deferred<ModeratorSuggestion[]>();
    const decision = deferred<ModeratorSuggestion>();
    apiMock.questionSuggestions.mockResolvedValueOnce([makeSuggestion()]).mockReturnValueOnce(refresh.promise);
    apiMock.approveQuestionSuggestion.mockReturnValueOnce(decision.promise);
    await openSuggestions();
    fireEvent.click(await screen.findByRole("button", { name: "Odobri i primijeni" }));
    fireEvent.click(screen.getByRole("button", { name: "Osvježi prijedloge" }));
    await act(async () => decision.resolve(makeSuggestion({ applied_version_number: 4 })));
    await act(async () => refresh.resolve([makeSuggestion(), makeSuggestion({ id: "old-sibling" }), makeSuggestion({ id: "new-base", base_version_number: 4 })]));
    expect(screen.getAllByRole("article", { name: "Prijedlog: What is 2 + 2?" })).toHaveLength(1);
  });

  it("retries list failures and keeps Previous available on an empty last page", async () => {
    const full = Array.from({ length: 20 }, (_, index) => makeSuggestion({ id: `s-${index}` }));
    apiMock.questionSuggestions.mockRejectedValueOnce(new Error("Network error")).mockResolvedValueOnce(full).mockResolvedValueOnce([]);
    await openSuggestions();
    expect(await screen.findByText("Prijedloge nije moguće učitati. Pokušajte ponovno.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ponovno učitaj prijedloge" }));
    await screen.findAllByRole("article");
    expect(screen.getByRole("button", { name: "Prethodna" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Sljedeća" }));
    expect(await screen.findByText("Nema otvorenih prijedloga")).toBeInTheDocument();
    expect(screen.getByText("Stranica 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Prethodna" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Sljedeća" })).toBeDisabled();
    expect(apiMock.questionSuggestions).toHaveBeenLastCalledWith("faculty-1", expect.objectContaining({ offset: 20 }));
  });
});

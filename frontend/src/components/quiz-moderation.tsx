"use client";

import { useEffect, useId, useState } from "react";
import { api, type UnitModerationDetail, type UnitModerationRow, type UnitQuestionRow } from "../lib/api";
import { shortDate } from "../lib/exam-dates";
import { typeLabels } from "../lib/question-types";
import { plural } from "../lib/plural";
import { QuestionStatusBadge } from "./question-badges";
import { RichText } from "./rich-text";
import { Alert, Button, EmptyState, LoadingState } from "./ui";

const QUESTIONS = ["pitanje", "pitanja", "pitanja"] as const;
const REPORTS = ["prijava greške", "prijave greške", "prijava grešaka"] as const;
const SUGGESTIONS = ["prijedlog", "prijedloga", "prijedloga"] as const;

/** What still needs a moderator's attention in a quiz, in words. */
function attention(row: UnitModerationRow) {
  const parts = [
    row.pending_review_count > 0 && `${plural(row.pending_review_count, QUESTIONS)} čeka pregled`,
    row.open_report_count > 0 && plural(row.open_report_count, REPORTS),
    row.open_suggestion_count > 0 && plural(row.open_suggestion_count, SUGGESTIONS),
    row.without_explanation_count > 0 && `${row.without_explanation_count} bez objašnjenja`,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Ništa za pregledati";
}

function author(row: Pick<UnitModerationRow, "author">) {
  return row.author?.display_name ?? "Nepoznat autor";
}

function flags(question: UnitQuestionRow) {
  return [
    question.open_report_count > 0 && plural(question.open_report_count, REPORTS),
    question.open_suggestion_count > 0 && plural(question.open_suggestion_count, SUGGESTIONS),
    !question.has_explanation && "Nema objašnjenja",
  ].filter(Boolean) as string[];
}

function QuizPage({ unitId, onBack, onOpenQuestion }: {
  unitId: string;
  onBack: () => void;
  onOpenQuestion?: (id: string) => void;
}) {
  const id = useId();
  const [detail, setDetail] = useState<UnitModerationDetail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    void Promise.resolve().then(() => api.unitModerationDetail(unitId)).then(data => {
      if (current) { setDetail(data); setError(""); }
    }).catch(() => { if (current) setError("Cjelina nije učitana. Pokušajte ponovno."); });
    return () => { current = false; };
  }, [unitId]);

  const unit = detail?.unit;
  return <section aria-labelledby={`${id}-title`} className="mt-6 space-y-6">
    <div className="space-y-3">
      <Button variant="ghost" className="px-0" onClick={onBack}><span aria-hidden="true">←</span> Pregled cjelina</Button>
      <h3 id={`${id}-title`} className="min-w-0 break-words text-[2rem] font-extrabold leading-[1.05] tracking-tight">{unit?.title ?? "Cjelina"}</h3>
      {unit && <p className="text-sm text-soft">Autor: {author(unit)}</p>}
    </div>
    {error && <Alert>{error}</Alert>}
    {!detail && !error && <LoadingState>Učitavam cjelinu…</LoadingState>}
    {detail && unit && <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 pb-3">
          <h4 className="text-xl font-extrabold">Pitanja · {detail.questions.length}</h4>
          <p className="text-sm text-muted">Redoslijed se određuje po cjelini pitanja</p>
        </div>
        {detail.questions.length === 0
          ? <EmptyState title="Cjelina još nema pitanja">Pitanja se dodaju iz banke pitanja ili uvozom.</EmptyState>
          : <ol aria-label="Pitanja cjeline" className="border-t-2 border-line">
            {detail.questions.map((question, index) => <li key={question.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 border-b border-line py-3">
              <span className="w-7 pt-0.5 font-extrabold tabular-nums text-muted">{index + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="break-words [overflow-wrap:anywhere]"><RichText text={question.stem} /></div>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                  <span>{typeLabels[question.type]}</span>
                  <span>{question.source}</span>
                  {question.status !== "APPROVED" && <QuestionStatusBadge status={question.status} />}
                  {flags(question).map(flag => <span key={flag} className="font-semibold text-pending">{flag}</span>)}
                </p>
              </div>
              {onOpenQuestion && <Button variant="secondary" aria-label={`Uredi pitanje ${index + 1}`} onClick={() => onOpenQuestion(question.id)}>Uredi</Button>}
            </li>)}
          </ol>}
      </div>
      <aside aria-label="Svojstva cjeline" className="space-y-4">
        <h4 className="label-caps">Svojstva cjeline</h4>
        <dl className="border-t-2 border-line text-sm">
          {([
            ["Naziv", unit.title],
            ["Opis", unit.description ?? "—"],
            ["Autor", author(unit)],
            ["Pitanja", String(unit.question_count)],
            ["Zadnja izmjena", shortDate(unit.last_changed_at)],
          ] as const).map(([term, value]) => <div key={term} className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-b border-line py-3"><dt className="text-soft">{term}</dt><dd className="min-w-0 break-words text-right font-semibold">{value}</dd></div>)}
        </dl>
        <p className="text-xs text-muted">Naziv i opis mijenjaju se u „Cjeline kolegija“.</p>
      </aside>
    </div>}
  </section>;
}

/**
 * 6a "Kvizovi" and 6c the quiz page for the moderators of a course. A unit is a quiz: the counters say what
 * still needs a moderator. Students see its approved questions, so a quiz has no status of its own.
 */
export function QuizModeration({ courseId, onOpenQuestion }: {
  courseId: string;
  onOpenQuestion?: (id: string) => void;
}) {
  const [rows, setRows] = useState<UnitModerationRow[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void Promise.resolve().then(() => api.unitModeration(courseId)).then(data => {
      if (current) { setRows(data ?? []); setError(""); }
    }).catch(() => { if (current) { setRows([]); setError("Cjeline nisu učitane. Pokušajte ponovno."); } });
    return () => { current = false; };
  }, [courseId]);

  if (open) return <QuizPage unitId={open} onBack={() => setOpen(null)} onOpenQuestion={onOpenQuestion} />;

  return <section aria-label="Pregled cjelina kolegija" className="mt-6 space-y-6">
    <div>
      <p className="label-caps">Moderator</p>
      <h3 className="text-[2rem] font-extrabold leading-[1.05] tracking-tight">Pregled cjelina</h3>
    </div>
    {error && <Alert>{error}</Alert>}
    {rows === null && <LoadingState>Učitavam cjeline…</LoadingState>}
    {rows && rows.length === 0 && !error && <EmptyState title="Još nema cjelina">Izrađuje ih vlasnik kolegija pod „Cjeline i postavke“.</EmptyState>}
    {rows && rows.length > 0 && <div className="overflow-x-auto"><table className="w-full min-w-[46rem] border-t-2 border-line text-left text-sm">
          <caption className="sr-only">Pregled cjelina kolegija</caption>
          <thead><tr className="label-caps">
            <th scope="col" className="py-3 pr-4 font-medium">Cjelina</th>
            <th scope="col" className="py-3 pr-4 font-medium">Pitanja</th>
            <th scope="col" className="py-3 pr-4 font-medium">Za pregled</th>
            <th scope="col" className="py-3 pr-4 font-medium">Zadnja izmjena</th>
            <th scope="col" className="py-3"><span className="sr-only">Radnja</span></th>
          </tr></thead>
          <tbody>{rows.map(row => <tr key={row.id} className="border-t border-line align-middle">
            <th scope="row" className="py-4 pr-4 text-base font-extrabold break-words [overflow-wrap:anywhere]">{row.title}<span className="block text-xs font-normal text-muted">Autor: {author(row)}</span></th>
            <td className="py-4 pr-4 tabular-nums">{row.question_count}</td>
            <td className="py-4 pr-4 text-soft">{attention(row)}</td>
            <td className="py-4 pr-4 tabular-nums text-soft">{shortDate(row.last_changed_at)}</td>
            <td className="py-4 text-right"><Button variant="secondary" aria-label={`Otvori cjelinu: ${row.title}`} onClick={() => setOpen(row.id)}>Otvori</Button></td>
          </tr>)}</tbody>
        </table></div>}
  </section>;
}

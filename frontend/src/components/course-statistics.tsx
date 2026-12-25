"use client";

import { useEffect, useId, useState } from "react";
import { api, type CourseStatistics } from "../lib/api";
import { weekLabel } from "../lib/exam-dates";
import { ANSWERS, plural, QUESTIONS, type Forms } from "../lib/plural";
import { Alert, Button, LoadingState, ProgressBar } from "./ui";

const SESSIONS: Forms = ["vježba", "vježbe", "vježbi"];

/** How much the course's students practise and which topics they get wrong; only totals, never one student. */
export function CourseStatisticsView({ courseId }: { courseId: string }) {
  const id = useId();
  const [data, setData] = useState<CourseStatistics | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    api.courseStatistics(courseId).then(result => { if (active) setData(result); })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : "Statistiku nije moguće učitati. Pokušajte ponovno."); });
    return () => { active = false; };
  }, [courseId, revision]);

  if (error) return <div className="space-y-3"><Alert>{error}</Alert><Button variant="secondary" onClick={() => { setError(""); setRevision(value => value + 1); }}>Pokušaj ponovno</Button></div>;
  if (!data) return <LoadingState>Učitavam statistiku…</LoadingState>;
  const few = `manje od ${data.min_students}`;
  const sessions = data.weeks.reduce((sum, week) => sum + week.sessions, 0);
  const most = Math.max(...data.weeks.map(week => week.sessions), 1);
  const figures = [
    ["Upisani studenti", data.students],
    ["Vježbalo", data.active_students ?? few],
    ["Predane vježbe", sessions],
    ["Točni odgovori", data.percent === null ? "—" : `${data.percent} %`],
  ];
  return <section aria-labelledby={`${id}-heading`} className="space-y-8">
    <div>
      <h3 id={`${id}-heading`} className="text-xl font-extrabold">Statistika</h3>
      <p className="mt-1 max-w-prose text-sm text-muted">Zadnjih {data.weeks.length} tjedana, bez vježbi vlasnika kolegija. Prikazuju se samo zbrojevi, nikada pojedini student, a točnost tek kad je odgovaralo barem {data.min_students} studenata.</p>
    </div>
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {figures.map(([label, value]) => <div key={label} className="flex flex-col-reverse justify-end gap-1 bg-surface p-5">
        <dt className="text-sm text-muted">{label}</dt><dd className="text-3xl font-extrabold tracking-tight">{value}</dd>
      </div>)}
    </dl>
    <section aria-labelledby={`${id}-weeks`} className="bg-surface p-5 sm:p-6">
      <h4 id={`${id}-weeks`} className="label-caps">Predane vježbe po tjednima</h4>
      {sessions === 0 ? <p className="mt-3 text-sm text-muted">U ovom razdoblju nijedan student nije predao vježbu.</p>
        : <ol aria-labelledby={`${id}-weeks`} className="mt-4 grid grid-cols-8 items-end gap-1.5">
          {data.weeks.map((week, index) => {
            const current = index === data.weeks.length - 1;
            return <li key={week.week} className="flex min-w-0 flex-col justify-end gap-1.5 text-center text-xs tabular-nums">
              <span aria-hidden="true" className={`font-extrabold ${current ? "text-accent" : "text-muted"}`}>{week.sessions}</span>
              <span aria-hidden="true" className={`block ${current ? "bg-accent" : "bg-quiet"}`} style={{ height: `${Math.max(week.sessions / most * 110, 2)}px` }} />
              <span aria-hidden="true" className="text-muted">{weekLabel(week.week)}</span>
              <span className="sr-only">Tjedan od {weekLabel(week.week)}: {plural(week.sessions, SESSIONS)}</span>
            </li>;
          })}
        </ol>}
    </section>
    {data.topics.length > 0 && <section aria-labelledby={`${id}-topics`} className="bg-surface p-5 sm:p-6">
      <h4 id={`${id}-topics`} className="label-caps">Točnost po cjelinama, od najslabije</h4>
      <ul className="mt-3">{data.topics.map(topic => <li key={topic.unit_id} className="border-t border-line py-3">
        <p className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 break-words font-semibold">{topic.title}</span>
          <span className="shrink-0 font-extrabold tabular-nums">{topic.percent !== null ? `${topic.percent} %` : topic.answers > 0 ? "premalo studenata" : "nema odgovora"}</span></p>
        {topic.percent !== null && <ProgressBar className="mt-2" label={`Točnost: ${topic.title}`} value={topic.percent} />}
        <p className="mt-1.5 text-xs text-muted">{plural(topic.approved_questions, QUESTIONS)} za vježbu · {plural(topic.answers, ANSWERS)}</p>
      </li>)}</ul>
    </section>}
  </section>;
}

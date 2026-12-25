"use client";

import { useEffect, useState } from "react";
import { api, type Course, type Faculty } from "../lib/api";
import { ProposalReview } from "./proposal-review";
import { QuestionSuggestionsQueue } from "./question-suggestions-queue";
import { ReportReview } from "./report-review";
import { Alert, Button, Select } from "./ui";

type View = "new" | "edits" | "reports";
const VIEWS: { value: View; label: string }[] = [
  { value: "new", label: "Nova pitanja" }, { value: "edits", label: "Izmjene pitanja" }, { value: "reports", label: "Prijave grešaka" },
];

/** What waits across every course of a faculty, in the same review screens as in a course's Upravljanje. */
export function FacultyModeration({ currentUserId, moderatedFaculties }: { currentUserId: string; moderatedFaculties: Faculty[] }) {
  const [view, setView] = useState<View>("new");
  const [chosenFaculty, setChosenFaculty] = useState("");
  const [courseId, setCourseId] = useState("");
  const [catalog, setCatalog] = useState<{ facultyId: string; rows: Course[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const facultyId = (moderatedFaculties.find(faculty => faculty.id === chosenFaculty) ?? moderatedFaculties[0])?.id;

  useEffect(() => {
    if (!facultyId) return;
    let current = true;
    api.facultyCourses(facultyId)
      .then(rows => { if (current) { setCatalog({ facultyId, rows }); setFailed(false); } })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [facultyId, revision]);

  if (!facultyId) return null;
  const courses = catalog?.facultyId === facultyId ? catalog.rows : [];
  const queue = { facultyId, courses, courseId: courseId || undefined };
  const key = [facultyId, courseId, revision].join("|");

  return <section id="moderation" tabIndex={-1} aria-labelledby="moderation-heading" className="border-t-2 border-line pt-8">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h2 id="moderation-heading" className="text-xl font-extrabold tracking-tight">Red za moderiranje</h2>
        <p className="mt-1 text-sm text-muted">Sve što čeka pregled u kolegijima fakulteta.</p>
      </div>
      <Button variant="ghost" onClick={() => setRevision(value => value + 1)}>Osvježi</Button>
    </div>
    <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Vrsta zahtjeva">
      {VIEWS.map(item => <Button key={item.value} variant="secondary" aria-pressed={view === item.value} onClick={() => setView(item.value)}>{item.label}</Button>)}
    </div>
    <div className="mt-5 mb-6 grid gap-4 sm:grid-cols-2">
      {moderatedFaculties.length > 1 && <label className="block text-sm font-medium">Fakultet
        <Select className="mt-1" value={facultyId} onChange={event => { setChosenFaculty(event.target.value); setCourseId(""); setFailed(false); }}>
          {moderatedFaculties.map(faculty => <option key={faculty.id} value={faculty.id}>{faculty.name}</option>)}
        </Select>
      </label>}
      <label className="block text-sm font-medium">Kolegij
        <Select className="mt-1" value={courseId} onChange={event => setCourseId(event.target.value)}>
          <option value="">Svi kolegiji</option>
          {courses.map(course => <option key={course.id} value={course.id}>{course.name}</option>)}
        </Select>
      </label>
    </div>
    {failed && <Alert className="mb-4">Popis kolegija nije učitan, pa se uz zahtjeve ne vide njihovi nazivi. Odaberite Osvježi.</Alert>}
    {view === "new" && <ProposalReview key={key} {...queue} />}
    {view === "reports" && <ReportReview key={key} {...queue} />}
    {view === "edits" && <QuestionSuggestionsQueue key={key} facultyId={facultyId} courseId={courseId || "all"} courses={courses} currentUserId={currentUserId} />}
  </section>;
}

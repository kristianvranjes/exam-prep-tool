"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { api, type CourseUnit } from "../lib/api";
import { plural } from "../lib/plural";
import { questionCount } from "../lib/utils";
import { ExamScopes } from "./exam-scopes";
import { Alert, Badge, Button, EmptyState, Input, LoadingState, Select, Surface } from "./ui";
import { DraftForm } from "./unsaved-changes";

const MAX_UNITS = 50;
const MAX_TITLE = 150;
const UNITS = ["cjelina", "cjeline", "cjelina"] as const;

/** The unit titles in a pasted list: one per line, without a leading "1.", "2)" or bullet. */
export function unitTitles(text: string) {
  return text.split("\n").map((line) => line.replace(/^\s*(?:\d{1,2}[.)]|[-•*])\s+/, "").trim()).filter(Boolean);
}
const textareaClass = "mt-1 min-h-20 w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-foreground";

export function CourseUnits({ courseId, isOwner, canManageScopes = isOwner }: {
  courseId: string; isOwner: boolean;
  /** Exam cycles are also open to moderators of the faculty; the units are the owner's. */
  canManageScopes?: boolean;
}) {
  const [units, setUnits] = useState<CourseUnit[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [merging, setMerging] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [newTitles, setNewTitles] = useState("");
  const pending = useRef(false);

  useEffect(() => {
    let active = true;
    api.units(courseId, isOwner)
      .then((rows) => { if (active) { setUnits(rows); setLoadError(""); } })
      .catch(() => { if (active) setLoadError("Cjeline kolegija nije moguće učitati. Pokušajte ponovno."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [courseId, isOwner, revision]);

  const activeUnits = units.filter((unit) => !unit.is_archived);
  const archivedUnits = units.filter((unit) => unit.is_archived);

  async function run(operation: () => Promise<void>, success: string) {
    if (pending.current) return false;
    pending.current = true; setBusy(true); setError(""); setNotice("");
    try { await operation(); setNotice(success); return true; }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Cjeline kolegija nije moguće spremiti. Pokušajte ponovno."); return false; }
    finally { pending.current = false; setBusy(false); }
  }

  function replace(updated: CourseUnit) {
    setUnits((rows) => rows.map((row) => row.id === updated.id ? updated : row));
  }

  /** Adds the listed units one after another; what the server refuses stays in the box, with every later line. */
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const titles = unitTitles(newTitles);
    if (titles.length === 0) { setError("Unesite naziv barem jedne cjeline."); return; }
    const long = titles.find((title) => title.length > MAX_TITLE);
    if (long) { setError(`Naziv cjeline smije imati najviše ${MAX_TITLE} znakova: ${long.slice(0, 60)}…`); return; }
    let left = titles;
    const saved = await run(async () => {
      for (const title of titles) {
        try {
          const created = await api.createUnit(courseId, { title, description: null });
          setUnits((rows) => [...rows, created]);
        } catch (cause) { throw new Error(`${title}: ${cause instanceof Error ? cause.message : "cjelinu nije moguće dodati."}`); }
        left = left.slice(1);
      }
    }, titles.length === 1 ? `Dodana cjelina ${titles[0]}.` : `Dodano: ${plural(titles.length, UNITS)}.`);
    setNewTitles(saved ? "" : left.join("\n"));
  }

  function move(index: number, offset: -1 | 1) {
    const ids = activeUnits.map((unit) => unit.id);
    const target = index + offset;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    void run(async () => setUnits(await api.reorderUnits(courseId, ids)), `Cjelina ${activeUnits[index].title} pomaknuta ${offset < 0 ? "gore" : "dolje"}.`);
  }

  return <section aria-labelledby="course-units-heading" className="mt-8 min-w-0 space-y-5 border-t border-line pt-6">
    <div className="max-w-prose">
      <h3 id="course-units-heading" className="text-2xl font-extrabold tracking-tight">Cjeline kolegija</h3>
      <p className="mt-2 text-sm text-muted">{isOwner
        ? "Organizirajte kolegij u poredane cjeline, npr. poglavlja koja pokriva pojedini ispit. Pitanja se zatim mogu grupirati i filtrirati po cjelinama."
        : "Kolegij je organiziran u ove cjeline. Brojevi pokazuju koliko odobrenih pitanja ima svaka cjelina."}</p>
    </div>
    {loading && <LoadingState>Učitavanje cjelina kolegija…</LoadingState>}
    {loadError && <div className="space-y-3"><Alert>{loadError}</Alert><Button variant="secondary" onClick={() => { setLoading(true); setLoadError(""); setRevision((value) => value + 1); }}>Ponovno učitaj cjeline</Button></div>}
    {error && <Alert>{error}</Alert>}
    {notice && <Alert tone="info">{notice}</Alert>}

    {!loading && !loadError && activeUnits.length === 0 && <EmptyState title="Još nema cjelina kolegija.">{isOwner ? "Dodajte cjeline u nastavku ili uvezite datoteku s pitanjima koja ih imenuje." : "Vlasnik kolegija još nije dodao cjeline."}</EmptyState>}
    {!loading && !loadError && activeUnits.length > 0 && <ol aria-label="Popis cjelina kolegija" className="border-t-2 border-line">
      {activeUnits.map((unit, index) => <li key={unit.id} className="min-w-0 border-b border-line py-4">
        {merging === unit.id
          ? <UnitMergeForm unit={unit} others={activeUnits.filter((other) => other.id !== unit.id)} busy={busy} cancel={() => setMerging(null)} merge={async (intoId, title) => {
            const target = activeUnits.find((other) => other.id === intoId);
            if (await run(async () => {
              const kept = await api.mergeUnit(unit.id, { into_unit_id: intoId, ...(title ? { title } : {}) });
              setUnits((rows) => rows.filter((row) => row.id !== unit.id).map((row, position) => row.id === kept.id ? kept : { ...row, position }));
            }, `Cjelina ${unit.title} spojena u ${title || target?.title}.`)) setMerging(null);
          }} />
          : editing === unit.id
          ? <UnitEditForm unit={unit} busy={busy} cancel={() => setEditing(null)} save={async (body) => {
            if (await run(async () => replace(await api.updateUnit(unit.id, body)), `Spremljena cjelina ${body.title}.`)) setEditing(null);
          }} />
          : <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="break-words text-lg font-extrabold [overflow-wrap:anywhere]"><span className="text-soft">{index + 1}.</span> {unit.title}</p>
                {unit.description && <p className="mt-1 max-w-prose break-words text-sm text-muted [overflow-wrap:anywhere]">{unit.description}</p>}
              </div>
              <Badge>{questionCount(unit.approved_question_count)}</Badge>
            </div>
            {isOwner && <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="secondary" aria-label={`Pomakni gore: ${unit.title}`} disabled={busy || index === 0} onClick={() => move(index, -1)}>Pomakni gore</Button>
              <Button variant="secondary" aria-label={`Pomakni dolje: ${unit.title}`} disabled={busy || index === activeUnits.length - 1} onClick={() => move(index, 1)}>Pomakni dolje</Button>
              <Button variant="secondary" aria-label={`Uredi: ${unit.title}`} disabled={busy} onClick={() => { setEditing(unit.id); setError(""); setNotice(""); }}>Uredi</Button>
              <Button variant="secondary" aria-label={`Spoji s drugom cjelinom: ${unit.title}`} disabled={busy || activeUnits.length < 2} onClick={() => { setMerging(unit.id); setEditing(null); setError(""); setNotice(""); }}>Spoji s…</Button>
              <Button variant="ghost" aria-label={`Arhiviraj: ${unit.title}`} disabled={busy} onClick={() => void run(async () => replace(await api.archiveUnit(unit.id)), `Cjelina ${unit.title} arhivirana. Postojeća pitanja ostaju u njoj, ali je nova pitanja ne mogu koristiti.`)}>Arhiviraj</Button>
            </div>}
          </>}
      </li>)}
    </ol>}

    {isOwner && !loading && !loadError && <Surface className="min-w-0">
      <DraftForm aria-label="Dodavanje cjeline kolegija" onSubmit={(event) => void create(event)} className="space-y-4">
        <div><h4 className="text-lg font-semibold">Dodavanje cjelina</h4><p id="new-units-help" className="mt-1 text-sm text-muted">Zalijepite cijeli popis, npr. iz plana kolegija: svaki redak postaje jedna cjelina, istim redom. Redni brojevi i crtice na početku retka se izostavljaju. Opis možete dodati poslije, pod Uredi.</p></div>
        <fieldset disabled={busy || units.length >= MAX_UNITS} className="space-y-4">
          <label className="block text-sm font-medium">Nazivi cjelina, jedan u svakom retku<textarea className={textareaClass} name="titles" required rows={4} aria-describedby="new-units-help" value={newTitles} onChange={(event) => setNewTitles(event.target.value)} /></label>
          <Button type="submit">{busy ? "Spremanje…" : unitTitles(newTitles).length > 1 ? `Dodaj ${plural(unitTitles(newTitles).length, ["cjelinu", "cjeline", "cjelina"])}` : "Dodaj cjelinu"}</Button>
        </fieldset>
        {units.length >= MAX_UNITS && <p className="text-sm text-muted">Kolegij ima najveći dopušteni broj cjelina ({MAX_UNITS}).</p>}
      </DraftForm>
    </Surface>}

    {isOwner && archivedUnits.length > 0 && <details className="rounded-control border border-line p-3">
      <summary className="text-sm font-medium">Arhivirane cjeline ({archivedUnits.length})</summary>
      <ul aria-label="Popis arhiviranih cjelina" className="mt-3 space-y-2">
        {archivedUnits.map((unit) => <li key={unit.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-subtle p-3">
          <span className="min-w-0 break-words [overflow-wrap:anywhere]">{unit.title} <span className="text-sm text-muted">· {questionCount(unit.approved_question_count)}</span></span>
          <Button variant="secondary" aria-label={`Vrati: ${unit.title}`} disabled={busy} onClick={() => void run(async () => replace(await api.restoreUnit(unit.id)), `Vraćena cjelina ${unit.title}.`)}>Vrati</Button>
        </li>)}
      </ul>
    </details>}

    {!loading && !loadError && <ExamScopes courseId={courseId} isOwner={canManageScopes} units={units} />}
  </section>;
}

function UnitEditForm({ unit, busy, save, cancel }: {
  unit: CourseUnit; busy: boolean; cancel: () => void;
  save: (body: { title: string; description: string | null }) => Promise<void>;
}) {
  const [title, setTitle] = useState(unit.title);
  const [description, setDescription] = useState(unit.description ?? "");
  return <DraftForm aria-label={`Uređivanje cjeline ${unit.title}`} className="space-y-3" onSubmit={(event) => {
    event.preventDefault();
    if (!title.trim()) return;
    void save({ title: title.trim(), description: description.trim() || null });
  }}>
    <fieldset disabled={busy} className="space-y-3">
      <label className="block text-sm font-medium">Naziv cjeline<Input className="mt-1" value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={150} /></label>
      <label className="block text-sm font-medium">Opis (neobavezno)<textarea className={textareaClass} value={description} onChange={(event) => setDescription(event.target.value)} maxLength={2000} rows={2} /></label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!title.trim()}>{busy ? "Spremanje…" : "Spremi cjelinu"}</Button>
        <Button variant="secondary" onClick={cancel}>Odustani</Button>
      </div>
    </fieldset>
  </DraftForm>;
}

/** Folds a unit into another one: the questions and exam scopes move, the unit goes. It cannot be undone. */
function UnitMergeForm({ unit, others, busy, merge, cancel }: {
  unit: CourseUnit; others: CourseUnit[]; busy: boolean; cancel: () => void;
  merge: (intoId: string, title: string) => Promise<void>;
}) {
  const [intoId, setIntoId] = useState(others[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const target = others.find((other) => other.id === intoId);
  return <DraftForm aria-label={`Spajanje cjeline ${unit.title}`} className="space-y-3" onSubmit={(event) => {
    event.preventDefault();
    if (intoId) void merge(intoId, title.trim());
  }}>
    <fieldset disabled={busy} className="space-y-3">
      <p className="text-sm font-medium">Spoji cjelinu <strong>{unit.title}</strong> s drugom cjelinom</p>
      <label className="block text-sm font-medium">Spoji u
        <Select className="mt-1" value={intoId} onChange={(event) => setIntoId(event.target.value)}>
          {others.map((other) => <option key={other.id} value={other.id}>{other.title}</option>)}
        </Select>
      </label>
      <label className="block text-sm font-medium">Novi naziv (neobavezno)
        <Input className="mt-1" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={150} placeholder={target?.title} />
      </label>
      <p className="max-w-prose text-sm text-muted">Pitanja i ispiti iz cjeline {unit.title} prelaze u cjelinu {title.trim() || target?.title}, a cjelina {unit.title} se briše. Pitanja koja su već u obje ostaju jednom. To nije moguće poništiti.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!intoId}>{busy ? "Spajanje…" : "Spoji cjeline"}</Button>
        <Button variant="secondary" onClick={cancel}>Odustani</Button>
      </div>
    </fieldset>
  </DraftForm>;
}

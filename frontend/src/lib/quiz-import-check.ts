import type { ImportItemReport, ImportReport } from "./api";
import { typeLabels } from "./question-types";

export type ImportStatus = "OK" | "WARNING" | "ERROR";
export type ImportRow = { index: number; type: string; stem: string; status: ImportStatus; message: string | null };
export type ImportInspection =
  | { readable: false; reason?: string | null }
  /** `newUnits`: units the import will create. `partial`: the server could not be asked, so units and existing questions were not compared. */
  | { readable: true; rows: ImportRow[]; ok: number; warnings: number; errors: number; partial?: boolean; newUnits?: string[] };

const STEM_LIMIT = 400;

function typeLabel(type: string | null) {
  return (typeLabels as Record<string, string>)[type ?? ""] ?? (type || "Nepoznata vrsta");
}

/** What a question needs to be importable; the server stays the authority, this only previews it. */
function inspectQuestion(raw: unknown, index: number, seen: Set<string>): ImportRow {
  const question = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const type = typeof question.type === "string" ? question.type : "";
  const stem = typeof question.stem === "string" ? question.stem.trim() : "";
  const label = typeLabel(type);
  const row = (status: ImportStatus, message: string | null): ImportRow => ({ index, type: label, stem: stem || "—", status, message });
  if (!(type in typeLabels)) return row("ERROR", "Nepoznata vrsta pitanja.");
  if (!stem) return row("ERROR", "Nedostaje tekst pitanja.");
  if (stem.length > STEM_LIMIT) return row("ERROR", `Tekst pitanja je predug (najviše ${STEM_LIMIT} znakova).`);
  const options = Array.isArray(question.options) ? question.options as { is_correct?: unknown }[] : null;
  const correct = options ? options.filter((option) => option?.is_correct === true).length : 0;
  if (type === "MULTIPLE_CHOICE" || type === "MULTIPLE_SELECT") {
    if (!options || options.length < 2) return row("ERROR", "Potrebna su barem dva odgovora.");
    if (type === "MULTIPLE_CHOICE" && correct !== 1) return row("ERROR", "Točno jedan odgovor mora biti označen kao točan.");
    if (type === "MULTIPLE_SELECT" && correct < 1) return row("ERROR", "Barem jedan odgovor mora biti označen kao točan.");
  }
  if (type === "MATCH") {
    const pairs = Array.isArray(question.pairs) ? question.pairs as { left?: unknown; right?: unknown }[] : null;
    if (!pairs || pairs.length < 2 || pairs.length > 6) return row("ERROR", "Potrebno je od 2 do 6 parova.");
    const filled = (value: unknown) => typeof value === "string" && value.trim().length > 0;
    if (pairs.some((pair) => !filled(pair?.left) || !filled(pair?.right))) return row("ERROR", "Svaki par mora imati lijevu i desnu stavku.");
  }
  const spec = { TABLE: "table", CIRCUIT: "circuit", WAVEFORM: "waveform" }[type];
  if (spec) {
    const value = question[spec];
    if (!value || typeof value !== "object" || Array.isArray(value)) return row("ERROR", `Nedostaje opis u polju ${spec}.`);
    const parts = { TABLE: "rows", CIRCUIT: "gates", WAVEFORM: "signals" }[type] as string;
    if (!Array.isArray((value as Record<string, unknown>)[parts])) return row("ERROR", `U polju ${spec} nedostaje ${parts}.`);
  }
  if (type === "TRUE_FALSE" && typeof question.correct_answer !== "boolean") return row("ERROR", "Nedostaje točan odgovor (true ili false).");
  if (type === "SHORT_ANSWER" && !(typeof question.reference_answer === "string" && question.reference_answer.trim())) return row("ERROR", "Nedostaje referentni odgovor.");
  if (type === "NUMERIC" && (question.correct_value === undefined || question.correct_value === null || question.correct_value === "")) return row("ERROR", "Nedostaje točna vrijednost.");
  const key = `${type}:${stem.toLowerCase()}`;
  if (seen.has(key)) return row("ERROR", "Isto pitanje već postoji u ovoj datoteci.");
  seen.add(key);
  if (type !== "SHORT_ANSWER" && !(typeof question.explanation === "string" && question.explanation.trim())) return row("WARNING", "Nedostaje objašnjenje. Pitanje će se uvesti bez njega.");
  return row("OK", null);
}

/** Reads an import file's text and lists every question with what is wrong or missing, before anything is sent. */
export function inspectImport(text: string): ImportInspection {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return { readable: false }; }
  const questions = data && typeof data === "object" ? (data as { questions?: unknown }).questions : undefined;
  if (!Array.isArray(questions)) return { readable: false };
  const seen = new Set<string>();
  const rows = questions.map((raw, index) => inspectQuestion(raw, index + 1, seen));
  return {
    readable: true, rows,
    ok: rows.filter((row) => row.status === "OK").length,
    warnings: rows.filter((row) => row.status === "WARNING").length,
    errors: rows.filter((row) => row.status === "ERROR").length,
  };
}

/** One issue in Croatian; what is wrong inside a question is explained by the browser's check when it found it too. */
function issueText(item: ImportItemReport, { code, severity, message }: ImportItemReport["issues"][number], local: ImportRow | undefined) {
  switch (code) {
    case "INVALID_CONTENT": return local?.status === "ERROR" && local.message ? local.message : `Pitanje nije ispravno zapisano: ${message}`;
    case "NEEDS_V2": return "Za ovu vrstu pitanja ili za naziv cjeline datoteka mora imati verziju quiz-import-v2.";
    case "DUPLICATE_IN_FILE": return "Isto pitanje već postoji u ovoj datoteci.";
    case "UNKNOWN_UNIT": return severity === "WARNING" ? `Uvoz će stvoriti cjelinu „${item.course_unit}“.` : `Kolegij nema cjelinu „${item.course_unit}“. Dodajte je u kolegij ili ispravite naziv.`;
    case "ARCHIVED_UNIT": return `Cjelina „${item.course_unit}“ je arhivirana.`;
    case "DUPLICATE_OWN": return "Već imate pitanje s istim tekstom. Uvoz će ga preskočiti.";
    case "DUPLICATE_APPROVED": return "Kolegij već ima odobreno pitanje s istim tekstom.";
    case "NO_EXPLANATION": return "Nedostaje objašnjenje. Pitanje će se uvesti bez njega.";
  }
}

/** The server's report decides: it also knows the course's units and the questions that are already there. */
export function mergeReport(local: ImportInspection, report: ImportReport): ImportInspection {
  if (!report.readable) return { readable: false, reason: report.message };
  return {
    readable: true, ok: report.ok, warnings: report.warnings, errors: report.errors,
    newUnits: [...new Set(report.items.filter((item) => item.issues.some((issue) => issue.code === "UNKNOWN_UNIT" && issue.severity === "WARNING")).map((item) => item.course_unit!.trim()))],
    rows: report.items.map((item, index) => {
      const errors = item.issues.filter((issue) => issue.severity === "ERROR");
      const texts = (errors.length ? errors : item.issues).map((issue) => issueText(item, issue, local.readable ? local.rows[index] : undefined));
      if (errors.length && item.line) texts.push(`Redak ${item.line}.`);
      return { index: item.position, type: typeLabel(item.type), stem: item.stem?.trim() || "—", status: item.status, message: texts.join(" ") || null };
    }),
  };
}

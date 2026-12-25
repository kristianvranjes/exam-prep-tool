import type { CourseUnit } from "../lib/api";
import { ChoiceChip } from "./ui";

/** The server limit on how many course units one question may belong to. */
export const MAX_QUESTION_UNITS = 5;

/** Chips for the units of a question; archived units stay listed only where the question already uses them, so they can be removed. */
export function UnitChoices({ units, linked, chosen, setChosen }: { units: CourseUnit[]; linked: string[]; chosen: string[]; setChosen: (update: (ids: string[]) => string[]) => void }) {
  const offered = units.filter((unit) => !unit.is_archived || linked.includes(unit.id));
  return <div className="mt-2 flex flex-wrap gap-2">{offered.map((unit) => <ChoiceChip key={unit.id} kind="checkbox" label={unit.title + (unit.is_archived ? " (arhivirano)" : "")}
    checked={chosen.includes(unit.id)} disabled={!chosen.includes(unit.id) && chosen.length >= MAX_QUESTION_UNITS}
    onChange={() => setChosen((ids) => ids.includes(unit.id) ? ids.filter((id) => id !== unit.id) : [...ids, unit.id])} />)}</div>;
}

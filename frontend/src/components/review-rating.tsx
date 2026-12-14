"use client";

import { useId, useState } from "react";
import type { ReviewRating } from "../lib/api";
import { Button } from "./ui";

const choices: { rating: ReviewRating; label: string }[] = [
  { rating: "AGAIN", label: "Ponovno" },
  { rating: "HARD", label: "Teško" },
  { rating: "GOOD", label: "Dobro" },
  { rating: "EASY", label: "Lako" },
];

/**
 * The student's own rating of how well they knew a checked question (handoff 5b). It only moves the
 * next review time, never the score or the answer counts. Pressing the chosen button again clears it.
 */
export function ReviewRatingRow({ value, save }: { value: ReviewRating | null; save: (rating: ReviewRating | null) => Promise<void> }) {
  const id = useId();
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  async function rate(rating: ReviewRating) {
    if (state === "saving") return;
    setState("saving");
    try { await save(value === rating ? null : rating); setState("saved"); }
    catch { setState("error"); }
  }
  return <div role="group" aria-labelledby={`${id}-title`} aria-describedby={`${id}-note`} className="max-w-prose space-y-2">
    <p id={`${id}-title`} className="text-sm font-medium">Koliko ste dobro znali ovo pitanje?</p>
    <div className="flex flex-wrap gap-2">
      {choices.map(({ rating, label }) => <Button key={rating} variant="secondary" aria-pressed={value === rating}
        aria-disabled={state === "saving" || undefined} className="aria-disabled:cursor-progress"
        onClick={() => void rate(rating)}>{label}</Button>)}
    </div>
    <p id={`${id}-note`} className="text-sm text-muted">Kad završite vježbu, ocjena određuje kada se pitanje vraća na ponavljanje. Ne mijenja rezultat.</p>
    <p role="status" className="text-sm text-muted empty:hidden">
      {state === "saving" ? "Spremam…" : state === "saved" ? (value ? `Spremljeno: ${choices.find(choice => choice.rating === value)?.label.toLowerCase()}.` : "Ocjena je poništena.") : ""}
    </p>
    {state === "error" && <p role="alert" className="text-sm text-danger">Ocjena nije spremljena. Pokušajte ponovno.</p>}
  </div>;
}

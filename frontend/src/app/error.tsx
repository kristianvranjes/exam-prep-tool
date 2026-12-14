"use client";

import { useEffect } from "react";
import { Button } from "../components/ui";

/** Shown instead of a page that crashed. Reloading, not `retry()`, because the usual cause is a tab from before a deploy. */
export default function ErrorScreen({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => { console.error(error); }, [error]);
  return <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-5 px-6 py-10">
    <title>Greška · ExamPrep</title>
    <div role="alert" className="space-y-3">
      <h1 className="text-4xl font-extrabold tracking-tight">Nešto je pošlo po zlu.</h1>
      <p className="text-muted">Stranica se nije uspjela prikazati. Odgovori i izmjene koje ste već spremili nisu izgubljeni.</p>
    </div>
    <div className="flex flex-wrap items-center gap-3">
      <Button onClick={() => window.location.reload()}>Učitaj ponovno</Button>
      {/* A full page load, so nothing of the crashed page stays in memory. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a className="inline-flex min-h-11 items-center px-2 font-semibold text-accent underline" href="/">Na početnu</a>
    </div>
  </main>;
}

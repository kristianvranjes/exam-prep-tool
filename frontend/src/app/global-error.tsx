"use client";

import ErrorScreen from "./error";
import "./globals.css";

/** The same screen for a crash in the root layout itself, which it replaces. */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return <html lang="hr"><body><ErrorScreen error={error} /></body></html>;
}

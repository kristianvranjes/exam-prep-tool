"use client";

import { useEffect, useEffectEvent, useRef, type RefObject } from "react";
import type { ActiveQuestion, PracticeAnswer } from "../lib/practice-api";
import { Button } from "./ui";

/** What a key asks the active quiz to do. A `choice` key is matched to the question's options by `shortcutAnswer`. */
export type ShortcutAction = { kind: "help" } | { kind: "primary" } | { kind: "next" } | { kind: "previous" } | { kind: "favorite" } | { kind: "choice"; key: string };

/** The rows of the help dialog. A new shortcut adds a row here and a case in `shortcutAction`. */
export const PRACTICE_SHORTCUTS: { keys: string[][]; label: string }[] = [
  { keys: [["1", "9"]], label: "Odaberite odgovor ili ga uključite/isključite kod višestrukog odabira" },
  { keys: [["T"], ["F"], ["1"], ["2"]], label: "Odgovorite točno ili netočno" },
  { keys: [["Enter"]], label: "Spremi, provjeri ili idi na sljedeće pitanje" },
  { keys: [["→"], ["N"], ["J"]], label: "Sljedeće pitanje" },
  { keys: [["←"], ["P"], ["K"]], label: "Prethodno pitanje" },
  { keys: [["S"]], label: "Dodaj pitanje u favorite ili ga makni" },
  { keys: [["?"]], label: "Prikaži ove prečace" },
];

export function shortcutAction(key: string): ShortcutAction | null {
  if (key === "?") return { kind: "help" };
  if (key === "Enter") return { kind: "primary" };
  // The arrows move between questions; the list of answers is reached with the number keys.
  if (key === "ArrowRight") return { kind: "next" };
  if (key === "ArrowLeft") return { kind: "previous" };
  const lower = key.toLowerCase();
  if (lower === "n" || lower === "j") return { kind: "next" };
  if (lower === "p" || lower === "k") return { kind: "previous" };
  if (lower === "s") return { kind: "favorite" };
  // Numbers pick the answer in the order shown; T and F answer True/False questions.
  if (/^[1-9tf]$/.test(lower)) return { kind: "choice", key: lower };
  return null;
}

/** Adds or removes one option of a multiple-select answer; an empty selection is no answer. */
export function toggleOption(selected: number[], position: number): PracticeAnswer | null {
  const next = selected.includes(position) ? selected.filter(item => item !== position) : [...selected, position];
  return next.length ? { type: "MULTIPLE_SELECT", option_positions: [...next].sort((a, b) => a - b) } : null;
}

/**
 * The answer a choice key gives this question, and which option it is, or null if the key does not fit.
 * On multiple-select questions the key toggles that option in `current`.
 */
export function shortcutAnswer(question: ActiveQuestion, key: string, current: PracticeAnswer | null = null): { answer: PracticeAnswer | null; index: number } | null {
  if (question.type === "TRUE_FALSE") {
    // T and F name the answer; 1 and 2 name the place on screen, which varies from question to question.
    const first = trueFirst(question.id);
    const value = key === "t" ? true : key === "f" ? false : key === "1" ? first : key === "2" ? !first : null;
    return value === null ? null : { answer: { type: "TRUE_FALSE", value }, index: value === first ? 0 : 1 };
  }
  if ((question.type !== "MULTIPLE_CHOICE" && question.type !== "MULTIPLE_SELECT") || key.length !== 1) return null;
  const index = /[1-9]/.test(key) ? Number(key) - 1 : -1;
  const option = index >= 0 ? question.options[index] : undefined;
  if (!option) return null;
  if (question.type === "MULTIPLE_SELECT") {
    const selected = current?.type === "MULTIPLE_SELECT" ? current.option_positions : [];
    return { answer: toggleOption(selected, option.position), index };
  }
  return { answer: { type: "MULTIPLE_CHOICE", option_position: option.position }, index };
}

/**
 * Whether a True/False question shows True first. The order varies from question to question,
 * but it follows from the question's id, so it stays the same when the page is reloaded.
 */
export function trueFirst(questionId: string) {
  let hash = 0;
  for (const char of questionId) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return (hash & 1) === 0;
}

/** The `aria-keyshortcuts` value for an answer option. */
export function optionShortcuts(question: ActiveQuestion, index: number) {
  if (question.type === "TRUE_FALSE") return `${(index === 0) === trueFirst(question.id) ? "T" : "F"} ${index + 1}`;
  return index < 9 ? String(index + 1) : undefined;
}

function typing(target: Element) {
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) return !["radio", "checkbox", "button", "submit", "reset"].includes(target.type);
  return target instanceof HTMLElement && (target.isContentEditable || Boolean(target.closest('[contenteditable]:not([contenteditable="false"])')));
}

// Enter already activates these natively.
const ACTIVATES_ON_ENTER = "button, a[href], summary, select, [role=button], [role=link]";

/**
 * Listens for practice shortcuts while `root` is shown and focus is inside it or on the page body.
 * Keys never fire while typing, with Ctrl, Alt or Meta held, or (except `?`) with Shift held.
 * `onShortcut` returns true when it used the key.
 */
export function usePracticeShortcuts(root: RefObject<HTMLElement | null>, enabled: boolean, onShortcut: (action: ShortcutAction, target: Element) => boolean) {
  const handle = useEffectEvent(onShortcut);
  useEffect(() => {
    if (!enabled) return;
    function keydown(event: KeyboardEvent) {
      const element = root.current;
      const target = event.target;
      if (!element || !(target instanceof Element) || event.defaultPrevented || event.repeat || event.isComposing) return;
      if (event.ctrlKey || event.altKey || event.metaKey || (event.shiftKey && event.key !== "?")) return;
      if (target !== document.body && !element.contains(target)) return;
      // A dialog over the question (report, exit) keeps its keys to itself.
      if (element.closest("[hidden], [inert]") || typing(target) || target.closest("dialog")) return;
      const action = shortcutAction(event.key);
      if (!action || (action.kind === "primary" && target.closest(ACTIVATES_ON_ENTER))) return;
      const handled = handle(action, target);
      // Left and right belong to the questions: on a focused answer they must not also move the choice.
      const sideways = (event.key === "ArrowLeft" || event.key === "ArrowRight") && target instanceof HTMLInputElement;
      if (handled || sideways) event.preventDefault();
    }
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, [enabled, root]);
}

function Keys({ keys }: { keys: string[][] }) {
  return <>{keys.map((key, index) => <span key={key.join("-")}>
    {index > 0 && <span className="text-muted"> or </span>}
    {key.length === 2 ? <><kbd>{key[0]}</kbd>–<kbd>{key[1]}</kbd></> : <kbd>{key[0]}</kbd>}
  </span>)}</>;
}

/** A modal list of the practice shortcuts. Escape or Close returns focus to where it was. */
export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<Element | null>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element || open === element.open) return;
    if (open) {
      returnFocus.current = document.activeElement;
      // Browsers without modal dialogs still show it in place.
      if (typeof element.showModal === "function") element.showModal(); else element.open = true;
      close.current?.focus();
    } else {
      if (typeof element.close === "function") element.close(); else element.open = false;
      if (returnFocus.current instanceof HTMLElement && returnFocus.current.isConnected) returnFocus.current.focus();
    }
  }, [open]);
  return <dialog ref={dialog} aria-labelledby="practice-shortcuts-heading"
    className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-card border border-line bg-surface p-card text-foreground backdrop:bg-foreground/30 sm:p-card-lg"
    onCancel={event => { event.preventDefault(); onClose(); }}
    onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); onClose(); } }}>
    <h2 id="practice-shortcuts-heading" className="text-xl font-semibold">Tipkovnički prečaci</h2>
    <dl className="mt-4 divide-y divide-line border-y border-line">
      {PRACTICE_SHORTCUTS.map(row => <div key={row.label} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-2">
        <dt className="text-sm">{row.label}</dt>
        <dd className="text-sm font-medium"><Keys keys={row.keys} /></dd>
      </div>)}
    </dl>
    <p className="mt-3 max-w-prose text-sm text-muted">Prečaci ne rade dok upisujete kratki odgovor, a tipke za odgovor ne rade nakon što je odgovor provjeren.</p>
    <Button ref={close} variant="secondary" className="mt-4" onClick={onClose}>Zatvori</Button>
  </dialog>;
}

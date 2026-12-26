# Question bank

Joined members can author a private USER draft directly in the Question Bank.
[External AI quiz import](QUIZ_IMPORT.md) is a separate versioned JSON contribution path;
both use the same human review lifecycle.

Questions are curated course data; only people approve them.
Community authorization is defined by Phase 10B below. Practice and grading use
the separate [practice engine](PRACTICE.md); no semantic duplicate detection is added.

## Types and lifecycle

| Type | Valid answer |
| --- | --- |
| MULTIPLE_CHOICE | 2–6 ordered options, exactly one correct; no duplicate text (extra spaces are ignored, letter case counts) |
| TRUE_FALSE | A strict boolean; no options/reference answer |
| SHORT_ANSWER | A nonblank reference answer; no options/boolean |

The shared Pydantic discriminated union validates the complete
result of each creator edit. Extra/wrong-type fields are rejected. Stems/options are
bounded to 2000 characters (a stem may hold a table or a block of code), an option or match item to 1000, a hint to 400, explanation/reference to 2000, difficulty to 1–5.

```text
Manual create / JSON import → DRAFT → submit → PENDING_REVIEW → approve → APPROVED → archive → ARCHIVED
                                               ↓ reject
                                            REJECTED → edit → DRAFT
```

These are the only transitions. The creator can edit their own DRAFT/REJECTED; a rejected edit
clears reviewer, timestamp and reason. APPROVED content changes only through a
moderated edit suggestion or archival. ARCHIVED is terminal. Submit/approve
revalidate the answer.

## Formulas and code

Stems, options, explanations and reference answers are stored as plain text. The
frontend renders a small formatting syntax in them (R4); the API, validation, limits
and duplicate detection are unchanged and see the source text.

| You type | Shown as |
| --- | --- |
| `$f(x) = x^2$` | Inline formula (LaTeX, rendered with KaTeX) |
| `$$\sum_{i=1}^{n} i$$`, usually on its own lines | Displayed formula, centred, scrolls sideways when wide |
| `` `printf("%d", n)` `` | Inline code in the monospace face |
| A line ```` ```c ````, the code, then a line ```` ``` ```` | Code block; the language (optional) lightly highlights C, C++, Java, JavaScript/TypeScript, Python and SQL keywords and comments |
| `\$5` | A literal dollar sign |

Rules:

- An inline formula needs a non-space character right after the opening `$` and right
  before the closing `$`, stays on one line, and the closing `$` must not be followed by
  a digit. So `$5 and $10` stays text.
- Unmatched or empty delimiters stay literal text. Inside code nothing is interpreted,
  so `$` and backslashes in code need no escaping.
- `**bold**` and `*italic*` work on one line. An opener must follow a space, a bracket or the
  start of the text, so `2*3*4`, `A*` and `a * b` stay as written; `\*` writes an asterisk.
- A **table** is lines that start with `|`: a header row, a rule row `|---|---|` (`:--`, `:-:`
  and `--:` align a column) and the data rows. A cell may hold formulas, code, bold and italic;
  write `\|` for a pipe inside a cell. Up to 12 columns and 60 rows; a short row is padded,
  and a table that breaks these rules stays plain text. It is rendered with table roles
  (`role="table"`, `columnheader`, `cell`), so it works inside a paragraph, a label or a heading,
  and scrolls sideways on a narrow screen.
- A **list** is two or more consecutive lines starting with `- `, `* ` or `1. ` (up to 60
  items); a single numbered line stays text.
- Everything else is plain text with its line breaks. There are no links or images, other
  Markdown is not interpreted and HTML is always shown as text, never rendered.
- Write a Croatian decimal comma as `{,}` inside a formula (`$3{,}5$`), otherwise TeX adds
  a space after the comma.
- KaTeX runs with `trust: false` (no `\href`, `\url`, `\includegraphics` or `\html…`),
  bounded sizes and macro expansion, and `throwOnError: false`: invalid TeX shows its
  source in the danger colour with the parse error as a tooltip. Formulas are output as
  HTML plus MathML for screen readers.
- In JSON import files every backslash is written twice (`"$\\frac{1}{2}$"`) and a line
  break as `\n`.

The stem limit (2000 characters) counts the source, including delimiters.

## Moderated corrections (Phase 12C)

Joined users propose sparse content replacements for APPROVED questions; the live
question stays unchanged until another faculty moderator applies them. Only stem,
explanation, difficulty, existing MCQ option texts/correct position, TRUE_FALSE answer
and SHORT_ANSWER reference can change. Type and option count/order are fixed. Server-side merging uses the locked question; students receive only a safe
receipt. Valid proposals equal to a hidden answer receive the same result as other
valid proposals. Only moderators receive full base/current/proposed content.

Approval locks question then suggestion, checks OPEN/APPROVED and the exact latest
base version, revalidates content, and commits content/options, moderator
review metadata, one EDITED snapshot, APPLIED with its new version number and all
sibling OPEN resolutions SUPERSEDED together. Approved-stem conflict is safe 409;
any failure rolls everything back. Question identity, source and reports are preserved. Reject requires a bounded reason and changes only its
suggestion. Moderators cannot review their own proposal.

The existing archive transaction now resolves OPEN reports and suggestions with
the same actor/timestamp and one ARCHIVED version. Concurrent create/apply/reject/
archive requests serialize under question-first locks and database constraints;
archival leaves no OPEN suggestions. Historical quiz snapshots and attempts are
never rewritten. Migration 0013 adds only suggestion infrastructure; downgrade to
0012 preserves applied question content, EDITED history and reports.

## Permissions and UI

Joined MEMBER/OWNER contributors create one USER draft in-app or import USER drafts,
then edit their own DRAFT/REJECTED
content, and submit for review. They see their own statuses, answers and versions.
Other ordinary members see only answer-free APPROVED content, including through
status filters; hidden UUIDs and histories return 404. Course OWNER alone cannot
read or moderate another contributor's private questions.

Faculty moderators can inspect full questions/versions across their faculty and
approve/reject pending questions from other creators. They cannot self-review or
silently edit someone else's content. Moderators may archive approved questions.
The Question Bank UI gates actions using the backend moderator status and creator ID.
The faculty review queue and trusted
role provisioning are documented in [COMMUNITY.md](COMMUNITY.md).

## Data and duplicates

Migration 0006 adds Question, QuestionOption and QuestionVersion. Database constraints
protect types, states, answer column shapes, option positions and version numbers.
Pydantic handles child aggregate invariants without database triggers.

Stems normalize by strip → whitespace collapse → Unicode casefold, preserving
punctuation. Duplicates inside a batch or against the creator's own non-ARCHIVED course question
reject the entire operation. Different creators may hold same-stem private drafts.
A separate unique index permits only one APPROVED stem per course. A conflicting
approval returns a generic 409 and rolls back status/history; the question stays
PENDING_REVIEW. Both indexes close concurrent races without exposing hidden content. Reruns never update/overwrite existing questions, including drafts;
archive an approved question only when intentional. Archived stems can be reused.
The unique stem indexes key the md5 of the normalized stem (migration 0039), so their size does
not depend on the stem's length or on casefold expansion; no semantic or
punctuation-insensitive matching is performed.

Version 1 is CREATED. Each edit/transition appends exactly one version with an
owner snapshot, actor, reason and time, in the same transaction as the change.
Snapshots order options by position; older ones also hold the concept and source IDs of the
removed built-in AI. The API never mutates history; database owners still have normal
administrative access. Snapshot history is not a cryptographic audit log.

## Transactions and concurrency

All questions, options and first versions of an import share one transaction, so a failure
on the last item rolls back the whole batch. Owner edits and transitions commit content plus
exactly one version together or roll back both.

Edits/transitions lock the question with FOR UPDATE and populate_existing
before checking status. Conflicting reviewers cannot both succeed based on stale
PENDING_REVIEW. Unique indexes backstop duplicate/version races.

## Running and testing

Follow the [full README quality gate](../README.md#checks), with a disposable PostgreSQL DB.
Question lists and version pages are bounded.

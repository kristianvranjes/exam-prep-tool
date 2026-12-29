# ExamPrep content studio

A local command-line tool that turns a course's lecture PDFs into reviewed ExamPrep
import files. The plan and the decisions behind it are in
[docs/CONTENT_STUDIO.md](../../docs/CONTENT_STUDIO.md). Built so far: **S0** (ingest,
the `course.yaml` proposal, a provider check), **S1** (question generation to a
blueprint and deterministic checks), **S2** (an independent verifier), **S3** (a local
review page) and **S4** (import files and a push into the application). Lessons (S5)
come next.

## Install

```sh
cd tools/studio
python -m venv .venv
.venv/Scripts/python -m pip install -e ".[dev]"   # Windows; on Linux/macOS: .venv/bin/python
```

The studio needs no database and no backend install. It loads only the application's
question schemas, straight from `backend/` of the same checkout, so install it from an
ExamPrep checkout.

## Use

Course material and everything the studio writes stay **outside the repository**, one
folder per course (the studio refuses a folder inside the repository):

```sh
studio init ../../../srs/studio --name "Sigurnost računalnih sustava" --code SRS --pdfs "../pdfpreze/*.pdf"
studio ingest ../../../srs/studio      # page text + course.proposed.yaml
studio ocr ../../../srs/studio         # re-read scanned or damaged pages with Tesseract
studio status ../../../srs/studio      # sources, units, problems
studio providers ../../../srs/studio   # one tiny request per AI stage
studio generate ../../../srs/studio --dry-run   # requests and input size, nothing sent
studio generate ../../../srs/studio --unit 03   # questions for one unit (all by default)
studio rewrite ../../../srs/studio     # remove mentions of slides/sources from older questions
studio exams ../../../ppj/studio       # questions from past exams join their units ([exams])
studio verify ../../../srs/studio      # blind answers from the verifier model
studio bank ../../../srs/studio        # save the app's questions for the duplicate check ([app])
studio check ../../../srs/studio       # deterministic checks, plus verifier flags
studio calibrate ../../../srs/studio   # seeded wrong keys the verifier would catch
studio review ../../../srs/studio      # local page: accept, edit or reject each question
studio publish ../../../srs/studio     # accepted questions as quiz-import-v2 files in out/
studio push ../../../srs/studio --dry-run    # what would be imported, nothing sent
studio push ../../../srs/studio --approve    # import new accepted questions and approve them
studio push ../../../srs/studio --create-units --approve   # also create the course units the app lacks
studio cycles ../../../srs/studio             # create the exam cycles of course.yaml the app lacks
```

`ingest` rereads only PDFs whose bytes changed (`--force` rereads all). After it, check
`course.proposed.yaml` (titles, page ranges, `exam_cycles`) and save it as
`course.yaml`. The studio never writes `course.yaml`; later stages read only that file.

## Files in a course folder

| File | Written by | Content |
| --- | --- | --- |
| `studio.toml` | `init`, then you | Course, source PDF globs, providers and per-stage models |
| `build/pages/<slug>.json` | `ingest` | `studio-pages-v1`: per page the raw `text`, the `body` without repeated header/footer lines, and `flags` (`no_text`, `ocr_noise`); the PDF outline; the SHA-256 of the PDF |
| `course.proposed.yaml` | `ingest` | `studio-course-v1` proposal with warnings in its header |
| `course.yaml` | you | The confirmed units (`id`, `title`, `sources: [{pdf, pages}]`) and `exam_cycles` |
| `build/units/<id>/questions.json` | `generate` | `studio-questions-v1`: windows (pages, requested counts, outcome) and questions, each with its `content` in the application's `quiz-import-v2` shape, its `source` (`pdf`, `page`, `quote`) and `schema_error` |
| `build/units/<id>/verify.json` | `verify` | `studio-verify-v1`: request batches and, per question, the verifier's answer, whether it matches the key, confidence, a named problem and its reason; the hash of the `questions.json` it verified |
| `build/units/<id>/review.json` | `review` | `studio-review-v1`: per question id the owner's decision (`accept`, `edit` with the edited content, `reject` with an optional note), whether it was a bulk acceptance, when, and the hash of the generated content it was made on |
| `out/<id>-<title>.quiz-import-v2.json` | `publish` | The unit's accepted questions (edited ones as edited) in the application's import format, validated with its `QuizImport` |
| `out/manifest.json` | `publish` | `studio-publish-v1`: per unit the file, its SHA-256, counts of accepted, rejected and undecided questions, and per question the studio id, decision and cited PDF page (the import format has no room for provenance) |
| `out/pushed-<course id>.json` | `push` | `studio-push-v1`: every pushed question by studio id, a hash of its final content and its id in the application, per push with the target unit and how many were approved |
| `build/units/<id>/checks.json` | `check` | `studio-checks-v1`: flags per question and per unit, a summary, and the hash of the `questions.json` it checked |
| `build/calls.jsonl` | AI stages | One line per call: stage, subject (unit and window), provider, model, routed model/provider, prompt version, outcome code, latency, token counts, cost. Never the key or prompt text |

### How units are proposed

Per PDF, in natural filename order: a PDF with a real outline gets one unit per
top-level entry ("Slide N" bookmarks that slide software generates do not count); any
other PDF with text becomes one unit titled from its filename; a PDF without
extractable text (a scan) is left out with a warning, since the studio has no OCR. A
single-PDF course without an outline (PPJ's 1061-page lecture collection) becomes one
unit with a warning to split it by page range.

Only the first and last two lines of a page can count as header or footer lines (when
they appear on at least 60 % of the pages with text, with numbers ignored). This
removes "Laboratorij za … Sigurnost računalnih sustava" and "12/62" without touching
content lines like "Korak 1".

## Reading scanned and damaged PDFs (OCR)

`studio ocr` reads pages again with [Tesseract](https://github.com/tesseract-ocr/tesseract)
in Croatian and English and `studio ingest` then uses that text instead of the PDF's own
text layer. By default it reads the pages ingest flagged (no text, or OCR damage such as
`■` for č/ć/đ); `--all-pages` reads every page, `--pdf` limits it to some PDFs, and
`--jobs` sets how many pages are read in parallel. Page numbers never change and the
PDF is not modified; the text is cached in `build/ocr/` per PDF hash, language and DPI.

On PPJ's 1061-page lecture collection this took about ten minutes and left no page with
OCR damage (783 before); diacritics come back, while code slides and diagrams stay
imperfect.

Setup on Windows: `winget install UB-Mannheim.TesseractOCR`, then put `hrv.traineddata`
from [tessdata](https://github.com/tesseract-ocr/tessdata) next to a copy of
`eng.traineddata` and `osd.traineddata` in `%LOCALAPPDATA%\examprep-studio\tessdata`
(or point `STUDIO_TESSDATA` at a folder with them; `STUDIO_TESSERACT` overrides the
program path).

## Generating questions

The blueprint is `[questions]` in `studio.toml`. `types` gives the mix (12 multiple
choice, 4 true/false, 2 multiple select, 2 short answer by default). With
`questions_per_page` (0.3 in new configurations) a unit gets that many questions per
slide page with text, at least `min_per_unit` (10) and at most `max_per_unit` (150), in
that mix: a 25-slide deck gets 10, a 182-slide deck 55. Without it, `types` are exact
counts per unit. A unit in `course.yaml` may set its own exact counts with
`questions:`. More questions cost little to generate; the limit is review time.
A unit's pages with text are split into windows of
consecutive pages, at most `max_input_chars` (12000) characters and roughly
`max_questions_per_call` (8) questions each, and the blueprint is shared out across
windows in proportion to their text. Each request sees only its window, with pages
labelled P1, P2, … that the studio maps back to PDF and page.

Each question is validated with the application's own schemas, loaded from
`backend/app/schemas/question.py` in this checkout, so a question the studio accepts is
one the application imports. Options are reordered deterministically (seeded by the
question id): models put the key first far more often than chance, and the application
shows options in stored order.

Students see a question in the app, never the slides, so no stem, option,
explanation or reference answer may say where a fact comes from ("Prema izvoru, …",
"Izvor navodi da …", "na slajdu", "s predavanja", "(S3)"). The prompt forbids it;
after each window the studio removes such lead-ins and asides where the sentence stays
whole ("Prema izvoru, AES …" becomes "AES …"), and sends what remains back to the
generator model, which rephrases only the flagged fields. The reply never contains the
type, the options' correctness, the true/false answer or numeric values, so the key
cannot change; a rewrite that still cites a source or fails the schema is dropped.
`studio rewrite` does the same for questions generated before this (`--dry-run` only
reports). Rewritten units need `studio verify` again. "Izvor" alone is not flagged,
since it is an ordinary word in these courses ("izvor prijetnje", "IP adresa izvora",
"izvorni program").

### Tables, circuits and timing diagrams

`types` may also list `TABLE`, `CIRCUIT` and `WAVEFORM` (format in
[docs/QUIZ_IMPORT.md](../../docs/QUIZ_IMPORT.md#interactive-questions-table-circuit-waveform)).
They are opt-in, for courses whose slides teach truth tables, Karnaugh maps, gates or
timing diagrams (Digitalna logika, Arhitektura računala) or fill-in tables (page
replacement, scheduling):

```toml
[questions]
types = { MULTIPLE_CHOICE = 10, TRUE_FALSE = 3, TABLE = 2, CIRCUIT = 1, WAVEFORM = 1 }
```

Only windows that ask for one of them get its rules in the prompt and the two extra
response fields (`spec`, the type's object as a JSON string, and `expr`), so a course
without them keeps its prompt and is not regenerated. A truth table, Karnaugh map or
circuit with an `expr` the studio can read (`'`, `·`, `+`, `⊕`, juxtaposition, `¬`) is
checked against it without a model: every cell, and the circuit's key for every input,
must agree with the function. A timing diagram depends on a circuit described in words,
so only the verifier checks it. The review page draws a table with its key cells
marked and shows circuits and diagrams as their JSON, editable as JSON.

A unit is sent again only when its pages, blueprint, model or prompt version change
(`--force` regenerates anyway). If some windows fail (rate limit, timeout), a rerun
requests only those.

## Past exams

`[exams] pdfs = ["../ispiti/**/*.pdf"]` in `studio.toml` names past papers and question
lists. `studio exams` (with `--dry-run` it only reads and OCRs them) then:

1. reads each PDF with bold, coloured and highlighted text marked, since solution sheets
   set the correct option that way; a colour on half of a page or more and coloured
   fixed-width code do not count. Circles and ticks drawn by hand are not seen, and
   scanned pages go through Tesseract as in `studio ocr`, without marks;
2. has the generator transcribe each document into items: choice, true/false and short
   questions, construction tasks ("izgradite parser", "konstruirajte automat") and
   fragments that cannot be asked ("onaj zadatak s ..."). Many papers were written from
   memory, so the stem is corrected fully (diacritics, spelling, grammar); the text as
   printed is kept in `original` and shown in review. It also names the unit of each item,
   and the studio flags `unit_uncertain` when another unit's slides match the question
   clearly better (BM25 over slide pages). Three rules do not depend on the model: an
   answer written after a question ("... ? Točno", "(netočno)") is removed from the stem and
   becomes the key of a true/false question; a word the course's slides write with
   diacritics gets them back (a word the slides write both ways is left alone); and long
   words that appear nowhere on the slides are listed in an `exam_unknown_terms` flag
   (a hint for one or two words, a warning for three or more), so a misremembered or
   invented term is seen in review (`cleanup.py`). Changing the extraction prompt rereads
   every paper on the next `studio exams`;
3. merges the same question from several papers into one that lists every appearance,
   preferring a version with options and a marked key;
4. sets the key: from the marking when the document marks its answers (most of
   its choice questions have some but not all options marked); otherwise the generator
   decides it from the unit's best-matching slide pages, or leaves the question out
   when they do not decide it. Either way it writes the explanation and quotes the page
   that supports the key; `exam_key_disputed` means the slides point elsewhere than the
   marked key;
5. adds the questions to their units' `questions.json` with an `origin` (window 0,
   ids `<unit>-x<hash of the stem>`, options in the paper's order). Generation keeps
   them when it reruns.

Construction tasks are not imported (the application cannot grade them); they are
listed per unit in `build/exams/tasks.md`. `build/exams/report.json` counts items per
document and lists what was left out and why. Transcriptions and keys are cached, so a
rerun sends only what changed or failed. Then run `studio verify` and `studio check`
as for generated questions, and review: the page shows where each exam question was
asked and its original text.

## Verifying

`studio verify` sends each valid question to the verifier model (a different family from
the generator) **without its key**, with the text of the one page it cites, at most
`[verification] questions_per_call` (6) questions per request. The verifier answers as a
student who has only that page would, says when the page does not settle the answer,
and may name a problem (two defensible answers, an ambiguous stem, a contradiction with
the page, a flattened exponent). The studio compares its answer with the key
deterministically; numbers go through the application's own parser and tolerance rule.
Short answers are the exception: the verifier sees the reference answer and judges
whether the page supports it. Tables, circuits and timing diagrams are shown as their
layout without the key; the verifier fills in every blank and the studio grades its
answer with the application's own rule (all cells or segments, or any circuit with the
key's outputs).

As with generation, unchanged units are not resent and a rerun repeats only failed
batches; a batch where the verifier skipped a question counts as failed. Run
`studio check` afterwards to merge the verifier's findings into `checks.json`.

`studio calibrate` reports, without any request, how many deliberately wrong keys the
verifier would have caught: for each objective question it derives a wrong key (true
and false swapped, another option for multiple choice, one option flipped for multiple
select) and counts it caught unless the verifier's blind answer equals exactly that
wrong key with no named problem. This is only valid because the verifier never sees
objective keys. Agreement between two models is still not proof: review stays the gate.

## Reviewing

`studio review` starts a local server on 127.0.0.1 (any free port, or `--port`) and opens
the page in the browser (`--no-browser` only prints the address). Per unit it lists the
questions with flagged ones first; for each it shows the stem, options with the key
marked in words, the explanation, every flag, the verifier's blind answer and reason,
and the cited page with the quote highlighted.

Keys: `j`/`k` next/previous, `a` accept, `r` reject (with the optional note typed in the
note field), `e` edit, `u` undo the decision, `Esc` leave the editor. An edit is checked
with the application's import schema; saving it accepts the edited version. In the editor
a choice, multiple-select, true/false or short-answer question can be switched to any of
these types (what was typed for each is kept while switching), and a choice question can
have options added or removed (2 to 6). The other types (table, circuit, waveform, numeric)
keep their type. A question that fails the import schema can only be accepted by editing.

Decisions are saved at once to `review.json` and are tied to a hash of the generated
content: if a unit is regenerated, a decision never carries over to different text.
A damaged `review.json` stops the studio instead of being replaced.

Unflagged questions are sampled. After at least a fifth of them (minimum three) have
been reviewed one by one with none rejected, "accept the remaining unflagged" accepts
the rest, marked as bulk decisions. A rejection in the sample means the checks miss a
problem in this unit, so bulk acceptance stays off and each question needs a look.

The server only answers on 127.0.0.1, checks the Host header (against DNS rebinding),
requires the random token from the printed address on every API call and sends a
strict Content-Security-Policy. The page loads nothing from the internet and inserts
generated text only as text, never as HTML.

## Speed

Requests to ZDR endpoints take 30 seconds to several minutes, so a stage can handle
several units at once: `parallel = 4` under `[stages.generate]` or `[stages.verify]`
(requests within a unit stay in order). `ignore_providers = ["Crusoe"]` makes OpenRouter
skip a provider; on 4 November Crusoe wrote up to 16 000 tokens for eight questions where
others wrote about 2 500, and was truncated. Progress lines appear as each unit
finishes.

## Publishing and pushing

`studio publish` writes one import file per unit with the accepted questions only, and
refuses to write anything if a unit's file would fail the application's import schema
(for example two accepted questions with the same stem). A unit with nothing accepted
loses its earlier file. The files can be imported by hand in the question bank, one
unit at a time.

`studio cycles` creates the exam cycles of `course.yaml` in the application. Besides `name` and `units` a
cycle needs `academic_year` (`2026/27`) and `kind` (`MIDTERM`, `FINAL`, `FULL_EXAM`, `LAB` or `QUIZ`), and may
have `starts_on` and `ends_on`; one without them is skipped, and one the application already has (same year
and name) is left alone. Run it after `push --create-units`, because it needs the units.

`studio push` does the import through the application's API instead. It needs an
`[app]` table in `studio.toml` (API address, the frontend origin the API trusts,
course id, owner email); the password is read from `EXAMPREP_PASSWORD` (or the variable
named by `password_env`) or typed when asked, and never stored. Where the application signs
in with Google only, the same variable or prompt takes the value of the `examprep_session`
cookie from a browser signed in as the owner (F12, Application, Cookies, on the application's
address); it works for up to four hours and gives full access to the account, so treat it like
the password. Per unit it imports only
accepted questions not pushed before, so pushing again after reviewing more questions
never duplicates the bank. Each unit is linked to the application's course unit named in
`app_unit` in `course.yaml`, or else to the one active unit with the same title
(ignoring case, diacritics and punctuation); `app_title` names that unit when it should differ from the
studio unit's `title`, and units that share an `app_title` share one course unit. Use it to generate a long
lecture in parts ("Sintaksna analiza (1/3)" ... "(3/3)") and still show students one unit; otherwise the push stops before importing
anything and lists the units to choose from. With `--approve`, the imported questions
are approved in batches of 50, which works for an owner who is also a faculty
moderator; anyone else gets drafts and a note. With `--create-units`, a unit that has no
active course unit with its title (and no `app_unit`) is first created in the application
with that title, appended in `course.yaml` order; only the course owner can do that, and
the course allows at most 50 units. Run it for all units, not with `--unit`, so the new
units follow the course order. A wrong `app_unit` or two units with the same title still
stop the push, they never create another unit. API addresses must be https, except on
localhost.

Imported questions get the application's `USER` source and no source links, as for any
quiz import; the cited pages stay in `out/manifest.json`.

## Checks

`studio check` flags, it never fixes. `error` means the question cannot be imported as
it is, `warn` needs a careful look in review, `info` is a hint.

One decision is made for you: an undecided question at least 95 % alike to another, with
the same right answer, is rejected with the note "duplikat od ..." (a bulk decision that
review can undo). The other is a question of the bank, an accepted one, or an earlier one
in `course.yaml` order that was not rejected. Questions without a comparable key (tables,
circuits, timing diagrams) and decided questions are never rejected this way.

`studio bank` signs in as `studio push` does and saves the application's course questions
in `build/app-bank.json`; `studio check` then compares with them too. Questions this
studio pushed, and archived or rejected ones, are left out. Run it again before checking
a new batch, since the file is a snapshot.

| Check | Severity |
| --- | --- |
| Fails the application's import schema | error |
| Cites a label that was not in its window | error |
| Quote not found on the cited page (fuzzy: case, diacritics, OCR `■`, LaTeX commands and `...` joins are tolerated) / found only partly / too short | warn / info / warn |
| Same or nearly the same stem (85 % alike or more) as another question of the course, of the existing bank (`[checks] existing`) or of the application (`studio bank`); the flag quotes the other question | warn |
| Stem, option, explanation or reference answer mentions the source, slides or lecture, which students never see (`studio rewrite` fixes it) | error |
| Explanation names an option by letter or position, which shuffling breaks | warn |
| "All/none of the above" option; two options nearly identical | warn |
| Negated stem; key clearly the longest option; no explanation | info |
| Table or circuit key contradicts its `expr` / `expr` cannot be read or names other variables | warn / info |
| Verifier answered differently from the key; found the question not answerable from its page; named a problem | warn |
| Verifier agreed with low confidence | info |
| Exam question: unit uncertain; the slides point to another key than the marked one; the key request saw a problem or failed | warn |
| Unit: failed or uncovered window | error / warn |
| Unit: a verifier batch failed | warn |
| Unit: fewer questions of a type than the blueprint; true/false share outside 30–70 %; the key in one position for over half the multiple-choice items; the key the longest in 40 % or more; one difficulty for all | warn |

Checks cannot see wrong facts that the page text itself carries. PDF text extraction
loses superscripts, so "2^40" on a slide reads "240" and a question built on it is
wrong although its quote matches. The verifier prompt warns about flattened exponents;
the reviewer remains the last line.

## Providers

Every AI stage uses an OpenAI-compatible `/v1/chat/completions` endpoint with strict
`json_schema` output, temperature 0, no proxies, no redirects and no automatic retries.
On OpenRouter it also sends `provider.require_parameters`, so a request is not routed to
an endpoint that ignores the schema. The key comes from the environment variable named
by `api_key_env` (`OPENROUTER_API_KEY` by default).

Generator and verifier must be different model families (the vendor prefix of the model
id); the configuration is rejected otherwise. Defaults: `deepseek/deepseek-v4-flash`
generates, `qwen/qwen3.8-27b` verifies. Both have zero-data-retention (ZDR) endpoints
with structured output, which matters when the OpenRouter account enforces ZDR. Such an
account rejects a model without ZDR endpoints with `NO_COMPATIBLE_ENDPOINT`;
`https://openrouter.ai/api/v1/endpoints/zdr` lists the eligible ones.

### Claude through Claude Code

A stage can use Claude through the `claude` command that is signed in on this machine,
without an API key:

```toml
[providers.claude]
type = "claude-code"

[stages.generate]
provider = "claude"
model = "anthropic/claude-sonnet-5-6"
effort = "medium"          # low, medium, high, xhigh or max
max_output_tokens = 32768  # reasoning counts toward it
timeout_seconds = 600
parallel = 2

[stages.verify]
provider = "claude"
model = "anthropic/claude-opus-5-6"
effort = "medium"
max_output_tokens = 32768
timeout_seconds = 600
parallel = 2
```

Calls run without tools, files or personal settings and count toward the usage limits of
the Claude plan; `ANTHROPIC_API_KEY` is ignored so nothing is billed to an API account.
`cost_usd` in `calls.jsonl` is then the API list price, for comparison only. When a limit
is reached the call fails and a rerun later requests only what is missing. Claude may do both
stages only with two different models; they still share more blind spots than two vendors
do, so the owner's review matters more.

## Checks

```sh
ruff format --check . && ruff check . && mypy studio && pytest
```

Tests build small PDFs in memory and mock HTTP; they never call a provider. CI runs the
same commands in the `studio` job.

# ExamPrep

ExamPrep is a local-first university exam preparation platform for FER students. Students
can [discover and join faculty courses](docs/FRONTEND.md#your-courses-and-course-enrolment),
upload and browse PDF materials, write and submit private Question Bank drafts, and
practice by course unit, by exam scope (midterm, final, exam term) or on past exam papers.
Questions are multiple-choice, true/false, short-answer, numeric, multiple-select and matching, with
deterministic grading, immediate or end-of-session feedback, mistakes, favorites, due-only
review, an exam readiness estimate and learning progress. Students report approved
questions and suggest reviewed corrections. Faculty moderators review contributions,
reports and edit suggestions across courses; course owners manage units, exam scopes,
past papers and item analysis. The interface is Croatian only. See
[frontend journeys](docs/FRONTEND.md), [community moderation](docs/COMMUNITY.md) and
[practice rules](docs/PRACTICE.md); [PRODUCT.md](PRODUCT.md) and [DESIGN.md](DESIGN.md)
describe the product and its visual system.

See the [roadmap](docs/ROADMAP.md) for what is implemented and what is planned: hosted
pilot verification, material-based practice, pilot evaluation, and later optional AI
grading. The app itself runs no AI. Milestones have dependencies and completion criteria.
Course content is prepared offline with the [Content Studio](docs/CONTENT_STUDIO.md) (`tools/studio`).

Optional [external AI quiz import](docs/QUIZ_IMPORT.md) accepts versioned JSON as drafts
for human review.

The frontend is hosted on Vercel and the backend on managed infrastructure with
PostgreSQL/pgvector. Follow [the staging guide](docs/STAGING.md) for required
environment variables, Secure/SameSite cookies, explicit origin/CSRF protection, storage,
migrations, smoke tests and recovery (written for Railway). To host the backend on Azure Container Apps (paid from the Azure for Students
credit), see [DEPLOY_CONTAINER_APPS.md](docs/DEPLOY_CONTAINER_APPS.md).

Stack: Next.js / TypeScript / Tailwind CSS (shadcn/ui-ready), FastAPI / Pydantic /
SQLAlchemy 2 / Alembic, PostgreSQL 17 with pgvector, Docker Compose and GitHub Actions.

## Start with Docker

Install Docker Engine/Desktop with Compose v2 or newer, and start the Docker daemon.
From the repository root:

```sh
cp .env.example .env
docker compose up --build -d --wait
```

In PowerShell, `Copy-Item .env.example .env` does the same as `cp`.
Open http://localhost:3000: register or log in, then create a course.
Select a course, choose a PDF under Study materials, and click Upload PDF. Open
the material row to inspect its status, extracted text and section/chunk counts.
API docs: http://localhost:8000/docs.

```sh
curl http://localhost:8000/health
curl http://localhost:8000/health/db
docker compose exec db psql -U examprep -d examprep -c "SELECT extname FROM pg_extension WHERE extname='vector';"
docker compose logs -f
docker compose down
```

In Windows PowerShell use `curl.exe` for these commands. Database data persists in
a named volume across stops. The backend runs `alembic upgrade head` before startup.
Compose uses the `db` hostname internally; the browser uses `NEXT_PUBLIC_API_URL`
(default `http://localhost:8000`). Compose derives its database URL from the
`POSTGRES_*` variables; the root `DATABASE_URL` is for running Python on the host.
The sample database credentials are local development defaults only. Use URL-safe
credentials or percent-encode credentials when constructing a database URL.
Ports 3000, 8000 and 5432 must be free. Services bind to localhost.
Run `docker compose up --build -d --wait` again after editing application sources;
this simple Compose setup copies sources into images rather than bind-mounting them.

## Run applications outside Docker

Prerequisites: Python 3.12+ and Node.js 24 LTS with npm. PostgreSQL 17 with pgvector
can run natively, or use just the database container:

```sh
cp .env.example .env
docker compose up -d db
python -m venv backend/.venv
```

Activate the environment (repository root):

```sh
# Linux/macOS
source backend/.venv/bin/activate
# PowerShell
.\backend\.venv\Scripts\Activate.ps1
```

Start the backend in this terminal:

```sh
cd backend
python -m pip install -c requirements.txt -e ".[dev]"
python -m alembic upgrade head
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

In another terminal, from the repository root:

```sh
cd frontend
npm ci
npm run dev
```

The frontend defaults to `http://localhost:8000`. For a custom API origin, create
`frontend/.env.local` containing `NEXT_PUBLIC_API_URL=http://localhost:8000` with
your chosen URL and restart Next.js. Set `FRONTEND_URL` in root `.env` to the exact
browser origin to allow CORS. Backend settings read root `.env` when started in
`backend/`; shell environment variables override the file. Public Next.js variables
are embedded during production builds, so rebuild after changing them.
For a production frontend build use `npm run build` then `npm start`.

## Checks

With the backend virtual environment activated, from `backend/`:

```sh
python -m ruff format --check .
python -m ruff check .
python -m mypy app
python -m pytest
python -m alembic upgrade head
```

Run the real PostgreSQL integration tests after migrating a disposable test database.
Set DATABASE_URL to that database before migrations/tests: fixtures truncate
application tables. Do not use a database containing data you need.

```sh
# Linux/macOS
RUN_DB_TESTS=1 python -m pytest
# PowerShell
$env:RUN_DB_TESTS="1"
python -m pytest
```

Without `RUN_DB_TESTS=1`, PostgreSQL integration tests are explicitly skipped;
unit tests cover health, extraction, section parsing, chunking and upload limits. CI runs
integration tests against PostgreSQL/pgvector and exercises migration rollback.

### Library versions

`backend/requirements.txt` holds the exact version of every backend library, for Python 3.12 on
Linux. CI and the deployed image install those, so a deploy never brings in a version that CI did
not test. `pyproject.toml` keeps the ranges we accept. After changing a dependency there, and every
month or two for security fixes, write the file again and open a PR so CI tests the new versions:

```sh
docker run --rm -v "$PWD/backend:/src:ro" python:3.12-slim sh -c \
  "cd /tmp && cp /src/pyproject.toml . && mkdir app && pip install -q '.[dev]' && pip freeze --exclude examprep-backend" \
  > backend/requirements.txt
```

From `frontend/`:

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e # after starting and seeding the disposable Compose E2E stack
```

See [browser acceptance setup](docs/E2E.md) for the guarded seed, isolated Compose
commands and Chromium installation.

From the root: `docker compose config --quiet`. If GNU Make is installed,
`make up`, `make down`, `make backend-check`, `make frontend-check`, and
`make migrate` wrap the commands above (activate the Python environment first).
CI runs backend, Content Studio (`tools/studio`), frontend, Compose smoke and browser
acceptance checks on pushes and pull requests.

## Repository

Material storage defaults to `backend/data/materials` for host development and a
named Docker volume for Compose. Configure upload/chunk limits in `.env`; defaults
are 20 MiB, 2500 characters per chunk and 250 characters overlap. See
[material processing](docs/MATERIALS.md) for storage paths, failure behavior,
security limits and exact test instructions.

- `frontend/`: the Next.js student, owner and moderator UI.
- `backend/`: API routes, services, database configuration, migrations and tests.
- `tools/studio/`: the Content Studio CLI that turns course PDFs into reviewed questions
  ([docs/CONTENT_STUDIO.md](docs/CONTENT_STUDIO.md), [tools/studio/README.md](tools/studio/README.md)).
- `infra/`: PostgreSQL initialization.
- `deploy/`: the Azure Container Apps deployment template (`aca/`).
- [PRODUCT.md](PRODUCT.md) and [DESIGN.md](DESIGN.md): product facts and the "Kviz" visual system.
- `AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md`: rules for coding agents.
- `docs/ARCHITECTURE.md`: service boundaries and configuration.
- `docs/DATABASE.md`: infrastructure and migrations.
- `docs/API.md`: authentication, course, question, unit, scope and paper endpoint contracts
  (practice endpoints are in `docs/PRACTICE.md`).
- [docs/PILOT_METRICS.md](docs/PILOT_METRICS.md): aggregate SQL for the pilot evaluation.
- [docs/COURSE_UNITS.md](docs/COURSE_UNITS.md): ordered course units (cjeline) and question-unit links.
- [docs/PAST_EXAMS.md](docs/PAST_EXAMS.md): past exam papers, their items and publishing.
- [docs/ROADMAP.md](docs/ROADMAP.md): canonical future roadmap, milestone dependencies,
  acceptance criteria, and verification rules.
- `docs/PRODUCT_VISION.md`: original Croatian product vision, preserved as historical
  planning; its roadmap numbering and tentative stack do not define issue #1 scope.

## Question bank and human review

Select a course and **Open question bank**. Any joined member can **Create question** as
a private USER draft, then edit it and submit it for review. A different faculty moderator approves or rejects it with a reason; editing
rejected content returns it to DRAFT. Approved content accepts moderated edit
suggestions or archival, and archived content cannot be reopened. AI never approves.
Members see their own private questions and the answer-free approved questions of
others. JSON import remains available for bulk contributions. Quiz-taking and
deterministic grading are described in [practice rules](docs/PRACTICE.md). For the
lifecycle, API, transactions and limits, see [docs/QUESTIONS.md](docs/QUESTIONS.md) and
[community moderation](docs/COMMUNITY.md).

For migration rollback verification, set `DATABASE_URL` to a **disposable** PostgreSQL
database and run from `backend/` with the virtual environment activated:

```sh
python -m alembic upgrade head
python -m alembic downgrade base
python -m alembic upgrade head
```

This removes test data and re-creates all tables and pgvector. Do not run the
downgrade or truncating integration suite against your normal study database.

Licensed under the MIT License; see [LICENSE](LICENSE).

"""`studio push`: import accepted questions into the application through its own API.

Signs in as the course owner (with the password or, where the application offers only
Google sign-in, the session cookie copied from the browser; either is asked for or read
from an environment variable, and never stored), then per unit imports the accepted
questions that have not been pushed before, linked to the matching course unit, and with
`--approve` approves them in batches of 50. That last step works for an owner who is also a
faculty moderator, the rule the application already has; anyone else gets drafts.

`out/pushed-<course>.json` records every pushed question by a hash of its final
content, so pushing again after more questions were accepted sends only the new ones
and never duplicates the bank. The import uses the same `quiz-import-v2` document that
`studio publish` writes, validated with the application's schema before it is sent.
"""

import json
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Literal

import httpx
from pydantic import BaseModel, ConfigDict, ValidationError

from studio.appschema import import_error, question_module
from studio.checks import answer_key, app_bank_path
from studio.config import App, StudioError
from studio.course import CourseFile, Unit
from studio.publish import Accepted, import_document, out_dir, unit_decisions
from studio.review import content_hash
from studio.sources import fold
from studio.store import write_json

APPROVE_BATCH = 50
SESSION_COOKIE = "examprep_session"


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PushedQuestion(Strict):
    id: str
    content_hash: str
    app_id: str


class PushRecord(Strict):
    unit: str
    app_unit: str | None
    pushed_at: str
    questions: list[PushedQuestion]
    approved: int


class Ledger(Strict):
    version: Literal["studio-push-v1"]
    api_url: str
    course_id: str
    pushes: list[PushRecord]

    def pushed(self, unit_id: str) -> set[str]:
        return {q.content_hash for p in self.pushes if p.unit == unit_id for q in p.questions}


@dataclass(frozen=True)
class PushPlan:
    unit: Unit
    new: list[Accepted]
    already: int


@dataclass(frozen=True)
class PushResult:
    unit: Unit
    imported: int
    approved: int
    app_unit: str | None
    note: str | None = None
    # True when the application unit was created by this push (`--create-units`).
    created_unit: bool = False


PAGE = 50
MAX_OFFSET = 10_000  # the API's limit on `offset`


def ledger_path(studio_dir: Path, app: App) -> Path:
    return out_dir(studio_dir) / f"pushed-{app.course_id}.json"


def load_ledger(studio_dir: Path, app: App) -> Ledger:
    path = ledger_path(studio_dir, app)
    if not path.is_file():
        return Ledger(
            version="studio-push-v1", api_url=app.api_url, course_id=app.course_id, pushes=[]
        )
    try:
        return Ledger.model_validate_json(path.read_text(encoding="utf-8"))
    except (OSError, ValidationError, ValueError):
        raise StudioError(f"{path} cannot be read; fix or move it before pushing again") from None


def plan(studio_dir: Path, app: App, units: list[Unit]) -> list[PushPlan]:
    ledger = load_ledger(studio_dir, app)
    plans = []
    for unit in units:
        decisions = unit_decisions(studio_dir, unit.id)
        if decisions is None:
            continue
        done = ledger.pushed(unit.id)
        new = [a for a in decisions.accepted if content_hash(a.content) not in done]
        plans.append(PushPlan(unit, new, len(decisions.accepted) - len(new)))
    return plans


class AppClient:
    """A signed-in session against the ExamPrep API."""

    def __init__(self, app: App, transport: httpx.BaseTransport | None = None) -> None:
        self.app = app
        self.client = httpx.Client(
            base_url=app.api_url,
            transport=transport,
            timeout=60,
            trust_env=False,
            follow_redirects=False,
            headers={"Origin": app.origin, "User-Agent": "examprep-studio"},
        )

    def close(self) -> None:
        self.client.close()

    def _check(self, response: httpx.Response, what: str) -> Any:
        if response.is_success:
            return response.json() if response.content else None
        try:
            detail = response.json().get("detail")
        except (ValueError, AttributeError):
            detail = None
        text = detail if isinstance(detail, str) else response.reason_phrase
        raise StudioError(f"{what} failed: HTTP {response.status_code} {text}")

    def _send(self, method: str, path: str, what: str, **kwargs: Any) -> Any:
        try:
            response = self.client.request(method, path, **kwargs)
        except httpx.HTTPError as exc:
            raise StudioError(f"{what} failed: {type(exc).__name__}") from None
        return self._check(response, what)

    def login(self, credential: Callable[[bool], str]) -> None:
        """Sign in with what `credential` returns: the password when the application accepts
        passwords (it is called with True), otherwise the value of a browser's session cookie."""
        config = self._send("GET", "/auth/config", "reading the sign-in methods")
        if config["password_login"]:
            body = {"email": self.app.email, "password": credential(True)}
            self._send("POST", "/auth/login", "sign-in", json=body)
        else:
            self.client.cookies.set(SESSION_COOKIE, credential(False).strip())
            self._send("GET", "/auth/me", "sign-in with the session cookie")

    def questions(self) -> list[dict[str, Any]]:
        """Every question of the course the signed-in user may see, 50 per request."""
        found: list[dict[str, Any]] = []
        while True:
            page = self._send(
                "GET",
                f"/courses/{self.app.course_id}/questions",
                "listing course questions",
                params={"limit": PAGE, "offset": len(found)},
            )
            found += page
            if len(page) < PAGE or len(found) > MAX_OFFSET:
                return found

    def units(self) -> list[dict[str, Any]]:
        found = self._send("GET", f"/courses/{self.app.course_id}/units", "listing course units")
        return list(found or [])

    def create_unit(self, title: str) -> dict[str, Any]:
        """A new course unit, appended after the existing ones (the course owner only)."""
        created = self._send(
            "POST", f"/courses/{self.app.course_id}/units", "creating a unit", json={"title": title}
        )
        return dict(created or {})

    def exam_scopes(self) -> list[dict[str, Any]]:
        path = f"/courses/{self.app.course_id}/exam-scopes"
        return list(self._send("GET", path, "listing exam cycles") or [])

    def create_exam_scope(self, body: dict[str, Any]) -> None:
        path = f"/courses/{self.app.course_id}/exam-scopes"
        self._send("POST", path, f"creating exam cycle {body['name']}", json=body)

    def import_questions(self, document: dict[str, object], unit_id: str | None) -> list[Any]:
        result = self._send(
            "POST",
            f"/courses/{self.app.course_id}/questions/import",
            "import",
            params={"unit_ids": [unit_id]} if unit_id else None,
            content=json.dumps(document, ensure_ascii=False).encode(),
            headers={"Content-Type": "application/json"},
        )
        return list(result or [])

    def approve(self, question_ids: list[str]) -> int:
        changed = 0
        for start in range(0, len(question_ids), APPROVE_BATCH):
            result = self._send(
                "POST",
                f"/courses/{self.app.course_id}/questions/transition",
                "approval",
                json={
                    "question_ids": question_ids[start : start + APPROVE_BATCH],
                    "action": "approve",
                },
            )
            changed += int(result.get("changed", 0)) if isinstance(result, dict) else 0
        return changed


def match_unit(unit: Unit, app_units: list[dict[str, Any]]) -> str:
    """The application unit for a studio unit: `app_unit` in course.yaml, or a unique title."""
    active = [u for u in app_units if not u.get("is_archived")]
    listing = "; ".join(f"{u['id']} {u.get('title', '')}" for u in active) or "none"
    if unit.app_unit:
        if any(str(u["id"]).lower() == unit.app_unit.lower() for u in active):
            return unit.app_unit
        raise StudioError(
            f"unit {unit.id}: app_unit {unit.app_unit} is not an active unit ({listing})"
        )
    same = [u for u in active if fold(str(u.get("title", ""))) == fold(unit.app_name)]
    if len(same) == 1:
        return str(same[0]["id"])
    raise StudioError(
        f"unit {unit.id} ({unit.app_name}): no single application unit with this title; "
        f"set app_unit in course.yaml to one of: {listing}"
    )


def needs_app_unit(unit: Unit, app_units: list[dict[str, Any]]) -> bool:
    """True when the course has no active unit with this unit's title and none was chosen by hand.

    An `app_unit` that does not match, or several units with the same title, are mistakes to
    report (by `match_unit`), never reasons to create one more.
    """
    if unit.app_unit:
        return False
    active = [u for u in app_units if not u.get("is_archived")]
    return not any(fold(str(u.get("title", ""))) == fold(unit.app_name) for u in active)


def create_missing_units(
    client: AppClient, units: list[Unit], app_units: list[dict[str, Any]]
) -> tuple[list[dict[str, Any]], list[Unit]]:
    """Creates the application units the studio units lack, in course order.

    Returns the application's units after creating, and the studio units that were created.
    """
    found = list(app_units)
    created: list[Unit] = []
    for unit in units:
        if needs_app_unit(unit, found):
            found.append(client.create_unit(unit.app_name))
            created.append(unit)
    return found, created


def map_imported(sent: list[Accepted], imported: list[Any]) -> list[PushedQuestion]:
    """Pair imported questions with what was sent by the application's own duplicate key, which is
    unique per import. Stems alone are not: table questions may share one."""

    def key(question: dict[str, Any]) -> str:
        return str(question_module().stem_key(SimpleNamespace(**{"expr": None} | question)))

    ids = {key(q): str(q["id"]) for q in imported}
    pushed = []
    for question in sent:
        app_id = ids.get(key(question.content))
        if app_id:
            pushed.append(
                PushedQuestion(
                    id=question.id, content_hash=content_hash(question.content), app_id=app_id
                )
            )
    return pushed


def bank_entry(question: dict[str, Any]) -> dict[str, str]:
    """An application question as the checks compare it: label, stem and key."""
    content = {
        "type": question["type"],
        "options": question.get("options") or [],
        "correct_answer": question.get("correct_boolean"),
        "correct_value": question.get("correct_value"),
        "reference_answer": question.get("reference_answer"),
    }
    label = f"app {str(question.get('status', '')).lower()} {str(question['id'])[:8]}"
    return {"label": label, "text": str(question["stem"]), "key": answer_key(content)}


def fetch_bank(
    studio_dir: Path,
    app: App,
    credential: Callable[[bool], str],
    transport: httpx.BaseTransport | None = None,
) -> tuple[int, int]:
    """Save the application's questions for `studio check`; returns (saved, skipped as ours).

    Questions this studio pushed are left out, or each would match itself; archived and
    rejected ones are not in the bank students see.
    """
    ours = {q.app_id for p in load_ledger(studio_dir, app).pushes for q in p.questions}
    client = AppClient(app, transport)
    try:
        client.login(credential)
        questions = client.questions()
    finally:
        client.close()
    live = [q for q in questions if q.get("status") not in ("ARCHIVED", "REJECTED")]
    entries = [bank_entry(q) for q in live if str(q["id"]) not in ours]
    write_json(
        app_bank_path(studio_dir),
        {
            "api_url": app.api_url,
            "course_id": app.course_id,
            "fetched_at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "questions": entries,
        },
    )
    return len(entries), len(live) - len(entries)


def push(
    studio_dir: Path,
    app: App,
    units: list[Unit],
    credential: Callable[[bool], str],
    *,
    approve: bool,
    create_units: bool = False,
    transport: httpx.BaseTransport | None = None,
) -> list[PushResult]:
    plans = [p for p in plan(studio_dir, app, units) if p.new]
    for p in plans:
        if error := import_error(import_document(p.new)):
            raise StudioError(f"unit {p.unit.id}: {error}; run `studio publish` to see the file")
    if not plans:
        return []

    ledger = load_ledger(studio_dir, app)
    results = []
    client = AppClient(app, transport)
    try:
        client.login(credential)
        app_units = client.units()
        created_ids: set[str] = set()
        if create_units:
            # Every unit with something to push, in course order, so the new units line up with it.
            app_units, created = create_missing_units(client, [p.unit for p in plans], app_units)
            created_ids = {unit.id for unit in created}
        targets = {p.unit.id: match_unit(p.unit, app_units) for p in plans}
        for p in plans:
            imported = client.import_questions(import_document(p.new), targets[p.unit.id])
            pushed = map_imported(p.new, imported)
            record = PushRecord(
                unit=p.unit.id,
                app_unit=targets[p.unit.id],
                pushed_at=datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
                questions=pushed,
                approved=0,
            )
            ledger.pushes.append(record)
            # Recorded before approval, so a failed approval never leads to a second import.
            write_json(ledger_path(studio_dir, app), ledger)
            note = None
            if len(pushed) != len(p.new):
                note = f"{len(p.new) - len(pushed)} imported questions could not be matched"
            if approve and pushed:
                try:
                    record.approved = client.approve([q.app_id for q in pushed])
                except StudioError as exc:
                    note = f"imported as drafts; {exc}"
                write_json(ledger_path(studio_dir, app), ledger)
            results.append(
                PushResult(
                    p.unit,
                    len(pushed),
                    record.approved,
                    targets[p.unit.id],
                    note,
                    created_unit=p.unit.id in created_ids,
                )
            )
    finally:
        client.close()
    return results


def push_cycles(
    app: App,
    course: CourseFile,
    credential: Callable[[bool], str],
    *,
    transport: httpx.BaseTransport | None = None,
) -> list[str]:
    """Create the exam cycles of course.yaml that the application lacks; one line per cycle.

    A cycle with the same academic year and name is left as it is in the application.
    """
    ready = [c for c in course.exam_cycles if c.academic_year and c.kind]
    lines = [
        f"{c.name}: skipped, add academic_year and kind in course.yaml"
        for c in course.exam_cycles
        if c not in ready
    ]
    if not ready:
        return lines
    units = {unit.id: unit for unit in course.units}
    client = AppClient(app, transport)
    try:
        client.login(credential)
        app_units = client.units()
        existing = {(s["academic_year"], fold(str(s["name"]))) for s in client.exam_scopes()}
        # Every unit is matched before anything is created; units may share one application unit.
        targets = [
            list(dict.fromkeys(match_unit(units[u], app_units) for u in c.units)) for c in ready
        ]
        for cycle, unit_ids in zip(ready, targets, strict=True):
            if (cycle.academic_year, fold(cycle.name)) in existing:
                lines.append(f"{cycle.name} {cycle.academic_year}: already in the app")
                continue
            body = cycle.model_dump(mode="json", exclude={"units"}, exclude_none=True)
            client.create_exam_scope(body | {"unit_ids": unit_ids})
            lines.append(f"{cycle.name} {cycle.academic_year}: created, {len(unit_ids)} units")
    finally:
        client.close()
    return lines

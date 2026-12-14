"""Single-worker platform entry point; migrations are a separate release step."""

import os
import sys


def recover_uploads() -> None:
    """Uploads are read inside their own request, so one still unfinished when the server starts was
    cut off by a stop or a crash. FAILED lets its uploader delete it and try again."""
    from app.database import SessionLocal, engine
    from app.services.materials.service import fail_unfinished

    try:
        with SessionLocal() as db:
            count = fail_unfinished(db)
    except Exception as exc:
        print(f"Unfinished uploads were not checked: {type(exc).__name__}", file=sys.stderr)
    else:
        if count:
            print(f"Marked {count} unfinished uploads as failed.")
    engine.dispose()


def main() -> None:
    port = int(os.environ.get("PORT", "8000"))
    if not 1 <= port <= 65535:
        raise ValueError("PORT must be between 1 and 65535")
    recover_uploads()
    os.execv(
        sys.executable,
        [
            sys.executable,
            "-m",
            "uvicorn",
            "app.main:app",
            "--host",
            "0.0.0.0",
            "--port",
            str(port),
            "--no-access-log",
        ],
    )


if __name__ == "__main__":
    main()

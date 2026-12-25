"""Bound request bytes before Starlette or Pydantic can read an arbitrarily large body."""

import re

from starlette.exceptions import HTTPException
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.config import Settings

# Bounded multipart overhead; it also lets the import endpoint report its own, exact limit.
MARGIN_BYTES = 65536


class RequestBodyLimit:
    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] in ("GET", "HEAD", "OPTIONS"):
            await self.app(scope, receive, send)
            return
        settings = Settings()
        upload = re.fullmatch(r"/courses/[^/]+/materials", scope["path"])
        limit = MARGIN_BYTES + (
            settings.material_max_upload_bytes if upload else settings.question_import_max_bytes
        )
        headers = dict(scope["headers"])
        try:
            declared = int(headers.get(b"content-length", b"0"))
        except ValueError:
            await JSONResponse({"detail": "Invalid content length"}, status_code=400)(
                scope, receive, send
            )
            return
        if declared > limit:
            await JSONResponse({"detail": "Request exceeds the size limit"}, status_code=413)(
                scope, receive, send
            )
            return
        total = 0

        async def bounded_receive() -> Message:
            nonlocal total
            message = await receive()
            if message["type"] == "http.request":
                total += len(message.get("body", b""))
                if total > limit:
                    raise HTTPException(413, "Request exceeds the size limit")
            return message

        await self.app(scope, bounded_receive, send)

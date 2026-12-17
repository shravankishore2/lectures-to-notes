"""Request-size limits, enforced before FastAPI reads the body.

FastAPI parses (and spools to disk) a multipart body *before* it runs the auth dependency, so without this
an anonymous client could fill the disk through /upload and only then be told 401.
"""

from fastapi import HTTPException
from fastapi.responses import JSONResponse
from starlette.datastructures import Headers

from . import auth, config

MAX_JSON_BYTES = 1024 * 1024
MULTIPART_OVERHEAD = 64 * 1024


class BodyGuard:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] in ("GET", "HEAD", "OPTIONS"):
            return await self.app(scope, receive, send)

        headers = Headers(scope=scope)
        limit, label = MAX_JSON_BYTES, "Request is too large"
        try:
            if scope["path"].rstrip("/") == "/upload":
                limit = config.MAX_UPLOAD_MB * 1024 * 1024 + MULTIPART_OVERHEAD
                label = f"File exceeds {config.MAX_UPLOAD_MB} MB limit"
                auth.check_bearer(headers.get("authorization"))
            length = headers.get("content-length")
            if length and (not length.isdigit() or int(length) > limit):
                raise HTTPException(status_code=413, detail=label)
        except HTTPException as e:
            return await JSONResponse({"detail": e.detail}, status_code=e.status_code)(scope, receive, send)

        seen = 0

        async def counted():  # chunked requests carry no Content-Length, so count as it arrives
            nonlocal seen
            message = await receive()
            seen += len(message.get("body", b""))
            if seen > limit:
                raise HTTPException(status_code=413, detail=label)
            return message

        await self.app(scope, counted, send)

"""Static file handler that serves precompressed siblings of assets."""

# Copyright (c) Jupyter Development Team.
# Distributed under the terms of the Modified BSD License.

import mimetypes
from collections.abc import Coroutine
from typing import Any

from jupyter_server.auth.decorator import allow_unauthenticated
from jupyter_server.base.handlers import FileFindHandler

# Encodings in order of preference, mapped to the sibling file suffix
# produced by the build step.
_ENCODINGS = (("br", ".br"), ("gzip", ".gz"))


def _accepted_encodings(header: str) -> set[str]:
    """Parse an Accept-Encoding header into the set of accepted codings."""
    accepted = set()
    for part in header.split(","):
        token, _, params = part.partition(";")
        token = token.strip().lower()
        if not token:
            continue
        q = params.strip().lower()
        if q.startswith("q=0") and not q.startswith(("q=0.", "q=0,")):
            continue
        accepted.add(token)
    return accepted


class CompressedFileFindHandler(FileFindHandler):
    """A static file handler that prefers precompressed sibling files.

    When the build has produced a ``<asset>.br`` or ``<asset>.gz`` sibling of
    the requested file and the client accepts that encoding, the sibling is
    served with the appropriate ``Content-Encoding`` header instead of the
    uncompressed asset.
    """

    _content_encoding: str | None = None

    @allow_unauthenticated
    def get(self, path: str, include_body: bool = True) -> Coroutine[Any, Any, None]:
        self._content_encoding = None
        accepted = _accepted_encodings(self.request.headers.get("Accept-Encoding", ""))
        for encoding, suffix in _ENCODINGS:
            if encoding not in accepted:
                continue
            if self.get_absolute_path(self.root, path + suffix):
                self._content_encoding = encoding
                path = path + suffix
                break
        return super().get(path, include_body)

    def get_content_type(self) -> str:
        """Report the content type of the uncompressed asset."""
        if self._content_encoding and self.absolute_path:
            for _, suffix in _ENCODINGS:
                if self.absolute_path.endswith(suffix):
                    mime, _ = mimetypes.guess_type(self.absolute_path[: -len(suffix)])
                    if mime:
                        return mime
        return super().get_content_type()

    def set_extra_headers(self, path: str) -> None:
        """Add content negotiation headers."""
        super().set_extra_headers(path)
        if self._content_encoding:
            self.set_header("Content-Encoding", self._content_encoding)
        self.add_header("Vary", "Accept-Encoding")

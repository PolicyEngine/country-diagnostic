"""HTTP for the US sources.

- The User-Agent names PolicyEngine and, when the ``CONTACT_EMAIL``
  environment variable is set (a repo variable), the contact address. No
  address is written in code or configuration.
- ``key=`` and ``registrationkey`` values never reach logs, cache names or
  source details: :func:`redact` strips them.
- BLS needs POST; responses are cached under a hash of the request body
  (without the key), so a rerun inside ``max_age`` spends no BLS query.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import time
from urllib.parse import urlparse

import httpx

from ..http import Fetcher, FetchError
from .paths import US_CACHE_DIR

_KEY = re.compile(r"(?i)((?:^|[?&])(?:key|api_key|registrationkey)=)[^&]*")


def user_agent() -> str:
    contact = (os.environ.get("CONTACT_EMAIL") or "").strip()
    base = "PolicyEngine country-diagnostic (+https://policyengine.org"
    return f"{base}; {contact})" if contact else f"{base})"


def redact(url: str) -> str:
    """The URL with any key parameter's value removed."""
    return _KEY.sub(r"\1REDACTED", url)


class USFetcher(Fetcher):
    def __init__(self, cache_dir=US_CACHE_DIR, **kwargs):
        super().__init__(cache_dir=cache_dir, **kwargs)
        self.client.headers["User-Agent"] = user_agent()

    def _cache_path(self, url: str):
        # the key is not part of the cache name, so a key change reuses it
        return super()._cache_path(redact(url))

    def get_bytes(self, url: str, max_age: float | None = None) -> bytes:
        try:
            return super().get_bytes(url, max_age=max_age)
        except FetchError as error:
            raise FetchError(redact(str(error))) from None

    def post_cache_path(self, url: str, cache_body: dict):
        ident = json.dumps(cache_body, sort_keys=True)
        digest = hashlib.sha256((url + ident).encode()).hexdigest()[:24]
        return self.cache_dir / f"post-{digest}"

    def post_json(
        self,
        url: str,
        body: dict,
        cache_body: dict | None = None,
        max_age: float | None = None,
    ) -> dict:
        """POST JSON; cached under ``cache_body`` (the body without secrets)."""

        def parse(content: bytes) -> dict:
            try:
                return json.loads(content)
            except ValueError as error:
                raise FetchError(f"not JSON from POST {url}") from error

        path = self.post_cache_path(url, cache_body if cache_body is not None else body)
        return self._post(url, path, parse, max_age, json=body)

    def post_form(self, url: str, fields: dict, parse, max_age: float | None = None):
        """``parse(content)`` of the answer to a form POST. An answer that
        ``parse`` rejects with a FetchError is not cached."""
        path = self.post_cache_path(url, fields)
        return self._post(url, path, parse, max_age, data=fields)

    def _post(self, url: str, path, parse, max_age: float | None, **body):
        age_limit = self.max_age if max_age is None else max_age
        if path.exists() and (
            self.offline or time.time() - path.stat().st_mtime < age_limit
        ):
            return parse(path.read_bytes())
        if self.offline:
            raise FetchError(f"offline and not cached: POST {url}")
        host = urlparse(url).netloc
        delay = 2.0
        last_error = None
        for _ in range(self.retries):
            self._wait(host)
            try:
                response = self.client.post(url, **body)
            except httpx.HTTPError as error:
                last_error = f"{type(error).__name__}: {error}"
                time.sleep(delay)
                delay *= 2
                continue
            self.log.append({"url": url, "status": response.status_code})
            if response.status_code == 429 or response.status_code >= 500:
                last_error = f"HTTP {response.status_code}"
                time.sleep(delay)
                delay *= 2
                continue
            if response.status_code != 200:
                raise FetchError(f"HTTP {response.status_code} for POST {url}")
            data = parse(response.content)
            path.write_bytes(response.content)
            return data
        raise FetchError(f"{last_error} for POST {url} after {self.retries} tries")

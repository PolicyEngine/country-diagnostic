"""HTTP fetching with a per-host rate limit, backoff and a raw-file cache.

ONS rate-limits bursts (HTTP 429, Cloudflare error 1015), so every host gets
at most one request a second by default, and 429 or 5xx responses are
retried with exponential backoff. Raw responses go to ``pipeline/.cache``
(not committed) so a rerun within ``max_age`` seconds reads from disk.
"""

from __future__ import annotations

import hashlib
import json
import time
from pathlib import Path
from urllib.parse import urlparse

import httpx

from .paths import CACHE_DIR

USER_AGENT = (
    "Mozilla/5.0 (compatible; PolicyEngine-economy-tracker/0.1; "
    "+https://policyengine.org/economy-tracker/uk)"
)

MIN_INTERVAL = {
    "default": 1.0,
    "www.census.gov": 3.0,  # its robots.txt asks for a 3-second crawl delay
}


class FetchError(RuntimeError):
    """A source could not be fetched or did not look like what we expected."""


class Fetcher:
    def __init__(
        self,
        cache_dir: Path = CACHE_DIR,
        max_age: float = 3 * 3600,
        offline: bool = False,
        retries: int = 5,
    ):
        self.cache_dir = Path(cache_dir)
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.max_age = max_age
        self.offline = offline
        self.retries = retries
        self._last: dict[str, float] = {}
        self.client = httpx.Client(
            headers={"User-Agent": USER_AGENT},
            follow_redirects=True,
            timeout=httpx.Timeout(60.0, connect=20.0),
        )
        self.log: list[dict] = []

    def _cache_path(self, url: str) -> Path:
        digest = hashlib.sha256(url.encode()).hexdigest()[:24]
        return self.cache_dir / digest

    def _wait(self, host: str) -> None:
        interval = MIN_INTERVAL.get(host, MIN_INTERVAL["default"])
        last = self._last.get(host)
        if last is not None:
            delay = interval - (time.monotonic() - last)
            if delay > 0:
                time.sleep(delay)
        self._last[host] = time.monotonic()

    def get_bytes(self, url: str, max_age: float | None = None) -> bytes:
        path = self._cache_path(url)
        age_limit = self.max_age if max_age is None else max_age
        if path.exists() and (
            self.offline or time.time() - path.stat().st_mtime < age_limit
        ):
            return path.read_bytes()
        if self.offline:
            raise FetchError(f"offline and not cached: {url}")
        host = urlparse(url).netloc
        delay = 2.0
        last_error = None
        for _ in range(self.retries):
            self._wait(host)
            try:
                response = self.client.get(url)
            except httpx.HTTPError as error:
                last_error = f"{type(error).__name__}: {error}"
                time.sleep(delay)
                delay *= 2
                continue
            self.log.append({"url": url, "status": response.status_code})
            if response.status_code == 429 or response.status_code >= 500:
                last_error = f"HTTP {response.status_code}"
                retry_after = response.headers.get("retry-after")
                wait = float(retry_after) if (retry_after or "").isdigit() else delay
                time.sleep(min(wait, 60))
                delay *= 2
                continue
            if response.status_code != 200:
                raise FetchError(f"HTTP {response.status_code} for {url}")
            path.write_bytes(response.content)
            return response.content
        raise FetchError(f"{last_error} for {url} after {self.retries} tries")

    def get_json(self, url: str, max_age: float | None = None) -> dict:
        data = self.get_bytes(url, max_age=max_age)
        try:
            return json.loads(data)
        except json.JSONDecodeError as error:
            raise FetchError(f"not JSON from {url}: {data[:120]!r}") from error

    def get_text(self, url: str, max_age: float | None = None) -> str:
        return self.get_bytes(url, max_age=max_age).decode("utf-8-sig")

    def get_file(self, url: str, max_age: float | None = None) -> Path:
        """Download to the cache and return the path (for spreadsheets)."""
        self.get_bytes(url, max_age=max_age)
        return self._cache_path(url)

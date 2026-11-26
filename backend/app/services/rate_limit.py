"""Lightweight thread-safe sliding-window rate limiter for audio endpoints."""

from collections import defaultdict, deque
from threading import Lock
import time


class SlidingWindowRateLimiter:
    """Per-client sliding 60-second request limiter."""

    def __init__(self, requests_per_minute: int = 60) -> None:
        self.limit = requests_per_minute
        self._lock = Lock()
        self._buckets: dict[str, deque[float]] = defaultdict(deque)

    def allow(self, client_key: str) -> tuple[bool, int]:
        """Return (allowed, retry_after_seconds) for client_key."""
        if self.limit <= 0:
            return True, 0

        now = time.monotonic()
        cutoff = now - 60.0
        with self._lock:
            bucket = self._buckets[client_key]
            while bucket and bucket[0] < cutoff:
                bucket.popleft()
            if len(bucket) >= self.limit:
                retry_after = max(1, int(60.0 - (now - bucket[0])) + 1)
                return False, retry_after
            bucket.append(now)
            return True, 0

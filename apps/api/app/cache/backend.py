"""Cache backends.

``MemoryCache`` is used for local development and single-instance deployments. When
``AEROTRACK_REDIS_URL`` is set, ``RedisCache`` shares cached provider responses,
rate-limit counters and refresh locks between instances.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from typing import Any, Protocol

logger = logging.getLogger("aerotrack.cache")


class CacheBackend(Protocol):
    name: str

    async def get(self, key: str) -> bytes | None: ...
    async def set(self, key: str, value: bytes, ttl_seconds: float) -> None: ...
    async def delete(self, key: str) -> None: ...
    async def incr(self, key: str, ttl_seconds: int) -> int: ...
    async def acquire_lock(self, key: str, ttl_seconds: int) -> bool: ...
    async def release_lock(self, key: str) -> None: ...
    async def ping(self) -> bool: ...
    async def close(self) -> None: ...


class MemoryCache:
    name = "memory"

    def __init__(self, max_entries: int = 20_000) -> None:
        self._data: dict[str, tuple[float, bytes]] = {}
        self._counters: dict[str, tuple[float, int]] = {}
        self._max_entries = max_entries
        self._lock = asyncio.Lock()

    def _evict_if_needed(self) -> None:
        if len(self._data) <= self._max_entries:
            return
        now = time.monotonic()
        for key in [k for k, (exp, _) in self._data.items() if exp <= now]:
            self._data.pop(key, None)
        while len(self._data) > self._max_entries:
            self._data.pop(next(iter(self._data)))

    async def get(self, key: str) -> bytes | None:
        entry = self._data.get(key)
        if entry is None:
            # Counters are readable like any value, matching Redis INCR/GET semantics.
            counter = self._counters.get(key)
            if counter is not None and counter[0] > time.monotonic():
                return str(counter[1]).encode()
            return None
        expires_at, value = entry
        if expires_at <= time.monotonic():
            self._data.pop(key, None)
            return None
        return value

    async def set(self, key: str, value: bytes, ttl_seconds: float) -> None:
        self._data[key] = (time.monotonic() + ttl_seconds, value)
        self._evict_if_needed()

    async def delete(self, key: str) -> None:
        self._data.pop(key, None)

    async def incr(self, key: str, ttl_seconds: int) -> int:
        async with self._lock:
            now = time.monotonic()
            expires_at, count = self._counters.get(key, (now + ttl_seconds, 0))
            if expires_at <= now:
                expires_at, count = now + ttl_seconds, 0
            count += 1
            self._counters[key] = (expires_at, count)
            if len(self._counters) > self._max_entries:
                for k in [k for k, (exp, _) in self._counters.items() if exp <= now]:
                    self._counters.pop(k, None)
            return count

    async def acquire_lock(self, key: str, ttl_seconds: int) -> bool:
        async with self._lock:
            if await self.get(f"lock:{key}") is not None:
                return False
            await self.set(f"lock:{key}", b"1", ttl_seconds)
            return True

    async def release_lock(self, key: str) -> None:
        await self.delete(f"lock:{key}")

    async def ping(self) -> bool:
        return True

    async def close(self) -> None:
        self._data.clear()
        self._counters.clear()


class RedisCache:
    name = "redis"

    def __init__(self, url: str, prefix: str = "aerotrack:") -> None:
        from redis import asyncio as redis_asyncio

        self._client = redis_asyncio.from_url(url, socket_timeout=5, socket_connect_timeout=5)
        self._prefix = prefix

    def _k(self, key: str) -> str:
        return self._prefix + key

    async def get(self, key: str) -> bytes | None:
        try:
            return await self._client.get(self._k(key))
        except Exception as exc:  # cache failures must never break requests
            logger.warning("redis get failed", extra={"error": str(exc)})
            return None

    async def set(self, key: str, value: bytes, ttl_seconds: float) -> None:
        try:
            await self._client.set(self._k(key), value, px=max(1, int(ttl_seconds * 1000)))
        except Exception as exc:
            logger.warning("redis set failed", extra={"error": str(exc)})

    async def delete(self, key: str) -> None:
        try:
            await self._client.delete(self._k(key))
        except Exception as exc:
            logger.warning("redis delete failed", extra={"error": str(exc)})

    async def incr(self, key: str, ttl_seconds: int) -> int:
        try:
            pipe = self._client.pipeline()
            pipe.incr(self._k(key))
            pipe.expire(self._k(key), ttl_seconds, nx=True)
            count, _ = await pipe.execute()
            return int(count)
        except Exception as exc:
            logger.warning("redis incr failed", extra={"error": str(exc)})
            return 0

    async def acquire_lock(self, key: str, ttl_seconds: int) -> bool:
        try:
            return bool(
                await self._client.set(self._k(f"lock:{key}"), b"1", nx=True, ex=ttl_seconds)
            )
        except Exception as exc:
            logger.warning("redis lock failed", extra={"error": str(exc)})
            return True  # degrade to per-instance behaviour rather than blocking refreshes

    async def release_lock(self, key: str) -> None:
        await self.delete(f"lock:{key}")

    async def ping(self) -> bool:
        try:
            return bool(await self._client.ping())
        except Exception:
            return False

    async def close(self) -> None:
        await self._client.aclose()


def create_cache(redis_url: str | None) -> CacheBackend:
    if redis_url:
        return RedisCache(redis_url)
    return MemoryCache()


async def get_json(cache: CacheBackend, key: str) -> Any | None:
    raw = await cache.get(key)
    if raw is None:
        return None
    try:
        return json.loads(raw)
    except ValueError:
        return None


async def set_json(cache: CacheBackend, key: str, value: Any, ttl_seconds: float) -> None:
    await cache.set(key, json.dumps(value, separators=(",", ":")).encode(), ttl_seconds)

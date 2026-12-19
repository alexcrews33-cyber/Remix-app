from __future__ import annotations

from pathlib import Path
from urllib.parse import urlparse

import httpx


async def download_audio(
    client: httpx.AsyncClient,
    url: str,
    destination: Path,
    trusted_url: str,
) -> None:
    if urlparse(url).netloc != urlparse(trusted_url).netloc:
        raise RuntimeError("The remix provider returned an output URL on an untrusted host.")
    async with client.stream("GET", url) as response:
        response.raise_for_status()
        with destination.open("wb") as output:
            async for chunk in response.aiter_bytes():
                output.write(chunk)
    if not destination.is_file() or destination.stat().st_size == 0:
        raise RuntimeError("The remix provider returned an empty audio file.")

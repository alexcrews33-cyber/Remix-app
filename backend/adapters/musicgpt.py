from __future__ import annotations

import asyncio
import os
from pathlib import Path
from urllib.parse import urljoin, urlparse

import httpx

from server_types import RemixJob

from .audio import normalize_wav
from .base import StatusUpdater
from .http_audio import download_audio


class MusicGPTAdapter:
    async def process(
        self,
        job: RemixJob,
        input_path: Path,
        update_status: StatusUpdater,
    ) -> dict[str, Path]:
        api_url = os.getenv("MUSICGPT_API_URL", "").strip()
        api_key = os.getenv("MUSICGPT_API_KEY", "").strip()
        if not api_url or not api_key:
            raise RuntimeError("MODE=musicgpt requires MUSICGPT_API_URL and MUSICGPT_API_KEY.")

        headers = {"Authorization": f"Bearer {api_key}"}
        async with httpx.AsyncClient(timeout=httpx.Timeout(1800.0, connect=30.0)) as client:
            with input_path.open("rb") as audio_file:
                response = await client.post(
                    api_url,
                    headers=headers,
                    data={"target_genre": job.target_genre, "prompt": job.prompt},
                    files={"audio": (input_path.name, audio_file, "application/octet-stream")},
                )
            response.raise_for_status()
            result = response.json()
            provider_job_id = result.get("job_id")
            if not isinstance(provider_job_id, str) or not provider_job_id:
                raise RuntimeError("MusicGPT response must include a job_id.")

            status_url = result.get("status_url") or urljoin(api_url.rstrip("/") + "/", f"jobs/{provider_job_id}")
            if urlparse(status_url).netloc != urlparse(api_url).netloc:
                raise RuntimeError("MusicGPT returned a job status URL on an untrusted host.")

            update_status("remixing")
            deadline = asyncio.get_running_loop().time() + 1800
            while True:
                if asyncio.get_running_loop().time() >= deadline:
                    raise TimeoutError("MusicGPT did not finish within 30 minutes.")
                await asyncio.sleep(2)
                response = await client.get(status_url, headers=headers)
                response.raise_for_status()
                result = response.json()
                provider_status = str(result.get("status", "")).lower()
                if provider_status in {"error", "failed"}:
                    raise RuntimeError(result.get("error") or "MusicGPT could not generate this remix.")
                if provider_status in {"done", "completed", "complete"}:
                    break

            remix_url = result.get("remix_url") or result.get("audio_url")
            if not isinstance(remix_url, str) or not remix_url:
                raise RuntimeError("Completed MusicGPT response must include remix_url or audio_url.")
            if urlparse(remix_url).netloc != urlparse(api_url).netloc:
                raise RuntimeError("MusicGPT returned an output URL on an untrusted host.")
            raw_remix = job.workspace / "provider-remix.wav"
            await download_audio(client, remix_url, raw_remix, api_url)

            update_status("mixing")
            remix_path = job.workspace / "remix.wav"
            await normalize_wav(raw_remix, remix_path)
            outputs = {"remix": remix_path}
            for key in ("vocals", "instrumental"):
                stem_url = result.get(f"{key}_url")
                if isinstance(stem_url, str) and stem_url:
                    if urlparse(stem_url).netloc != urlparse(api_url).netloc:
                        raise RuntimeError(f"MusicGPT returned an untrusted {key} URL.")
                    raw_stem = job.workspace / f"provider-{key}.wav"
                    await download_audio(client, stem_url, raw_stem, api_url)
                    stem_path = job.workspace / f"{key}.wav"
                    await normalize_wav(raw_stem, stem_path)
                    outputs[key] = stem_path
            return outputs

from __future__ import annotations

import asyncio
import os
from pathlib import Path

import httpx

from server_types import RemixJob

from .audio import normalize_wav
from .base import StatusUpdater
from .http_audio import download_audio


class DemucsAdapter:
    async def process(
        self,
        job: RemixJob,
        input_path: Path,
        update_status: StatusUpdater,
    ) -> dict[str, Path]:
        update_status("separating")
        separated_dir = job.workspace / "stems"
        process = await asyncio.create_subprocess_exec(
            "python",
            "-m",
            "demucs",
            "--name",
            "htdemucs",
            "--two-stems=vocals",
            "-o",
            str(separated_dir),
            str(input_path),
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
        )
        stdout, _ = await process.communicate()
        if process.returncode:
            detail = stdout.decode("utf-8", errors="replace")[-2000:]
            raise RuntimeError(f"Demucs stem separation failed: {detail}")

        separated = separated_dir / "htdemucs" / input_path.stem
        vocals = separated / "vocals.wav"
        instrumental = separated / "no_vocals.wav"
        if not vocals.is_file() or not instrumental.is_file():
            raise RuntimeError("Demucs finished without producing both vocal and instrumental stems.")

        vocals_output = job.workspace / "vocals.wav"
        instrumental_output = job.workspace / "instrumental.wav"
        vocals_output.write_bytes(vocals.read_bytes())
        instrumental_output.write_bytes(instrumental.read_bytes())

        hook_url = os.getenv("REMIX_HOOK_URL", "").strip()
        if not hook_url:
            raise RuntimeError(
                "Stems were separated, but no genre-swap hook is configured. "
                "Set REMIX_HOOK_URL to an audio transformation service."
            )

        update_status("remixing")
        async with httpx.AsyncClient(timeout=httpx.Timeout(1800.0, connect=30.0)) as client:
            with (
                input_path.open("rb") as original_file,
                vocals.open("rb") as vocals_file,
                instrumental.open("rb") as instrumental_file,
            ):
                response = await client.post(
                    hook_url,
                    data={"target_genre": job.target_genre, "prompt": job.prompt},
                    files={
                        "audio": (input_path.name, original_file, "application/octet-stream"),
                        "vocals": ("vocals.wav", vocals_file, "audio/wav"),
                        "instrumental": ("instrumental.wav", instrumental_file, "audio/wav"),
                    },
                )
            response.raise_for_status()
            result = response.json()
            remix_url = result.get("remix_url")
            if not isinstance(remix_url, str) or not remix_url:
                raise RuntimeError("The genre-swap hook must return a remix_url.")

            raw_remix = job.workspace / "provider-remix.wav"
            await download_audio(client, remix_url, raw_remix, hook_url)
            update_status("mixing")
            remix_path = job.workspace / "remix.wav"
            await normalize_wav(raw_remix, remix_path)
            return {
                "remix": remix_path,
                "vocals": vocals_output,
                "instrumental": instrumental_output,
            }

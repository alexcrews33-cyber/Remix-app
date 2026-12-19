from __future__ import annotations

import asyncio
import os
import shutil
import uuid
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from adapters import create_adapter
from server_types import RemixJob

JOB_STORAGE_DIR = Path(os.getenv("JOB_STORAGE_DIR", "/data/jobs"))
MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_MB", "200")) * 1024 * 1024
ALLOWED_GENRES = {
    "Country-Pop",
    "Country-Rock",
    "Synthwave",
    "Lo-Fi Chill",
    "Electro House",
    "Trap/808",
    "Drum & Bass",
    "Acoustic Ballad",
}
OUTPUT_FILENAMES = {
    "remix": "remix.wav",
    "vocals": "vocals.wav",
    "instrumental": "instrumental.wav",
}


jobs: dict[str, RemixJob] = {}
app = FastAPI(title="Remix API", version="1.0.0")
allowed_origins = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "*").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


@app.on_event("startup")
async def prepare_storage() -> None:
    JOB_STORAGE_DIR.mkdir(parents=True, exist_ok=True)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/remix", status_code=202)
async def create_remix(
    audio: UploadFile = File(...),
    target_genre: str = Form(...),
    prompt: str = Form(""),
) -> dict[str, str]:
    if target_genre not in ALLOWED_GENRES:
        raise HTTPException(status_code=422, detail="Choose a supported target genre.")
    if len(prompt) > 1000:
        raise HTTPException(status_code=422, detail="Prompt must be 1000 characters or fewer.")

    filename = Path(audio.filename or "").name
    extension = Path(filename).suffix.lower()
    if extension not in {".wav", ".mp3"}:
        raise HTTPException(status_code=415, detail="Upload a WAV or MP3 audio file.")

    job_id = uuid.uuid4().hex
    workspace = JOB_STORAGE_DIR / job_id
    workspace.mkdir(parents=True, exist_ok=False)
    input_path = workspace / f"original{extension}"
    try:
        size = await save_upload(audio, input_path)
        if size == 0:
            raise HTTPException(status_code=400, detail="The uploaded audio file is empty.")
        if not is_supported_audio(input_path, extension):
            raise HTTPException(status_code=415, detail="The file content does not match its WAV or MP3 extension.")
    except Exception:
        shutil.rmtree(workspace, ignore_errors=True)
        raise
    finally:
        await audio.close()

    job = RemixJob(
        job_id=job_id,
        status="queued",
        target_genre=target_genre,
        prompt=prompt.strip(),
        workspace=workspace,
    )
    jobs[job_id] = job
    asyncio.create_task(run_job(job, input_path))
    return {"job_id": job_id, "status": job.status}


@app.get("/api/jobs/{job_id}")
async def get_job(job_id: str) -> dict[str, Any]:
    job = jobs.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Remix job not found.")
    existing_outputs = {
        key: f"/api/jobs/{job.job_id}/files/{filename}"
        for key, filename in OUTPUT_FILENAMES.items()
        if (job.workspace / filename).is_file()
    }
    return {
        "job_id": job.job_id,
        "status": job.status,
        "target_genre": job.target_genre,
        "outputs": existing_outputs,
        "error": job.error,
    }


@app.get("/api/jobs/{job_id}/files/{filename}")
async def get_job_file(job_id: str, filename: str) -> FileResponse:
    if filename not in OUTPUT_FILENAMES.values():
        raise HTTPException(status_code=404, detail="Output file not found.")
    job = jobs.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Remix job not found.")
    path = job.workspace / filename
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Output file is not ready.")
    return FileResponse(path, media_type="audio/wav", filename=filename)


async def save_upload(upload: UploadFile, destination: Path) -> int:
    size = 0
    with destination.open("wb") as target:
        while chunk := await upload.read(1024 * 1024):
            size += len(chunk)
            if size > MAX_UPLOAD_BYTES:
                raise HTTPException(
                    status_code=413,
                    detail=f"Audio file exceeds the {MAX_UPLOAD_BYTES // (1024 * 1024)} MB upload limit.",
                )
            target.write(chunk)
    return size


def is_supported_audio(path: Path, extension: str) -> bool:
    with path.open("rb") as audio_file:
        header = audio_file.read(12)
    if extension == ".wav":
        return len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WAVE"
    return header.startswith(b"ID3") or (
        len(header) >= 2 and header[0] == 0xFF and header[1] & 0xE0 == 0xE0
    )


async def run_job(job: RemixJob, input_path: Path) -> None:
    try:
        adapter = create_adapter()
        outputs = await adapter.process(
            job=job,
            input_path=input_path,
            update_status=lambda status: setattr(job, "status", status),
        )
        for key, path in outputs.items():
            if key not in OUTPUT_FILENAMES:
                raise RuntimeError(f"Adapter returned an unsupported output: {key}")
            source = Path(path)
            if not source.is_file():
                raise RuntimeError(f"Adapter output is missing: {key}")
            target = job.workspace / OUTPUT_FILENAMES[key]
            if source.resolve() != target.resolve():
                shutil.copyfile(source, target)
            if not is_supported_audio(target, ".wav"):
                raise RuntimeError(f"Adapter output is not a valid WAV file: {key}")
        if not (job.workspace / OUTPUT_FILENAMES["remix"]).is_file():
            raise RuntimeError("The remix adapter did not produce a remix WAV.")
        job.status = "done"
    except Exception as error:
        job.status = "error"
        job.error = str(error) or error.__class__.__name__

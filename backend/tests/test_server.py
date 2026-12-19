from __future__ import annotations

import tempfile
import time
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import server


def wav_bytes() -> bytes:
    import io

    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as audio_file:
        audio_file.setnchannels(1)
        audio_file.setsampwidth(2)
        audio_file.setframerate(8000)
        audio_file.writeframes(b"\x00\x00" * 800)
    return buffer.getvalue()


class CompletedAdapter:
    async def process(self, job, input_path: Path, update_status):
        output = job.workspace / "generated.wav"
        output.write_bytes(wav_bytes())
        update_status("mixing")
        return {"remix": output}


class RemixApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.storage = tempfile.TemporaryDirectory()
        self.storage_patch = patch.object(server, "JOB_STORAGE_DIR", Path(self.storage.name))
        self.adapter_patch = patch.object(server, "create_adapter", return_value=CompletedAdapter())
        self.storage_patch.start()
        self.adapter_patch.start()
        server.jobs.clear()
        self.client_context = TestClient(server.app)
        self.client = self.client_context.__enter__()

    def tearDown(self) -> None:
        self.client_context.__exit__(None, None, None)
        self.adapter_patch.stop()
        self.storage_patch.stop()
        server.jobs.clear()
        self.storage.cleanup()

    def test_upload_polls_to_done_and_serves_wav(self) -> None:
        response = self.client.post(
            "/api/remix",
            files={"audio": ("song.wav", wav_bytes(), "audio/wav")},
            data={"target_genre": "Synthwave", "prompt": "Bright retro synths"},
        )
        self.assertEqual(response.status_code, 202)
        job_id = response.json()["job_id"]

        deadline = time.monotonic() + 2
        while time.monotonic() < deadline:
            job = self.client.get(f"/api/jobs/{job_id}").json()
            if job["status"] in {"done", "error"}:
                break
            time.sleep(0.01)

        self.assertEqual(job["status"], "done")
        self.assertIn("remix", job["outputs"])
        audio = self.client.get(job["outputs"]["remix"])
        self.assertEqual(audio.status_code, 200)
        self.assertTrue(audio.content.startswith(b"RIFF"))

    def test_rejects_unsupported_genre(self) -> None:
        response = self.client.post(
            "/api/remix",
            files={"audio": ("song.wav", wav_bytes(), "audio/wav")},
            data={"target_genre": "Unlisted genre"},
        )
        self.assertEqual(response.status_code, 422)


if __name__ == "__main__":
    unittest.main()

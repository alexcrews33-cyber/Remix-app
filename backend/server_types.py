from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path


@dataclass
class RemixJob:
    job_id: str
    status: str
    target_genre: str
    prompt: str
    workspace: Path
    outputs: dict[str, str] = field(default_factory=dict)
    error: str | None = None

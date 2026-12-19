from __future__ import annotations

import os

from .base import RemixAdapter
from .demucs import DemucsAdapter
from .musicgpt import MusicGPTAdapter


def create_adapter() -> RemixAdapter:
    mode = os.getenv("MODE", "demucs").strip().lower()
    if mode == "demucs":
        return DemucsAdapter()
    if mode == "musicgpt":
        return MusicGPTAdapter()
    raise ValueError("MODE must be either 'musicgpt' or 'demucs'.")

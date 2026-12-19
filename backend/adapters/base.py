from __future__ import annotations

from pathlib import Path
from typing import Callable, Protocol

from server_types import RemixJob


StatusUpdater = Callable[[str], None]


class RemixAdapter(Protocol):
    async def process(
        self,
        job: RemixJob,
        input_path: Path,
        update_status: StatusUpdater,
    ) -> dict[str, Path]: ...

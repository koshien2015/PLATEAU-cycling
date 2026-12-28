import json
from pathlib import Path

import pytest

CONTRACTS = Path(__file__).parents[3] / "packages" / "contracts"


@pytest.fixture(scope="session")
def schema():
    return json.loads((CONTRACTS / "telemetry.v1.schema.json").read_text(encoding="utf-8"))

"""US paths. Kept apart from ``..paths`` so the UK layout can move freely."""

from ..paths import (
    CACHE_DIR,
    DATA_INPUTS,
    REPO_ROOT,
    SCHEMAS_DIR,
    US_CONFIG_DIR,
    US_PUBLIC_DATA,
)

US_REGISTRY_FILE = US_CONFIG_DIR / "series.yaml"
US_RELEASE_DATES_FILE = US_CONFIG_DIR / "release_dates.yaml"
US_HOUSEHOLDS_FILE = US_CONFIG_DIR / "households.yaml"
US_ACKNOWLEDGED_FLAGS_FILE = US_CONFIG_DIR / "acknowledged_flags.yaml"
US_PCE_BREADTH_FILE = US_CONFIG_DIR / "pce_breadth.yaml"

US_CACHE_DIR = CACHE_DIR / "us"
US_SCHEMAS_DIR = SCHEMAS_DIR / "us"
US_DATA_INPUTS = DATA_INPUTS / "us"

US_DATA = US_PUBLIC_DATA

__all__ = [
    "REPO_ROOT",
    "US_ACKNOWLEDGED_FLAGS_FILE",
    "US_CACHE_DIR",
    "US_DATA",
    "US_DATA_INPUTS",
    "US_HOUSEHOLDS_FILE",
    "US_PCE_BREADTH_FILE",
    "US_REGISTRY_FILE",
    "US_RELEASE_DATES_FILE",
    "US_SCHEMAS_DIR",
]

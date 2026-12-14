"""Repository paths."""

from pathlib import Path

PACKAGE_DIR = Path(__file__).resolve().parent
PIPELINE_DIR = PACKAGE_DIR.parent
REPO_ROOT = PIPELINE_DIR.parent

CONFIG_DIR = PIPELINE_DIR / "config"
REGISTRY_FILE = CONFIG_DIR / "series.yaml"
RELEASE_DATES_FILE = CONFIG_DIR / "release_dates.yaml"
ACKNOWLEDGED_FLAGS_FILE = CONFIG_DIR / "acknowledged_flags.yaml"

CACHE_DIR = PIPELINE_DIR / ".cache"
SCHEMAS_DIR = REPO_ROOT / "schemas"
DATA_INPUTS = REPO_ROOT / "data_inputs"
OBR_INPUTS = DATA_INPUTS / "obr"

PUBLIC_DATA = REPO_ROOT / "public" / "data"
SERIES_DIR = PUBLIC_DATA / "series"
HEATMAP_DIR = PUBLIC_DATA / "heatmap"
VINTAGES_DIR = PUBLIC_DATA / "vintages"

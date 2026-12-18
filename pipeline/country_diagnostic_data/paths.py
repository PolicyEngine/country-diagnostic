"""Repository paths."""

from pathlib import Path

PACKAGE_DIR = Path(__file__).resolve().parent
PIPELINE_DIR = PACKAGE_DIR.parent
REPO_ROOT = PIPELINE_DIR.parent

# Each country's registry and hand-set dates (PLAN-US.md section 3): the UK's
# in config/uk, the US's in config/us
CONFIG_ROOT = PIPELINE_DIR / "config"
CONFIG_DIR = CONFIG_ROOT / "uk"
REGISTRY_FILE = CONFIG_DIR / "series.yaml"
RELEASE_DATES_FILE = CONFIG_DIR / "release_dates.yaml"
ACKNOWLEDGED_FLAGS_FILE = CONFIG_DIR / "acknowledged_flags.yaml"

CACHE_DIR = PIPELINE_DIR / ".cache"
SCHEMAS_DIR = REPO_ROOT / "schemas"
DATA_INPUTS = REPO_ROOT / "data_inputs"
OBR_INPUTS = DATA_INPUTS / "obr"

# Each country's data under public/data/<country>; the page serves it at
# /economy-tracker/<country>/data/ (next.config.ts rewrites)
PUBLIC_DATA_ROOT = REPO_ROOT / "public" / "data"
PUBLIC_DATA = PUBLIC_DATA_ROOT / "uk"
US_PUBLIC_DATA = PUBLIC_DATA_ROOT / "us"
US_CONFIG_DIR = CONFIG_ROOT / "us"
SERIES_DIR = PUBLIC_DATA / "series"
HEATMAP_DIR = PUBLIC_DATA / "heatmap"
VINTAGES_DIR = PUBLIC_DATA / "vintages"

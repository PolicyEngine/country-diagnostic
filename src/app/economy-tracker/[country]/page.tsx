import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import App from '@/App';
import { formatDate, formatPeriod } from '@/utils/periods';
import { ENABLED_COUNTRIES } from '@/countries';

// Prerendered once per build
export const dynamic = 'force-static';

// The data job's manifest (plan.yaml schemas.manifest): only the fields the
// band reads. data_through is { by_tab: { prices: "2026-10", ... } } (an
// unwrapped map is read too).
type Manifest = {
  updated?: string;
  checked?: string;
  // The data's version (left out: updated, checked and other stamps)
  content_hash?: string;
  // Added by the data job: the newest release the tracker holds
  latest_release?: { label?: string; publisher?: string; date?: string; series?: string[] } | null;
  data_through?: { by_tab?: Record<string, string> } & Record<string, unknown>;
  // The US Public finances build's own block (us_build.py)
  public_finances?: { updated?: string; checked?: string };
};

// One series file's metadata, for the Sources and methods tab's table
type RegistryEntry = {
  id: string;
  label: string | null;
  short_label: string | null;
  unit: string | null;
  frequency: string | null;
  transform: string | null;
  transform_label: string | null;
  period_convention: string | null;
  data_through: string | null;
  typical_lag: string | null;
  tab: string | null;
  source: Record<string, unknown> | null;
  release: Record<string, unknown> | null;
};

// Each country's data folder (public/data/<country>) and the address the
// page serves it at (/economy-tracker/<country>/data, next.config.ts rewrites)
const dataDir = (country: string) => path.join(process.cwd(), 'public', 'data', country);
const basePath = (country: string) => `/economy-tracker/${country}`;

export const dynamicParams = false;
export function generateStaticParams() {
  return ENABLED_COUNTRIES.map((country) => ({ country }));
}
// The all-data downloads (plan.yaml precomputed.output_files)
const FILES = { excel: 'all-data.xlsx', csv: 'all-data.csv.zip' } as const;

function readJson<T>(file: string, fallback: T): T {
  if (!existsSync(file)) return fallback;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

// "Data through" per tab, as words ("October 2026")
function dataThroughByTab(manifest: Manifest): Record<string, string> {
  const raw = manifest.data_through;
  const byTab = (raw?.by_tab ?? raw ?? {}) as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(byTab)
      .filter(([, period]) => typeof period === 'string')
      .map(([tab, period]) => [tab, formatPeriod(period as string)]),
  );
}

// Every series file's metadata (not its observations), sorted by id
function readRegistry(data: string): RegistryEntry[] {
  const dir = path.join(data, 'series');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .map((name) => readJson<Record<string, unknown> | null>(path.join(dir, name), null))
    .filter((json): json is Record<string, unknown> => Boolean(json && json.id))
    .map((json) => ({
      id: String(json.id),
      label: (json.label as string) ?? null,
      short_label: (json.short_label as string) ?? null,
      unit: (json.unit as string) ?? null,
      frequency: (json.frequency as string) ?? null,
      transform: (json.transform as string) ?? null,
      transform_label: (json.transform_label as string) ?? null,
      period_convention: (json.period_convention as string) ?? null,
      data_through: (json.data_through as string) ?? null,
      typical_lag: (json.typical_lag as string) ?? null,
      tab: (json.tab as string) ?? null,
      source: (json.source as Record<string, unknown>) ?? null,
      release: (json.release as Record<string, unknown>) ?? null,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export default async function HomePage({ params }: { params: Promise<{ country: string }> }) {
  const { country } = await params;
  const DATA = dataDir(country);
  const BASE = basePath(country);
  const read = readJson<Manifest>(path.join(DATA, 'manifest.json'), {});
  // A US manifest with only the Public finances block yet: its dates
  const manifest: Manifest = { ...read, updated: read.updated ?? read.public_finances?.updated, checked: read.checked ?? read.public_finances?.checked };
  const files = Object.fromEntries(
    Object.entries(FILES).map(([format, name]) => [format, existsSync(path.join(DATA, name)) ? `${BASE}/data/${name}` : null]),
  );
  return (
    <App
      updated={manifest.updated ? formatDate(manifest.updated) : null}
      checked={manifest.checked ? formatDate(manifest.checked) : null}
      checkedAt={manifest.checked ?? null}
      updatedAt={manifest.updated ?? null}
      dataVersion={manifest.content_hash ?? null}
      latestRelease={manifest.latest_release?.label ? { label: manifest.latest_release.label, date: manifest.latest_release.date ?? undefined } : null}
      dataThroughByTab={dataThroughByTab(manifest)}
      registry={readRegistry(DATA)}
      files={files}
    />
  );
}

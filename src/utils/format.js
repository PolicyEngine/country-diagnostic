/** A fiscal year from its first calendar year: 2027 → "2027-28". */
export const fyLabel = (start) => `${start}-${String(start + 1).slice(-2)}`;

/**
 * Fiscal years in text, written as on the rest of the page: "2025-26". An
 * en dash ("2025–26") becomes a hyphen.
 */
export const fyDash = (fy) => String(fy ?? "").replace(/(\d{4})–(\d{2})(?!\d)/g, "$1-$2");

const pct1 = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** A number at one decimal place: 2.0, 12.5. */
export const formatOneDp = (v) => pct1.format(v);

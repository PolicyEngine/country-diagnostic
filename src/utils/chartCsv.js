/**
 * CSV downloads of what a chart plots, for the current selection and year.
 *
 * Every file has the same shape: a UTF-8 byte-order mark (so spreadsheets
 * read £ signs), a "# title" line, one "# Units: ... | Source: ..." line
 * ("# Source: ..." where there are no units),
 * the header row and the data rows. The values are the chart's own data,
 * rounded only to remove floating-point noise.
 */
import { openCountry, trackerTitle } from "./country";
import { usSpelling } from "./values";

/** One CSV field (RFC 4180): quoted when it holds a comma, quote or break. */
export const csvField = (text) =>
  /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;

export const CSV_SOURCE =
  "PolicyEngine UK economy tracker";

/** The CSV source, for the open page's tracker (CSV_SOURCE on the UK page). */
export const csvSource = () => `PolicyEngine ${trackerTitle()}`;

/** A number as CSV text: rounded to `decimals`, no trailing noise. */
export function formatCsvNumber(value, decimals = 4) {
  if (value === null || value === undefined || Number.isNaN(value) || (typeof value === "string" && value.trim() === "")) return "";
  const factor = 10 ** decimals;
  const rounded = Math.round(Number(value) * factor) / factor;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

/**
 * Build CSV text.
 *
 * @param {Object} spec
 * @param {string} spec.title - What the file holds, e.g. "Consumer price inflation"
 * @param {string} [spec.units] - The units of the value columns; empty or
 *   "None" leaves them out of the file
 * @param {string} [spec.source] - Where the figures come from
 * @param {Array<{key: string, label: string, decimals?: number}>} spec.columns
 *   - Columns in order; a column with `decimals` is numeric
 * @param {Array<Object>} spec.rows - One object per row, keyed by column key
 * @returns {string}
 */
export function buildChartCsv({
  title,
  units,
  source = csvSource(),
  columns,
  rows,
  notes = [],
  licence = null,
}) {
  // The file's own words, in the page's spelling (the data's stay as given)
  const { code } = openCountry();
  const words = (text) => csvField(usSpelling(text, code));
  const cell = (column, row) => {
    const value = row[column.key];
    if (column.decimals !== undefined) return formatCsvNumber(value, column.decimals);
    return csvField(value === null || value === undefined ? "" : String(value));
  };
  const lines = [
    csvField(`# ${title}`),
    words(hasUnits(units) ? `# Units: ${units} | Source: ${source}` : `# Source: ${source}`),
    ...(licence ? [words(`# Licence: ${licenceText(licence)}`)] : []),
    columns.map((column) => words(column.label)).join(","),
    ...rows.map((row) => columns.map((column) => cell(column, row)).join(",")),
    ...notes.map((note) => words(`# ${note}`)),
  ];
  return `﻿${lines.join("\r\n")}\r\n`;
}

/** Whether there are units to name: not for a list of words ("None") or a plain ratio. */
const hasUnits = (units) => !/^(none)?$/i.test(String(units ?? "").trim());

/** A licence code as words: "OGL-UK-3.0" -> "Open Government Licence v3.0 (OGL-UK-3.0)". */
export function licenceText(code) {
  if (/^OGL-UK-3\.0$/i.test(code)) return "Open Government Licence v3.0 (OGL-UK-3.0)";
  return String(code);
}

/** "2026" -> "2026-27" */
export const fiscalYear = (year) => {
  const y = Number(year);
  return `${y}-${String(y + 1).slice(-2)}`;
};

/**
 * A year-specific chart's CSV for a year not yet published: the title,
 * units and header, then a "# Not yet published" line, and no rows.
 */
export function unpublishedCsv(csvText) {
  const lines = csvText.replace(/\r\n$/, "").split("\r\n");
  const header = lines.slice(0, 3);
  return `${[...header, "# Not yet published"].join("\r\n")}\r\n`;
}

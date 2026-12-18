/**
 * The heat map's column widths, in whole pixels, so every month is the same
 * width on every tab and no value touches its tile's edge.
 *
 * The months come first: each is as wide as the tab's widest value needs.
 * Then the row names take what their longest name needs, and whatever is
 * left is shared by the average column (room for its info icon) and the
 * months. Where a tab's values are wide (two decimals) and its names long,
 * the months' text steps down a little before any name is cut short.
 */

// The gap between tiles belongs to the cells: half of it each side
export const TILE_GAP = 3;
// The least room between a value and its tile's edge, and the room aimed for
const PAD_MIN = 4;
const PAD = 5;
const MONTH_FONTS = [12, 11.5, 11];
const MONTH_MIN = 44;
const MONTH_MAX = 64;
const LATEST_MIN = 100;
const TREND = { wide: 72, tight: 66 };
const AVERAGE = { wide: 88, tight: 74 };
const NAME_MIN = 150;
// Where the grid scrolls sideways the pinned name may not fill the window
const NAME_PINNED_MAX = 208;
const PHONE = { name: 120, nameMax: 134, latest: 74, average: 88, trend: 50, month: 50 };

/**
 * @param {Object} spec
 * @param {number} spec.width - The room for the grid
 * @param {number} spec.months - How many months it shows
 * @param {number} spec.name - The longest row name, with its marks and icon
 * @param {number} spec.value - The widest month value's text, at 12px
 * @param {number} [spec.latest] - The widest text in the Latest column
 * @param {number} [spec.latestPhone] - The same on a phone, where its distance chip is hidden
 * @param {boolean} [spec.phone]
 * @returns {{name: number, latest: number, average: number, month: number, trend: number, font: number, total: number, scrolls: boolean}}
 */
export function heatmapColumns({ width, months, name, value, latest = 0, latestPhone = 0, phone = false }) {
  const monthFor = (font, pad) => Math.max(MONTH_MIN, Math.ceil((value * font) / 12 + 2 * pad + TILE_GAP));
  const done = (cols) => {
    const total = cols.name + cols.latest + cols.average + cols.trend + months * cols.month;
    return { ...cols, total, scrolls: total > width };
  };
  if (phone) {
    const latestWidth = Math.max(PHONE.latest, Math.ceil(latestPhone + 2 * PAD_MIN + TILE_GAP));
    const month = Math.max(PHONE.month, monthFor(12, PAD_MIN));
    // Scrolled to its end, the grid shows the pinned pair, one whole month and the sparkline
    // (the names take the spare room first, up to PHONE.nameMax)
    const nameWidth = Math.min(PHONE.nameMax, Math.max(PHONE.name, width - latestWidth - month - PHONE.trend));
    const trend = Math.min(TREND.wide, Math.max(PHONE.trend, width - nameWidth - latestWidth - month));
    return done({ name: nameWidth, latest: latestWidth, average: PHONE.average, trend, month, font: 12 });
  }
  const latestWidth = Math.max(LATEST_MIN, Math.ceil(latest + 2 * PAD_MIN + TILE_GAP));
  const need = Math.max(NAME_MIN, Math.ceil(name));
  // The roomiest layout that cuts no name; else the tightest
  const tries = [
    { average: AVERAGE.wide, trend: TREND.wide, font: 12, pad: PAD },
    { average: AVERAGE.tight, trend: TREND.tight, font: 12, pad: PAD_MIN },
    ...MONTH_FONTS.slice(1).map((font) => ({ average: AVERAGE.tight, trend: TREND.tight, font, pad: PAD_MIN })),
  ];
  const room = (t) => width - latestWidth - t.average - t.trend - months * monthFor(t.font, t.pad);
  const fit = tries.find((t) => room(t) >= need);
  const t = fit ?? tries.at(-1);
  const left = room(t);
  if (!fit && left < NAME_MIN) {
    // Too narrow for the whole grid: it scrolls, at the roomy sizes
    return done({ name: Math.min(need, NAME_PINNED_MAX), latest: latestWidth, average: AVERAGE.wide, trend: TREND.wide, month: monthFor(12, PAD), font: 12 });
  }
  if (!fit) return done({ name: left, latest: latestWidth, average: t.average, trend: t.trend, month: monthFor(t.font, t.pad), font: t.font });
  // Spare room: the average's icon first, then every month alike; the few
  // pixels that do not divide stay with the names
  let spare = left - need;
  const average = Math.min(AVERAGE.wide, t.average + spare);
  spare -= average - t.average;
  const trend = Math.min(TREND.wide, t.trend + spare);
  spare -= trend - t.trend;
  const base = monthFor(t.font, t.pad);
  const month = Math.max(base, Math.min(MONTH_MAX, base + Math.floor(spare / months)));
  spare -= (month - base) * months;
  return done({ name: need + spare, latest: latestWidth, average, trend, month, font: t.font });
}

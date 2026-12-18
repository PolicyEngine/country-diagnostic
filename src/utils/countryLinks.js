// Sub-tabs that exist under another name in the other country (PLAN-US.md section 2)
const SUB_MAP = {
  uk_to_us: { benefit_uprating: "benefit_indexing", triple_lock: "social_security", fiscal_drag: "frozen_thresholds" },
  us_to_uk: { benefit_indexing: "benefit_uprating", social_security: "triple_lock", frozen_thresholds: "fiscal_drag" },
};

/**
 * Another country's address for the open tab: ?tab= carries over where
 * that country has the tab (else its Overview); ?sub= carries over mapped,
 * and the other page opens its first sub-tab for one it does not have.
 *
 * @param {{code: string}} from
 * @param {{code: string, base: string, views: Array<{value: string}>}} to
 * @param {string} [search] - The open page's query
 */
export function countryHref(from, to, search = "") {
  const params = new URLSearchParams(search);
  const out = new URLSearchParams();
  const tab = params.get("tab");
  if (tab && to.views.some((view) => view.value === tab)) {
    out.set("tab", tab);
    const sub = params.get("sub");
    if (sub) out.set("sub", SUB_MAP[`${from.code}_to_${to.code}`]?.[sub] ?? sub);
  }
  const query = out.toString();
  return `${to.base}${query ? `?${query}` : ""}`;
}

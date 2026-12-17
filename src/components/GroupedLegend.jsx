import LegendBox from "./legend/LegendBox";
import "./GroupedLegend.css";

/**
 * Split legend items into groups by their `group` heading, keeping their
 * order; items with no `group` form one group with no heading.
 *
 * @param {Array<{label: string, color: string, group?: string}>} items
 */
export function legendGroups(items) {
  const groups = new Map();
  for (const item of items) {
    const heading = item.group ?? null;
    if (!groups.has(heading)) groups.set(heading, []);
    groups.get(heading).push(item);
  }
  return [...groups.entries()];
}

/** An older legend item ({label, color, type, dash, group, muted}) as a LegendBox item. */
export function toLegendBoxItem(item, index = 0) {
  const kind = item.kind ?? (item.type === "line" ? (item.dash ? "dash" : "line") : "bar");
  // A group heading (several groups) leads its items' labels
  return {
    key: item.key ?? `${item.group ?? ""}-${item.label}-${index}`,
    label: item.label,
    title: item.title ?? (item.group ? `${item.group}: ${item.label}` : undefined),
    colour: item.colour ?? item.color,
    kind,
    dash: item.dash,
  };
}

/**
 * A chart legend, kept for older callers: the items in the one shared
 * legend (LegendBox), a small box centred under the plot, with the net
 * line (if any) as the last item. Each group's items follow each other in
 * order; a heading is in the items' tooltips. The SVG/PNG export lays out
 * its own legend (legendLayout).
 *
 * @param {Object} props
 * @param {Array<{label: string, color: string, type?: string, dash?: string, group?: string}>} props.items
 * @param {string} [props.netLabel] - A net line's label, after the items
 */
function GroupedLegend({ items, netLabel }) {
  const all = (items ?? []).map(toLegendBoxItem);
  if (netLabel) all.push({ key: "net", label: netLabel, colour: "currentColor", kind: "line" });
  return <LegendBox items={all} className="grouped-legend" />;
}

export default GroupedLegend;

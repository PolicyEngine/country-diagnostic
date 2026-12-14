import { useLayoutEffect, useRef, useState } from "react";
import { FLOW_BELOW, flowWidth, legendLayout, subColumns } from "../utils/legendLayout";
import { InfoTip } from "./Tip";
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

/** A legend key: a square, or a short line (dashed when `dash` is set). */
function Swatch({ item }) {
  if (item.type === "line") {
    return (
      <svg
        className="grouped-legend-swatch-line"
        width="20"
        height="10"
        viewBox="0 0 20 10"
        aria-hidden="true"
      >
        <line
          x1="0"
          y1="5"
          x2="20"
          y2="5"
          stroke={item.color}
          strokeWidth="2.5"
          strokeDasharray={item.dash}
        />
      </svg>
    );
  }
  return (
    <span
      className="grouped-legend-swatch"
      style={{ background: item.muted ? "transparent" : item.color }}
      aria-hidden="true"
    />
  );
}

/** An item's label, with its note behind the info icon when it has one. */
function ItemLabel({ item }) {
  return (
    <>
      <span className="grouped-legend-label">{item.label}</span>
      {item.info && (
        <span className="grouped-legend-info">
          <InfoTip content={item.info} label={`About ${item.label}`} />
        </span>
      )}
    </>
  );
}

// The room the info icon takes after a label: its 20px button and the
// item's 6px gap, less its -2px margin (GroupedLegend.css)
const INFO_WIDTH = 24;

// The legend's font, as in GroupedLegend.css
const LABEL_FONT = { fontSize: 12.5, fontWeight: "400" };
const HEADING_FONT = { fontSize: 12, fontWeight: "600" };
// The swatch and its gap
const ICON_WIDTH = 16;
// A line key (20px) and its gap; the net line (14px) and its gap
const LINE_ICON_WIDTH = 26;
const NET_ICON_WIDTH = 20;

/** Text widths from a canvas in the legend's font, or an estimate where
 * there is no canvas (tests). */
function textMeasurer(node) {
  const family = node ? getComputedStyle(node).fontFamily : "";
  let context = null;
  try {
    context = document.createElement("canvas").getContext("2d");
  } catch {
    context = null;
  }
  const make = ({ fontSize, fontWeight }) => (text) => {
    if (!context) return String(text).length * fontSize * 0.55;
    context.font = `${fontWeight} ${fontSize}px ${family || "system-ui, sans-serif"}`;
    // A pixel of slack, so the browser never wraps a label the layout
    // measured as fitting
    return context.measureText(String(text)).width + 1;
  };
  return { label: make(LABEL_FONT), heading: make(HEADING_FONT) };
}

/**
 * A chart legend: each group (items' `group`) under its own heading, the groups side by side, a group of more than three items
 * in two sub-columns, labels wrapped where needed; the net line centred
 * under them, the whole block centred under the plot. The layout
 * (legendLayout, shared with the export) is chosen from the measured
 * width, on every resize: one column on a phone.
 *
 * Pass `items`. An item with `muted` is greyed out.
 */
function GroupedLegend({ items, netLabel }) {
  const all = items ?? [];
  const groups = legendGroups(all);
  const ref = useRef(null);
  const [layout, setLayout] = useState(null);
  const signature = groups
    .map(([heading, groupItems]) => `${heading}:${groupItems.map((item) => item.label).join("|")}`)
    .join("/");

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const measure = textMeasurer(node);
    // A label with an "i" is measured with the room the "i" takes
    const infoFor = new Map(all.map((item) => [item.label, Boolean(item.info)]));
    const measureLabel = (text) => measure.label(text) + (infoFor.get(text) ? INFO_WIDTH : 0);
    const decide = () => {
      const next = legendLayout({
        groups: groups.map(([heading, groupItems]) => ({
          heading,
          labels: groupItems.map((item) => item.label),
        })),
        available: node.clientWidth,
        measure: measureLabel,
        measureHeading: measure.heading,
        iconWidth: ICON_WIDTH,
      });
      // A narrow card flows the items into rows (GroupedLegend.css): the
      // block takes the widest row's width, so it is centred under the
      // chart with its rows left-aligned
      const available = node.clientWidth;
      next.flow = null;
      if (available > 0 && available <= FLOW_BELOW) {
        const widths = groups.map(([heading, groupItems], index) => {
          const items = groupItems.map(
            (item) => (item.type === "line" ? LINE_ICON_WIDTH : ICON_WIDTH) + measure.label(item.label),
          );
          if (netLabel && index === groups.length - 1) {
            items.push(NET_ICON_WIDTH + measure.label(netLabel));
          }
          return Math.max(heading ? measure.heading(heading) : 0, flowWidth(items, available));
        });
        next.flow = Math.min(available, Math.ceil(Math.max(0, ...widths)) + 1);
      }
      const key = JSON.stringify(next);
      setLayout((current) => (current && current.key === key ? current : { ...next, key }));
    };
    decide();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(decide);
    observer.observe(node);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  // A short legend with no groups (before / after): one row, side by side
  if (groups.length === 1 && !groups[0][0] && all.length <= 3) {
    return (
      <div ref={ref} className="grouped-legend is-row">
        <ul className="grouped-legend-row">
          {all.map((item) => (
            <li key={item.key ?? item.label} className={`grouped-legend-item${item.muted ? " is-muted" : ""}`}>
              <Swatch item={item} />
              <ItemLabel item={item} />
            </li>
          ))}
        </ul>
        {netLabel && (
          <p className="grouped-legend-net">
            <span className="grouped-legend-line" aria-hidden="true" />
            {netLabel}
          </p>
        )}
      </div>
    );
  }

  const mode = layout?.mode ?? "stacked";
  return (
    <div ref={ref} className={`grouped-legend is-${mode}`}>
      <div
        className="grouped-legend-groups"
        style={layout?.flow ? { width: `${layout.flow}px` } : undefined}
      >
        {groups.map(([heading, groupItems], index) => {
          const laid = layout?.groups[index];
          const columns = laid ? subColumns(groupItems, laid.columns) : [groupItems];
          const width = laid && mode !== "stacked" ? `${laid.width}px` : undefined;
          return (
            <div key={heading ?? "items"} className="grouped-legend-group">
              {heading && <p className="grouped-legend-heading">{heading}</p>}
              <div className="grouped-legend-columns">
                {columns.map((column, columnIndex) => (
                  <ul
                    key={columnIndex}
                    className="grouped-legend-items"
                    style={width ? { width } : undefined}
                  >
                    {column.map((item) => (
                      <li key={item.key ?? item.label} className={item.muted ? "is-muted" : undefined}>
                        <Swatch item={item} />
                        <ItemLabel item={item} />
                      </li>
                    ))}
                    {/* In a narrow card the items flow and the net line
                        joins the last row (CSS); elsewhere it sits below */}
                    {netLabel &&
                      index === groups.length - 1 &&
                      columnIndex === columns.length - 1 && (
                        <li className="grouped-legend-net-inline" aria-hidden="true">
                          <span className="grouped-legend-line" />
                          <span className="grouped-legend-label">{netLabel}</span>
                        </li>
                      )}
                  </ul>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {netLabel && (
        <p className="grouped-legend-net">
          <span className="grouped-legend-line" aria-hidden="true" />
          {netLabel}
        </p>
      )}
    </div>
  );
}

export default GroupedLegend;

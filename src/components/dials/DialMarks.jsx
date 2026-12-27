import { useEffect, useRef, useState } from "react";

/**
 * The dial's marks made readable: an invisible layer over the gauge with
 * a generous hit area for each mark (the needle, the target, a forecast's
 * pin, the second reading's triangle, the zero line, the arc), each
 * focusable in that order, with a small tooltip in plain words: what the
 * mark is, its value and its source. Hover, focus or a tap shows it; Escape
 * or a tap elsewhere hides it. Moving along the arc shows the value at that
 * point and whether it is better or worse than the average.
 *
 * Geometry comes from Dial (the gauge's 200 × 116 box), so the layer lines
 * up with the drawing at any size.
 *
 * @param {Object} props
 * @param {Array<{key: string, label: string, detail?: string|null, source?: string|null,
 *   anchor: [number, number], hit: {line?: [number, number, number, number], circle?: [number, number]}}>} props.marks
 * @param {{d: string, focusText: {label: string, detail?: string|null, source?: string|null},
 *   at: (t: number) => {label: string, detail?: string|null, source?: string|null}, point: (t: number, r?: number) => [number, number]}|null} props.arc
 * @param {string} props.name - The dial's name, for the layer's label
 */
export function DialMarks({ marks, arc, name }) {
  const [tip, setTip] = useState(null);
  const boxRef = useRef(null);
  const layerRef = useRef(null);

  // A tap or click outside the gauge, or Escape, hides the tooltip
  useEffect(() => {
    if (!tip) return undefined;
    const away = (event) => {
      if (!boxRef.current?.contains(event.target)) setTip(null);
    };
    const key = (event) => {
      if (event.key === "Escape") setTip(null);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [tip]);

  const show = (key, content, anchor) => setTip({ key, ...content, anchor });
  const hide = (key) => setTip((current) => (current && current.key === key ? null : current));

  // The share of the way round the arc under a pointer, 0 (left) to 1 (right)
  const arcShare = (event) => {
    const box = layerRef.current?.getBoundingClientRect();
    if (!box?.width) return null;
    const x = ((event.clientX - box.left) / box.width) * 200;
    const y = ((event.clientY - box.top) / box.height) * 116;
    const angle = Math.atan2(100 - y, x - 100);
    return Math.min(1, Math.max(0, 1 - angle / Math.PI));
  };
  const arcAt = (event) => {
    const t = arcShare(event);
    if (t == null) return;
    show("arc", arc.at(t), arc.point(t));
  };

  const handlers = (mark, content = mark, anchor = mark.anchor) => ({
    tabIndex: 0,
    role: "button",
    "aria-label": [content.label, content.detail, content.source ? `Source: ${content.source}` : null]
      .filter(Boolean)
      .map((part) => part.replace(/\.$/, ""))
      .join(". "),
    onMouseEnter: () => show(mark.key, content, anchor),
    onMouseLeave: () => hide(mark.key),
    onFocus: () => show(mark.key, content, anchor),
    onBlur: () => hide(mark.key),
    onClick: () => show(mark.key, content, anchor),
  });

  // Keep the tooltip inside the card: anchored left, centred or right by where the mark is
  const side = tip ? (tip.anchor[0] < 60 ? "is-left" : tip.anchor[0] > 140 ? "is-right" : "is-centre") : "";

  return (
    <div className="dial-marks" ref={boxRef} data-export="skip">
      <svg ref={layerRef} className="dial-hits" viewBox="0 0 200 116" role="group" aria-label={`${name}: the marks on the dial`}>
        {/* The arc for the pointer, under the marks so they stay on top */}
        {arc && <path className="dial-hit dial-hit-arc" d={arc.d} aria-hidden="true" onMouseEnter={arcAt} onMouseMove={arcAt} onMouseLeave={() => hide("arc")} onClick={arcAt} />}
        {marks.map((mark) =>
          mark.hit.line ? (
            <line key={mark.key} className="dial-hit dial-hit-line" x1={mark.hit.line[0]} y1={mark.hit.line[1]} x2={mark.hit.line[2]} y2={mark.hit.line[3]} {...handlers(mark)} />
          ) : (
            <circle key={mark.key} className="dial-hit dial-hit-mark" cx={mark.hit.circle[0]} cy={mark.hit.circle[1]} r={13} {...handlers(mark)} />
          ),
        )}
        {/* The arc for the keyboard, last in the focus order: the average and its band */}
        {arc && <path className="dial-hit dial-hit-arc is-focus-only" d={arc.d} {...handlers({ key: "arc-band", ...arc.focusText, anchor: arc.point(0.5) })} />}
      </svg>
      {tip && (
        <div
          className={`dial-tip ${side}`}
          role="tooltip"
          style={{ left: `${(tip.anchor[0] / 200) * 100}%`, top: `${(tip.anchor[1] / 116) * 100}%` }}
        >
          <strong>{tip.label}</strong>
          {tip.detail && <span>{tip.detail}</span>}
          {tip.band && <span>{tip.band}</span>}
          {tip.source && <span className="dial-tip-source">Source: {tip.source}</span>}
        </div>
      )}
    </div>
  );
}

/** A key item's small glyph, drawn as the gauge draws the mark. */
function KeyGlyph({ kind }) {
  return (
    <svg className={`dial-key-glyph is-${kind}`} viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">
      {kind === "target" && <line x1="7" y1="1" x2="7" y2="13" />}
      {kind === "forecast" && (
        <>
          <line x1="7" y1="13" x2="7" y2="4" />
          <circle cx="7" cy="3" r="2.2" />
        </>
      )}
      {kind === "nowcast" && (
        <>
          <line x1="7" y1="13.5" x2="7" y2="5.8" />
          <circle cx="7" cy="3.4" r="2.4" />
        </>
      )}
      {kind === "second" && <path d="M2,7 L12,2 L12,12 Z" />}
      {kind === "zero" && <line x1="7" y1="1" x2="7" y2="13" />}
    </svg>
  );
}

/**
 * The tiny key under a dial: only the marks it uses, each a glyph and a
 * word ("Target", "OBR forecast", "CBO projection", "Atlanta Fed GDPNow, Q4",
 * "CPI-U", "Zero"), so
 * the dial reads without hovering.
 *
 * @param {{items: Array<{kind: "target"|"forecast"|"nowcast"|"second"|"zero", label: string}>}} props
 */
export function DialKey({ items }) {
  if (!items.length) return null;
  return (
    <ul className="dial-key" aria-label="Marks on the dial">
      {items.map((item) => (
        <li key={`${item.kind}-${item.label}`}>
          <KeyGlyph kind={item.kind} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

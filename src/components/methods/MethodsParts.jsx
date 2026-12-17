import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, Copy } from "lucide-react";
import ChartDownloadMenu from "../ChartDownloadMenu";
import TitleIcon from "../TitleIcon";
import Tip from "../Tip";

/** The page's phones: the series table becomes a card list at this width. */
export const PHONE_QUERY = "(max-width: 600px)";

/**
 * Whether a media query matches, followed as it changes. False on the
 * server and in the first render, so the static page and the browser's
 * first paint agree.
 */
export function useMediaQuery(query) {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window === "undefined" || !window.matchMedia) return () => {};
      const list = window.matchMedia(query);
      list.addEventListener?.("change", onChange);
      return () => list.removeEventListener?.("change", onChange);
    },
    () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query).matches : false),
    () => false,
  );
}

const slug = (text) =>
  String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/**
 * One section of the tab: a card with an icon title, an optional one-line
 * lead and an optional download menu (top right, "Download <title>").
 *
 * @param {Object} props
 * @param {string} props.id - The section's anchor
 * @param {string} [props.icon] - A TitleIcon name
 * @param {import("react").ReactNode} [props.iconNode] - An icon of its own, in the same square
 * @param {string} props.title
 * @param {import("react").ReactNode} [props.lead]
 * @param {{csv: () => string, image?: boolean}} [props.download]
 */
export function MethodCard({ id, icon, iconNode = null, title, lead = null, download = null, children }) {
  const bodyRef = useRef(null);
  return (
    <section id={id} className="ls-card methods-section" aria-labelledby={`${id}-title`} tabIndex={-1}>
      <div className="chart-header">
        <div>
          <h3 id={`${id}-title`}>
            {iconNode ? (
              <span className="title-icon" aria-hidden="true">
                {iconNode}
              </span>
            ) : (
              icon && <TitleIcon name={icon} />
            )}
            <span className="title-text">{title}</span>
          </h3>
          {lead && <p className="chart-description">{lead}</p>}
        </div>
        {download && (
          <ChartDownloadMenu
            download={{ chartRef: bodyRef, name: slug(title), exportOptions: { title }, csv: download.csv, image: download.image !== false }}
            chartTitle={title}
          />
        )}
      </div>
      <div className="methods-body" ref={bodyRef}>
        {children}
      </div>
    </section>
  );
}

/** Short points, each with its own icon: [{ key, icon: Component, text }]. */
export function IconList({ items, className = "" }) {
  return (
    <ul className={`methods-icon-list ${className}`.trim()}>
      {items.map(({ key, icon: Icon, text }) => (
        <li key={key}>
          <span className="methods-icon-list-icon" aria-hidden="true">
            <Icon size={16} strokeWidth={1.75} />
          </span>
          <span className="methods-icon-list-text">{text}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * A row of filter chips, one pressed at a time: [{ value, label, count }].
 */
export function FilterChips({ label, options, value, onChange }) {
  return (
    <div className="methods-chips" role="group" aria-label={label}>
      <span className="methods-chips-label" aria-hidden="true">
        {label}
      </span>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="methods-chip"
          aria-pressed={value === option.value}
          aria-label={`${option.label}, ${option.count}`}
          onClick={() => onChange(option.value)}
        >
          {option.label}
          <span className="methods-chip-count" aria-hidden="true">
            {option.count}
          </span>
        </button>
      ))}
    </div>
  );
}

/** A search field with the shared magnifier. */
export function SearchField({ label, value, onChange, placeholder }) {
  return (
    <input
      type="search"
      className="methods-search"
      aria-label={label}
      placeholder={placeholder}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

/** A publisher's short mark, its full name on hover and for screen readers. */
export function PublisherChip({ publisher, short }) {
  if (!short) return <span>—</span>;
  return (
    <>
      <Tip content={publisher}>
        <span className="methods-publisher" aria-hidden="true">
          {short}
        </span>
      </Tip>
      <span className="policy-sr-only">{publisher}</span>
    </>
  );
}

/** A source ID as code, with a button that copies it. */
export function CopyCode({ code }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  if (!code) return <span>—</span>;
  const copy = async () => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <span className="methods-code">
      <code>{code}</code>
      <Tip content={copied ? "Copied" : "Copy"}>
        <button type="button" className="methods-copy" aria-label={copied ? `Copied ${code}` : `Copy ${code}`} onClick={copy}>
          {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
        </button>
      </Tip>
    </span>
  );
}

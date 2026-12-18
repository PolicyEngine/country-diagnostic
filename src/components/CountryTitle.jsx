import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { COUNTRIES, ENABLED_COUNTRIES } from "../countries";
import { useCountry } from "../utils/country";
import { countryHref } from "../utils/countryLinks";
import { trackEvent } from "../utils/analytics";
import "./CountryTitle.css";

/**
 * The page's title, "US economy tracker", whose country is also the way to
 * the other one: a menu button in the title's own type with a small
 * chevron, over plain links (a full page load each, since each country has
 * its own language and site header). The heading still reads as one title.
 * Enter, Space or Down opens the menu on the current country, the arrows,
 * Home and End move, Escape closes it and returns to the button.
 */
export default function CountryTitle() {
  const country = useCountry();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const itemRefs = useRef([]);
  const options = ENABLED_COUNTRIES.map((code) => COUNTRIES[code]);
  const current = options.findIndex((c) => c.code === country.code);
  const [short, ...rest] = country.title.split(" ");

  const show = () => {
    // The open tab, read as the menu opens
    setSearch(window.location.search);
    setOpen(true);
  };
  const close = ({ focus = false } = {}) => {
    setOpen(false);
    if (focus) buttonRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return undefined;
    itemRefs.current[Math.max(0, current)]?.focus({ preventScroll: true });
    const onDown = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, current]);

  const onMenuKey = (event) => {
    const at = itemRefs.current.indexOf(document.activeElement);
    const last = options.length - 1;
    const to = { ArrowDown: at >= last ? 0 : at + 1, ArrowUp: at <= 0 ? last : at - 1, Home: 0, End: last }[event.key];
    if (to !== undefined) {
      event.preventDefault();
      itemRefs.current[to]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close({ focus: true });
    } else if (event.key === "Tab") {
      close();
    } else if (event.key === " ") {
      event.preventDefault();
      document.activeElement?.click();
    }
  };

  return (
    <div ref={rootRef} className="country-title">
      <h1>
        <button
          ref={buttonRef}
          type="button"
          className="country-title-button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? `${id}-menu` : undefined}
          aria-describedby={`${id}-hint`}
          onClick={() => (open ? close() : show())}
          onKeyDown={(event) => {
            if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
              event.preventDefault();
              show();
            }
          }}
        >
          {short}
          <ChevronDown className="country-title-chevron" aria-hidden="true" />
        </button>{" "}
        {rest.join(" ")}
      </h1>
      <span id={`${id}-hint`} hidden>
        Change country
      </span>
      {open && (
        <div id={`${id}-menu`} role="menu" aria-label="Country" className="country-menu" onKeyDown={onMenuKey}>
          {options.map((option, i) => (
            <a
              key={option.code}
              ref={(node) => {
                itemRefs.current[i] = node;
              }}
              role="menuitemradio"
              aria-checked={i === current}
              tabIndex={-1}
              className="country-menu-item"
              href={countryHref(country, option, search)}
              onClick={(event) => {
                if (i === current) {
                  event.preventDefault();
                  close({ focus: true });
                } else {
                  trackEvent("country_switch", { from: country.code, to: option.code });
                }
              }}
            >
              <span>{option.name}</span>
              {i === current && <Check size={16} aria-hidden="true" />}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

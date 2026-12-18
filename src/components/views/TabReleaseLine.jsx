import { CalendarDays, CircleCheck, DatabaseZap, Hourglass } from "lucide-react";
import Tip from "../Tip";
import { releaseState, tabReleaseLine, useReleases } from "../../utils/releases";
import { releaseDay } from "../cards/CardFoot";
import { formatDate } from "../../utils/periods";
import "./TabReleaseLine.css";

// Tabs whose figures are model calculations, with no release of their own
const NO_RELEASES = new Set(["households", "methods"]);

/**
 * A tab's opening line, quiet, above its content: the latest period it
 * covers, its next update ("Next update: CPI, Tue 20 Jan, 07:00") with
 * "and 2 more" (a tip lists them), and any release of the last 7 days
 * with its state in the tracker: a check for "in the tracker", a grey
 * hourglass for "due in the tracker shortly". A Bank Rate decision waits
 * for the month's series, so it reads as upcoming data.
 *
 * @param {Object} props
 * @param {string} props.tab - The tab's key (a sub-tab's parent)
 */
export default function TabReleaseLine({ tab }) {
  const { releases, today, dataThroughByTab = {} } = useReleases();
  if (NO_RELEASES.has(tab)) return null;
  const { next, recent } = tabReleaseLine({ tab, releases, today });
  const through = dataThroughByTab[tab] ?? null;
  if (!through && !next.length && !recent.length) return null;
  const [first, ...rest] = next;
  return (
    <p className="tab-release-line">
      {through && (
        <span className="tab-release-part">
          <DatabaseZap size={14} aria-hidden="true" />
          Data through {through}
        </span>
      )}
      {first && (
        <span className="tab-release-part">
          <CalendarDays size={14} aria-hidden="true" />
          <span>
            Next update: {first.label}, {releaseDay(first)}{" "}
            {rest.length > 0 && (
              <Tip
                content={
                  <ul className="tab-release-more">
                    {rest.map((r) => (
                      <li key={r.id}>
                        {r.label}, {releaseDay(r, { long: true })}
                      </li>
                    ))}
                  </ul>
                }
              >
                <button type="button" className="tab-release-more-button" aria-label={`and ${rest.length} more: ${rest.map((r) => `${r.label}, ${releaseDay(r, { long: true })}`).join("; ")}`}>
                  and {rest.length} more
                </button>
              </Tip>
            )}
          </span>
        </span>
      )}
      {recent.map((r) => {
        const state = releaseState(r);
        const day = formatDate(r.date, { year: false });
        return (
          <span key={r.id} className={`tab-release-part is-${state ?? "released"}`}>
            {state === "in_dashboard" ? (
              <CircleCheck size={14} aria-hidden="true" />
            ) : state === "awaiting" ? (
              <Hourglass size={14} aria-hidden="true" />
            ) : (
              <CalendarDays size={14} aria-hidden="true" />
            )}
            <span>
              {r.label}, {day}
              {state === "in_dashboard" && " in the tracker"}
              {state === "awaiting" && " — due in the tracker shortly"}
              {state === "upcoming" && " — upcoming data"}
            </span>
          </span>
        );
      })}
    </p>
  );
}

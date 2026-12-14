import useDataFile from "../../hooks/useDataFile";
import { FILES, PARSE } from "../../utils/dataContract";
import { DIALS } from "../../utils/views";
import Dial from "./Dial";

/**
 * The four dials under the title band, above the tabs (PLAN.md section 6):
 * Prices, Jobs, Pay and Growth, from dials.json. On every page; it scrolls
 * away while the tab bar stays. Four in a row, two by two, then one column.
 */
export default function DialStrip() {
  const file = useDataFile(FILES.dials, PARSE.dials);
  return (
    <section className="dial-strip" aria-label="Headline dials">
      <div className="dial-grid">
        {DIALS.map((spec) => (
          <Dial key={spec.key} spec={spec} dial={file.rows?.[spec.key] ?? file.rows?.[spec.series] ?? null} status={file.status} />
        ))}
      </div>
    </section>
  );
}

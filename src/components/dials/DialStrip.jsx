import useDataFile from "../../hooks/useDataFile";
import { FILES, PARSE } from "../../utils/dataContract";
import { useCountry } from "../../utils/country";
import { usSpelling } from "../../utils/values";
import LegendBox, { DeviationScale } from "../legend/LegendBox";
import Dial from "./Dial";

/**
 * The four dials under the title band, above the tabs (PLAN.md section 6):
 * Prices, Jobs, Pay and Growth, from dials.json. On every page; it scrolls
 * away while the tab bar stays. Four in a row, then two by two. Under them,
 * one legend for the four: the dial colour scale (the heat map's), compact.
 */
export default function DialStrip() {
  const { dials, code } = useCountry();
  const file = useDataFile(FILES.dials, PARSE.dials);
  return (
    <section className="dial-strip" aria-label="Headline dials">
      <div className="dial-grid">
        {dials.map((spec) => (
          <Dial key={spec.key} spec={spec} dial={file.rows?.[spec.key] ?? file.rows?.[spec.series] ?? null} status={file.status} />
        ))}
      </div>
      <LegendBox className="dial-strip-legend" label={usSpelling("Dial colours", code)}>
        <DeviationScale compact />
      </LegendBox>
    </section>
  );
}

import useDataFile from "../../hooks/useDataFile";
import { FILES, PARSE } from "../../utils/dataContract";
import { useCountry } from "../../utils/country";
import { usSpelling } from "../../utils/values";
import LegendBox, { DeviationScale } from "../legend/LegendBox";
import Dial from "./Dial";
import { readGood } from "../../utils/deviation";

/**
 * The dials at the top of Overview (PLAN.md section 6): Prices, Jobs,
 * Pay and Growth (no Pay on the US page), from dials.json. All in one row, then
 * two by two. Under them, one legend: the dial colour scale (the heat map's), compact:
 * blue better than the 2016-19 average, red worse.
 */
export default function DialStrip() {
  const { dials, code } = useCountry();
  const file = useDataFile(FILES.dials, PARSE.dials);
  // The neutral key only when a dial has no better direction (dials.json good)
  const neutral = dials.some((spec) => {
    const dial = file.rows?.[spec.key] ?? file.rows?.[spec.series];
    return dial != null && readGood(dial.good) === "neutral";
  });
  return (
    <section className="dial-strip" aria-label="Headline dials">
      <div className="dial-grid" style={{ "--dials": dials.length }}>
        {dials.map((spec) => (
          <Dial key={spec.key} spec={spec} dial={file.rows?.[spec.key] ?? file.rows?.[spec.series] ?? null} status={file.status} />
        ))}
      </div>
      <LegendBox className="dial-strip-legend" label={usSpelling("Dial colours", code)}>
        <DeviationScale compact neutral={neutral} />
      </LegendBox>
    </section>
  );
}

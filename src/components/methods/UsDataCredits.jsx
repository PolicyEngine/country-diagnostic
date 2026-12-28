import { ChartLine, Landmark, Percent, Scale, Users } from "lucide-react";
import { Points } from "./MethodsParts";

/** A link that opens the publisher's page in a new tab. */
function Out({ href, children }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

const NY_FED_TERMS = "https://www.newyorkfed.org/privacy/termsofuse";

/**
 * The credits US data publishers ask for, in their own form of words where
 * they set one (each publisher's terms were read on 27 or 28 December 2026).
 */
export function UsDataCredits() {
  return (
    <Points
      label="Data credits"
      items={[
        {
          key: "nyfed",
          icon: Landmark,
          lead: "New York Fed: supply chain index",
          text: (
            <>
              © 2026 Federal Reserve Bank of New York. Content from the New York Fed subject to the <Out href={NY_FED_TERMS}>Terms of Use</Out> at newyorkfed.org.
            </>
          ),
        },
        {
          key: "effr",
          icon: Percent,
          lead: "New York Fed: federal funds target range",
          text: (
            <>
              The EFFR data is subject to the <Out href={NY_FED_TERMS}>Terms of Use</Out> posted at newyorkfed.org. The New York Fed is not responsible for publication of the EFFR data by PolicyEngine, does not sanction or endorse any
              particular republication, and has no liability for your use. PolicyEngine takes the range at the end of each month.
            </>
          ),
        },
        {
          key: "sce",
          icon: Users,
          lead: "New York Fed: Survey of Consumer Expectations",
          text: (
            <>
              Source: Survey of Consumer Expectations, ©2013-2020 Federal Reserve Bank of New York. The SCE data are available without charge at{" "}
              <Out href="https://www.newyorkfed.org/microeconomics/sce">newyorkfed.org/microeconomics/sce</Out> and may be used subject to license terms posted there. The New York Fed disclaims any responsibility for this analysis and
              interpretation of Survey of Consumer Expectations data.
            </>
          ),
        },
        {
          key: "dallas",
          icon: Scale,
          lead: "Dallas Fed",
          text: (
            <>
              Source: Federal Reserve Bank of Dallas, <Out href="https://www.dallasfed.org/research/pce">Trimmed Mean PCE Inflation Rate</Out>. The Bank&apos;s <Out href="https://www.dallasfed.org/fed/disclaimer">terms of use</Out> allow
              reproduction with credit to the Bank when it is not for private gain.
            </>
          ),
        },
        {
          key: "cleveland",
          icon: Scale,
          lead: "Cleveland Fed",
          text: (
            <>
              Federal Reserve Bank of Cleveland: <Out href="https://doi.org/10.26509/frbc-mediancpi">Median Consumer Price Index</Out>,{" "}
              <Out href="https://doi.org/10.26509/frbc-trimmedmeancpi">16 Percent Trimmed-Mean Consumer Price Index</Out> and <Out href="https://doi.org/10.26509/frbc-infexp">Inflation Expectations</Out>, licensed under{" "}
              <Out href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</Out>. Both CPI measures are changed here: PolicyEngine compounds the
              Bank&apos;s monthly changes in the median and the trimmed mean into 12-month changes, available under the same license.
            </>
          ),
        },
        {
          key: "atlanta",
          icon: Scale,
          lead: "Atlanta Fed",
          text: (
            <>
              Source: Federal Reserve Bank of Atlanta, <Out href="https://www.atlantafed.org/research-and-data/data/sticky-price-cpi">Sticky-Price CPI</Out> (core sticky-price and flexible-price measures) and{" "}
              <Out href="https://www.atlantafed.org/research-and-data/data/wage-growth-tracker">Wage Growth Tracker</Out>. The Bank&apos;s{" "}
              <Out href="https://www.atlantafed.org/terms-of-use">terms of use</Out> allow reproduction with attribution to the Bank when it is not for commercial gain.
            </>
          ),
        },
        {
          key: "epu",
          icon: ChartLine,
          lead: "Economic policy uncertainty",
          text: (
            <>
              Source: &quot;Measuring Economic Policy Uncertainty&quot; by Scott Baker, Nicholas Bloom and Steven J. Davis at <Out href="https://www.policyuncertainty.com/us_monthly.html">www.PolicyUncertainty.com</Out>, licensed under{" "}
              <Out href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</Out>. Shown as published, rounded.
            </>
          ),
        },
      ]}
    />
  );
}

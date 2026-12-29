import { Percent } from "lucide-react";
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
      ]}
    />
  );
}

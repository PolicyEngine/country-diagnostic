import mark from "@/assets/policyengine-white-square.svg";
import "./HomeButton.css";

/** Where the band's mark leads: PolicyEngine's UK home page */
export const POLICYENGINE_HOME = "https://policyengine.org/uk";

/**
 * PolicyEngine's mark, left of the band's title: a link to PolicyEngine's
 * home page, in the same tab, as the site header's logo is.
 */
export default function TitleMark() {
  return (
    <a href={POLICYENGINE_HOME} className="title-mark-link" aria-label="PolicyEngine home">
      <Mark className="title-mark" hidden />
    </a>
  );
}

/** PolicyEngine's square mark (@policyengine/ui-kit's white-square.svg). */
function Mark({ className, hidden = false }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={mark.src ?? mark} alt="" className={className} aria-hidden={hidden ? "true" : undefined} />;
}

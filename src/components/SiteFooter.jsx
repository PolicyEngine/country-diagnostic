// Compact PolicyEngine site footer, as rendered by the published UK dashboards
// (uk-childcare-100k-threshold, uk-living-standards-outlook): small
// white logo, the links in one row, copyright. Replaces the ui-kit shell's
// taller stacked footer (PolicyEngineShell showFooter={false}).
import logo from "@/assets/policyengine-white.svg";

// The UK's links: the default when the layout passes none (tests)
const FOOTER_LINKS = [
  { label: "About us", href: "https://policyengine.org/uk/team" },
  { label: "Donate", href: "https://policyengine.org/uk/donate" },
  { label: "Developer tools", href: "https://policyengine.org/uk/dev-tools" },
  { label: "Privacy policy", href: "https://policyengine.org/uk/privacy" },
  { label: "Terms and conditions", href: "https://policyengine.org/uk/terms" },
];

export default function SiteFooter({ links = FOOTER_LINKS, home = "https://policyengine.org/uk", homeLabel = "PolicyEngine UK home" }) {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <a href={home} aria-label={homeLabel} className="site-footer-logo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logo.src} alt="PolicyEngine" />
        </a>
        <nav aria-label="PolicyEngine site footer" className="site-footer-links">
          {links.map((link) => (
            <a key={link.label} href={link.href}>
              {link.label}
            </a>
          ))}
        </nav>
        <p className="site-footer-copy">&copy; {new Date().getFullYear()} PolicyEngine</p>
      </div>
    </footer>
  );
}

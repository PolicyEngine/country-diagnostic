import Tip from "../Tip";
import { GLOSSARY } from "./glossary";
import "./GlossaryTerm.css";

/**
 * A glossary term in running text: a dotted underline, its definition in a
 * tip on hover, focus or tap. An unknown key shows the text plainly.
 *
 * <GlossaryTerm term="cpi">CPI</GlossaryTerm>
 *
 * @param {Object} props
 * @param {string} props.term - A GLOSSARY key ("cpi", "sd", …)
 * @param {import("react").ReactNode} [props.children] - The text shown, else the term itself
 */
export default function GlossaryTerm({ term, children = null }) {
  const entry = GLOSSARY[term];
  if (!entry) return children;
  return (
    <Tip
      wide
      content={
        <>
          <strong>{entry.term}</strong>: {entry.meaning}
        </>
      }
    >
      <button type="button" className="glossary-term">
        {children ?? entry.term}
      </button>
    </Tip>
  );
}

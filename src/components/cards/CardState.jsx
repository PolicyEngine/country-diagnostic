import Placeholder from "../views/Placeholder";
import "./cards.css";

const LINES = {
  loading: "Loading the data…",
  missing: "This chart appears once its data is published.",
  error: "The data for this chart could not be loaded. Try reloading the page.",
};

const CHIPS = { loading: "Loading", missing: "Coming soon", error: "Not loaded" };

/**
 * A card whose data is not there: loading, not published yet (the data
 * job has not written its file) or failed to load. Same size and place as
 * the card it stands for, so the page does not jump when the data lands.
 *
 * @param {Object} props
 * @param {string} props.title
 * @param {string} [props.icon]
 * @param {"loading"|"missing"|"error"|string} props.status
 * @param {string} [props.line] - What the card will show, under the status line
 */
export default function CardState({ title, icon, status, line }) {
  const key = LINES[status] ? status : "missing";
  return (
    <div className="card-state" data-state={key} aria-busy={key === "loading" ? "true" : undefined}>
      <Placeholder title={title} icon={icon} chip={CHIPS[key]} line={line ? `${line} ${LINES[key]}` : LINES[key]} />
    </div>
  );
}

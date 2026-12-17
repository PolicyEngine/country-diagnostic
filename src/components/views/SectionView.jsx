import { useState } from "react";
import SubTabs, { SubTabPanel, useSubTabParam } from "../SubTabs";
import TopicContent from "./TopicContent";

/**
 * A tab with sub-tabs (utils/views.js; Public finances and Households): the
 * sub-tab band, then the chosen sub-tab's panel. The open sub-tab is kept
 * in the address as ?sub=; the first is the default. Sub-tabs opened so far
 * stay mounted, hidden while another is shown.
 *
 * @param {Object} props
 * @param {import("../../utils/views").View} props.view
 * @param {boolean} [props.active] - Whether the view is shown
 */
export default function SectionView({ view, active = true }) {
  const values = view.subTabs.map((tab) => tab.value);
  const [sub, setSub] = useSubTabParam(values, active);
  const [visited, setVisited] = useState([sub]);
  if (!visited.includes(sub)) setVisited([...visited, sub]);
  return (
    <>
      <SubTabs
        tabs={view.subTabs}
        value={sub}
        onChange={setSub}
        ariaLabel={`${view.label} sections`}
        idPrefix={view.value}
      />
      {view.subTabs
        .filter((tab) => visited.includes(tab.value))
        .map((tab) => (
          <SubTabPanel key={tab.value} idPrefix={view.value} value={tab.value} hidden={tab.value !== sub}>
            <TopicContent section={tab} tab={view.value} />
          </SubTabPanel>
        ))}
    </>
  );
}

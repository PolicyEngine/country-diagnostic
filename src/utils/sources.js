/**
 * The external sources the page names, each once: id → { label, url }.
 * Link text comes from `label`; every link opens in a new tab. A source
 * whose page does not exist yet has `url: null` and is written as plain
 * text until it does. Each series' publisher is added from the series
 * configuration (config/series.yaml, PLAN.md section 9) as its charts land.
 */
export const SOURCES = {
  policyengine_uk_model: {
    label: "PolicyEngine UK",
    url: "https://policyengine.org/uk/model",
  },
};

export const EXTERNAL = { target: "_blank", rel: "noopener noreferrer" };

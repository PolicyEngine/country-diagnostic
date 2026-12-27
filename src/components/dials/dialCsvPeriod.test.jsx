import { expect, it } from "vitest";
import { dialCsv } from "./Dial";

const heading = (dial) => dialCsv({ dial: { label: "Rate", value: 1, ...dial }, title: "T", measure: "Rate", base: null }).split("\r\n").find((l) => l.startsWith("Period"));

it("says in a dial's CSV which month of a 3-month window dates each row", () => {
  // The Labour Force Survey by its middle month, pay and GDP by the last
  expect(heading({ period: "2026-09", period_name: "August to October 2026" })).toMatch(/^Period \(3-month windows by their middle month\),/);
  expect(heading({ period: "2026-10", period_name: "August to October 2026" })).toMatch(/^Period \(3-month windows by their last month\),/);
  // A single month or a quarter needs no note
  expect(heading({ period: "2026-11", period_name: "November 2026" })).toMatch(/^Period,/);
  expect(heading({ period: "2026-Q3", period_name: "July to September 2026" })).toMatch(/^Period,/);
});

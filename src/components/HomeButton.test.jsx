import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CountryProvider } from "../utils/country";
import TitleMark from "./HomeButton";

describe("the title's mark", () => {
  it.each(["uk", "us"])("leads to PolicyEngine's own %s home page", (country) => {
    render(
      <CountryProvider country={country}>
        <TitleMark />
      </CountryProvider>,
    );
    expect(screen.getByRole("link", { name: "PolicyEngine home" })).toHaveAttribute("href", `https://policyengine.org/${country}`);
  });
});

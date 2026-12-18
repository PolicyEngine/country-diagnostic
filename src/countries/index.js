import { UK } from "./uk";
import { US } from "./us";

/** Every country the app can serve, by its address segment. */
export const COUNTRIES = { uk: UK, us: US };

/** The countries the build serves (generateStaticParams); any other is a 404. */
export const ENABLED_COUNTRIES = ["uk", "us"];

export const countryConfig = (code) => COUNTRIES[code] ?? UK;

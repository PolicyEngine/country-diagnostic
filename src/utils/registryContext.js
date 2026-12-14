import { createContext, useContext } from "react";

/**
 * The series registry and run dates, read from public/data at build
 * (app/page.tsx) and given to the Sources and methods tab:
 * { registry: [{ id, label, short_label, unit, frequency, transform,
 * period_convention, data_through, source, release }], updated, checked }.
 */
export const RegistryContext = createContext({ registry: [], updated: null, checked: null });

export const useRegistry = () => useContext(RegistryContext);

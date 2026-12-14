import { configure } from "@testing-library/react";
import "@testing-library/jest-dom";

// The most a findBy or waitFor waits on a busy machine, not what it checks.
configure({ asyncUtilTimeout: 10000 });

// Mock ResizeObserver for Recharts ResponsiveContainer
global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

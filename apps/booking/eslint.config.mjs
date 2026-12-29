import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";

const eslintConfig = defineConfig([
  ...nextVitals,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".next-staging/**",
    ".next-prev-*/**",
    ".next-failed-*/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Prisma client is generated at build/dev time
    "generated/**",
  ]),
  {
    rules: {
      // Existing dashboard forms sync props → state in effects; keep as warnings
      // until those flows are refactored to derived state / key remounts.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/immutability": "warn",
    },
  },
]);

export default eslintConfig;

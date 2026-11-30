import { defineConfig } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/**
 * Module boundary rules (plan §12):
 * - Only `src/db/repositories/**` may import Mongoose models.
 * - `src/modules/**` must not import another module's internals directly;
 *   cross-module use goes through exported service functions.
 */
const boundaryRules = {
  "no-restricted-imports": [
    "error",
    {
      patterns: [
        {
          group: ["**/db/models/*"],
          message:
            "Modules must not import Mongoose models directly. Use src/db/repositories/* instead — this is where business scoping is enforced.",
        },
      ],
    },
  ],
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    ignores: [
      ".next/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
      "node_modules/**",
      "coverage/**",
    ],
  },
  {
    // Type-aware linting for the financial modules (plan §15.5).
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["src/modules/**/*.ts", "src/modules/**/*.tsx"],
    rules: boundaryRules,
  },
  {
    files: ["src/db/repositories/**/*.ts"],
    rules: { "no-restricted-imports": "off" },
  },
  {
    files: [
      "src/modules/common/**/*.ts",
      "src/modules/inventory/**/*.ts",
      "src/modules/sales/**/*.ts",
      "src/modules/customers/**/*.ts",
      "src/modules/auth/**/*.ts",
    ],
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unsafe-assignment": "error",
      "@typescript-eslint/no-unsafe-member-access": "error",
    },
  },
  {
    files: ["tests/**/*.ts", "tests/**/*.tsx"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
    },
  },
]);

export default eslintConfig;

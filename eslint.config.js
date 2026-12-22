import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import { defineConfig } from "eslint/config";

export default defineConfig(
  {
    ignores: [
      "dist/",
      "dist-e2e/",
      "coverage/",
      "test-results/",
      "playwright-report/",
      "node_modules/",
      "agents/",
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ["scripts/**/*.mjs", "*.js"],
    languageOptions: { globals: globals.node },
  },
  {
    // Console scripts the owner pastes into a page run in the browser.
    files: ["docs/**/*.js"],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ["src/**/*.ts"],
    languageOptions: { globals: globals.browser },
  },
);

import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "build/**", "node_modules/**", "docs/**", "rev/**"] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    // Plain ESM scripts under tests/ (the network preload and the session seeder) run in Node.
    files: ["tests/**/*.mjs"],
    languageOptions: {
      globals: {
        process: "readonly",
        console: "readonly",
        URL: "readonly",
        Buffer: "readonly",
        setImmediate: "readonly",
      },
    },
  },
);

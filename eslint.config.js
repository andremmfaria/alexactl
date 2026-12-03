import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "build/**",
      "node_modules/**",
      "docs/**",
      "rev/**",
      "lib/alexa-client/src/generated/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    // Typed linting: the rules that catch floating and misused promises need type information.
    // A dropped await on a write path can silently skip or apply a call. The four tsconfigs are the
    // ones the repo already uses: root (src, tests), the client library (src, __tests__), and the
    // tools. Plain JS and ESM scripts have no program, so they get the untyped rule set only.
    files: ["**/*.ts"],
    languageOptions: {
      parserOptions: {
        project: ["./tsconfig.json", "./lib/alexa-client/tsconfig.json", "./tools/tsconfig.json"],
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    // Tests mock typed interfaces with loose JSON and async stubs. The no-unsafe-* family (85
    // findings, all in tests) and require-await (162, async mocks that satisfy an async
    // interface) are off here only. no-floating-promises and no-misused-promises stay on.
    files: ["**/__tests__/**/*.ts", "tests/**/*.ts", "src/testing/**/*.ts"],
    rules: {
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-unsafe-return": "off",
      "@typescript-eslint/require-await": "off",
    },
  },
  {
    files: ["**/*.{js,mjs,cjs}", "**/*.d.mts"],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    // Boundary for the generated client library (plan T1.2): it must stay free of the CLI and of
    // the third-party Alexa libraries, so it can be published and consumed on its own. The
    // relative pattern needs three or more "../" because "../src" inside the package is its own
    // source. Only the library side is restricted: src/gateway/adapters/remoteLib.ts is the
    // intended home of alexa-remote2 but src/session and others import it today, so a rule over
    // src/ is deferred until that code has moved.
    files: ["lib/alexa-client/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "alexa-remote2",
              message: "lib/alexa-client must not depend on alexa-remote2.",
            },
            {
              name: "alexa-cookie2",
              message: "lib/alexa-client must not depend on alexa-cookie2.",
            },
            { name: "alexactl", message: "lib/alexa-client must not depend on alexactl." },
          ],
          patterns: [
            {
              regex: "^(\\.\\./){3,}src(/|$)",
              message: "lib/alexa-client must not import the alexactl src tree.",
            },
            {
              group: ["alexa-remote2/*", "alexa-cookie2/*", "alexactl/*"],
              message: "lib/alexa-client must not import alexactl or the Alexa client libraries.",
            },
          ],
        },
      ],
    },
  },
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

const js = require("@eslint/js");
const globals = require("globals");
const prettier = require("eslint-config-prettier");

module.exports = [
  { ignores: ["node_modules/", "renderer/assets/"] },

  // Main process, build scripts and unit tests: Node.js
  {
    files: ["main.js", "main/**/*.js", "scripts/**/*.js", "test/**/*.js"],
    languageOptions: { globals: globals.node },
    rules: { ...js.configs.recommended.rules },
  },

  // Preload: Node + browser (contextBridge)
  {
    files: ["preload/**/*.js"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: { ...js.configs.recommended.rules },
  },

  // Renderer: browser
  {
    files: ["renderer/**/*.js"],
    languageOptions: { globals: globals.browser },
    rules: { ...js.configs.recommended.rules },
  },

  // Prettier last, turns off rules that conflict with formatting
  prettier,
];

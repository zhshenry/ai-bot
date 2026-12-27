// ws is CommonJS and requires Node's own modules, which an ESM bundle reaches
// only through a require of its own (esbuild otherwise throws "Dynamic require
// of "events" is not supported" when it loads).
// @larksuiteoapi/node-sdk 1.77.0 also reads __dirname when detecting its package version.
// TypeScript 6 reads __filename when initializing its Node system for JSX transpilation.
export const NODE_REQUIRE = {
  js: 'import { createRequire as __aibotCreateRequire } from "node:module";\nconst require = __aibotCreateRequire(import.meta.url);\nconst __dirname = import.meta.dirname;\nconst __filename = import.meta.filename;',
};

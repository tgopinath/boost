// Lint: npx eslint@9 .   (no install needed; globals are listed here so the config has no imports)
const browser = Object.fromEntries([
  'window', 'document', 'navigator', 'location', 'history', 'localStorage', 'sessionStorage', 'performance',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'structuredClone', 'console',
  'URL', 'URLSearchParams', 'CSS', 'HTMLImageElement', 'addEventListener', 'confirm', 'alert', 'fetch', 'Response',
  'caches', 'self', 'FileReader', 'Image', 'Blob', 'requestAnimationFrame', 'getComputedStyle', 'crypto',
].map((g) => [g, 'readonly']));
const node = Object.fromEntries(['process', 'console', 'setTimeout', 'clearTimeout', 'URL', 'structuredClone', 'globalThis', 'Buffer'].map((g) => [g, 'readonly']));

const rules = {
  'no-undef': 'error',
  'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
  'no-unreachable': 'error',
  'no-dupe-keys': 'error',
  'no-duplicate-case': 'error',
  'no-redeclare': 'error',
  'no-const-assign': 'error',
  'no-self-assign': 'error',
  'no-dupe-else-if': 'error',
  'no-unsafe-negation': 'error',
  'use-isnan': 'error',
  'valid-typeof': 'error',
  'eqeqeq': ['error', 'smart'],
  'no-var': 'error',
  'prefer-const': 'error',
};

export default [
  { ignores: ['node_modules/**', 'prototype/**', 'firebase/node_modules/**'] },
  { files: ['src/**/*.js', 'sw.js'], languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: browser }, rules },
  { files: ['sw.js'], languageOptions: { sourceType: 'script' } },
  { files: ['tests/**/*.mjs', 'tools/**/*.mjs', 'firebase/**/*.mjs', 'eslint.config.mjs'], languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...node, ...browser } }, rules },
];

import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['dist/**'],
  },
  {
    rules: {
      'quotes': ['error', 'single'],
      'indent': ['error', 2, { 'SwitchCase': 0 }],
      'linebreak-style': ['error', 'unix'],
      'semi': ['error', 'always'],
      'comma-dangle': ['error', 'always-multiline'],
      'dot-notation': 'error',
      'eqeqeq': ['error', 'smart'],
      'curly': ['error', 'all'],
      'brace-style': ['error'],
      'prefer-arrow-callback': 'warn',
      'max-len': ['warn', 160],
      'object-curly-spacing': ['error', 'always'],
      'no-use-before-define': 'off',
      '@typescript-eslint/no-use-before-define': ['error', { 'classes': false, 'enums': false }],
      '@typescript-eslint/no-unused-vars': ['error', { 'caughtErrors': 'none' }],
    },
  },
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
    },
  },
  {
    files: ['test/**/*.js'],
    languageOptions: {
      globals: { Buffer: 'readonly', console: 'readonly', process: 'readonly', URL: 'readonly', setImmediate: 'readonly', setTimeout: 'readonly',
        structuredClone: 'readonly' },
    },
  },
  {
    /* Mostly text */
    files: ['test/report.js', 'test/system/testcase.js'],
    rules: { 'max-len': 'off' },
  },
  {
    files: ['homebridge-ui/**/*.js'],
    languageOptions: {
      globals: { console: 'readonly', document: 'readonly', structuredClone: 'readonly', window: 'readonly' },
    },
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
);

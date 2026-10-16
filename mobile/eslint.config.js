const parser = require('@typescript-eslint/parser');
const typescript = require('@typescript-eslint/eslint-plugin');
const hooks = require('eslint-plugin-react-hooks');
const globals = require('globals');

module.exports = [
  {ignores: ['node_modules/**', 'android/**', 'ios/**', 'coverage/**']},
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {parser, parserOptions: {ecmaVersion: 2022, sourceType: 'module', ecmaFeatures: {jsx: true}}, globals: {...globals.node, ...globals.jest}},
    plugins: {'@typescript-eslint': typescript, 'react-hooks': hooks},
    rules: {
      'no-constant-condition': 'error', 'no-dupe-keys': 'error', 'no-unreachable': 'error', 'no-unsafe-finally': 'error', 'no-eval': 'error',
      '@typescript-eslint/no-unused-vars': ['error', {argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_'}],
      'react-hooks/rules-of-hooks': 'error',
    },
  },
];

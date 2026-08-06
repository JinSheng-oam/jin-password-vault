const babelParser = require('@babel/eslint-parser')
const globals = require('globals')

module.exports = [
  {
    ignores: ['dist/**', 'node_modules/**', 'public/bcrypt/**'],
    linterOptions: {
      reportUnusedDisableDirectives: 'off'
    }
  },
  {
    files: ['src/**/*.js'],
    languageOptions: {
      parser: babelParser,
      parserOptions: {
        requireConfigFile: false,
        sourceType: 'module',
        babelOptions: {
          presets: ['@babel/preset-react'],
          plugins: [
            ['@babel/plugin-proposal-decorators', { legacy: true }],
            '@babel/plugin-proposal-class-properties'
          ]
        }
      },
      globals: globals.browser
    },
    rules: {
      'no-undef': 'error'
    }
  },
  {
    files: ['public/preload.js', 'scripts/**/*.js', 'webpack.config.js'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: {
        ...globals.browser,
        ...globals.node
      }
    },
    rules: {
      'no-undef': 'error'
    }
  }
]

const babelParser = require('@babel/eslint-parser')
const globals = require('globals')

module.exports = [
  {
    ignores: ['dist/**', 'dist-edge/**', 'artifacts/**', 'node_modules/**', 'public/bcrypt/**'],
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
          plugins: [['@babel/plugin-proposal-decorators', { legacy: true }], '@babel/plugin-transform-class-properties']
        }
      },
      globals: globals.browser
    },
    rules: {
      'no-constant-condition': 'error',
      'no-dupe-keys': 'error',
      'no-undef': 'error',
      'no-unreachable': 'error',
      'no-unsafe-finally': 'error'
    }
  },
  {
    files: ['edge-extension/src/**/*.js'],
    languageOptions: {
      parser: babelParser,
      parserOptions: {
        requireConfigFile: false,
        sourceType: 'module',
        babelOptions: {
          presets: ['@babel/preset-react']
        }
      },
      globals: {
        ...globals.browser,
        ...globals.serviceworker,
        ...globals.webextensions
      }
    },
    rules: {
      'no-constant-condition': 'error',
      'no-dupe-keys': 'error',
      'no-undef': 'error',
      'no-unreachable': 'error',
      'no-unsafe-finally': 'error'
    }
  },
  {
    files: ['windows/**/*.jsx', 'windows/ui/**/*.js', 'windows/vault/**/*.js'],
    languageOptions: {
      parser: babelParser,
      parserOptions: {
        requireConfigFile: false,
        sourceType: 'module',
        babelOptions: { presets: ['@babel/preset-react'] }
      },
      globals: globals.browser
    },
    rules: {
      'no-constant-condition': 'error',
      'no-dupe-keys': 'error',
      'no-undef': 'error',
      'no-unreachable': 'error',
      'no-unsafe-finally': 'error'
    }
  },
  {
    files: [
      'windows/main.js',
      'windows/ai-runtime.js',
      'windows/main/**/*.js',
      'windows/preload.cjs',
      'public/preload.js',
      'public/preload/**/*.js',
      'public/edge-bridge.js',
      'public/ai-vault.js',
      'public/entry-policy.js',
      'public/entry-tags.js',
      'public/totp-web.js',
      'public/password-health.js',
      'public/codex-models.js',
      'public/mobile-sync*.js',
      'public/mobile-pairing.js',
      'scripts/**/*.js',
      'webpack*.config.js'
    ],
    languageOptions: {
      sourceType: 'commonjs',
      globals: {
        ...globals.browser,
        ...globals.node,
        ...globals.webextensions
      }
    },
    rules: {
      'no-constant-condition': 'error',
      'no-dupe-keys': 'error',
      'no-undef': 'error',
      'no-unreachable': 'error',
      'no-unsafe-finally': 'error'
    }
  }
]

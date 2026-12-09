const path = require('path')
const outputPath = path.join(__dirname, 'dist')
const CopyWebpackPlugin = require('copy-webpack-plugin')
const TerserPlugin = require('terser-webpack-plugin')

module.exports = {
  target: 'web',
  mode: 'development',
  entry: {
    index: './src/index.js'
  },
  output: {
    filename: '[name].js',
    path: outputPath,
    publicPath: './'
  },
  plugins: [new CopyWebpackPlugin({
    patterns: [{ from: 'public', to: outputPath, globOptions: { ignore: ['**/release-update.js', '**/release-update.d.ts'] } }]
  })],
  performance: {
    hints: false
  },
  optimization: {
    minimizer: [
      new TerserPlugin({
        exclude:
          /(?:^|[\\/])(?:preload|entry-tags|totp-web|entry-policy|password-health|browser-import-plan|conflict-diff|webdav-presets|save-status|edge-bridge|ai-vault|ai-structured|codex-models|mobile-sync|mobile-sync-core|mobile-sync-transport|mobile-sync-runtime|mobile-sync-maintenance|mobile-sync-outbox|mobile-sync-coordinator|mobile-sync-journal|mobile-pairing|selfhost-sync)\.js$|(?:bcrypt|preload)[\\/].*\.js$/
      })
    ]
  },
  module: {
    rules: [
      {
        test: /\.js$/,
        exclude: /node_modules/,
        use: {
          loader: 'babel-loader',
          options: {
            presets: [['@babel/preset-env', { targets: { chrome: 91 } }], '@babel/preset-react'],
            plugins: [
              ['@babel/plugin-proposal-decorators', { legacy: true }],
              '@babel/plugin-transform-class-properties'
            ]
          }
        }
      },
      {
        test: /\.(less|css)$/,
        use: [
          {
            loader: 'style-loader'
          },
          {
            loader: 'css-loader',
            options: { url: false }
          },
          {
            loader: 'less-loader'
          }
        ]
      }
    ]
  }
}

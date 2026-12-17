const path = require('path')
const CopyWebpackPlugin = require('copy-webpack-plugin')

module.exports = {
  target: 'web',
  mode: 'development',
  entry: {
    'service-worker': './edge-extension/src/service-worker.js',
    'content-script': './edge-extension/src/content-script.js',
    'passkey-main': './edge-extension/src/passkey-main.js',
    popup: './edge-extension/src/popup.js',
    sidepanel: './edge-extension/src/sidepanel.js'
  },
  output: {
    filename: '[name].js',
    chunkFilename: 'chunks/[name].js',
    publicPath: '',
    path: path.join(__dirname, 'dist-edge'),
    clean: true,
    globalObject: 'self'
  },
  plugins: [
    new CopyWebpackPlugin({
      patterns: [
        { from: 'edge-extension/public', to: '.' },
        { from: 'public/logo.png', to: 'logo.png' }
      ]
    })
  ],
  performance: {
    hints: false
  },
  optimization: {
    splitChunks: {
      chunks: 'initial',
      cacheGroups: {
        default: false,
        defaultVendors: false,
        vaultUi: {
          name: 'vault-ui',
          chunks: chunk => chunk.name === 'popup' || chunk.name === 'sidepanel',
          minChunks: 2,
          enforce: true
        }
      }
    },
    runtimeChunk: false
  },
  module: {
    rules: [
      {
        test: /\.js$/,
        exclude: /node_modules/,
        use: {
          loader: 'babel-loader',
          options: {
            presets: [['@babel/preset-env', { targets: { chrome: 114 } }], '@babel/preset-react']
          }
        }
      },
      {
        test: /\.(less|css)$/,
        use: ['style-loader', 'css-loader', 'less-loader']
      }
    ]
  }
}

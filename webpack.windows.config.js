const path = require('path')
const CopyWebpackPlugin = require('copy-webpack-plugin')

const outputPath = path.join(__dirname, 'windows-build')
const babel = {
  loader: 'babel-loader',
  options: {
    presets: [['@babel/preset-env', { targets: { chrome: 120 } }], '@babel/preset-react'],
    plugins: [['@babel/plugin-proposal-decorators', { legacy: true }], '@babel/plugin-transform-class-properties']
  }
}

module.exports = (env, argv = {}) => {
  const isProd = argv.mode === 'production'
  return [
  {
    name: 'windows-main',
    mode: isProd ? 'production' : 'development',
    target: 'electron-main',
    entry: './windows/main.js',
    output: { filename: 'main.cjs', path: outputPath, library: { type: 'commonjs2' } },
    module: { rules: [{ test: /\.js$/, exclude: /node_modules/, use: babel }] },
    node: { __dirname: false, __filename: false },
    externals: { electron: 'commonjs electron' },
    optimization: { splitChunks: false, runtimeChunk: false }
  },
  {
    name: 'windows-renderer',
    mode: isProd ? 'production' : 'development',
    devtool: isProd ? false : 'source-map',
    target: 'web',
    entry: './windows/renderer.jsx',
    resolve: { extensions: ['.jsx', '.js', '.json'] },
    output: { filename: 'renderer.js', path: outputPath, publicPath: './', assetModuleFilename: 'assets/[contenthash][ext]' },
    module: {
      rules: [
        { test: /\.jsx?$/, exclude: /node_modules/, use: babel },
        { test: /\.css$/, use: ['style-loader', 'css-loader'] },
        { test: /\.less$/, use: ['style-loader', 'css-loader', 'less-loader'] }
      ]
    },
    plugins: [
      new CopyWebpackPlugin({
        patterns: [
          { from: 'windows/index.html', to: 'index.html' },
          { from: 'windows/preload.cjs', to: 'preload.cjs' },
          { from: 'windows/icon.ico', to: 'icon.ico' },
          { from: 'windows/assets/tray-icon.png', to: 'tray-icon.png' },
          { from: 'public/logo.png', to: 'logo.png' }
        ]
      })
    ],
    performance: { hints: false },
    optimization: { splitChunks: false, runtimeChunk: false }
  }
  ]
}

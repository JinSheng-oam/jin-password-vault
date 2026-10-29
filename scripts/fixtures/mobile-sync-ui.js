const React = require('react')
const ReactDOM = require('react-dom')
const MobileSyncPanel = require('../../src/MobileSyncPanel').default
require('../../src/index.less')

ReactDOM.render(React.createElement(MobileSyncPanel, { keyIV: {} }), document.getElementById('root'))

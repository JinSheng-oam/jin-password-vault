const React = require('react')
const ReactDOM = require('react-dom')
const Home = require('../../src/Home').default

window.mountDragHome = () => ReactDOM.render(
  React.createElement(Home, { ref: instance => { window.dragHome = instance }, keyIV: {}, onOut: () => ReactDOM.unmountComponentAtNode(document.getElementById('root')) }),
  document.getElementById('root')
)

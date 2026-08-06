import React from 'react'
import { message } from 'antd'

export default class SnackbarMessage extends React.Component {
  componentDidUpdate (prevProps) {
    if (prevProps.message !== this.props.message) {
      const { type, body } = this.props.message
      if (!body) return
      message.open({
        type: type || 'info',
        content: body,
        duration: 3
      })
    }
  }

  render () {
    return false
  }
}

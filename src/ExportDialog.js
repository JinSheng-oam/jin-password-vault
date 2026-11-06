import React from 'react'
import { Button, Checkbox, Input, Modal } from 'antd'
import { FileTextOutlined } from '@ant-design/icons'

export default class ExportDialog extends React.Component {
  state = {
    open: false,
    password: '',
    subChecked: false
  }

  componentDidMount () {
    if (this.props.data) this.setState({ open: true, password: '', subChecked: false })
  }

  componentDidUpdate (prevProps) {
    if (prevProps.data !== this.props.data) {
      this.setState({ open: true, password: '', subChecked: false })
    }
  }

  handleClose = (event) => {
    this.setState({ open: false })
  }

  handlePasswordChange = (e) => {
    this.setState({ password: e.target.value })
  }

  handleSubCheckeckChange = (e) => {
    this.setState({ subChecked: e.target.checked })
  }

  getTreeGroupIds = (node, ids) => {
    ids.push(node._id)
    if (node.childs) {
      for (const n of node.childs) {
        this.getTreeGroupIds(n, ids)
      }
    }
  }

  handleExport = () => {
    const { data, group2Accounts } = this.props
    if (!data) return
    const keyIV = window.services.verifyPassword(this.state.password)
    if (!keyIV) {
      return this.props.showMessage('开门密码错误', 'error')
    }
    this.setState({ open: false })
    const accountList = []
    if (this.state.subChecked) {
      const ids = []
      this.getTreeGroupIds(data.group, ids)
      for (const id of ids) {
        const arr = group2Accounts[id]
        if (arr) accountList.push(...arr)
      }
    } else {
      const arr = group2Accounts[data.group._id]
      if (arr) accountList.push(...arr)
    }
    const contentArray = []
    accountList.forEach(x => {
      let content = '【' + window.services.decryptValue(keyIV, x.title) + '】\n'
      content += '用户名：' + window.services.decryptValue(keyIV, x.username) + '\n'
      content += '密码：' + window.services.decryptValue(keyIV, x.password) + '\n'
      if (x.link) {
        content += '链接：' + window.services.decryptValue(keyIV, x.link) + '\n'
      }
      if (x.remark) {
        content += '说明：' + window.services.decryptValue(keyIV, x.remark) + '\n'
      }
      contentArray.push(content)
    })
    window.services.exportFile(contentArray.join('\n'))
  }

  render () {
    const { data } = this.props
    if (!data) return false
    const { open, password, subChecked } = this.state
    return (
      <Modal
        open={open}
        onCancel={this.handleClose}
        title='明文帐号数据导出'
        footer={[
          <Button key='cancel' onClick={this.handleClose}>取消</Button>,
          <Button key='ok' disabled={!password} icon={<FileTextOutlined />} type='primary' onClick={this.handleExport}>
            导出 TXT
          </Button>
        ]}
      >
        <div className='export-dialog-content'>
          <div className='export-dialog-text'>导出「{data.group.name}」明文帐号数据。文件中包含密码，请妥善保管；日常备份请使用设置中的加密备份。</div>
          <Input.Password
            autoFocus
            value={password}
            onChange={this.handlePasswordChange}
            placeholder='开门密码'
            size='large'
          />
          <Checkbox onChange={this.handleSubCheckeckChange} checked={subChecked}>包含子分组帐号数据</Checkbox>
        </div>
      </Modal>
    )
  }
}

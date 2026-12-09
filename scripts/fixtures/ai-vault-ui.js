const React = require('react')
const ReactDOM = require('react-dom')
const { ConfigProvider, theme } = require('antd')
const AIVaultDialog = require('../../src/AIVaultDialog').default
const Home = require('../../src/Home').default
window.AccountForm = require('../../src/AccountForm').default
const VaultSettings = require('../../src/Reset').default
const { SelfhostDialog } = require('../../src/SelfhostDialog')
window.AiSettings = require('../../src/settings/AiSettings').default
window.AIVaultDialog = AIVaultDialog
window.aiImportDraft = require('../../src/aiImportDraft')
require('../../src/index.less')
require('../../src/home.less')

window.mountAiWorkspace = () => {
  const props = {
    groupId: 'group/work',
    accountIds: ['account/work'],
    groups: [{ _id: 'group/work', name: '工作' }],
    existingAccounts: [{ id: 'account/work', title: '工作邮箱', username: 'test@example.com', link: 'https://mail.example.com' }],
    groupPaths: ['工作'],
    onApplied: () => { window.appliedCount++ },
    onImport: () => {},
    onClose: () => ReactDOM.unmountComponentAtNode(document.getElementById('root'))
  }
  ReactDOM.render(React.createElement(AIVaultDialog, { ...props, open: false }), document.getElementById('root'))
  ReactDOM.render(React.createElement(AIVaultDialog, { ...props, open: true }), document.getElementById('root'))
}

window.mountAiVault = () => {
  ReactDOM.render(
    React.createElement(ConfigProvider, { theme: { algorithm: window.matchMedia('(prefers-color-scheme: dark)').matches ? theme.darkAlgorithm : theme.defaultAlgorithm } },
      React.createElement(AIVaultDialog, { groupId: 'group/work', accountIds: ['account/work'], onApplied: () => { window.appliedCount++ }, onClose: () => ReactDOM.unmountComponentAtNode(document.getElementById('root')), onRecoveryRequired: () => { throw new Error('unexpected recovery') } })
    ), document.getElementById('root')
  )
}
window.mountHome = () => {
  ReactDOM.render(React.createElement(Home, { ref: instance => { window.homeRef = instance }, keyIV: {}, onOut: () => ReactDOM.unmountComponentAtNode(document.getElementById('root')) }), document.getElementById('root'))
}
window.mountSettings = () => {
  ReactDOM.render(React.createElement(VaultSettings, { onCancel: () => { window.settingsBackCount++ } }), document.getElementById('root'))
}
window.mountSelfhost = () => {
  const root = document.getElementById('root')
  ReactDOM.unmountComponentAtNode(root)
  ReactDOM.render(React.createElement(SelfhostDialog, {
    onSubmit: async ({ seed, confirmed, newPassword }) => { window.selfhostResult = { seed, confirmed, changedPassword: Boolean(newPassword) } },
    onBackup: async () => { window.selfhostBackupCount = (window.selfhostBackupCount || 0) + 1 },
    onClose: () => ReactDOM.unmountComponentAtNode(root)
  }), root)
}

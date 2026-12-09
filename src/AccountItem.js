import { entryType, isLoginEntry } from '../public/entry-policy'
import React from 'react'
import { Button, Tooltip } from 'antd'
import { CloudOutlined, CodeOutlined, CreditCardOutlined, DatabaseOutlined, DesktopOutlined, FileTextOutlined, GlobalOutlined, IdcardOutlined, LoginOutlined, MailOutlined, StarFilled } from '@ant-design/icons'
import { DragSource, DropTarget } from 'react-dnd'

const boxSource = {
  canDrag (props) {
    // 自动排序时禁止拖动，避免显示顺序和手动顺序不一致
    return props.sortable !== false
  },
  beginDrag (props, monitor, component) {
    const selection = props.selectionRef && props.selectionRef.current
    const selectedIndexes = selection ? selection.selectedIndexes : props.selectedIndexes
    const accountList = selection ? selection.accountList : props.accountList
    const dragIndexes = selectedIndexes && selectedIndexes.includes(props.index) ? selectedIndexes : [props.index]
    const dragAccounts = dragIndexes
      .map(index => accountList && accountList[index])
      .filter(Boolean)
    return {
      account: props.data.account,
      accounts: dragAccounts,
      index: props.index,
      indexes: dragIndexes
    }
  }
}

const boxTarget = {
  canDrop (props, monitor) {
    const source = monitor.getItem()
    if (source.indexes && source.indexes.includes(props.index)) return false
    if (!source.indexes && (props.index - source.index === 1 || props.index === source.index)) return false
    return true
  },
  drop (props, monitor, component) {
    if (monitor.didDrop()) {
      return
    }
    const source = monitor.getItem()
    props.onMove(source.indexes || source.index, props.index)
  }
}

export const getAccountServiceIcon = (title = '', templateType = 'login') => {
  if (templateType === 'card') return <CreditCardOutlined />
  if (templateType === 'note') return <FileTextOutlined />
  if (templateType === 'identity') return <IdcardOutlined />
  const normalizedTitle = String(title).toLowerCase()
  if (/邮箱|邮件|mail/.test(normalizedTitle)) return <MailOutlined />
  if (/云|cloud/.test(normalizedTitle)) return <CloudOutlined />
  if (/数据库|mysql|database|\bdb\b/.test(normalizedTitle)) return <DatabaseOutlined />
  if (/支付|银行|账单|credit|pay/.test(normalizedTitle)) return <CreditCardOutlined />
  if (/开发|代码|git|\bdev\b/.test(normalizedTitle)) return <CodeOutlined />
  if (/网络|vpn|ssh|远程|连接/.test(normalizedTitle)) return <GlobalOutlined />
  return <DesktopOutlined />
}

@DropTarget('account', boxTarget, (connect, monitor) => ({
  connectDropTarget: connect.dropTarget(),
  canDrop: monitor.canDrop(),
  isOver: monitor.isOver()
}))
@DragSource('account', boxSource, (connect, monitor) => ({
  connectDragSource: connect.dragSource(),
  isDragging: monitor.isDragging()
}))
class AccountItem extends React.Component {
  shouldComponentUpdate (nextProps) {
    return nextProps.data !== this.props.data ||
      nextProps.isSelected !== this.props.isSelected ||
      nextProps.index !== this.props.index ||
      nextProps.sortable !== this.props.sortable ||
      nextProps.isDragging !== this.props.isDragging ||
      nextProps.isOver !== this.props.isOver ||
      nextProps.canDrop !== this.props.canDrop ||
      nextProps.connectDragSource !== this.props.connectDragSource ||
      nextProps.connectDropTarget !== this.props.connectDropTarget ||
      nextProps.onMove !== this.props.onMove ||
      nextProps.onAutofill !== this.props.onAutofill
  }

  handleAutofill = (event) => {
    event.preventDefault()
    event.stopPropagation()
    if (this.props.onAutofill) this.props.onAutofill(this.props.data.account)
  }

  render () {
    const { isDragging, isOver, canDrop, connectDropTarget, connectDragSource, data, isSelected } = this.props
    const type = entryType(data.account)
    const subtitle = data.subtitle !== undefined ? data.subtitle : data.username
    return connectDropTarget(connectDragSource(
      <div className={'account-item' + (isDragging ? ' account-item-dragging' : '')}>
        {(isOver && canDrop) && <div className='account-item-sort' />}
        <div className={'account-item-body' + (isSelected ? ' account-item-selected' : '')}>
          <span className='account-item-mark' aria-hidden='true'>{getAccountServiceIcon(data.title, type)}</span>
          <div className='account-item-content'>
            <div className='account-item-title' id={data.account._id + '_title'} title={data.title}>
              {data.account.favorite && <StarFilled className='account-item-favorite' aria-label='已收藏' />}
              {data.title}
            </div>
            <div className='account-item-username' id={data.account._id + '_username'} title={subtitle}>{subtitle}</div>
          </div>
          {isLoginEntry(data.account) && (
            <Tooltip title='自动填充账号'>
              <Button
                className='account-item-autofill'
                type='text'
                aria-label='自动填充账号'
                icon={<LoginOutlined />}
                onClick={this.handleAutofill}
                onMouseDown={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                }}
              />
            </Tooltip>
          )}
        </div>
      </div>))
  }
}

export default AccountItem

import React from 'react'
import { DropTarget, DragSource } from 'react-dnd'

const nodeSource = {
  canDrag (props) {
    return !props.isInput
  },
  beginDrag (props, monitor, component) {
    const ids = props.selectedKeys && props.selectedKeys.includes(props.id) ? props.selectedKeys : [props.id]
    return { id: props.id, ids }
  }
}

const nodeTarget = {
  canDrop (props, monitor) {
    const source = monitor.getItem()
    if (source.account) {
      if (source.account.groupId === props.groupId) return false
      return true
    }
    const sourceIds = source.ids || [source.id]
    if (sourceIds.some(id => props.id === id || props.id.indexOf(id + '-') === 0)) return false
    if (sourceIds.length === 1 && source.id.substr(0, source.id.lastIndexOf('-')) === props.id) return false
    if (props.deep > 6) return false
    return true
  },
  drop (props, monitor, component) {
    if (!component.props.isOverCurrent) return
    if (monitor.didDrop()) return
    const targetKey = props.id
    const source = monitor.getItem()
    if (source.account) {
      props.append(source.accounts || source.account, targetKey)
      return
    }
    const sourceKey = source.ids || source.id
    props.move(sourceKey, targetKey)
  }
}

@DropTarget(['treenode', 'account'], nodeTarget, (connect, monitor) => ({
  connectDropTarget: connect.dropTarget(),
  // isOver: monitor.isOver(),
  isOverCurrent: monitor.isOver({ shallow: true }),
  canDrop: monitor.canDrop(),
  itemType: monitor.getItemType()
}))
@DragSource('treenode', nodeSource, (connect, monitor) => ({
  connectDragSource: connect.dragSource()
  // isDragging: monitor.isDragging()
}))
class TreeNode extends React.Component {
  render () {
    const { isOverCurrent, canDrop, connectDragSource, connectDropTarget, deep, onClick, isParent, children, isSelected, isInput, title, badge, onBlur, onExpand } = this.props
    const left = deep * 14 + (isParent ? 0 : 14) + 12
    return connectDragSource(connectDropTarget(
      <div style={(isOverCurrent && canDrop) ? { opacity: 0.3 } : null}>
        <div
          onClick={onClick}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onClick(e)
            }
          }}
          role='button'
          tabIndex={0}
          aria-pressed={isSelected}
          aria-label={title}
          className='tree-node'
        >
          <div style={{ paddingLeft: left }} className={'tree-node-body' + (deep === 0 ? ' tree-node-root' : '') + (isParent ? ' tree-node-parent' : '') + (isSelected ? ' tree-node-selected' : '')}>
            {isParent && (
              <button
                type='button'
                onClick={onExpand}
                aria-label={(children ? '收起' : '展开') + title}
                aria-expanded={Boolean(children)}
                className={children ? 'tree-node-icon-arrow-down' : 'tree-node-icon-arrow-right'}
              />
            )}
            {isInput ? (
              <div onClick={(e) => e.stopPropagation()} className='tree-node-edit-box'>
                <input
                  type='text'
                  autoFocus
                  onKeyDown={(e) => { if (e.keyCode === 13) { e.stopPropagation(); e.preventDefault(); onBlur(e) } }}
                  onFocus={(e) => e.target.select()}
                  onBlur={onBlur}
                  defaultValue={title}
                />
              </div>
            ) : (
              <div className='tree-node-title'>{title}</div>
            )}
            {(!isInput && badge > 0) && <div className='tree-node-badge'><span>{badge}</span></div>}
          </div>
        </div>
        {children}
      </div>))
  }
}

export default TreeNode

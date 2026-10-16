import React from 'react'
import { DropTarget } from 'react-dnd'

// 分组之间的插入区域：只接受分组拖动，用于调整同级顺序
const zoneTarget = {
  canDrop (props, monitor) {
    const source = monitor.getItem()
    if (!source || source.account) return false
    const sourceIds = source.ids || (source.id ? [source.id] : [])
    if (sourceIds.length === 0) return false
    if (props.beforeKey && sourceIds.some(id => props.beforeKey === id || props.beforeKey.indexOf(id + '-') === 0)) return false
    return true
  },
  drop (props, monitor, component) {
    if (!component.props.isOverCurrent) return
    if (monitor.didDrop()) return
    const source = monitor.getItem()
    props.onDrop(source.ids || source.id, props.parentKey, props.beforeKey)
  }
}

@DropTarget('treenode', zoneTarget, (connect, monitor) => ({
  connectDropTarget: connect.dropTarget(),
  isDragging: monitor.getItemType() === 'treenode',
  isOverCurrent: monitor.isOver({ shallow: true }),
  canDrop: monitor.canDrop()
}))
class TreeDropZone extends React.Component {
  render () {
    const { connectDropTarget, isDragging, isOverCurrent, canDrop, deep } = this.props
    const left = deep * 16 + 8
    return connectDropTarget(
      <div className={'tree-drop-zone' + (isDragging ? ' tree-drop-zone-dragging' : '')}>
        {(isOverCurrent && canDrop) && <div style={{ marginLeft: left }} className='tree-drop-zone-line' />}
      </div>)
  }
}

export default TreeDropZone

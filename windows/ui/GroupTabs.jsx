import React from 'react'
import { getDescendantGroupIds } from '../vault/groups'
import { getGroupComponent } from './groupIcons'
import { Button, Dropdown } from 'antd'
import { DownOutlined, LeftOutlined, RightOutlined } from '@ant-design/icons'

export function GroupTabs({ model, actions }) {
  const { tabScroll, groupTabsRef, groupId, favoritesOnly, viewTrash, tagFilters, snapshot, groupRoots, groupsById } =
    model
  const { setFavoritesOnly, setGroupId, setViewTrash, setTagFilters, scrollGroupTabs } = actions
  return (
    <div className={'group-tabs-shell' + (tabScroll.left ? ' has-left' : '') + (tabScroll.right ? ' has-right' : '')}>
      <nav ref={groupTabsRef} className="group-tabs" aria-label="横向账户分组索引">
        <button
          className={!groupId && !favoritesOnly && !viewTrash && !tagFilters.length ? 'active' : ''}
          onClick={() => {
            setFavoritesOnly(false)
            setGroupId('')
            setViewTrash(false)
            setTagFilters([])
          }}
        >
          全部 <em>{snapshot.accounts.length}</em>
        </button>

        {groupRoots.map((root, index) => {
          const descendantIds = getDescendantGroupIds(root.id, groupsById)
          const totalCount = snapshot.accounts.filter((account) => descendantIds.has(account.groupId)).length
          const RootIcon = getGroupComponent(root, index)
          const hasChildren = Boolean(root.children && root.children.length > 0)

          const isDirectActive = !favoritesOnly && !viewTrash && !tagFilters.length && groupId === root.id
          const isDescendantActive =
            !favoritesOnly &&
            !viewTrash &&
            !tagFilters.length &&
            Boolean(groupId && groupId !== root.id && descendantIds.has(groupId))
          const isTabActive = isDirectActive || isDescendantActive
          const activeChild = isDescendantActive ? groupsById.get(groupId) : null

          const displayLabel = activeChild ? (activeChild.path || [activeChild.name]).join(' / ') : root.name
          const displayCount = activeChild
            ? snapshot.accounts.filter((a) => getDescendantGroupIds(activeChild.id, groupsById).has(a.groupId)).length
            : totalCount
          const TabIcon = activeChild ? getGroupComponent(activeChild) : RootIcon
          const tooltipText =
            (activeChild ? activeChild.path || [activeChild.name] : root.path || [root.name]).join(' / ') +
            ` (${displayCount} 条账户)`

          if (!hasChildren) {
            return (
              <button
                key={root.id}
                className={isTabActive ? 'active' : ''}
                onClick={() => {
                  setFavoritesOnly(false)
                  setGroupId(root.id)
                  setViewTrash(false)
                  setTagFilters([])
                }}
                title={tooltipText}
              >
                <TabIcon style={{ fontSize: 13, marginRight: 5 }} />
                {root.name} <em>{totalCount}</em>
              </button>
            )
          }

          const renderDescendantMenuItems = (childrenList, depth = 0) => {
            const items = []
            childrenList.forEach((child) => {
              const childDescendants = getDescendantGroupIds(child.id, groupsById)
              const childCount = snapshot.accounts.filter((a) => childDescendants.has(a.groupId)).length
              const ChildIcon = getGroupComponent(child, depth + 1)
              items.push({
                key: child.id,
                icon: <ChildIcon style={{ fontSize: 13 }} />,
                label: (
                  <span className="group-dropdown-label" style={{ paddingLeft: depth > 0 ? depth * 12 : undefined }}>
                    <span className="group-dropdown-text">{depth > 0 ? `└ ${child.name}` : child.name}</span>
                    <span className="group-dropdown-count">{childCount}</span>
                  </span>
                )
              })
              if (child.children && child.children.length > 0) {
                items.push(...renderDescendantMenuItems(child.children, depth + 1))
              }
            })
            return items
          }

          const menuItems = [
            {
              key: root.id,
              icon: <RootIcon style={{ fontSize: 13 }} />,
              label: (
                <span className="group-dropdown-label root-all">
                  <span className="group-dropdown-text">全部「{root.name}」</span>
                  <span className="group-dropdown-count">{totalCount}</span>
                </span>
              )
            },
            { type: 'divider' },
            ...renderDescendantMenuItems(root.children)
          ]

          return (
            <div
              key={root.id}
              className={
                'group-tab-compound' + (isTabActive ? ' active' : '') + (isDescendantActive ? ' child-active' : '')
              }
              title={tooltipText}
            >
              <button
                type="button"
                className="compound-main"
                onClick={() => {
                  setFavoritesOnly(false)
                  setGroupId(root.id)
                  setViewTrash(false)
                  setTagFilters([])
                }}
              >
                <TabIcon style={{ fontSize: 13, marginRight: 5 }} />
                <span className="compound-label">{displayLabel}</span>
                <em>{displayCount}</em>
              </button>

              <Dropdown
                menu={{
                  items: menuItems,
                  selectedKeys: isTabActive ? [groupId] : [],
                  onClick: ({ key, domEvent }) => {
                    domEvent?.stopPropagation()
                    setFavoritesOnly(false)
                    setGroupId(key)
                    setViewTrash(false)
                    setTagFilters([])
                  }
                }}
                trigger={['click']}
                placement="bottomLeft"
                overlayClassName="group-tab-dropdown-overlay"
              >
                <button
                  type="button"
                  className={'compound-arrow' + (isDescendantActive ? ' child-selected' : '')}
                  aria-label={`${root.name} 次级分组`}
                  title="展开次级分组"
                  onClick={(e) => e.stopPropagation()}
                >
                  <DownOutlined style={{ fontSize: 10 }} />
                </button>
              </Dropdown>
            </div>
          )
        })}
      </nav>

      {tabScroll.left && (
        <Button
          type="text"
          className="group-tabs-arrow left"
          aria-label="向左滚动"
          icon={<LeftOutlined />}
          onClick={() => scrollGroupTabs(-1)}
        />
      )}
      {tabScroll.right && (
        <Button
          type="text"
          className="group-tabs-arrow right"
          aria-label="向右滚动"
          icon={<RightOutlined />}
          onClick={() => scrollGroupTabs(1)}
        />
      )}
    </div>
  )
}

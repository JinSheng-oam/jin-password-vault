import React from 'react'
import { getServiceIcon } from '../service-icons'

export function AccountMark({ account, large = false }) {
  const ServiceIcon = getServiceIcon(account)
  const size = large ? 48 : 26

  if (ServiceIcon) {
    return (
      <span className={'account-mark-box' + (large ? ' large' : '')} aria-hidden="true">
        <ServiceIcon size={size} />
      </span>
    )
  }

  const initial = (account?.title || '?').trim().slice(0, 1).toUpperCase()
  return (
    <span className={'account-mark-seal' + (large ? ' large' : '')} aria-hidden="true">
      {initial}
    </span>
  )
}

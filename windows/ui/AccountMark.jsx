import React from 'react'
import { AccountMark as SharedAccountMark } from '../../web-shared/service-icons'

export function AccountMark ({ account, large = false }) {
  return <SharedAccountMark account={account} large={large} size={26} largeSize={48} />
}

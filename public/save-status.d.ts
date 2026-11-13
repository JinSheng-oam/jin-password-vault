export function savedLocally(status?: {
  enabled?: boolean
  syncMode?: string
  pending?: number
}): string
export function syncOutcome(status: { syncMode?: string; pending?: number; conflicts?: number; lastSuccess?: number }, previous?: { pending?: number; lastSuccess?: number }): string
export function peerPullStatus(peer?: { pulledLocalChanges?: boolean | null } | null): string
export const SYNC_CONFIRM_COPY: {
  retireDeviceTitle: string
  retireDeviceDesc: string
  reactivateDeviceTitle: string
  reactivateDeviceDesc: string
  deleteDeviceTitle: string
  deleteDeviceDesc: string
}

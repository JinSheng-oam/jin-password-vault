const vaultKey = 'standaloneVault'
const migrationKey = 'legacyMigrated'

export function createVaultStorage (local, databaseFactory = indexedDB) {
  let ready
  let opening

  const open = () => {
    if (opening) return opening
    opening = new Promise((resolve, reject) => {
      const request = databaseFactory.open('moxia-standalone', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('vault')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        const reset = () => { db.close(); opening = undefined; ready = undefined }
        db.onversionchange = reset
        db.onclose = reset
        resolve(db)
      }
    }).catch(error => { opening = undefined; throw error })
    return opening
  }

  const transact = async (mode, operation) => {
    const db = await open()
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('vault', mode, mode === 'readwrite' ? { durability: 'strict' } : undefined)
      const request = operation(transaction.objectStore('vault'))
      transaction.oncomplete = () => resolve(request?.result)
      transaction.onabort = () => {
        const error = transaction.error
        reject(error?.name === 'QuotaExceededError'
          ? new Error('浏览器剩余空间不足，密码库未保存。请释放空间后重试。')
          : new Error('浏览器密码库存储暂不可用，请重试。', { cause: error }))
      }
    })
  }

  // Keep the old encrypted value until the IndexedDB transaction has committed.
  // The marker also prevents a leftover legacy value from reviving a deleted vault.
  const migrate = () => {
    if (!ready) ready = (async () => {
      if (!await transact('readonly', store => store.getKey(migrationKey))) {
        const { [vaultKey]: legacy } = await local.get(vaultKey)
        await transact('readwrite', store => {
          const marker = store.getKey(migrationKey)
          marker.onsuccess = () => {
            if (marker.result) return
            if (legacy !== undefined) store.put(legacy, vaultKey)
            store.put(true, migrationKey)
          }
        })
      }
      await local.remove(vaultKey).catch(() => {})
    })().catch(error => { ready = undefined; throw error })
    return ready
  }

  return {
    async exists () {
      await migrate()
      return Boolean(await transact('readonly', store => store.getKey(vaultKey)))
    },
    async get (key) {
      if (key !== vaultKey) return local.get(key)
      await migrate()
      return { [key]: await transact('readonly', store => store.get(key)) }
    },
    async set (values) {
      if (!Object.hasOwn(values, vaultKey)) return local.set(values)
      await migrate()
      await transact('readwrite', store => store.put(values[vaultKey], vaultKey))
    },
    async remove (key) {
      if (key !== vaultKey) return local.remove(key)
      await migrate()
      await transact('readwrite', store => store.delete(key))
    }
  }
}

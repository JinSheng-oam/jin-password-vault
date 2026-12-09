const BRIDGE_CHANNEL = 'utpm-passkey-bridge'

const toBase64Url = (input) => {
  if (!input) return ''
  let bytes
  if (input instanceof ArrayBuffer) {
    bytes = new Uint8Array(input)
  } else if (ArrayBuffer.isView(input)) {
    bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
  } else if (typeof input === 'string') {
    return input
  } else {
    return ''
  }
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const fromBase64UrlToBuffer = (value) => {
  const normalized = String(value || '').replace(/-/g, '+').replace(/_/g, '/')
  const pad = normalized.length % 4
  const padded = pad ? normalized + '='.repeat(4 - pad) : normalized
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes.buffer
}

const serializeCreateOptions = (publicKey) => ({
  rp: {
    id: publicKey.rp?.id ? String(publicKey.rp.id) : '',
    name: publicKey.rp?.name ? String(publicKey.rp.name) : ''
  },
  user: {
    id: toBase64Url(publicKey.user?.id),
    name: publicKey.user?.name ? String(publicKey.user.name) : '',
    displayName: publicKey.user?.displayName ? String(publicKey.user.displayName) : ''
  },
  challenge: toBase64Url(publicKey.challenge),
  pubKeyCredParams: Array.isArray(publicKey.pubKeyCredParams)
    ? publicKey.pubKeyCredParams.map((item) => ({ type: item?.type, alg: Number(item?.alg) }))
    : [],
  excludeCredentials: Array.isArray(publicKey.excludeCredentials)
    ? publicKey.excludeCredentials.map((item) => ({ type: item?.type, id: toBase64Url(item?.id) }))
    : [],
  authenticatorSelection: publicKey.authenticatorSelection
    ? {
        authenticatorAttachment: publicKey.authenticatorSelection.authenticatorAttachment,
        residentKey: publicKey.authenticatorSelection.residentKey,
        requireResidentKey: Boolean(publicKey.authenticatorSelection.requireResidentKey),
        userVerification: publicKey.authenticatorSelection.userVerification
      }
    : undefined,
  extensions: publicKey.extensions ? { credProps: Boolean(publicKey.extensions.credProps) } : undefined,
  attestation: publicKey.attestation || 'none',
  crossOrigin: window.top !== window.self
})

const serializeGetOptions = (options) => {
  const publicKey = options.publicKey || {}
  return {
    rpId: publicKey.rpId ? String(publicKey.rpId) : '',
    challenge: toBase64Url(publicKey.challenge),
    allowCredentials: Array.isArray(publicKey.allowCredentials)
      ? publicKey.allowCredentials.map((item) => ({ type: item?.type, id: toBase64Url(item?.id) }))
      : [],
    userVerification: publicKey.userVerification || 'preferred',
    mediation: options.mediation || 'optional',
    crossOrigin: window.top !== window.self
  }
}

const buildCredentialObject = (kind, payload) => {
  const rawId = fromBase64UrlToBuffer(payload.rawId)
  const clientDataJSON = fromBase64UrlToBuffer(payload.response.clientDataJSON)
  const authenticatorData = fromBase64UrlToBuffer(payload.response.authenticatorData)
  const extResults = payload.clientExtensionResults || {}
  let responseObj

  if (kind === 'create') {
    const attestationObject = fromBase64UrlToBuffer(payload.response.attestationObject)
    const publicKeyBuf = payload.response.publicKey ? fromBase64UrlToBuffer(payload.response.publicKey) : null
    const transports = Array.isArray(payload.response.transports) ? payload.response.transports.slice() : ['internal']
    const proto = typeof AuthenticatorAttestationResponse !== 'undefined' ? AuthenticatorAttestationResponse.prototype : Object.prototype
    responseObj = Object.create(proto)
    Object.defineProperties(responseObj, {
      clientDataJSON: { value: clientDataJSON, enumerable: true },
      attestationObject: { value: attestationObject, enumerable: true },
      getTransports: { value: () => transports.slice() },
      getAuthenticatorData: { value: () => authenticatorData.slice(0) },
      getPublicKey: { value: () => (publicKeyBuf ? publicKeyBuf.slice(0) : null) },
      getPublicKeyAlgorithm: { value: () => Number(payload.response.publicKeyAlgorithm || -7) }
    })
  } else {
    const signature = fromBase64UrlToBuffer(payload.response.signature)
    const userHandle = payload.response.userHandle ? fromBase64UrlToBuffer(payload.response.userHandle) : null
    const proto = typeof AuthenticatorAssertionResponse !== 'undefined' ? AuthenticatorAssertionResponse.prototype : Object.prototype
    responseObj = Object.create(proto)
    Object.defineProperties(responseObj, {
      clientDataJSON: { value: clientDataJSON, enumerable: true },
      authenticatorData: { value: authenticatorData, enumerable: true },
      signature: { value: signature, enumerable: true },
      userHandle: { value: userHandle, enumerable: true }
    })
  }

  const credProto = typeof PublicKeyCredential !== 'undefined' ? PublicKeyCredential.prototype : Object.prototype
  const credential = Object.create(credProto)
  Object.defineProperties(credential, {
    id: { value: String(payload.id), enumerable: true },
    rawId: { value: rawId, enumerable: true },
    type: { value: 'public-key', enumerable: true },
    authenticatorAttachment: { value: payload.authenticatorAttachment || 'platform', enumerable: true },
    response: { value: responseObj, enumerable: true },
    getClientExtensionResults: { value: () => structuredClone(extResults) },
    toJSON: {
      value: () => ({
        id: String(payload.id),
        rawId: String(payload.rawId),
        type: 'public-key',
        authenticatorAttachment: payload.authenticatorAttachment || 'platform',
        clientExtensionResults: structuredClone(extResults),
        response: kind === 'create'
          ? {
              clientDataJSON: payload.response.clientDataJSON,
              attestationObject: payload.response.attestationObject,
              authenticatorData: payload.response.authenticatorData,
              publicKey: payload.response.publicKey,
              publicKeyAlgorithm: payload.response.publicKeyAlgorithm,
              transports: payload.response.transports
            }
          : {
              clientDataJSON: payload.response.clientDataJSON,
              authenticatorData: payload.response.authenticatorData,
              signature: payload.response.signature,
              userHandle: payload.response.userHandle
            }
      })
    }
  })
  return credential
}

const installPasskeyMain = () => {
  if (globalThis.__utpmPasskeyMainInstalled) return
  if (typeof navigator === 'undefined' || !navigator.credentials) return
  globalThis.__utpmPasskeyMainInstalled = true

  const origCreate = navigator.credentials.create?.bind(navigator.credentials)
  const origGet = navigator.credentials.get?.bind(navigator.credentials)
  const pending = new Map()
  let seq = 0

  window.addEventListener('message', (event) => {
    if (event.source !== window) return
    const data = event.data
    if (!data || data.channel !== BRIDGE_CHANNEL || data.direction !== 'to-page') return
    const entry = pending.get(data.requestId)
    if (!entry) return
    pending.delete(data.requestId)
    clearTimeout(entry.timer)
    entry.cleanup?.()
    entry.resolve(data)
  })

  const sendToContent = (action, payload, signal, timeoutMs = 130000) =>
    new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException('操作已取消', 'AbortError'))
        return
      }
      const requestId = 'utpm-pk-' + Date.now() + '-' + (++seq)
      const onAbort = () => {
        if (!pending.has(requestId)) return
        pending.delete(requestId)
        clearTimeout(timer)
        window.postMessage(
          { channel: BRIDGE_CHANNEL, direction: 'to-content', requestId, action: 'abort', payload: {} },
          '*'
        )
        reject(new DOMException('操作已取消', 'AbortError'))
      }
      const cleanup = () => {
        signal?.removeEventListener?.('abort', onAbort)
      }
      const timer = setTimeout(() => {
        if (!pending.has(requestId)) return
        pending.delete(requestId)
        cleanup()
        resolve({ fallback: true })
      }, timeoutMs)
      pending.set(requestId, { resolve, cleanup, timer })
      signal?.addEventListener?.('abort', onAbort, { once: true })
      window.postMessage(
        { channel: BRIDGE_CHANNEL, direction: 'to-content', requestId, action, payload },
        '*'
      )
    })

  if (origCreate) {
    navigator.credentials.create = async (options) => {
      if (!options?.publicKey) return origCreate(options)
      const reply = await sendToContent('create', serializeCreateOptions(options.publicKey), options.signal)
      if (reply.fallback) return origCreate(options)
      if (reply.error) throw new DOMException(reply.error.message || '创建通行密钥失败', reply.error.name || 'NotAllowedError')
      return buildCredentialObject('create', reply.credential)
    }
  }

  if (origGet) {
    navigator.credentials.get = async (options) => {
      if (!options?.publicKey) return origGet(options)
      const reply = await sendToContent('get', serializeGetOptions(options), options.signal)
      if (reply.fallback) return origGet(options)
      if (reply.error) throw new DOMException(reply.error.message || '使用通行密钥失败', reply.error.name || 'NotAllowedError')
      return buildCredentialObject('get', reply.credential)
    }
  }

  if (typeof PublicKeyCredential !== 'undefined') {
    const origUvpaa = PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.bind(PublicKeyCredential)
    PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = async () => {
      try {
        const reply = await sendToContent('capability', {}, null, 800)
        if (reply?.enabled) return true
      } catch (_) {}
      return origUvpaa ? origUvpaa() : false
    }
    if (typeof PublicKeyCredential.isConditionalMediationAvailable === 'function') {
      const origConditional = PublicKeyCredential.isConditionalMediationAvailable.bind(PublicKeyCredential)
      PublicKeyCredential.isConditionalMediationAvailable = async () => {
        try {
          const reply = await sendToContent('capability', {}, null, 800)
          if (reply?.enabled) return true
        } catch (_) {}
        return origConditional()
      }
    }
  }
}

installPasskeyMain()

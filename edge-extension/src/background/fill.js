import { isLoginEntry } from '../../../public/entry-policy'
import { rankAccountForUrl, sortAccountsForUrl } from '../matching'
import { isExcludedSite } from '../preferences'
import { assertCurrentFillTab, findTargetFrame, currentContentTab } from './tabs'
import { callBridge, getPreferences, hasStoredPairing } from './runtime'
import { withSessionMutation, captureIsFresh, getSessionMaps } from './state'

export const fillAccount = async (payload, forcedTarget = null) => {
  const tab = await assertCurrentFillTab(payload)
  const account = await callBridge('accounts.get', { id: payload.accountId, includePassword: false })
  if (!isLoginEntry(account)) throw new Error('仅登录账号可用于登录填充')
  await assertCurrentFillTab(payload)
  const matchRank = rankAccountForUrl(account, tab.url)
  const target = forcedTarget || (await findTargetFrame(tab))
  const needsConfirmation = matchRank !== 3 || rankAccountForUrl(account, target.url) !== 3
  if (needsConfirmation && !payload.allowMismatch) {
    return {
      requiresConfirmation: true,
      account: { id: account.id, title: account.title, link: account.link },
      pageUrl: tab.url,
      frameUrl: target.url
    }
  }
  if (
    needsConfirmation &&
    (payload.confirmedUrl !== tab.url ||
      payload.confirmedLink !== account.link ||
      payload.confirmedFrameUrl !== target.url)
  ) {
    throw new Error('确认期间页面或账号地址已变化，请重新核对')
  }
  const described = await chrome.tabs.sendMessage(
    tab.id,
    { source: 'utpm-service', type: 'DESCRIBE_FORM' },
    { frameId: target.frameId }
  )
  if (!described?.ok || described.result.url !== target.url || !described.result.formToken)
    throw new Error('登录表单已变化，请重新核对')
  if (described.result.totpOnly) {
    const totp = await callBridge('accounts.totp', { id: account.id })
    if (!totp?.configured || !totp.code) throw new Error('该账号尚未配置动态验证码')
    await assertCurrentFillTab(payload)
    const totpResponse = await chrome.tabs.sendMessage(
      tab.id,
      {
        source: 'utpm-service',
        type: 'FILL_TOTP',
        payload: {
          code: totp.code,
          expectedFrameUrl: target.url,
          formToken: described.result.formToken
        }
      },
      { frameId: target.frameId }
    )
    if (!totpResponse || !totpResponse.ok) throw new Error((totpResponse && totpResponse.error) || '动态验证码填入失败')
    return { filled: true, matchRank, frameId: target.frameId, result: totpResponse.result }
  }
  const credential = await callBridge('accounts.get', {
    id: payload.accountId,
    includePassword: !described.result.usernameOnly
  })
  let response = null
  try {
    if (!isLoginEntry(credential)) throw new Error('仅登录账号可用于登录填充')
    if (credential.rev !== account.rev) throw new Error('账号已更新，请重新核对后填充')
    await assertCurrentFillTab(payload)
    response = await chrome.tabs.sendMessage(
      tab.id,
      {
        source: 'utpm-service',
        type: 'FILL_CREDENTIAL',
        payload: {
          username: credential.username,
          password: credential.password,
          expectedFrameUrl: target.url,
          formToken: described.result.formToken
        }
      },
      { frameId: target.frameId }
    )
  } finally {
    credential.password = ''
  }
  if (!response || !response.ok) throw new Error((response && response.error) || '当前页面无法完成自动填充')
  if (response.result?.usernameOnly)
    await rememberLoginStage(tab.id, target.frameId, target.url, account.id, account.rev, credential.username)
  try {
    const used = await callBridge('accounts.markUsed', { id: account.id, expectedRev: account.rev })
    if (response.result?.usernameOnly && used?.rev)
      await updateStageRevision(tab.id, target.frameId, account.id, account.rev, used.rev)
  } catch (markUsedError) {}
  return { filled: true, matchRank, frameId: target.frameId, result: response.result }
}

export const fillContentAccount = async (sender, payload, automatic = false, knownAccount = null) => {
  await currentContentTab(sender, payload.pageUrl, automatic)
  if (!payload.formToken) throw new Error('登录表单已变化，请重试')
  const account = knownAccount || (await callBridge('accounts.get', { id: payload.accountId, includePassword: false }))
  if (rankAccountForUrl(account, payload.pageUrl) !== 3) throw new Error('账号与当前网页来源不一致，请到扩展中核对')
  const described = await chrome.tabs.sendMessage(
    sender.tab.id,
    { source: 'utpm-service', type: 'DESCRIBE_FORM' },
    { frameId: sender.frameId }
  )
  if (!described?.ok || described.result.url !== payload.pageUrl || described.result.formToken !== payload.formToken)
    throw new Error('登录表单已变化，请重试')
  if (described.result.totpOnly) {
    const totp = await callBridge('accounts.totp', { id: account.id })
    if (!totp?.configured || !totp.code) throw new Error('该账号尚未配置动态验证码')
    await currentContentTab(sender, payload.pageUrl, automatic)
    const totpResponse = await chrome.tabs.sendMessage(
      sender.tab.id,
      {
        source: 'utpm-service',
        type: 'FILL_TOTP',
        payload: {
          code: totp.code,
          expectedFrameUrl: payload.pageUrl,
          formToken: payload.formToken
        }
      },
      { frameId: sender.frameId }
    )
    if (!totpResponse || !totpResponse.ok) throw new Error((totpResponse && totpResponse.error) || '动态验证码填入失败')
    return { filled: true }
  }
  const credential = await callBridge('accounts.get', {
    id: account.id,
    includePassword: !described.result.usernameOnly
  })
  let response = null
  try {
    if (!isLoginEntry(credential)) throw new Error('仅登录账号可用于登录填充')
    if (credential.rev !== account.rev) throw new Error('账号已更新，请重新核对后填充')
    await currentContentTab(sender, payload.pageUrl, automatic)
    response = await chrome.tabs.sendMessage(
      sender.tab.id,
      {
        source: 'utpm-service',
        type: 'FILL_CREDENTIAL',
        payload: {
          username: credential.username,
          password: credential.password,
          expectedFrameUrl: payload.pageUrl,
          formToken: payload.formToken,
          automatic
        }
      },
      { frameId: sender.frameId }
    )
  } finally {
    credential.password = ''
  }
  if (!response || !response.ok) throw new Error((response && response.error) || '当前页面无法完成自动填充')
  if (!response.result || (!response.result.passwordFilled && !response.result.usernameFilled))
    return { filled: false, skipped: true }
  if (response.result.usernameOnly)
    await rememberLoginStage(sender.tab.id, sender.frameId, sender.url, account.id, account.rev, credential.username)
  try {
    const used = await callBridge('accounts.markUsed', { id: account.id, expectedRev: account.rev })
    if (response.result.usernameOnly && used?.rev)
      await updateStageRevision(sender.tab.id, sender.frameId, account.id, account.rev, used.rev)
  } catch (markUsedError) {}
  return { filled: true }
}

export const rememberLoginStage = (tabId, frameId, url, accountId, rev, username) =>
  withSessionMutation(async () => {
    const stages = (await chrome.storage.session.get('loginStages')).loginStages || {}
    const now = Date.now()
    for (const key of Object.keys(stages)) if (now - stages[key].createdAt > 5 * 60 * 1000) delete stages[key]
    stages[`${tabId}:${frameId}`] = { origin: new URL(url).origin, accountId, rev, username, createdAt: now }
    await chrome.storage.session.set({ loginStages: stages })
  })

export const loginStage = async (sender) => {
  const stages = (await chrome.storage.session.get('loginStages')).loginStages || {}
  const stage = stages[`${sender.tab.id}:${sender.frameId}`]
  return stage && Date.now() - stage.createdAt < 5 * 60 * 1000 && stage.origin === new URL(sender.url).origin
    ? stage
    : null
}

export const updateStageRevision = (tabId, frameId, accountId, oldRev, nextRev) =>
  withSessionMutation(async () => {
    const stages = (await chrome.storage.session.get('loginStages')).loginStages || {}
    const stage = stages[`${tabId}:${frameId}`]
    if (stage?.accountId === accountId && stage.rev === oldRev) {
      stage.rev = nextRev
      await chrome.storage.session.set({ loginStages: stages })
    }
  })

export const discoverPageAccounts = async (sender, payload) => {
  if (sender.frameId === 0 && !captureIsFresh((await getSessionMaps()).pendingLogins[String(sender.tab.id)])) {
    await chrome.action.setBadgeText({ text: '', tabId: sender.tab.id })
  }
  if (
    (!payload.hasPassword && !payload.hasUsername && !payload.totpOnly) ||
    !payload.loginForm ||
    payload.url !== sender.url ||
    !/^https:\/\//i.test(sender.url || '')
  )
    return { recorded: true, matches: [] }
  let preferences
  const resultFor = (state, message) => ({
    recorded: true,
    matches: [],
    inline: preferences?.showInlineMenu ? { state, message, origin: new URL(sender.url).origin } : null
  })
  try {
    preferences = await getPreferences()
    if (isExcludedSite(preferences, sender.url)) return { recorded: true, matches: [] }
    if (!(await hasStoredPairing())) return resultFor('unpaired', '连接密码库后即可选择账号。')
    const session = await callBridge('session.status')
    if (!session.unlocked) return resultFor('locked', '密码库已锁定，请先解锁。')
    const accounts = await callBridge('accounts.search', { query: '' })
    const exactMatches = sortAccountsForUrl(accounts, sender.url, preferences.matchDetection).filter(
      (account) => account.matchRank === 3 && (!payload.totpOnly || account.hasTotp)
    )
    const matches = preferences.showInlineMenu
      ? exactMatches.map((account) => ({
          id: account.id,
          title: account.title,
          username: account.username,
          hasTotp: Boolean(account.hasTotp)
        }))
      : []
    if (sender.frameId === 0 && !(await getSessionMaps()).pendingLogins[String(sender.tab.id)]) {
      await chrome.action.setBadgeBackgroundColor({ color: '#1e3a5f', tabId: sender.tab.id })
      await chrome.action.setBadgeText({
        text: preferences.showMatchCount && exactMatches.length ? String(Math.min(exactMatches.length, 99)) : '',
        tabId: sender.tab.id
      })
    }
    let autoFilled = false
    const stage = !payload.hasUsername && payload.hasPassword ? await loginStage(sender) : null
    const eligibleAccounts = stage
      ? exactMatches.filter((account) =>
          stage.accountId
            ? account.id === stage.accountId && account.rev === stage.rev
            : account.username === stage.username
        )
      : exactMatches
    if (
      preferences.autoFillOnLoad &&
      eligibleAccounts.length === 1 &&
      !payload.totpOnly &&
      (payload.hasUsername || stage) &&
      payload.autoFillEligible &&
      sender.frameId === 0 &&
      !sender.tab.incognito
    ) {
      try {
        const result = await fillContentAccount(
          sender,
          {
            accountId: eligibleAccounts[0].id,
            pageUrl: sender.url,
            formToken: payload.formToken
          },
          true,
          eligibleAccounts[0]
        )
        autoFilled = result.filled
      } catch (error) {}
    }
    return {
      recorded: true,
      matches,
      autoFilled,
      inline: preferences.showInlineMenu
        ? {
            state: matches.length ? 'ready' : 'no-match',
            totpOnly: Boolean(payload.totpOnly),
            origin: new URL(sender.url).origin,
            message: matches.length
              ? ''
              : payload.totpOnly
              ? '当前网站暂无配置动态验证码的账号，请在密码库中添加 TOTP 密钥。'
              : '没有同源账号，请在密码库中核对保存的登录地址。'
          }
        : null
    }
  } catch (error) {
    return resultFor('unavailable', '暂时无法连接密码库，请重试或打开扩展检查连接。')
  }
}

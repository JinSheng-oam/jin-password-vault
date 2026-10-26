'use strict'

const https = require('https')
const http = require('http')

const requestRaw = (urlText, options = {}, body = '', requestLabel = '网络请求') => {
  return new Promise((resolve, reject) => {
    let url = null
    try {
      url = new URL(urlText)
    } catch (error) {
      reject(new Error(requestLabel + '地址格式错误'))
      return
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      reject(new Error(requestLabel + '仅支持 HTTP 或 HTTPS 地址'))
      return
    }
    const client = url.protocol === 'http:' ? http : https
    const maxResponseBytes = options.maxResponseBytes || 5 * 1024 * 1024
    let settled = false
    const resolveOnce = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    const rejectOnce = (error) => {
      if (settled) return
      settled = true
      reject(error)
    }
    const req = client.request(
      {
        method: options.method || 'GET',
        hostname: url.hostname,
        port: url.port || undefined,
        path: url.pathname + url.search,
        headers: options.headers || {}
      },
      (res) => {
        const chunks = []
        let receivedBytes = 0
        res.on('data', (chunk) => {
          if (settled) return
          receivedBytes += chunk.length
          if (receivedBytes > maxResponseBytes) {
            const error = new Error(requestLabel + '响应内容过大')
            rejectOnce(error)
            res.destroy()
            req.destroy()
            return
          }
          chunks.push(chunk)
        })
        res.on('end', () => {
          resolveOnce({ statusCode: res.statusCode || 0, text: Buffer.concat(chunks).toString('utf8') })
        })
        res.on('error', rejectOnce)
      }
    )
    req.on('error', rejectOnce)
    req.setTimeout(options.timeoutMs || 30000, () => {
      const error = new Error(requestLabel + '超时，请检查接口地址和网络连接')
      rejectOnce(error)
      req.destroy()
    })
    if (body) req.write(body)
    req.end()
  })
}

const requestJson = async (urlText, options, body) => {
  const response = await requestRaw(
    urlText,
    {
      ...options,
      maxResponseBytes: 5 * 1024 * 1024
    },
    body,
    'AI 请求'
  )
  let data = null
  try {
    data = response.text ? JSON.parse(response.text) : {}
  } catch (error) {
    throw new Error('AI 响应不是合法 JSON（' + response.statusCode + ' ' + urlText + '）')
  }
  if (response.statusCode >= 200 && response.statusCode < 300) return data
  const message = data && data.error && data.error.message ? data.error.message : 'AI 请求失败'
  throw new Error(message + '（' + response.statusCode + ' ' + urlText + '）')
}

const requestText = async (urlText, options, body) => {
  const response = await requestRaw(
    urlText,
    {
      ...options,
      timeoutMs: options && options.timeoutMs ? options.timeoutMs : 60000,
      maxResponseBytes: 100 * 1024 * 1024
    },
    body,
    'WebDAV 请求'
  )
  if (response.statusCode >= 200 && response.statusCode < 300) return response.text
  throw new Error(
    'WebDAV 请求失败（' +
      response.statusCode +
      ' ' +
      urlText +
      '）' +
      (response.text ? '：' + response.text.slice(0, 120) : '')
  )
}

module.exports = { requestRaw, requestJson, requestText }

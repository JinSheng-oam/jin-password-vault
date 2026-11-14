'use strict'

const normalizeTags = tags => [...new Set((tags || []).map(tag => String(tag).trim().replace(/^#/, '')).filter(tag => tag && tag.length <= 80))].slice(0, 100)
const entryTags = doc => Array.isArray(doc?.tags) ? normalizeTags(doc.tags) : []

module.exports = { normalizeTags, entryTags }

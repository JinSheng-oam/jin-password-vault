'use strict'

const normalizeTags = tags => [...new Set((tags || []).map(tag => String(tag).trim().replace(/^#/, '')).filter(tag => tag && tag.length <= 80))].slice(0, 100)
const legacyTags = remark => normalizeTags((String(remark || '').match(/(?:^|\s)#[\w\u4e00-\u9fff-]+/g) || []).map(tag => tag.trim().slice(1)))
const entryTags = doc => Array.isArray(doc?.tags) ? normalizeTags(doc.tags) : legacyTags(doc?.remark)
// Read old inline tags without changing the original remark. New writes use tags[].
module.exports = { normalizeTags, legacyTags, entryTags }

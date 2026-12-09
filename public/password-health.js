'use strict'
const zxcvbn = require('zxcvbn')

const COMMON_EXACT_WEAK = new Set([
  '123456',
  '12345678',
  '123456789',
  'password',
  'password123',
  'admin',
  'admin123',
  'root',
  'qwerty',
  '111111',
  '000000',
  '888888',
  'abc123',
  'welcome',
]);

/**
 * 评估单个密码的安全强度与得分（0-4）
 */
function evaluatePasswordStrength(password) {
  if (!password || password.trim().length === 0) {
    return { score: 0, feedback: '该账号未设置密码' };
  }

  const trimmed = password.trim().toLowerCase();
  if (COMMON_EXACT_WEAK.has(trimmed)) {
    return { score: 0, feedback: '使用常见简单口令，极易被破解' };
  }

  const length = password.length;
  if (length < 6) {
    return { score: 0, feedback: '密码长度小于 6 位，极度不安全' };
  }
  if (length < 8) {
    return { score: 1, feedback: '密码长度不足 8 位，容易被暴力破解' };
  }

  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  const hasSpecial = /[^a-zA-Z0-9]/.test(password);

  const diversity = [hasLower, hasUpper, hasDigit, hasSpecial].filter(
    Boolean,
  ).length;

  if (diversity === 1 && /^\d+$/.test(password)) {
    return { score: 1, feedback: '纯数字组合，强度较弱' };
  }
  if (diversity === 1 && /^[a-zA-Z]+$/.test(password) && length < 10) {
    return { score: 1, feedback: '仅包含单一英文字母，缺乏字符多样性' };
  }

  let calculatedScore = 2;
  if (length >= 10 && diversity >= 3) {
    calculatedScore = 3;
  }
  if (length >= 14 && diversity >= 3) {
    calculatedScore = 4;
  }
  if (length >= 12 && diversity === 4) {
    calculatedScore = 4;
  }
  // Preserve the desktop dictionary/pattern checks when sharing rules with mobile.
  try { calculatedScore = Math.min(calculatedScore, zxcvbn(password.slice(0, 256)).score); }
  catch (_) { return { score: 0, feedback: '无法评估此密码，请人工核对' }; }

  let feedback = '密码强度良好';
  if (calculatedScore <= 1) {
    feedback = '包含常见口令、重复或可预测模式，建议重新生成密码';
  } else if (calculatedScore === 4) {
    feedback = '密码强度极高，安全抗爆破';
  } else if (calculatedScore === 3) {
    feedback = '密码长度与复杂度充足';
  } else if (calculatedScore === 2) {
    feedback = '密码强度基本合格，建议增加长度或特殊字符';
  }

  return { score: calculatedScore, feedback };
}

/**
 * 对一组已解密的登录条目统一执行弱密码 / 重复密码 / 空密码检测
 */
function analyzePasswordIssues(entries) {
  const list = Array.isArray(entries) ? entries : [];
  const passwordOwners = new Map();
  const emptyEntries = [];
  for (const entry of list) {
    const pwd = typeof entry?.password === 'string' ? entry.password : '';
    if (!pwd) {
      emptyEntries.push(entry);
      continue;
    }
    const owners = passwordOwners.get(pwd);
    if (owners) owners.push(entry);
    else passwordOwners.set(pwd, [entry]);
  }
  const issues = [];
  let weakCount = 0;
  let reusedCount = 0;
  passwordOwners.forEach((owners, pwd) => {
    const evalResult = evaluatePasswordStrength(pwd);
    const isWeak = evalResult.score <= 1;
    const isReused = owners.length > 1;
    if (isWeak) weakCount += owners.length;
    if (isReused) reusedCount += owners.length;
    for (const entry of owners) {
      if (isWeak) issues.push({ entry, type: 'weak', score: evalResult.score, feedback: evalResult.feedback, reuseCount: owners.length });
      if (isReused) issues.push({ entry, type: 'reused', score: evalResult.score, feedback: evalResult.feedback, reuseCount: owners.length });
    }
  });
  for (const entry of emptyEntries) {
    issues.push({ entry, type: 'empty', score: 0, feedback: '该账号未设置密码', reuseCount: 0 });
  }
  passwordOwners.clear();
  return { total: list.length, weakCount, reusedCount, emptyCount: emptyEntries.length, issues };
}

module.exports = { evaluatePasswordStrength, analyzePasswordIssues }

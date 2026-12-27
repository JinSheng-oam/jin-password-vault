import type { TotpAlgorithm, TotpConfig, TotpEncoder } from '../../public/entry-policy';
import { normalizeTotpConfig } from '../../public/entry-policy';
import type { VaultDoc } from '../public-types';

export type TotpImportSource =
  | 'google-qr'
  | 'google-root'
  | 'microsoft-root'
  | 'steam-file'
  | 'steam-root'
  | 'steam-xposed'
  | 'aliyun-xposed'
  | 'otpauth';

export interface MigratedTotpItem {
  key: string;
  source: TotpImportSource;
  issuer: string;
  name: string;
  secret: string;
  algorithm: TotpAlgorithm;
  digits: 5 | 6 | 8;
  period: number;
  encoder?: TotpEncoder;
  warning?: string;
}

export interface MigrationParseResult {
  items: MigratedTotpItem[];
  skippedHotp: number;
  skippedUnsupportedAlgorithm: number;
  skippedInvalid: number;
  batch?: {
    batchId: number;
    batchIndex: number;
    batchSize: number;
  };
  warnings: string[];
}

export interface RootTotpProbeResult {
  rooted: boolean;
  apps: {
    google: boolean;
    microsoft: boolean;
    aliyun: boolean;
    steam?: boolean;
    steamEncrypted?: boolean;
  };
  message?: string;
}

export interface RootTotpReadResult {
  source: 'google' | 'microsoft' | 'steam';
  items: MigratedTotpItem[];
  skippedHotp: number;
  skippedEncrypted: number;
  skippedEmpty: number;
  warnings: string[];
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function normalizeSecret(secret: string): string {
  return String(secret || '')
    .replace(/[\s-]/g, '')
    .replace(/=+$/, '')
    .toUpperCase();
}

export function encodeBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

export function decodeBase64(input: string): Uint8Array {
  const cleaned = String(input || '')
    .replace(/\s+/g, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .replace(/=+$/, '');
  if (!cleaned) {
    return new Uint8Array(0);
  }
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < cleaned.length; i += 1) {
    const idx = BASE64_ALPHABET.indexOf(cleaned[i]);
    if (idx < 0) {
      throw new Error('Base64 数据格式无效');
    }
    buffer = (buffer << 6) | idx;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >>> bits) & 0xff);
    }
  }
  return new Uint8Array(out);
}

function decodeUtf8(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i++];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
    } else if (b0 >= 0xc0 && b0 < 0xe0 && i < bytes.length) {
      const b1 = bytes[i++];
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
    } else if (b0 >= 0xe0 && b0 < 0xf0 && i + 1 < bytes.length) {
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      out += String.fromCharCode(
        ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f),
      );
    } else if (b0 >= 0xf0 && i + 2 < bytes.length) {
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      const cp =
        (((b0 & 0x07) << 18) |
          ((b1 & 0x3f) << 12) |
          ((b2 & 0x3f) << 6) |
          (b3 & 0x3f)) -
        0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    } else {
      out += '\ufffd';
    }
  }
  return out;
}

function readVarint(bytes: Uint8Array, offset: number): { value: number; next: number } {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (pos < bytes.length) {
    const b = bytes[pos++];
    if (shift < 28) {
      result |= (b & 0x7f) << shift;
    } else if (shift < 53) {
      result += (b & 0x7f) * 2 ** shift;
    }
    if ((b & 0x80) === 0) {
      return { value: result, next: pos };
    }
    shift += 7;
    if (shift > 70) {
      throw new Error('Protobuf varint 过长');
    }
  }
  throw new Error('Protobuf 数据被截断');
}

function skipField(bytes: Uint8Array, offset: number, wireType: number): number {
  if (wireType === 0) {
    return readVarint(bytes, offset).next;
  }
  if (wireType === 1) {
    if (offset + 8 > bytes.length) throw new Error('Protobuf 64-bit 字段被截断');
    return offset + 8;
  }
  if (wireType === 2) {
    const { value: len, next } = readVarint(bytes, offset);
    if (next + len > bytes.length) throw new Error('Protobuf bytes 字段被截断');
    return next + len;
  }
  if (wireType === 5) {
    if (offset + 4 > bytes.length) throw new Error('Protobuf 32-bit 字段被截断');
    return offset + 4;
  }
  throw new Error(`不支持的 Protobuf wire type: ${wireType}`);
}

function parseLabel(rawLabel: string, fallbackIssuer: string): { issuer: string; name: string } {
  const cleaned = rawLabel.trim();
  const issuer = fallbackIssuer.trim();
  const colonIdx = cleaned.indexOf(':');
  if (colonIdx > 0) {
    const prefix = cleaned.slice(0, colonIdx).trim();
    const account = cleaned.slice(colonIdx + 1).trim();
    return {
      issuer: issuer || prefix,
      name: account || cleaned,
    };
  }
  return { issuer, name: cleaned };
}

function extractMigrationDataParam(uri: string): string {
  const trimmed = uri.trim();
  if (!/^otpauth-migration:\/\//i.test(trimmed)) {
    throw new Error('不是 Google Authenticator 迁移二维码');
  }
  const qIdx = trimmed.indexOf('?');
  if (qIdx < 0) {
    throw new Error('迁移二维码缺少参数');
  }
  const query = trimmed.slice(qIdx + 1).split('#')[0];
  for (const part of query.split('&')) {
    const eqIdx = part.indexOf('=');
    const key = eqIdx >= 0 ? part.slice(0, eqIdx) : part;
    if (key.toLowerCase() === 'data') {
      const rawVal = eqIdx >= 0 ? part.slice(eqIdx + 1) : '';
      let decoded: string;
      try {
        decoded = decodeURIComponent(rawVal);
      } catch {
        throw new Error('迁移二维码 data 参数解码失败');
      }
      // Restore literal '+' if a URL encoder emitted spaces.
      return decoded.replace(/ /g, '+');
    }
  }
  throw new Error('迁移二维码缺少 data 参数');
}

function parseOtpParameters(bytes: Uint8Array): {
  secret: Uint8Array;
  name: string;
  issuer: string;
  algorithm: number;
  digits: number;
  type: number;
} {
  let secret: Uint8Array = new Uint8Array(0);
  let name = '';
  let issuer = '';
  let algorithm = 0;
  let digits = 0;
  let type = 0;
  let pos = 0;
  while (pos < bytes.length) {
    const tag = readVarint(bytes, pos);
    pos = tag.next;
    const fieldNumber = tag.value >>> 3;
    const wireType = tag.value & 7;
    if (wireType === 2 && (fieldNumber === 1 || fieldNumber === 2 || fieldNumber === 3)) {
      const lenRes = readVarint(bytes, pos);
      const end = lenRes.next + lenRes.value;
      if (end > bytes.length) throw new Error('Protobuf 字段长度越界');
      const slice = bytes.subarray(lenRes.next, end);
      pos = end;
      if (fieldNumber === 1) secret = slice;
      else if (fieldNumber === 2) name = decodeUtf8(slice);
      else if (fieldNumber === 3) issuer = decodeUtf8(slice);
    } else if (wireType === 0 && (fieldNumber === 4 || fieldNumber === 5 || fieldNumber === 6 || fieldNumber === 7)) {
      const valRes = readVarint(bytes, pos);
      pos = valRes.next;
      if (fieldNumber === 4) algorithm = valRes.value;
      else if (fieldNumber === 5) digits = valRes.value;
      else if (fieldNumber === 6) type = valRes.value;
    } else {
      pos = skipField(bytes, pos, wireType);
    }
  }
  return { secret, name, issuer, algorithm, digits, type };
}

export function parseGoogleMigrationUri(uri: string): MigrationParseResult {
  const dataParam = extractMigrationDataParam(uri);
  const payload = decodeBase64(dataParam);
  if (!payload.length) {
    throw new Error('迁移二维码数据为空');
  }

  const items: MigratedTotpItem[] = [];
  let skippedHotp = 0;
  let skippedUnsupportedAlgorithm = 0;
  let skippedInvalid = 0;
  let batchSize = 0;
  let batchIndex = 0;
  let batchId = 0;
  let pos = 0;

  while (pos < payload.length) {
    const tag = readVarint(payload, pos);
    pos = tag.next;
    const fieldNumber = tag.value >>> 3;
    const wireType = tag.value & 7;

    if (fieldNumber === 1 && wireType === 2) {
      const lenRes = readVarint(payload, pos);
      const end = lenRes.next + lenRes.value;
      if (end > payload.length) throw new Error('Protobuf otp_parameters 越界');
      const entry = parseOtpParameters(payload.subarray(lenRes.next, end));
      pos = end;

      // 1 = HOTP, 2 = TOTP, 0 = unspecified (Google defaults to TOTP when absent in older exports)
      if (entry.type === 1) {
        skippedHotp += 1;
        continue;
      }
      if (entry.type !== 0 && entry.type !== 2) {
        skippedInvalid += 1;
        continue;
      }
      let algorithm: TotpAlgorithm = 'SHA1';
      if (entry.algorithm === 0 || entry.algorithm === 1) {
        algorithm = 'SHA1';
      } else if (entry.algorithm === 2) {
        algorithm = 'SHA256';
      } else if (entry.algorithm === 3) {
        algorithm = 'SHA512';
      } else {
        skippedUnsupportedAlgorithm += 1;
        continue;
      }
      if (!entry.secret.length) {
        skippedInvalid += 1;
        continue;
      }
      const digits: 6 | 8 = entry.digits === 2 ? 8 : 6;
      const secret = encodeBase32(entry.secret);
      const label = parseLabel(entry.name, entry.issuer);
      const dedupKey = `${secret}|${algorithm}|${digits}|30`;
      items.push({
        key: dedupKey,
        source: 'google-qr',
        issuer: label.issuer,
        name: label.name,
        secret,
        algorithm,
        digits,
        period: 30,
      });
    } else if (wireType === 0 && (fieldNumber === 2 || fieldNumber === 3 || fieldNumber === 4 || fieldNumber === 5)) {
      const valRes = readVarint(payload, pos);
      pos = valRes.next;
      if (fieldNumber === 3) batchSize = valRes.value;
      else if (fieldNumber === 4) batchIndex = valRes.value;
      else if (fieldNumber === 5) batchId = valRes.value;
    } else {
      pos = skipField(payload, pos, wireType);
    }
  }

  const warnings: string[] = [];
  if (skippedHotp > 0) {
    warnings.push(`已跳过 ${skippedHotp} 条 HOTP（计数器型）动态码，墨匣仅支持 TOTP`);
  }
  if (skippedUnsupportedAlgorithm > 0) {
    warnings.push(`已跳过 ${skippedUnsupportedAlgorithm} 条不支持算法（如 MD5）的条目`);
  }
  if (skippedInvalid > 0) {
    warnings.push(`已跳过 ${skippedInvalid} 条无效条目`);
  }

  return {
    items,
    skippedHotp,
    skippedUnsupportedAlgorithm,
    skippedInvalid,
    batch:
      batchSize > 0
        ? { batchId, batchIndex, batchSize }
        : undefined,
    warnings,
  };
}

function parseSteamObject(obj: Record<string, unknown>, source: TotpImportSource): MigratedTotpItem | null {
  const accountName = String(obj.account_name || '').trim();
  const rawShared = String(obj.shared_secret || '').trim();
  let secret = '';
  if (rawShared) {
    const decoded = decodeBase64(rawShared);
    if (!decoded.length) return null;
    secret = encodeBase32(decoded);
  } else if (typeof obj.uri === 'string' && obj.uri.trim()) {
    const parsedUri = parseOtpauthUri(obj.uri.trim());
    secret = parsedUri.secret;
  } else {
    return null;
  }
  if (!/^[A-Z2-7]{2,1024}$/.test(secret)) return null;
  return {
    key: `${secret}|SHA1|5|30|steam`,
    source,
    issuer: 'Steam',
    name: accountName || 'Steam Guard',
    secret,
    algorithm: 'SHA1',
    digits: 5,
    period: 30,
    encoder: 'steam',
  };
}

export function parseSteamGuardInput(jsonText: string, source: TotpImportSource = 'steam-file'): MigrationParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(jsonText || '').replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Steam .maFile / JSON 格式无效');
  }
  const list = Array.isArray(parsed) ? parsed : [parsed];
  const items: MigratedTotpItem[] = [];
  let skippedInvalid = 0;
  for (const entry of list) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      skippedInvalid += 1;
      continue;
    }
    const item = parseSteamObject(entry as Record<string, unknown>, source);
    if (item) items.push(item);
    else skippedInvalid += 1;
  }
  if (!items.length) {
    throw new Error('文件中未找到有效的 Steam shared_secret 密钥');
  }
  const warnings: string[] = [];
  if (skippedInvalid > 0) {
    warnings.push(`已跳过 ${skippedInvalid} 条无效的 Steam 记录`);
  }
  return {
    items: mergeMigratedItems([], items),
    skippedHotp: 0,
    skippedUnsupportedAlgorithm: 0,
    skippedInvalid,
    warnings,
  };
}

export function parseAliyunBridgeJson(jsonText: string): MigrationParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(jsonText || '').replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('阿里云 MFA 回传数据格式无效');
  }
  const list = Array.isArray(parsed) ? parsed : [parsed];
  const items: MigratedTotpItem[] = [];
  let skippedInvalid = 0;
  for (const entry of list) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      skippedInvalid += 1;
      continue;
    }
    const obj = entry as Record<string, unknown>;
    const rawSecret = String(obj.secret || '').trim();
    const secret = normalizeSecret(rawSecret);
    if (!/^[A-Z2-7]{2,1024}$/.test(secret)) {
      skippedInvalid += 1;
      continue;
    }
    const accountName = String(obj.accountName || obj.name || '').trim();
    const issuer = String(obj.issuer || '阿里云').trim() || '阿里云';
    const label = parseLabel(accountName, issuer);
    items.push({
      key: `${secret}|SHA1|6|30`,
      source: 'aliyun-xposed',
      issuer: label.issuer || '阿里云',
      name: label.name || '阿里云 MFA',
      secret,
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    });
  }
  if (!items.length) {
    throw new Error('未在阿里云 App 中识别到有效的 TOTP 密钥');
  }
  const warnings: string[] = [];
  if (skippedInvalid > 0) {
    warnings.push(`已跳过 ${skippedInvalid} 条无效的阿里云 MFA 记录`);
  }
  return {
    items: mergeMigratedItems([], items),
    skippedHotp: 0,
    skippedUnsupportedAlgorithm: 0,
    skippedInvalid,
    warnings,
  };
}

export function parseOtpauthUri(uri: string): MigratedTotpItem {
  const raw = uri.trim();
  const match = raw.match(/^otpauth:\/\/([^/?#]+)(?:\/([^?#]*))?(?:\?([^#]*))?(?:#.*)?$/i);
  if (!match) {
    throw new Error('otpauth 地址格式不正确');
  }
  const otpType = (match[1] || '').toLowerCase();
  if (otpType !== 'totp' && otpType !== 'steam') {
    throw new Error('仅支持 TOTP / Steam 类型的 otpauth 链接');
  }
  const params = new URLSearchParams(match[3] || '');
  let rawLabel = match[2] || '';
  try {
    rawLabel = decodeURIComponent(rawLabel);
  } catch {
    // keep raw label
  }
  const label = parseLabel(rawLabel, params.get('issuer') || '');
  const rawEncoder = (params.get('encoder') || '').trim().toLowerCase();
  const isSteam =
    otpType === 'steam' ||
    rawEncoder === 'steam' ||
    (Number(params.get('digits')) === 5 && /steam/i.test(label.issuer || label.name));

  let secret = normalizeSecret(params.get('secret') || '');
  if (!/^[A-Z2-7]{2,1024}$/.test(secret) && isSteam) {
    const rawSecret = (params.get('secret') || '').trim();
    try {
      const decoded = decodeBase64(rawSecret);
      if (decoded.length > 0) {
        secret = encodeBase32(decoded);
      }
    } catch {
      // fall through to invalid check
    }
  }
  if (!/^[A-Z2-7]{2,1024}$/.test(secret)) {
    throw new Error('otpauth 地址缺少有效的 Base32 secret 参数');
  }

  if (isSteam) {
    return {
      key: `${secret}|SHA1|5|30|steam`,
      source: 'otpauth',
      issuer: label.issuer || 'Steam',
      name: label.name || 'Steam Guard',
      secret,
      algorithm: 'SHA1',
      digits: 5,
      period: 30,
      encoder: 'steam',
    };
  }

  const rawAlg = (params.get('algorithm') || 'SHA1').trim().toUpperCase();
  if (rawAlg !== 'SHA1' && rawAlg !== 'SHA256' && rawAlg !== 'SHA512') {
    throw new Error(`不支持的 TOTP 算法：${rawAlg}`);
  }
  const rawDigits = Number(params.get('digits') || 6);
  const rawPeriod = Number(params.get('period') || 30);
  const cfg = normalizeTotpConfig({
    algorithm: rawAlg,
    digits: rawDigits === 8 ? 8 : 6,
    period: Number.isFinite(rawPeriod) ? rawPeriod : 30,
  });
  return {
    key: `${secret}|${cfg.algorithm}|${cfg.digits}|${cfg.period}`,
    source: 'otpauth',
    issuer: label.issuer,
    name: label.name,
    secret,
    algorithm: cfg.algorithm,
    digits: cfg.digits,
    period: cfg.period,
  };
}

export function parseMigrationTextInput(text: string): MigrationParseResult {
  const rawText = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!rawText) {
    throw new Error('请粘贴迁移链接、Steam .maFile JSON 或密钥');
  }
  if (rawText.startsWith('{') || rawText.startsWith('[')) {
    return parseSteamGuardInput(rawText, 'steam-file');
  }
  const lines = rawText
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
  const items: MigratedTotpItem[] = [];
  let skippedHotp = 0;
  let skippedUnsupportedAlgorithm = 0;
  let skippedInvalid = 0;
  let batch: MigrationParseResult['batch'];
  const warnings: string[] = [];

  for (const line of lines) {
    if (/^otpauth-migration:\/\//i.test(line)) {
      const parsed = parseGoogleMigrationUri(line);
      items.push(...parsed.items);
      skippedHotp += parsed.skippedHotp;
      skippedUnsupportedAlgorithm += parsed.skippedUnsupportedAlgorithm;
      skippedInvalid += parsed.skippedInvalid;
      if (parsed.batch) batch = parsed.batch;
      warnings.push(...parsed.warnings);
    } else if (/^otpauth:\/\//i.test(line)) {
      items.push(parseOtpauthUri(line));
    } else {
      const isSteamB64Hint = /[+/=]/.test(line);
      if (isSteamB64Hint) {
        try {
          const decoded = decodeBase64(line);
          if (decoded.length === 20) {
            const secret = encodeBase32(decoded);
            items.push({
              key: `${secret}|SHA1|5|30|steam`,
              source: 'steam-file',
              issuer: 'Steam',
              name: 'Steam Guard',
              secret,
              algorithm: 'SHA1',
              digits: 5,
              period: 30,
              encoder: 'steam',
            });
            continue;
          }
        } catch {
          // fall through to Base32 check
        }
      }
      const secret = normalizeSecret(line);
      if (!/^[A-Z2-7]{2,1024}$/.test(secret)) {
        skippedInvalid += 1;
        continue;
      }
      items.push({
        key: `${secret}|SHA1|6|30`,
        source: 'otpauth',
        issuer: '',
        name: '动态验证码',
        secret,
        algorithm: 'SHA1',
        digits: 6,
        period: 30,
      });
    }
  }

  if (!items.length) {
    if (skippedHotp > 0) {
      throw new Error('仅检测到 HOTP（计数器型）动态码，墨匣仅支持 TOTP');
    }
    throw new Error('未识别到有效的 TOTP 密钥或迁移链接');
  }
  if (skippedInvalid > 0 && !warnings.some(w => w.includes('无效'))) {
    warnings.push(`已跳过 ${skippedInvalid} 行无效内容`);
  }

  return {
    items: mergeMigratedItems([], items),
    skippedHotp,
    skippedUnsupportedAlgorithm,
    skippedInvalid,
    batch,
    warnings: Array.from(new Set(warnings)),
  };
}

export function mergeMigratedItems(
  existing: MigratedTotpItem[],
  incoming: MigratedTotpItem[],
): MigratedTotpItem[] {
  const seen = new Set(existing.map(item => normalizeSecret(item.secret)));
  const merged = [...existing];
  for (const item of incoming) {
    const norm = normalizeSecret(item.secret);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    merged.push({ ...item, secret: norm });
  }
  return merged;
}

export function itemDisplayTitle(item: MigratedTotpItem): string {
  if (item.issuer && item.name) {
    if (item.name.toLowerCase().includes(item.issuer.toLowerCase())) {
      return item.name;
    }
    return item.issuer;
  }
  return item.issuer || item.name || '动态验证码';
}

export function itemDisplayUsername(item: MigratedTotpItem): string {
  if (item.issuer && item.name && item.name.toLowerCase() !== item.issuer.toLowerCase()) {
    return item.name;
  }
  return '';
}

export function findDuplicateAccount(
  item: MigratedTotpItem,
  accounts: VaultDoc[],
): VaultDoc | undefined {
  const target = normalizeSecret(item.secret);
  if (!target) return undefined;
  return accounts.find(doc => doc.totp && normalizeSecret(doc.totp) === target);
}

export function suggestBindAccount(
  item: MigratedTotpItem,
  accounts: VaultDoc[],
): VaultDoc | undefined {
  const issuer = item.issuer.trim().toLowerCase();
  const name = item.name.trim().toLowerCase();
  const candidates = accounts.filter(doc => {
    const type = doc.templateType || 'login';
    return type === 'login' && !doc.totp;
  });
  let best: VaultDoc | undefined;
  let bestScore = 0;
  for (const doc of candidates) {
    const title = (doc.title || '').trim().toLowerCase();
    const user = (doc.username || '').trim().toLowerCase();
    let score = 0;
    if (issuer && title && (title === issuer || title.includes(issuer) || issuer.includes(title))) {
      score += 3;
    }
    if (name && user && (user === name || user.includes(name) || name.includes(user))) {
      score += 4;
    }
    if (name && title && (title === name || title.includes(name))) {
      score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = doc;
    }
  }
  return bestScore >= 3 ? best : undefined;
}

export function toTotpConfig(item: MigratedTotpItem): TotpConfig {
  return normalizeTotpConfig({
    algorithm: item.algorithm,
    digits: item.digits,
    period: item.period,
    encoder: item.encoder,
  });
}

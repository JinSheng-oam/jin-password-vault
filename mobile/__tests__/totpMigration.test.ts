import {
  encodeBase32,
  findDuplicateAccount,
  itemDisplayTitle,
  itemDisplayUsername,
  mergeMigratedItems,
  parseAliyunBridgeJson,
  parseGoogleMigrationUri,
  parseMigrationTextInput,
  parseOtpauthUri,
  parseSteamGuardInput,
  suggestBindAccount,
  toTotpConfig,
} from '../src/totpMigration';

function encodeVarint(value: number): number[] {
  const out: number[] = [];
  let v = value >>> 0;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
  return out;
}

function fieldBytes(fieldNumber: number, data: number[]): number[] {
  return [...encodeVarint((fieldNumber << 3) | 2), ...encodeVarint(data.length), ...data];
}

function fieldVarint(fieldNumber: number, value: number): number[] {
  return [...encodeVarint((fieldNumber << 3) | 0), ...encodeVarint(value)];
}

const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function encodeBase64(bytes: number[]): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    out += BASE64_CHARS[(b0 >> 2) & 0x3f];
    out += BASE64_CHARS[((b0 & 0x03) << 4) | ((b1 >> 4) & 0x0f)];
    out += has1 ? BASE64_CHARS[((b1 & 0x0f) << 2) | ((b2 >> 6) & 0x03)] : '=';
    out += has2 ? BASE64_CHARS[b2 & 0x3f] : '=';
  }
  return out;
}

function utf8Bytes(str: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i += 1) {
    let cp = str.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      cp = ((cp - 0xd800) << 10) + (next - 0xdc00) + 0x10000;
      i += 1;
    }
    if (cp < 0x80) {
      bytes.push(cp);
    } else if (cp < 0x800) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return bytes;
}

function asciiBytes(str: string): number[] {
  return Array.from(str, ch => ch.charCodeAt(0));
}

function buildMigrationUri(
  entries: Array<{
    secret: number[];
    name?: string;
    issuer?: string;
    algorithm?: number;
    digits?: number;
    type?: number;
    counter?: number;
  }>,
  batch?: { size: number; index: number; id: number },
): string {
  const payload: number[] = [];
  for (const e of entries) {
    const inner: number[] = [];
    inner.push(...fieldBytes(1, e.secret));
    if (e.name) inner.push(...fieldBytes(2, utf8Bytes(e.name)));
    if (e.issuer) inner.push(...fieldBytes(3, utf8Bytes(e.issuer)));
    if (e.algorithm !== undefined) inner.push(...fieldVarint(4, e.algorithm));
    if (e.digits !== undefined) inner.push(...fieldVarint(5, e.digits));
    if (e.type !== undefined) inner.push(...fieldVarint(6, e.type));
    if (e.counter !== undefined) inner.push(...fieldVarint(7, e.counter));
    payload.push(...fieldBytes(1, inner));
  }
  payload.push(...fieldVarint(2, 1));
  if (batch) {
    payload.push(...fieldVarint(3, batch.size));
    payload.push(...fieldVarint(4, batch.index));
    payload.push(...fieldVarint(5, batch.id));
  }
  const b64 = encodeBase64(payload);
  return `otpauth-migration://offline?data=${encodeURIComponent(b64)}`;
}

describe('totpMigration', () => {
  it('encodes Base32 correctly without padding', () => {
    const bytes = Uint8Array.from(asciiBytes('Hello!'));
    expect(encodeBase32(bytes)).toBe('JBSWY3DPEE');
  });

  it('decodes Google Authenticator migration URI with multiple algorithms, digits, UTF-8 labels, and batch info', () => {
    const secretA = asciiBytes('1234567890');
    const secretB = asciiBytes('ABCDEFGHIJ');
    const uri = buildMigrationUri(
      [
        {
          secret: secretA,
          name: 'GitHub:alice@example.com',
          issuer: 'GitHub',
          algorithm: 1, // SHA1
          digits: 1, // 6
          type: 2, // TOTP
        },
        {
          secret: secretB,
          name: '测试账号',
          issuer: '阿里云',
          algorithm: 2, // SHA256
          digits: 2, // 8
          type: 2, // TOTP
        },
        {
          secret: secretA,
          name: 'counter-otp',
          issuer: 'OldSvc',
          type: 1, // HOTP -> skip
          counter: 5,
        },
        {
          secret: secretA,
          name: 'md5-otp',
          issuer: 'Legacy',
          algorithm: 4, // MD5 -> skip
          type: 2,
        },
      ],
      { size: 3, index: 1, id: 42 },
    );

    const result = parseGoogleMigrationUri(uri);
    expect(result.items).toHaveLength(2);
    expect(result.skippedHotp).toBe(1);
    expect(result.skippedUnsupportedAlgorithm).toBe(1);
    expect(result.batch).toEqual({ batchId: 42, batchIndex: 1, batchSize: 3 });
    expect(result.warnings).toHaveLength(2);

    expect(result.items[0]).toMatchObject({
      source: 'google-qr',
      issuer: 'GitHub',
      name: 'alice@example.com',
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
      secret: encodeBase32(Uint8Array.from(secretA)),
    });
    expect(result.items[1]).toMatchObject({
      source: 'google-qr',
      issuer: '阿里云',
      name: '测试账号',
      algorithm: 'SHA256',
      digits: 8,
      period: 30,
      secret: encodeBase32(Uint8Array.from(secretB)),
    });
    expect(itemDisplayTitle(result.items[1])).toBe('阿里云');
    expect(itemDisplayUsername(result.items[1])).toBe('测试账号');
  });

  it('rejects non-migration URIs and malformed payloads', () => {
    expect(() => parseGoogleMigrationUri('otpauth://totp/Test?secret=JBSWY3DPEHPK3PXP')).toThrow();
    expect(() => parseGoogleMigrationUri('otpauth-migration://offline')).toThrow();
    expect(() => parseGoogleMigrationUri('otpauth-migration://offline?data=***')).toThrow();
  });

  it('parses standard otpauth://totp/ URIs and multi-line text input', () => {
    const single = parseOtpauthUri(
      'otpauth://totp/Example%3Abob%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=Example&algorithm=SHA512&digits=8&period=60',
    );
    expect(single).toMatchObject({
      issuer: 'Example',
      name: 'bob@example.com',
      secret: 'JBSWY3DPEHPK3PXP',
      algorithm: 'SHA512',
      digits: 8,
      period: 60,
    });

    const multi = parseMigrationTextInput(
      [
        'otpauth://totp/SvcA:u1?secret=JBSWY3DPEHPK3PXP',
        'otpauth://totp/SvcA:u1?secret=jbswy3dp ehpk3pxp',
        'MFRGGZDFMZTWQ2LK',
      ].join('\n'),
    );
    expect(multi.items).toHaveLength(2);
  });

  it('deduplicates merged items and suggests matching existing accounts', () => {
    const item = parseOtpauthUri('otpauth://totp/GitHub:alice%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub');
    const merged = mergeMigratedItems([item], [{ ...item, secret: 'jbswy3dp-ehpk3pxp' }]);
    expect(merged).toHaveLength(1);

    const existing = [
      { _id: 'account/1', title: 'GitHub', username: 'alice@example.com', templateType: 'login' as const },
      { _id: 'account/2', title: 'Other', username: 'bob', totp: 'JBSWY3DPEHPK3PXP', templateType: 'login' as const },
    ];
    expect(findDuplicateAccount(item, existing)?._id).toBe('account/2');
    expect(suggestBindAccount(item, existing)?._id).toBe('account/1');
  });

  it('parses Steam .maFile JSON, otpauth steam URIs, and 20-byte Base64 shared_secret', () => {
    const raw20 = asciiBytes('12345678901234567890');
    const sharedB64 = encodeBase64(raw20);
    const expectedB32 = encodeBase32(Uint8Array.from(raw20));

    const fromMaFile = parseSteamGuardInput(
      JSON.stringify({
        shared_secret: sharedB64,
        account_name: 'demo_gamer',
      }),
    );
    expect(fromMaFile.items).toHaveLength(1);
    expect(fromMaFile.items[0]).toMatchObject({
      source: 'steam-file',
      issuer: 'Steam',
      name: 'demo_gamer',
      secret: expectedB32,
      algorithm: 'SHA1',
      digits: 5,
      period: 30,
      encoder: 'steam',
    });
    expect(toTotpConfig(fromMaFile.items[0])).toEqual({
      algorithm: 'SHA1',
      digits: 5,
      period: 30,
      encoder: 'steam',
    });

    const fromJsonText = parseMigrationTextInput(
      JSON.stringify([
        {
          uri: `otpauth://totp/Steam:uri_user?secret=${expectedB32}&issuer=Steam`,
          account_name: 'uri_user',
        },
        { bad: true },
      ]),
    );
    expect(fromJsonText.items).toHaveLength(1);
    expect(fromJsonText.skippedInvalid).toBe(1);
    expect(fromJsonText.items[0]).toMatchObject({
      name: 'uri_user',
      encoder: 'steam',
      digits: 5,
    });

    const fromSteamScheme = parseOtpauthUri(`otpauth://steam/demo_user?secret=${expectedB32}`);
    expect(fromSteamScheme).toMatchObject({
      issuer: 'Steam',
      name: 'demo_user',
      encoder: 'steam',
      digits: 5,
    });

    const fromEncoderParam = parseOtpauthUri(
      `otpauth://totp/Steam:enc_user?secret=${expectedB32}&encoder=steam`,
    );
    expect(fromEncoderParam).toMatchObject({
      issuer: 'Steam',
      name: 'enc_user',
      encoder: 'steam',
      digits: 5,
    });

    const fromRawB64 = parseMigrationTextInput(sharedB64);
    expect(fromRawB64.items).toHaveLength(1);
    expect(fromRawB64.items[0]).toMatchObject({
      issuer: 'Steam',
      secret: expectedB32,
      encoder: 'steam',
      digits: 5,
    });
  });

  it('parses Aliyun LSPosed bridge JSON payloads', () => {
    const parsed = parseAliyunBridgeJson(
      JSON.stringify([
        { issuer: '阿里云', accountName: 'root@example.com', secret: 'jbswy3dp ehpk3pxp=' },
        { issuer: '阿里云', accountName: 'bad', secret: 'invalid!' },
      ]),
    );
    expect(parsed.items).toHaveLength(1);
    expect(parsed.skippedInvalid).toBe(1);
    expect(parsed.items[0]).toMatchObject({
      source: 'aliyun-xposed',
      issuer: '阿里云',
      name: 'root@example.com',
      secret: 'JBSWY3DPEHPK3PXP',
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    });
  });
});

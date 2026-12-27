export type EntryTemplateType = 'login' | 'card' | 'note' | 'identity';
export type UriMatchMode = 'domain' | 'host' | 'origin' | 'exact' | 'regex' | 'never';
export type TotpAlgorithm = 'SHA1' | 'SHA256' | 'SHA512';
export type TotpEncoder = 'totp' | 'steam';
export type PasskeyAlgorithm = -7 | -8 | -257;

export interface PasskeyEntry {
  id: string;
  credentialId: string;
  rpId: string;
  rpName: string;
  userHandle: string;
  userName: string;
  userDisplayName: string;
  algorithm: PasskeyAlgorithm;
  privateKey: string;
  publicKey: string;
  signCount: number;
  transports: string[];
  discoverable: boolean;
  createdAt: number;
  lastUsedAt: number;
}

export interface UriEntry {
  uri: string;
  match: UriMatchMode;
}

export interface CustomFieldEntry {
  name: string;
  value: string;
  hidden: boolean;
}

export interface TotpConfig {
  algorithm: TotpAlgorithm;
  digits: 5 | 6 | 8;
  period: number;
  encoder?: TotpEncoder;
}

export const ENTRY_TYPES: EntryTemplateType[];
export const URI_MATCH_MODES: UriMatchMode[];
export const TOTP_ALGORITHMS: TotpAlgorithm[];
export const PASSKEY_ALGORITHMS: PasskeyAlgorithm[];
export const PASSKEY_ENCRYPTED_FIELDS: string[];
export const ENCRYPTED_SCALAR_FIELDS: string[];
export const SENSITIVE_MERGE_FIELDS: string[];

export function entryType(doc: { templateType?: unknown }): unknown;
export function isKnownEntryType(doc: { templateType?: unknown }): boolean;
export function isLoginEntry(doc: { templateType?: unknown }): boolean;
export function typeLabel(doc: { templateType?: unknown }): string;
export function normalizeMatchMode(mode: unknown): UriMatchMode;
export function normalizeTotpConfig(config?: Partial<TotpConfig> | null): TotpConfig;
export function normalizeUrisInput(uris: unknown, fallbackLink?: string): UriEntry[];
export function normalizeCustomFieldsInput(fields: unknown): CustomFieldEntry[];
export function normalizePasskeysInput(passkeys: unknown): PasskeyEntry[];

import type {
  CustomFieldEntry,
  EntryTemplateType,
  PasskeyEntry,
  TotpConfig,
  UriEntry
} from './entry-policy';

export interface VaultDoc {
  _id: string;
  name?: string;
  parentId?: string;
  groupId?: string;
  sort?: number;
  favorite?: boolean;
  templateType?: EntryTemplateType | string;
  tags?: string[];
  title?: string;
  username?: string;
  password?: string;
  remark?: string;
  link?: string;
  uris?: UriEntry[];
  totp?: string;
  totpConfig?: TotpConfig;
  cardholder?: string;
  number?: string;
  expMonth?: string;
  expYear?: string;
  cvv?: string;
  pin?: string;
  content?: string;
  fullName?: string;
  idNumber?: string;
  phone?: string;
  email?: string;
  address?: string;
  customFields?: CustomFieldEntry[];
  passkeys?: PasskeyEntry[];
  passwordHistory?: {value: string; updateAt: number}[];
  [key: string]: unknown;
}
export interface Version {clock: Record<string, number>; doc: VaultDoc | null}
export interface SyncState {protocol: 3; minWriter?: number; vaultId: string; epoch: string; records: Record<string, Version[]>}
export interface Conflict {id: string; entries: Version[]; fields?: string[]}
export interface Envelope {app: string; protocol: number; vaultId: string; epoch: string; salt: string; passwordHash: string; iv: string; tag: string; ciphertext: string}
export const PROTOCOL: 3;
export const WRITER: 3;
export const FIELDS: string[];
export const JOURNAL_PROTOCOL: 3;
export const JOURNAL_WRITER: 3;
export const DEVICE_DELETE_WRITER: 4;
export function stable(value: unknown): string;
export function cleanDoc(doc: VaultDoc): VaultDoc;
export function isRecord(id: string): boolean;
export function isBusinessRecord(id: string): boolean;
export function validateState(state: SyncState): SyncState;
export function createState(vaultId: string, epoch: string, deviceId: string, docs: VaultDoc[]): SyncState;
export function materialize(state: SyncState): VaultDoc[];
export function merge(a: SyncState, b: SyncState): SyncState;
export function write(state: SyncState, device: string, id: string, doc: VaultDoc | null): SyncState;
export function conflicts(state: SyncState): Conflict[];
export function resolve(state: SyncState, device: string, id: string, index: number): SyncState;
export function envelopeHeader(envelope: Envelope): Omit<Envelope, 'iv' | 'tag' | 'ciphertext'>;
export function syncUrl(url: string, allowHttp?: boolean): string;

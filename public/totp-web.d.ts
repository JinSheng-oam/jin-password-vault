import type { TotpConfig } from './entry-policy';

export function parseTotpInput(value: string, overrideConfig?: Partial<TotpConfig> | null): {
  secret: string;
  config: TotpConfig;
  issuer: string;
  account: string;
};
export function normalizeTotp(value: string): string;
export function totpCode(value: string, configOrNow?: Partial<TotpConfig> | number, now?: number): Promise<TotpConfig & {
  code: string;
  remaining: number;
}>;

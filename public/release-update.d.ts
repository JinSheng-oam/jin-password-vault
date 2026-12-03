export type UpdateCheck =
  | { current: string; status: 'unsupported' | 'current' }
  | { current: string; status: 'missing'; version: string; page: string }
  | { current: string; status: 'available'; version: string; page: string; url: string; size: number; sha256: string };
export function checkRelease(current: string, platform: 'windows' | 'android'): Promise<UpdateCheck>;

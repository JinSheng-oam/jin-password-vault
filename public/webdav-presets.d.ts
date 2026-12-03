export interface WebdavPreset {
  key: 'jianguoyun' | 'synology' | 'alist' | 'nextcloud';
  name: string;
  url: string;
  placeholder: string;
  allowHttp: boolean;
  tip: string;
}

export function httpOrigin(url: string): string;
export const WEBDAV_PRESETS: WebdavPreset[];
export function detectWebdavPreset(url: string): WebdavPreset | null;

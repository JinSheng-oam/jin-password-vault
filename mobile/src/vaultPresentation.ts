import type { VaultDoc } from "../public-types";

export type Tab = 'vault' | 'totp' | 'groups' | 'settings' | 'conflicts';

export type Report = (action: () => Promise<unknown>) => void;

export function createGroupPathLookup(docs: VaultDoc[]) {
  const groups = new Map<string, VaultDoc>();
  for (const doc of docs) {
    if (doc._id.startsWith('group/')) groups.set(doc._id, doc);
  }
  const paths = new Map<string, string>();
  return (id: string) => {
    const cached = paths.get(id);
    if (cached !== undefined) return cached;
    const names: string[] = [];
    const seen = new Set<string>();
    let current = groups.get(id);
    while (current && !seen.has(current._id)) {
      seen.add(current._id);
      names.push(current.name || '未命名分组');
      current = groups.get(current.parentId || '');
    }
    const path = names.reverse().join(' / ');
    paths.set(id, path);
    return path;
  };
}

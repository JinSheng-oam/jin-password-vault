import type { VaultDoc } from "../public-types";

export type Tab = 'vault' | 'groups' | 'settings' | 'conflicts';

export type Report = (action: () => Promise<unknown>) => void;

export const pathOf = (group: VaultDoc | undefined, docs: VaultDoc[]) => {
  const groups = new Map(
    docs.filter(d => d._id.startsWith('group/')).map(d => [d._id, d]),
  );
  const names: string[] = [];
  const seen = new Set<string>();
  let current = group;
  while (current && !seen.has(current._id)) {
    seen.add(current._id);
    names.unshift(current.name || '未命名分组');
    current = groups.get(current.parentId || '');
  }
  return names.join(' / ');
};

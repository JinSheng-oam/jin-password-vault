export function normalizeTags(tags: unknown[]): string[];
export function entryTags(doc: { tags?: unknown; remark?: string }): string[];
export function legacyTags(remark: string): string[];

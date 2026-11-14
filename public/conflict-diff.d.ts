export interface ConflictPlaintextRow {
  field: string;
  label: string;
  differs: boolean;
  values: string[];
}

export function getConflictPlaintextRows(
  versions?: Array<Record<string, unknown> | null>,
): ConflictPlaintextRow[];

export function evaluatePasswordStrength(password: string): { score: number; feedback: string };
export interface PasswordHealthEntryIssue<T = { password?: string }> {
  entry: T;
  type: 'weak' | 'reused' | 'empty';
  score: number;
  feedback: string;
  reuseCount: number;
}
export function analyzePasswordIssues<T extends { password?: string }>(entries: T[]): {
  total: number;
  weakCount: number;
  reusedCount: number;
  emptyCount: number;
  issues: PasswordHealthEntryIssue<T>[];
};

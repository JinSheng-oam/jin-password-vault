import { isLoginEntry } from '../../public/entry-policy';
import type { VaultDoc } from '../public-types';

export type HealthIssueType = 'weak' | 'reused' | 'empty' | 'noTotp';

export interface HealthIssue {
  id: string;
  accountId: string;
  title: string;
  username: string;
  groupId?: string;
  type: HealthIssueType;
  titleText: string;
  detail: string;
  severity: 'danger' | 'warning' | 'info';
}

export interface VaultHealthReport {
  totalAccounts: number;
  score: number;
  level: 'excellent' | 'good' | 'warning' | 'danger';
  levelLabel: string;
  weakCount: number;
  reusedCount: number;
  emptyCount: number;
  noTotpCount: number;
  issues: HealthIssue[];
}

export { evaluatePasswordStrength } from '../../public/password-health';
import { evaluatePasswordStrength } from '../../public/password-health';

/**
 * 对已解密的账号列表进行全面安全健康检查与评分
 */
export function analyzeVaultHealth(
  decryptedDocs: VaultDoc[],
): VaultHealthReport {
  const accounts = decryptedDocs.filter(d => d._id.startsWith('account/') && isLoginEntry(d));
  const totalAccounts = accounts.length;

  if (totalAccounts === 0) {
    return {
      totalAccounts: 0,
      score: 100,
      level: 'excellent',
      levelLabel: '安全',
      weakCount: 0,
      reusedCount: 0,
      emptyCount: 0,
      noTotpCount: 0,
      issues: [],
    };
  }

  const passwordMap = new Map<string, VaultDoc[]>();
  const emptyAccounts: VaultDoc[] = [];

  accounts.forEach(acc => {
    const pwd = acc.password || '';
    if (!pwd) {
      emptyAccounts.push(acc);
      return;
    }
    const existing = passwordMap.get(pwd);
    if (existing) {
      existing.push(acc);
    } else {
      passwordMap.set(pwd, [acc]);
    }
  });

  const issues: HealthIssue[] = [];
  let weakCount = 0;
  let reusedCount = 0;
  let noTotpCount = 0;
  const emptyCount = emptyAccounts.length;

  // 1. 空密码检测
  emptyAccounts.forEach(acc => {
    issues.push({
      id: `${acc._id}-empty`,
      accountId: acc._id,
      title: acc.title || '未命名账号',
      username: acc.username || '',
      groupId: acc.groupId,
      type: 'empty',
      titleText: '缺少密码',
      detail: '该账号未设置密码凭据，无法提供身份保护',
      severity: 'danger',
    });
  });

  // 2. 弱密码与重复密码检测
  passwordMap.forEach((matchedDocs, pwd) => {
    const evalResult = evaluatePasswordStrength(pwd);
    const isWeak = evalResult.score <= 1;
    const isReused = matchedDocs.length > 1;

    if (isWeak) {
      weakCount += matchedDocs.length;
    }
    if (isReused) {
      reusedCount += matchedDocs.length;
    }

    matchedDocs.forEach(acc => {
      if (isWeak) {
        issues.push({
          id: `${acc._id}-weak`,
          accountId: acc._id,
          title: acc.title || '未命名账号',
          username: acc.username || '',
          groupId: acc.groupId,
          type: 'weak',
          titleText: '弱密码警告',
          detail: evalResult.feedback,
          severity: 'danger',
        });
      }
      if (isReused) {
        issues.push({
          id: `${acc._id}-reused`,
          accountId: acc._id,
          title: acc.title || '未命名账号',
          username: acc.username || '',
          groupId: acc.groupId,
          type: 'reused',
          titleText: '跨账号重复复用',
          detail: `与另外 ${matchedDocs.length - 1} 个账号共用了相同密码`,
          severity: 'warning',
        });
      }
    });
  });

  // 3. TOTP / 双重认证覆盖率检测（针对常规登录账号）
  accounts.forEach(acc => {
    // 便签类型不需要 TOTP
    if (acc.templateType === 'note') {
      return;
    }
    const hasTotp = !!(acc.totp && acc.totp.trim());
    if (!hasTotp) {
      noTotpCount++;
      // 若该账号既不是弱密也不是空密，但缺少 TOTP，提供友好提示
      const hasPassword = !!(acc.password && acc.password.trim());
      if (hasPassword) {
        issues.push({
          id: `${acc._id}-nototp`,
          accountId: acc._id,
          title: acc.title || '未命名账号',
          username: acc.username || '',
          groupId: acc.groupId,
          type: 'noTotp',
          titleText: '本库未保存 TOTP',
          detail: '这不代表网站未开启双重认证，也可能使用其他验证方式',
          severity: 'info',
        });
      }
    }
  });

  // 综合安全分计算（0-100）
  // 扣分机制：空密码 -25/个，弱密码 -20/个，重复密码 -15/个
  const penalty =
    (emptyCount * 25 + weakCount * 20 + reusedCount * 15) /
    Math.max(1, totalAccounts);

  const rawScore = Math.max(0, Math.min(100, Math.round(100 - penalty * 2)));

  let level: VaultHealthReport['level'] = 'excellent';
  let levelLabel = '安全极佳';
  if (rawScore < 50 || emptyCount > 0) {
    level = 'danger';
    levelLabel = '高风险';
  } else if (rawScore < 70 || weakCount > 0) {
    level = 'warning';
    levelLabel = '需优化';
  } else if (rawScore < 85) {
    level = 'good';
    levelLabel = '良好';
  }

  // 排序：danger 在前，warning 其次，info 在后
  const order: Record<string, number> = { danger: 0, warning: 1, info: 2 };
  issues.sort((a, b) => order[a.severity] - order[b.severity]);

  return {
    totalAccounts,
    score: rawScore,
    level,
    levelLabel,
    weakCount,
    reusedCount,
    emptyCount,
    noTotpCount,
    issues,
  };
}

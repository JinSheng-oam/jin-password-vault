import {
  evaluatePasswordStrength,
  analyzeVaultHealth,
} from '../src/healthCheck';
import type { VaultDoc } from '../public-types';

describe('Password Health Check Engine', () => {
  describe('evaluatePasswordStrength', () => {
    it('handles empty password', () => {
      const res = evaluatePasswordStrength('');
      expect(res.score).toBe(0);
      expect(res.feedback).toContain('未设置密码');
    });

    it('identifies common weak passwords', () => {
      const res1 = evaluatePasswordStrength('123456');
      expect(res1.score).toBe(0);
      expect(res1.feedback).toContain('简单口令');

      const res2 = evaluatePasswordStrength('password');
      expect(res2.score).toBe(0);
    });

    it('detects short passwords (<8 characters)', () => {
      const res = evaluatePasswordStrength('Abc1!');
      expect(res.score).toBeLessThanOrEqual(1);
      expect(res.feedback).toContain('小于 6 位');

      const res2 = evaluatePasswordStrength('Abc1!2');
      expect(res2.score).toBe(1);
      expect(res2.feedback).toContain('不足 8 位');
    });

    it('detects single-character-type passwords', () => {
      const numOnly = evaluatePasswordStrength('123456789012');
      expect(numOnly.score).toBe(1);
      expect(numOnly.feedback).toContain('纯数字');
    });

    it('evaluates strong and very strong passwords', () => {
      const strong = evaluatePasswordStrength('Correct-Horse-77');
      expect(strong.score).toBeGreaterThanOrEqual(3);

      const veryStrong = evaluatePasswordStrength('uT00ls_P@ssw0rd!2026#Vault');
      expect(veryStrong.score).toBe(4);
      expect(veryStrong.feedback).toContain('极高');
    });
  });

  describe('analyzeVaultHealth', () => {
    it('returns perfect score for empty vault', () => {
      const report = analyzeVaultHealth([]);
      expect(report.totalAccounts).toBe(0);
      expect(report.score).toBe(100);
      expect(report.level).toBe('excellent');
      expect(report.issues).toHaveLength(0);
    });

    it('identifies weak, empty, reused passwords and missing TOTP', () => {
      const mockDocs: VaultDoc[] = [
        {
          _id: 'account/1',
          title: 'GitHub',
          username: 'alice',
          password: 'password123', // reused & weak
          groupId: 'group/dev',
          totp: 'JBSWY3DPEHPK3PXP',
        },
        {
          _id: 'account/2',
          title: 'GitLab',
          username: 'alice_gl',
          password: 'password123', // reused & weak
          groupId: 'group/dev',
        },
        {
          _id: 'account/3',
          title: 'Old Forum',
          username: 'user3',
          password: '', // empty
          groupId: 'group/life',
        },
        {
          _id: 'account/4',
          title: 'Secure Bank',
          username: 'user4',
          password: 'Super$trong!Password#2026',
          groupId: 'group/finance',
          totp: 'SECRETKEY123',
        },
      ];

      const report = analyzeVaultHealth(mockDocs);
      expect(report.totalAccounts).toBe(4);
      expect(report.emptyCount).toBe(1);
      expect(report.weakCount).toBe(2);
      expect(report.reusedCount).toBe(2);
      expect(report.score).toBeLessThan(70);
      expect(report.level).toBe('danger');

      const emptyIssues = report.issues.filter(i => i.type === 'empty');
      expect(emptyIssues).toHaveLength(1);
      expect(emptyIssues[0].accountId).toBe('account/3');

      const weakIssues = report.issues.filter(i => i.type === 'weak');
      expect(weakIssues).toHaveLength(2);

      const reusedIssues = report.issues.filter(i => i.type === 'reused');
      expect(reusedIssues).toHaveLength(2);

      const noTotpIssues = report.issues.filter(i => i.type === 'noTotp');
      // account/2 has no totp (and has password)
      expect(noTotpIssues.some(i => i.accountId === 'account/2')).toBe(true);
      // Secure Bank has totp, should not be in noTotp
      expect(noTotpIssues.some(i => i.accountId === 'account/4')).toBe(false);
    });

    it('ignores note templates for TOTP check', () => {
      const mockDocs: VaultDoc[] = [
        {
          _id: 'account/note-1',
          title: 'Recovery Seed',
          remark: 'word1 word2 word3',
          templateType: 'note',
        },
      ];
      const report = analyzeVaultHealth(mockDocs);
      expect(report.noTotpCount).toBe(0);
      expect(report.totalAccounts).toBe(0);
      expect(report.issues).toHaveLength(0);
    });
    it('skips non-login and unknown types and never penalizes missing TOTP', () => {
      const strong = { _id: 'account/login', password: 'Fictional!Strong#2026', title: 'Login' };
      const report = analyzeVaultHealth([strong, { _id: 'account/card', templateType: 'card', password: '123' }, { _id: 'account/future', templateType: 'future', password: '' }]);
      expect(report.totalAccounts).toBe(1);
      expect(report.score).toBe(100);
      expect(report.issues[0].titleText).toBe('本库未保存 TOTP');
      expect(analyzeVaultHealth([{ ...strong, totp: 'fictional' }]).score).toBe(report.score);
    });
  });
});

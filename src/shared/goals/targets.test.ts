import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  amountMmkSchema,
  bankTarget,
  bankTargetMet,
  levelReached,
  ownerRuleRequirement,
  topikScoreDetailsSchema,
  topikTarget,
} from './targets';

const noFallback = { programMinTopik: null, routeMinTopik: null };

test('topikTarget reads the first standalone digit 1-6 from the plan text', () => {
  assert.deepEqual(topikTarget({ planTopik: 'Level 2', ...noFallback }), { level: 2, source: 'plan' });
  assert.deepEqual(topikTarget({ planTopik: '5', ...noFallback }), { level: 5, source: 'plan' });
  assert.deepEqual(topikTarget({ planTopik: 'TOPIK 3 or IELTS 5.5', ...noFallback }), { level: 3, source: 'plan' });
});

test('topikTarget ignores digits that are not standalone 1-6', () => {
  assert.equal(topikTarget({ planTopik: 'TOPIK 104 session', ...noFallback }), null);
  assert.equal(topikTarget({ planTopik: 'Level 7', ...noFallback }), null);
  assert.equal(topikTarget({ planTopik: '', ...noFallback }), null);
});

test('topikTarget falls back to the program, then the route, rounding up', () => {
  assert.deepEqual(topikTarget({ planTopik: 'none', programMinTopik: 2.5, routeMinTopik: 4 }), { level: 3, source: 'program' });
  assert.deepEqual(topikTarget({ planTopik: null, programMinTopik: 0, routeMinTopik: 3 }), { level: 3, source: 'route' });
  assert.deepEqual(topikTarget({ planTopik: null, programMinTopik: null, routeMinTopik: 1.2 }), { level: 2, source: 'route' });
  assert.equal(topikTarget({ planTopik: null, programMinTopik: 0, routeMinTopik: 0 }), null);
});

test('levelReached: no target counts any level', () => {
  assert.equal(levelReached(1, null), true);
  assert.equal(levelReached(3, { level: 3, source: 'plan' }), true);
  assert.equal(levelReached(2, { level: 3, source: 'plan' }), false);
});

test('score details are strict integers in range', () => {
  assert.equal(topikScoreDetailsSchema.safeParse({ level: 3 }).success, true);
  assert.equal(topikScoreDetailsSchema.safeParse({ level: 6, totalScore: 300 }).success, true);
  assert.equal(topikScoreDetailsSchema.safeParse({ level: 0 }).success, false);
  assert.equal(topikScoreDetailsSchema.safeParse({ level: 7 }).success, false);
  assert.equal(topikScoreDetailsSchema.safeParse({ level: 2.5 }).success, false);
  assert.equal(topikScoreDetailsSchema.safeParse({ level: 3, totalScore: 301 }).success, false);
  assert.equal(topikScoreDetailsSchema.safeParse({ level: 3, extra: 1 }).success, false);
});

const route = { routeCapitalKrw: 20_000_000, routeRegionalKrw: 16_000_000 };

test('bankTarget: program amount wins (Cheongam 16M KRW)', () => {
  assert.deepEqual(bankTarget({ programKrw: 16_000_000, ...route, region: 'regional', mmkPerKrw: 3 }), {
    source: 'program', krw: 16_000_000, mmk: 48_000_000,
  });
});

test('bankTarget: no program amount uses the route amount for the region (Vision College of Jeonju)', () => {
  assert.deepEqual(bankTarget({ programKrw: null, ...route, region: 'regional', mmkPerKrw: 3 }), {
    source: 'route', krw: 16_000_000, mmk: 48_000_000,
  });
  assert.deepEqual(bankTarget({ programKrw: null, ...route, region: 'capital', mmkPerKrw: 3 }), {
    source: 'route', krw: 20_000_000, mmk: 60_000_000,
  });
});

test('bankTarget: program 0 means no savings goal', () => {
  assert.deepEqual(bankTarget({ programKrw: 0, ...route, region: 'capital', mmkPerKrw: 3 }), { source: 'none', krw: 0, mmk: 0 });
});

test('bankTarget: unknown region takes the higher route amount', () => {
  assert.deepEqual(bankTarget({ programKrw: null, ...route, region: null, mmkPerKrw: 3 }), {
    source: 'route', krw: 20_000_000, mmk: 60_000_000,
  });
});

test('bankTarget: MMK rounds up; no rate leaves MMK unknown; no amount anywhere is null', () => {
  assert.equal(bankTarget({ programKrw: 1001, ...route, region: null, mmkPerKrw: 2.5 })?.mmk, 2503);
  assert.deepEqual(bankTarget({ programKrw: 16_000_000, ...route, region: null, mmkPerKrw: null }), {
    source: 'program', krw: 16_000_000, mmk: null,
  });
  assert.equal(bankTarget({ programKrw: null, routeCapitalKrw: null, routeRegionalKrw: null, region: 'capital', mmkPerKrw: 3 }), null);
});

test('bankTargetMet: none always, unknown never, else amount >= MMK target', () => {
  assert.equal(bankTargetMet(1, { source: 'none', krw: 0, mmk: 0 }), true);
  assert.equal(bankTargetMet(10 ** 12, null), false);
  assert.equal(bankTargetMet(10 ** 12, { source: 'program', krw: 1, mmk: null }), false);
  assert.equal(bankTargetMet(48_000_000, { source: 'program', krw: 16_000_000, mmk: 48_000_000 }), true);
  assert.equal(bankTargetMet(47_999_999, { source: 'program', krw: 16_000_000, mmk: 48_000_000 }), false);
});

test('amount rule: whole MMK, > 0 and < 10^13', () => {
  assert.equal(amountMmkSchema.safeParse(1).success, true);
  assert.equal(amountMmkSchema.safeParse(9_999_999_999_999).success, true);
  assert.equal(amountMmkSchema.safeParse(0).success, false);
  assert.equal(amountMmkSchema.safeParse(10_000_000_000_000).success, false);
  assert.equal(amountMmkSchema.safeParse(1.5).success, false);
});

test('bankTarget MMK: float error never adds 1 MMK (15,000,000 KRW at 1.07 = 16,050,000)', () => {
  const target = bankTarget({ programKrw: 15_000_000, routeCapitalKrw: null, routeRegionalKrw: null, region: null, mmkPerKrw: 1.07 });
  assert.equal(target?.mmk, 16_050_000);
  // A real fraction still rounds up.
  assert.equal(bankTarget({ programKrw: 3, routeCapitalKrw: null, routeRegionalKrw: null, region: null, mmkPerKrw: 1.5 })?.mmk, 5);
});

test('ownerRuleRequirement: keyed on config.requiredWhenAccountOwner, not on the paper code', () => {
  const rule = { order: 3, requiredWhenAccountOwner: ['father', 'mother'] };
  assert.equal(ownerRuleRequirement(rule, 'father'), 'required');
  assert.equal(ownerRuleRequirement(rule, 'mother'), 'required');
  assert.equal(ownerRuleRequirement(rule, 'mine'), 'not_required');
  assert.equal(ownerRuleRequirement(rule, 'joint'), 'not_required');
  assert.equal(ownerRuleRequirement(rule, null), 'pending_decision');
  assert.equal(ownerRuleRequirement({ order: 1 }, 'father'), null);
  assert.equal(ownerRuleRequirement(null, 'father'), null);
  assert.equal(ownerRuleRequirement({ requiredWhenAccountOwner: 'father' }, 'father'), null);
});

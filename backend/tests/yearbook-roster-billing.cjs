const assert = require('node:assert/strict');
const { test } = require('node:test');

const {
  yearbookEffectiveMemberCount,
  yearbookMinimumShootMembers,
  yearbookRequiredCrewCount,
} = require('../src/modules/yearbook/yearbookRoster');

test('yearbookEffectiveMemberCount keeps contracted floor and bills extra members above initial count', () => {
  const row = {
    members_count: 30,
    packageSnapshot: { pricePerMember: 200000, studentsPerCrew: 25 },
  };
  assert.equal(yearbookEffectiveMemberCount(row, 24), 30);
  assert.equal(yearbookEffectiveMemberCount(row, 30), 30);
  assert.equal(yearbookEffectiveMemberCount(row, 34), 34);
});

test('yearbookRequiredCrewCount scales with effective student count above initial roster', () => {
  const row = {
    members_count: 25,
    packageSnapshot: { studentsPerCrew: 25 },
  };
  assert.equal(yearbookRequiredCrewCount(row, 20), 1);
  assert.equal(yearbookRequiredCrewCount(row, 25), 1);
  assert.equal(yearbookRequiredCrewCount(row, 26), 2);
  assert.equal(yearbookRequiredCrewCount(row, 51), 3);

  const noRatioRow = { members_count: 25, packageSnapshot: {} };
  assert.equal(yearbookRequiredCrewCount(noRatioRow, 60), 1);
});

test('yearbookMinimumShootMembers enforces floor safely across environments', () => {
  const prevEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'test';
    assert.equal(yearbookMinimumShootMembers({ members_count: 30 }), 1);

    process.env.NODE_ENV = 'production';
    assert.equal(yearbookMinimumShootMembers({ members_count: 30 }), 20);
    assert.equal(yearbookMinimumShootMembers({ members_count: 15 }), 15);
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
});

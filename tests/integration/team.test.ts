import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
} from 'vitest';
import {
  clearTestDatabase,
  seedTestBusiness,
  startTestDatabase,
  stopTestDatabase,
} from './harness';
import {
  changeMemberRole,
  inviteTeamMember,
  listTeamMembers,
  setMemberStatus,
} from '@/modules/team/service';
import { MembershipModel } from '@/db/models/membership.model';

/**
 * Team management (plan §13).
 *
 * The owner cannot lock themselves out — the rules here protect the business
 * from ending up with nobody who can manage it.
 */

beforeAll(async () => {
  await startTestDatabase();
});

afterAll(async () => {
  await stopTestDatabase();
});

afterEach(async () => {
  await clearTestDatabase();
});

describe('listTeamMembers', () => {
  it('lists the members with their user details', async () => {
    const fixture = await seedTestBusiness();

    const members = await listTeamMembers(fixture.context);

    expect(members).toHaveLength(1);
    expect(members[0].role).toBe('OWNER');
    expect(members[0].status).toBe('ACTIVE');
    expect(members[0].email).toContain('@test.local');
  });
});

describe('inviteTeamMember', () => {
  it('creates a user and a membership', async () => {
    const fixture = await seedTestBusiness();

    const result = await inviteTeamMember(fixture.context, {
      name: 'নতুন কর্মী',
      email: 'worker@test.local',
      password: 'StrongPass123',
      role: 'CASHIER',
      branchIds: [fixture.branchId],
    });

    expect(result.email).toBe('worker@test.local');

    const members = await listTeamMembers(fixture.context);
    expect(members).toHaveLength(2);

    const invited = members.find((member) => member.email === 'worker@test.local');
    expect(invited?.role).toBe('CASHIER');
  });

  it('refuses to invite someone who is already a member', async () => {
    const fixture = await seedTestBusiness();

    const existing = await listTeamMembers(fixture.context);

    await expect(
      inviteTeamMember(fixture.context, {
        name: 'Sample Name',
        email: existing[0].email,
        password: 'StrongPass123',
        role: 'CASHIER',
        branchIds: [],
      }),
    ).rejects.toThrow(/already a member/i);
  });

  it('rejects a branch from another business', async () => {
    const fixture = await seedTestBusiness();

    await expect(
      inviteTeamMember(fixture.context, {
        name: 'বাইরের শাখা',
        email: 'other@test.local',
        password: 'StrongPass123',
        role: 'CASHIER',
        branchIds: ['507f1f77bcf86cd799439011'],
      }),
    ).rejects.toThrow(/branch does not belong/i);
  });
});

describe('changeMemberRole', () => {
  it('changes the role of another member', async () => {
    const fixture = await seedTestBusiness();

    const invited = await inviteTeamMember(fixture.context, {
      name: 'Sample Name',
      email: 'worker@test.local',
      password: 'StrongPass123',
      role: 'CASHIER',
      branchIds: [],
    });

    await changeMemberRole(fixture.context, {
      membershipId: invited.membershipId,
      role: 'MANAGER',
    });

    const membership = await MembershipModel.findById(
      invited.membershipId,
    )
      .lean()
      .exec();

    expect(membership?.role).toBe('MANAGER');
  });

  it('refuses to change the actor’s own role', async () => {
    const fixture = await seedTestBusiness();

    const members = await listTeamMembers(fixture.context);

    await expect(
      changeMemberRole(fixture.context, {
        membershipId: members[0].membershipId,
        role: 'CASHIER',
      }),
    ).rejects.toThrow(/own role/i);
  });

  it('reports an unknown membership', async () => {
    const fixture = await seedTestBusiness();

    await expect(
      changeMemberRole(fixture.context, {
        membershipId: '507f1f77bcf86cd799439011',
        role: 'CASHIER',
      }),
    ).rejects.toThrow(/not found/i);
  });
});

describe('setMemberStatus', () => {
  it('suspends a member and restores them', async () => {
    const fixture = await seedTestBusiness();

    const invited = await inviteTeamMember(fixture.context, {
      name: 'Sample Name',
      email: 'worker@test.local',
      password: 'StrongPass123',
      role: 'CASHIER',
      branchIds: [],
    });

    await setMemberStatus(fixture.context, {
      membershipId: invited.membershipId,
      status: 'SUSPENDED',
    });

    let membership = await MembershipModel.findById(invited.membershipId)
      .lean()
      .exec();
    expect(membership?.status).toBe('SUSPENDED');

    await setMemberStatus(fixture.context, {
      membershipId: invited.membershipId,
      status: 'ACTIVE',
    });

    membership = await MembershipModel.findById(invited.membershipId)
      .lean()
      .exec();
    expect(membership?.status).toBe('ACTIVE');
  });

  it('refuses to suspend the actor', async () => {
    const fixture = await seedTestBusiness();

    const members = await listTeamMembers(fixture.context);

    await expect(
      setMemberStatus(fixture.context, {
        membershipId: members[0].membershipId,
        status: 'SUSPENDED',
      }),
    ).rejects.toThrow(/own access/i);
  });
});

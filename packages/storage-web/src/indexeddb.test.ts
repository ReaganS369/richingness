import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { WebRepository } from './indexeddb.js';

describe('WebRepository · guest upgrade re-key', () => {
  it('moves every guest row (core + generic) to the signed-in key and drops the guest outbox', async () => {
    const repo = new WebRepository();
    const guest = repo.forUser('richingness_guest_user');
    await guest.saveAccount({ id: 'acc-g', name: 'HDFC', type: 'savings', currency: 'INR' });
    await guest.saveTransaction({ id: 'op-g', accountId: 'acc-g', type: 'INCOME', amount: 100n, currency: 'INR', exchangeRate: 1, date: new Date(), referenceId: null });
    await guest.saveRecord('income_sources', { id: 'inc-g', name: 'Salary', amount: 5_000_000n });
    await guest.saveRecord('user_settings', { id: 'alertPrefs', value: { overspent: true } });
    await guest.enqueueOperation({ id: 'q1', table: 'accounts', operationType: 'insert', payload: {}, hlcTimestamp: 'h', attempts: 0 });

    // The signed-in profile already has a setting with the same id: it must win.
    const me = repo.forUser('me@example.com');
    await me.saveRecord('user_settings', { id: 'alertPrefs', value: { overspent: false } });

    const moved = await repo.rekeyUser('richingness_guest_user', 'me@example.com');
    expect(moved).toBe(3);

    expect(await guest.getAccounts()).toHaveLength(0);
    expect(await guest.getRecords('income_sources')).toHaveLength(0);
    expect(await guest.getPendingOperations()).toHaveLength(0);

    expect((await me.getAccounts()).map(a => a.id)).toEqual(['acc-g']);
    expect((await me.getLedger())[0].amount).toBe(100n);
    expect((await me.getRecords('income_sources'))[0].amount).toBe(5_000_000n);
    expect((await me.getRecords('user_settings'))[0].value).toEqual({ overspent: false });
  });

  it('keeps generic rows of two profiles apart even with the same id', async () => {
    const repo = new WebRepository();
    await repo.forUser('a').saveRecord('scheduled_spends', { id: 'same', name: 'A rent' });
    await repo.forUser('b').saveRecord('scheduled_spends', { id: 'same', name: 'B rent' });
    expect((await repo.forUser('a').getRecords('scheduled_spends'))[0].name).toBe('A rent');
    expect((await repo.forUser('b').getRecords('scheduled_spends'))[0].name).toBe('B rent');
  });

  it('moves guest preferences, but keeps the account preferences if it already has some', async () => {
    const repo = new WebRepository();
    await repo.forUser('g1').savePreferences({ userId: 'g1', theme: 'dark' } as never);
    await repo.forUser('g1').saveAccount({ id: 'acc-p1', name: 'A', type: 'cash', currency: 'INR' });
    expect(await repo.rekeyUser('g1', 'u1')).toBe(2);
    expect(await repo.forUser('g1').getPreferences()).toBeNull();
    expect((await repo.forUser('u1').getPreferences())).toMatchObject({ userId: 'u1', theme: 'dark' });

    await repo.forUser('g2').savePreferences({ userId: 'g2', theme: 'dark' } as never);
    await repo.forUser('u2').savePreferences({ userId: 'u2', theme: 'light' } as never);
    await repo.forUser('g2').saveAccount({ id: 'acc-p2', name: 'A', type: 'cash', currency: 'INR' });
    expect(await repo.rekeyUser('g2', 'u2')).toBe(1);
    expect(await repo.forUser('g2').getPreferences()).toBeNull();
    expect((await repo.forUser('u2').getPreferences())!.theme).toBe('light');
  });
});

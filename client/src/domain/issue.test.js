import assert from 'node:assert/strict';
import test from 'node:test';
import { sortActivityChronologically } from './activity.js';
import { issuePermissions, nextStatuses } from './issue.js';

test('issue permissions reflect creator, assignee and ADMIN rules', () => {
  const creator = { id: 'a', role: 'USER' };
  const openUnassigned = { reporter: 'a', status: 'OPEN', assignee: null };
  assert.equal(issuePermissions(openUnassigned, creator).canEdit, true);
  assert.equal(issuePermissions({ ...openUnassigned, assignee: 'b' }, creator).canEdit, false);
  assert.equal(issuePermissions({ reporter: 'c', assignee: 'b', status: 'IN_PROGRESS' }, creator).canUpdateStatus, false);
  assert.equal(issuePermissions({ reporter: 'c', assignee: 'a' }, { id: 'a', role: 'USER' }).canUpdateStatus, true);
  assert.equal(issuePermissions({}, { id: 'root', role: 'ADMIN' }).canAssign, true);
});

test('status actions match backend transitions and restrict reopening to ADMIN', () => {
  assert.deepEqual(nextStatuses('OPEN', false), ['IN_PROGRESS']);
  assert.deepEqual(nextStatuses('IN_PROGRESS', false), ['RESOLVED']);
  assert.deepEqual(nextStatuses('RESOLVED', false), ['IN_PROGRESS', 'CLOSED']);
  assert.deepEqual(nextStatuses('CLOSED', false), []);
  assert.deepEqual(nextStatuses('CLOSED', true), ['OPEN']);
});

test('activity is displayed oldest-first without mutating API response order', () => {
  const newestFirst = [
    { _id: 'newer', createdAt: '2025-01-02T00:00:00.000Z' },
    { _id: 'older', createdAt: '2025-01-01T00:00:00.000Z' },
  ];

  assert.deepEqual(sortActivityChronologically(newestFirst).map((entry) => entry._id), ['older', 'newer']);
  assert.deepEqual(newestFirst.map((entry) => entry._id), ['newer', 'older']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { dueVisits } from '../src/due.js';

const plan = [
  { id: 'a', hour: 10, minute: 6 }, { id: 'b', hour: 12, minute: 3 },
  { id: 'c', hour: 12, minute: 30 }, { id: 'd', hour: 23, minute: 50 },
];
const ids = (hour, minute, done = []) => dueVisits(plan, { hour, minute }, new Set(done)).map((v) => v.id);

test('nothing before the first visit', () => assert.deepEqual(ids(8, 45), []));
test('includes visits starting within 15 minutes', () => assert.deepEqual(ids(9, 51), ['a']));
test('leaves later visits for the next run', () => assert.deepEqual(ids(12, 0, ['a']), ['b']));
test('catches up on everything missed, after hours too', () => assert.deepEqual(ids(13, 20), ['a', 'b', 'c']));
test('never repeats a started visit', () => assert.deepEqual(ids(13, 20, ['a', 'c']), ['b']));
test('last hour of the day waits, as no later run can catch up', () => assert.deepEqual(ids(23, 5, ['a', 'b', 'c']), ['d']));

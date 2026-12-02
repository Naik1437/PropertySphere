import assert from 'node:assert/strict';
import {test} from 'node:test';
import {rentDates,distanceKm,transitions} from './domain.mjs';
test('monthly billing clamps February and retains original day', () => {
 assert.deepEqual(rentDates(new Date('2028-01-31'), new Date('2028-04-01')).map(x=>x.toISOString().slice(0,10)),['2028-01-31','2028-02-29','2028-03-31']);
});
test('lease end is exclusive',()=>assert.equal(rentDates(new Date('2026-01-01'),new Date('2026-02-01')).length,1));
test('distance uses kilometres',()=>assert.ok(Math.abs(distanceKm(0,0,0,1)-111.195)<.01));
test('maintenance progresses through assignment and resolution',()=>assert.deepEqual(Object.values(transitions),['ASSIGNED','IN_PROGRESS','RESOLVED','CLOSED']));

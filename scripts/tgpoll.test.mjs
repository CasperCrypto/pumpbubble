/* The bot's Telegram updates by polling (src/tgpoll.mjs). */
import { pollUpdates, nextDelay, tgPolling, BUSY_MS, IDLE_MS, UPDATES } from '../src/tgpoll.mjs';
let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { cond ? pass++ : fail++; console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

{
  const asked = [], seen = [];
  const call = async (m, b) => { asked.push([m, b]); return [{ update_id: 7, message: {} }, { update_id: 8, message: {} }, { update_id: 9, callback_query: {} }]; };
  const r = await pollUpdates({ call, offset: 7, onUpdate: async u => seen.push(u.update_id) });
  ok('asks getUpdates from the offset', asked[0][0] === 'getUpdates' && asked[0][1].offset === 7 && asked[0][1].timeout === 0);
  ok('asks for the update kinds the bot handles', JSON.stringify(asked[0][1].allowed_updates) === JSON.stringify(UPDATES));
  ok('every update handled in order', seen.join() === '7,8,9');
  ok('next offset is the last id + 1', r.next === 10 && r.handled === 3);
}
{
  const logs = [];
  const call = async () => [{ update_id: 1 }, { update_id: 2 }, { update_id: 3 }];
  const r = await pollUpdates({ call, offset: 0, log: o => logs.push(o), onUpdate: async u => { if (u.update_id === 2) throw new Error('boom'); } });
  ok('a failing update is skipped, not retried forever', r.next === 4 && r.failed === 1 && r.handled === 2);
  ok('the failure is logged', logs.length === 1 && logs[0].id === 2);
}
{
  const r = await pollUpdates({ call: async () => [], offset: 42, onUpdate: async () => {} });
  ok('nothing new keeps the offset', r.next === 42 && r.got === 0);
  const old = await pollUpdates({ call: async () => [{ update_id: 3 }], offset: 10, onUpdate: async () => { throw new Error('should not run'); } });
  ok('an id below the offset is ignored', old.next === 10 && old.failed === 0);
}
{
  let threw = false;
  try { await pollUpdates({ call: async () => { const e = new Error('Conflict'); e.code = 409; throw e; }, onUpdate: async () => {} }); } catch (e) { threw = e.code === 409; }
  ok('a refused read throws so the object can back off', threw);
}
ok('busy while updates arrive', nextDelay(100_000, 50_000) === BUSY_MS);
ok('idle after two quiet minutes', nextDelay(1_000_000, 0) === IDLE_MS);
ok('poll mode only on "poll"', tgPolling({ TG_UPDATES: 'poll' }) && !tgPolling({}) && !tgPolling({ TG_UPDATES: 'webhook' }));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);

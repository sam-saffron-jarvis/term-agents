import assert from 'node:assert/strict';
import { navigation } from '../roster.js';

const a = { id: 1, agent: 'one', workspace: '', ongoing: 1, bookmark: 'a' };
const b = { ...a, id: 2, agent: 'two', bookmark: 'b' };
const seats = [a, b];
let chosen = 'origin',
  change,
  creates = 0;
const pending = [];
const failures = [];
const host = {
  db: { query: async () => ({ rows: seats }), execute: async () => ({ changes: 1 }) },
  agents: { list: () => ['one', 'two'] },
  getContext: () => ({ sessionId: chosen }),
  onSessionChanged(fn) {
    change = fn;
    fn(chosen);
  },
  sessions: {
    create: async () => {
      creates++;
      return 'c';
    },
    open(id) {
      return new Promise((resolve) => {
        pending.push({ id, resolve });
      });
    },
  },
};
const nav = navigation(host, (err) => failures.push(err));
const settle = () => new Promise((resolve) => setImmediate(resolve));
const tap1 = nav.open(a);
await settle();
const tap2 = nav.open(b);
await settle();
const tap3 = nav.open(a);
await settle();
assert.deepEqual(
  pending.map((p) => p.id),
  ['a', 'b', 'a'],
);
for (const p of pending.slice(0, 2)) p.resolve('superseded');
chosen = 'a';
change(chosen);
pending[2].resolve('opened');
await Promise.all([tap1, tap2, tap3]);
const next = nav.open(b);
await settle();
pending[3].resolve('superseded');
await next;
assert.equal(creates, 0);
const stopped = nav.open(b);
change('elsewhere');
await stopped;
assert.equal(pending.length, 4);
globalThis.confirm = () => false;
const missing = nav.open(b);
await settle();
pending[4].resolve('missing');
await missing;
assert.equal(creates, 0);
const twice = Promise.all([nav.open(b, true), nav.open(b, true)]);
await settle();
assert.equal(creates, 1);
pending[5].resolve('opened');
await twice;
assert.deepEqual(failures, []);
console.log('PASS A → B → A, supersession, external navigation, missing and double tap');

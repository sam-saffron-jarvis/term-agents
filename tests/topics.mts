import assert from 'node:assert/strict';
import { test } from 'node:test';
import { topics } from '../topics.js';

const seat = { id: 1, agent: 'one', workspace: 'p', bookmark: 'ongoing', ongoing: 1, role: 'Role' };
const idle = { idleHours: 5, retainTurns: 2, retainTokens: 2000 };
const snapshot = {
  id: seat.bookmark,
  agent: seat.agent,
  projectId: seat.workspace,
  title: 'Museum hours',
  responseId: '',
};
type Snapshot = typeof snapshot;

globalThis.document = {
  createElement: () => ({
    textContent: '',
    append(text: string) {
      this.textContent = text;
    },
    dataset: {},
  }),
} as unknown as Document;

function fixture({ context = true, watch = true, refresh = true } = {}) {
  const callbacks = new Map<string, Set<(value: Snapshot | null) => void>>();
  const snapshots = new Map<string, Snapshot>();
  const policies: [string, typeof idle | null][] = [];
  const refreshed: unknown[][] = [];
  const legacyRows: unknown[] = [];
  const ui = {
    mount: { querySelectorAll: () => [] },
    sessions: {
      ...(context && {
        setContextPolicy(id: string, policy: typeof idle | null) {
          policies.push([id, policy]);
        },
      }),
      ...(watch && {
        watchTitle(id: string, callback: (value: Snapshot | null) => void) {
          if (!callbacks.has(id)) callbacks.set(id, new Set());
          const listeners = callbacks.get(id)!;
          listeners.add(callback);
          callback(snapshots.get(id) || null);
          return () => listeners.delete(callback);
        },
      }),
      ...(refresh && {
        async refreshTitle(...args: unknown[]) {
          refreshed.push(args);
          return true;
        },
      }),
    },
  };
  const view = topics(ui, {
    querySelectorAll: (selector: string) => (selector.startsWith('.session-row') ? legacyRows : []),
  });
  function update(value: Snapshot | null, id = seat.bookmark) {
    if (value) snapshots.set(id, value);
    else snapshots.delete(id);
    for (const callback of callbacks.get(id) || []) callback(value);
  }
  return { ...view, update, policies, refreshed, callbacks, legacyRows };
}

test('opts in only for a matching ongoing bookmark and clears on null or mismatch', () => {
  const view = fixture();
  view.sync([[seat, { ...seat, id: 2, bookmark: '' }, { ...seat, id: 3, bookmark: 'off', ongoing: 0 }]]);
  assert.deepEqual([...view.callbacks.keys()], ['ongoing']);
  assert.deepEqual(view.policies, []);
  view.update({ ...snapshot, id: 'separate' }, 'separate');
  for (const mismatch of [{ id: 'separate' }, { agent: 'two' }, { projectId: '' }]) {
    view.update({ ...snapshot, ...mismatch });
    assert.equal(view.policies.length, 0);
  }
  view.update(snapshot);
  assert.deepEqual(view.policies, [['ongoing', idle]]);
  view.update({ ...snapshot, title: 'New title' });
  assert.equal(view.policies.length, 1);
  view.update({ ...snapshot, projectId: 'another' });
  view.update(snapshot);
  view.update(null);
  assert.deepEqual(view.policies, [
    ['ongoing', idle],
    ['ongoing', null],
    ['ongoing', idle],
    ['ongoing', null],
  ]);
});

test('clears on toggle, rebind, unpin and team teardown; stale callbacks cannot re-register', () => {
  const view = fixture();
  view.update(snapshot);
  view.sync([[seat]]);
  const [stale] = view.callbacks.get('ongoing')!;
  view.sync([[{ ...seat, ongoing: 0 }]]);
  stale(snapshot);
  view.sync([[seat]]);
  const moved = { ...seat, workspace: 'new-project' };
  view.sync([[moved]]);
  view.update({ ...snapshot, projectId: moved.workspace });
  const swapped = { ...moved, agent: 'two', bookmark: 'next' };
  view.update({ ...snapshot, id: 'next', agent: 'two', projectId: 'new-project' }, 'next');
  view.sync([[swapped]]);
  view.sync([[]]); // Unpin: workspace remains mounted but empty.
  view.sync([[swapped]]);
  view.sync([]); // Team watch stopped.
  assert.deepEqual(view.policies, [
    ['ongoing', idle],
    ['ongoing', null],
    ['ongoing', idle],
    ['ongoing', null],
    ['ongoing', idle],
    ['ongoing', null],
    ['next', idle],
    ['next', null],
    ['next', idle],
    ['next', null],
  ]);
  assert.equal(view.callbacks.get('ongoing')!.size, 0);
  assert.equal(view.callbacks.get('next')!.size, 0);
});

test('a shared bookmark stays registered until its last matching seat goes away', () => {
  const view = fixture();
  const other = { ...seat, id: 2 };
  const mismatch = { ...seat, id: 3, workspace: '' };
  view.update(snapshot);
  view.sync([[seat], [mismatch]]);
  view.sync([[other, mismatch]]); // The replacement is observed before the stale seat is stopped.
  assert.deepEqual(view.policies, [['ongoing', idle]]);
  view.sync([[mismatch]]);
  assert.deepEqual(view.policies, [['ongoing', idle], ['ongoing', null]]);
});

test('title refresh and context are independently optional', () => {
  const view = fixture({ context: false });
  view.sync([[seat]]);
  const response = { ...snapshot, responseId: 'r1' };
  view.update(response);
  view.update({ ...response, title: 'Updated title' });
  assert.equal(view.subtitle(seat).textContent, 'Updated title');
  assert.deepEqual(view.refreshed, [[response, { lookbackHours: 5, maxTurns: 10, minNewTurns: 2 }]]);
  assert.deepEqual(view.policies, []);

  const contextOnly = fixture({ refresh: false });
  contextOnly.update(response);
  contextOnly.sync([[seat]]);
  assert.deepEqual(contextOnly.policies, [['ongoing', idle]]);
});

test('older hosts mirror a visibly bound title without inferring context eligibility', () => {
  const view = fixture({ watch: false, refresh: false });
  view.legacyRows.push({
    dataset: { sessionId: 'ongoing', sessionAgent: 'one' },
    querySelector: () => ({ textContent: ' Legacy title ' }),
  });
  view.sync([[seat]]);
  view.legacy();
  assert.equal(view.subtitle(seat).textContent, 'Legacy title');
  assert.deepEqual(view.policies, []);
  assert.deepEqual(view.refreshed, []);
});

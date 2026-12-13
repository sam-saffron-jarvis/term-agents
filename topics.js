import { el } from './elements.js';

const idlePolicy = Object.freeze({ idleHours: 5, retainTurns: 2, retainTokens: 2000 });

// Watch bookmarks, not every chat with a matching agent. The pencil and
// native New chat stay independent.
export function topics(ui, sidebar) {
  const { sessions } = ui;
  const watched = new Map();
  const registered = new Set();
  const native = typeof sessions.watchTitle === 'function';
  const refresh = typeof sessions.refreshTitle === 'function';
  const context = typeof sessions.setContextPolicy === 'function';

  function syncPolicy(bookmark) {
    if (!context) return;
    // A seat's cleanup must not clear another matching seat's opt-in.
    const wanted = [...watched.values()].some(
      (entry) => entry.seat.bookmark === bookmark && entry.match,
    );
    if (wanted === registered.has(bookmark)) return;
    sessions.setContextPolicy(bookmark, wanted ? idlePolicy : null);
    if (wanted) registered.add(bookmark);
    else registered.delete(bookmark);
  }
  function paint(entry) {
    const { seat, title } = entry;
    const text = title || seat.role || seat.agent;
    for (const root of [sidebar, ui.mount]) {
      for (const node of root.querySelectorAll(`.ta-topic[data-topic="${seat.id}"]`)) {
        if (node.textContent !== text) node.textContent = text;
        const b = node.closest('button');
        if (b) {
          b.title = title || b.getAttribute('aria-label');
          b.setAttribute('aria-description', text);
        }
      }
    }
  }
  function start(seat) {
    const entry = { seat, title: '', last: '', match: false };
    watched.set(seat.id, entry);
    if (native) {
      entry.stop = sessions.watchTitle(seat.bookmark, (snapshot) => {
        if (watched.get(seat.id) !== entry) return;
        entry.match =
          snapshot?.id === seat.bookmark &&
          snapshot.agent === seat.agent &&
          snapshot.projectId === seat.workspace;
        entry.title = entry.match ? snapshot.title : '';
        paint(entry);
        if (refresh && entry.match && snapshot.responseId && entry.last !== snapshot.responseId) {
          entry.last = snapshot.responseId;
          // The server rechecks eligibility. Never retry a mutation.
          sessions
            .refreshTitle(snapshot, { lookbackHours: 5, maxTurns: 10, minNewTurns: 2 })
            .catch(() => {});
        }
        syncPolicy(seat.bookmark);
      });
    }
    return entry;
  }
  function stop(id, entry) {
    watched.delete(id);
    entry.stop?.();
    syncPolicy(entry.seat.bookmark);
  }
  function sync(groups) {
    const keep = new Set();
    for (const rows of groups) {
      for (const seat of rows) {
        if (!seat.ongoing || !seat.bookmark || keep.has(seat.id)) continue;
        keep.add(seat.id);
        let entry = watched.get(seat.id);
        if (
          !entry ||
          entry.seat.bookmark !== seat.bookmark ||
          entry.seat.agent !== seat.agent ||
          entry.seat.workspace !== seat.workspace
        ) {
          if (entry) stop(seat.id, entry);
          entry = start(seat);
        }
        entry.seat = seat;
        paint(entry);
      }
    }
    for (const [id, entry] of watched) {
      if (!keep.has(id)) stop(id, entry);
    }
  }
  // On earlier builds mirror an already visible native sidebar title only.
  // Never send requests to an unversioned host endpoint or scrape messages.
  function legacy() {
    if (native || !watched.size) return;
    const rows = new Map();
    for (const row of sidebar.querySelectorAll('.session-row[data-session-id]:not(.archived)'))
      rows.set(row.dataset.sessionId, row);
    for (const entry of watched.values()) {
      const { seat } = entry;
      const row = rows.get(seat.bookmark);
      const title =
        row?.dataset.sessionAgent === seat.agent &&
        row.querySelector('.session-title')?.textContent.trim();
      const next = title && title !== 'New chat' ? title : '';
      if (next === entry.title) continue;
      entry.title = next;
      paint(entry);
    }
  }
  function subtitle(seat) {
    const entry = watched.get(seat.id);
    const title = seat.ongoing && entry?.seat.bookmark === seat.bookmark && entry?.title;
    const sub = el('span', 'ta-topic', title || seat.role || seat.agent);
    sub.dataset.topic = seat.id;
    return sub;
  }
  return { sync, legacy, subtitle };
}

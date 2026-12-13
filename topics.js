import { el } from './elements.js';

// Keep titles in Term. Watch the actual bookmarks, not every chat with a
// matching agent: the pencil and the native New chat flow are independent.
export function topics(ui, sidebar) {
  const watched = new Map();
  const native = !!(ui.sessions.watchTitle && ui.sessions.refreshTitle);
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
    const entry = { seat, title: '', last: '' };
    if (native) {
      entry.stop = ui.sessions.watchTitle(seat.bookmark, (snapshot) => {
        const match = snapshot && snapshot.agent === seat.agent && snapshot.projectId === seat.workspace;
        entry.title = match ? snapshot.title : '';
        paint(entry);
        if (!match || !snapshot.responseId || entry.last === snapshot.responseId) return;
        entry.last = snapshot.responseId;
        // A different tab may get there first. The server checks eligibility
        // again and publishes a native metadata change. Never retry a mutation.
        ui.sessions
          .refreshTitle(snapshot, { lookbackHours: 5, maxTurns: 10, minNewTurns: 2 })
          .catch(() => {});
      });
    }
    return entry;
  }
  function sync(groups) {
    const keep = new Set();
    for (const rows of groups) {
      for (const seat of rows) {
        if (!seat.ongoing || !seat.bookmark || keep.has(seat.id)) continue;
        keep.add(seat.id);
        let entry = watched.get(seat.id);
        if (!entry || entry.seat.bookmark !== seat.bookmark || entry.seat.agent !== seat.agent) {
          entry?.stop?.();
          entry = start(seat);
          watched.set(seat.id, entry);
        }
        entry.seat = seat;
        paint(entry);
      }
    }
    for (const [id, entry] of watched) {
      if (keep.has(id)) continue;
      entry.stop?.();
      watched.delete(id);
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

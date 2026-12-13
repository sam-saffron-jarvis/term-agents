export function defaults(agent, workspace, description = '') {
  let hash = 0;
  for (const c of agent) hash = (hash * 31 + c.codePointAt(0)) >>> 0;
  const label = agent
    .replace(/[-_]/g, ' ')
    .replace(/^./, (c) => c.toUpperCase())
    .slice(0, 60);
  return {
    agent,
    workspace,
    label,
    role: description.slice(0, 120),
    shape: hash % 8,
    hue: (hash >>> 3) % 9,
    eyes: 0,
    starters: '',
    section: '',
    ongoing: 1,
  };
}

export const key = ({ workspace, id, revision }) => ({ workspace, id, revision });
export function changes({ label, role, shape, hue, eyes, starters, section, ongoing }) {
  return { label, role, shape, hue, eyes, starters, section, ongoing };
}
export async function pin(ui, row) {
  const result = await ui.db.execute('pin', {
    workspace: row.workspace,
    agent: row.agent,
    ...changes(row),
  });
  if (!result.changes) throw Error('Already on this team or all 48 places are taken.');
}
export async function save(ui, action, params) {
  if (!(await ui.db.execute(action, params)).changes)
    throw Error('This roster changed elsewhere. Copy your edits, then reopen it.');
}

// Session creation and bookmark assignment belong to different stores. Never
// replay a create. A simultaneous first tap from another device can leave an
// unused blank chat, but cannot overwrite that device’s ongoing conversation.
export function navigation(ui, notice) {
  let intent = 0;
  const creating = new Map();
  const opening = new Set();
  const { sessions, db } = ui;
  function currentSeat(row) {
    return db
      .query('roster', { workspace: row.workspace })
      .then(({ rows }) => rows.find((r) => r.id === row.id));
  }
  async function create(row, ongoing) {
    const id = await sessions.create({
      agent: row.agent,
      ...(row.workspace && { projectId: row.workspace }),
    });
    if (!ongoing) return id;
    try {
      const { changes } = await db.execute('remember', {
        workspace: row.workspace,
        id: row.id,
        session: id,
        previous: row.bookmark,
      });
      if (changes) return id;
      const winner = await currentSeat(row);
      if (winner?.ongoing && winner.bookmark && winner.bookmark !== row.bookmark) return winner.bookmark;
    } catch (e) {
      notice(`Chat created. Could not confirm the bookmark: ${e.message}`);
      return id;
    }
    notice('Roster changed. The new chat was not bookmarked.');
    return id;
  }
  // Only coalesce creation. Each tap owns its own navigation: a third A tap
  // during A → B → A must supersede the in-flight B lookup, not wait on tap 1.
  async function select(id) {
    const ticket = { id };
    opening.add(ticket);
    try {
      return await sessions.open(id);
    } finally {
      opening.delete(ticket);
    }
  }
  function cancel() {
    intent++;
  }
  ui.onSessionChanged((id) => {
    if (![...opening].some((request) => request.id === id)) cancel();
  });
  async function open(seat, fresh = false) {
    const token = ++intent;
    const valid = () => token === intent;
    try {
      const row = await currentSeat(seat);
      if (!valid()) return;
      if (!row) throw Error('Roster changed. Select the agent again.');
      if (!ui.agents.list().includes(row.agent))
        throw Error('Agent unavailable. Check the registry and reload.');
      const ongoing = !fresh && row.ongoing;
      if (ongoing && row.bookmark) {
        if (!opening.size && row.bookmark === ui.getContext().sessionId) return;
        const outcome = await select(row.bookmark);
        if (!valid() || outcome !== 'missing') return;
        if (!confirm('The ongoing chat is unavailable. Start and remember a replacement?')) return;
      }
      const k = `${row.id}/${ongoing ? 'ongoing' : 'fresh'}`;
      if (!creating.has(k))
        creating.set(
          k,
          create(row, ongoing).finally(() => creating.delete(k)),
        );
      const id = await creating.get(k);
      if (valid() && (await select(id)) === 'missing')
        throw Error(`Chat ${id} is not available. Check Recent before starting another.`);
    } catch (e) {
      notice(e.message);
    }
  }
  return { open, cancel };
}

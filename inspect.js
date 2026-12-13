import { el, button, note, heading, field, input, row } from './elements.js';

function date(value) {
  return value
    ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    : '';
}
function source(ui, pane, id, title) {
  return button(
    title,
    () =>
      pane.leave() &&
      pane.commit(async () => {
        const status = await ui.sessions.open(id);
        if (status === 'missing') throw Error('That conversation is not available.');
      }),
    'ta-link',
  );
}

export function memories(ui, pane, agent, detail, initial = '') {
  pane.searchable();
  const search = input(initial);
  search.type = 'search';
  search.placeholder = 'Search this agent’s memory';
  search.setAttribute('aria-label', 'Search memory');
  const list = el('div', 'ta-list');
  const form = el('form', 'ta-search', search);
  const submit = el('button', 'ta-secondary', 'Search');
  submit.type = 'submit';
  form.append(submit);
  let request = 0;
  async function fetchPage(query, cursor) {
    const current = ++request;
    if (!cursor) list.replaceChildren();
    const loading = note('Loading…');
    list.append(loading);
    try {
      const page = query
        ? await ui.memory.search({ agent, query, limit: 50 })
        : await ui.memory.list({ agent, cursor, limit: 30 });
      if (current !== request || !pane.live()) return;
      loading.remove();
      for (const item of page.items || []) {
        const title = item.path.replace(/^fragments\//, '').replace(/\.md$/, '');
        list.append(
          row(
            title,
            item.excerpt ||
              [item.pinned ? 'Pinned' : '', item.source, date(item.updatedAt)]
                .filter(Boolean)
                .join(' · '),
            () => detail(item.path, query),
          ),
        );
      }
      if (!list.childElementCount) list.append(note(query ? 'No matches.' : 'No memories yet.'));
      if (page.nextCursor) {
        const next = button(
          'Load more',
          () => {
            next.remove();
            fetchPage('', page.nextCursor);
          },
          'ta-secondary',
        );
        list.append(next);
      }
    } catch (e) {
      loading.replaceWith(
        note(
          e.status === 503 ? 'No readable memory store. A first note can initialise one.' : e.message,
        ),
      );
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    fetchPage(search.value.trim());
  };
  search.oninput = () => {
    if (!search.value) fetchPage('');
  };
  pane.content.append(form, note('Native memory · shared across this agent’s workspaces'), list);
  pane.action('New memory', () => detail('', search.value.trim()));
  fetchPage(initial);
}

export function memoryNote(ui, pane, agent, path, back) {
  pane.load(async () => {
    const record = path
      ? await ui.memory.read({ agent, path })
      : { editable: true, content: '', sources: [] };
    if (!pane.live()) return [];
    const key = input(path || 'fragments/notes/', 512);
    key.readOnly = !!path;
    key.autocapitalize = 'off';
    key.spellcheck = false;
    const body = input(record.content || '', 0, true);
    body.className = 'ta-editor';
    body.readOnly = !record.editable;
    const bytes = () => new TextEncoder().encode(body.value).length;
    const count = note();
    const recount = () => {
      count.textContent = `${bytes().toLocaleString()} / 8,192 bytes`;
    };
    recount();
    body.addEventListener('input', recount);
    const nodes = [field('Path · fragments/… .md', key), field('Markdown', body)];
    if (record.editable) {
      nodes.push(count);
      if (path)
        pane.action(
          'Delete',
          () => {
            if (
              confirm(
                `Delete ${path} and its source links? This can’t be undone. Source chats will remain.`,
              )
            )
              pane.commit(() => ui.memory.delete({ agent, path, ifMatch: record.revision }), back);
          },
          'ta-danger',
        );
      pane.action('Save memory', () =>
        pane.commit(async () => {
          if (!body.value.trim() || bytes() > 8192) throw Error('Enter a note up to 8,192 bytes.');
          if (path)
            await ui.memory.update({ agent, path, content: body.value, ifMatch: record.revision });
          else await ui.memory.create({ agent, path: key.value.trim(), content: body.value });
        }, back),
      );
    } else
      nodes.push(
        note(
          record.contentOmitted
            ? 'Body withheld. This memory is read-only.'
            : 'Read-only · a safe, complete edit is unavailable.',
        ),
      );
    if (record.sources?.length) {
      nodes.push(heading(record.sourcesTruncated ? 'Latest sources' : 'Sources'));
      record.sources.forEach((s, i) =>
        nodes.push(source(ui, pane, s.sessionId, `Open source chat ${i + 1} ↗`)),
      );
    }
    return nodes;
  });
}

export function files(ui, pane, agent, path, open, dir = '') {
  pane.load(async () => {
    const meta = (await ui.agents.catalog()).find((a) => a.name === agent);
    const about = note([meta?.source, meta?.provider, meta?.model].filter(Boolean).join(' · '));
    if (!path) {
      const items = await ui.agents.files(agent, dir || undefined);
      const nodes = [
        about,
        heading(dir || 'Native files'),
        note('Tools, skills and execution policy live in agent.yaml. Changes affect every workspace.'),
      ];
      if (dir)
        nodes.push(
          button('Up one folder', () => open('', dir.split('/').slice(0, -1).join('/')), 'ta-link'),
        );
      for (const f of items) {
        const folder = f.kind === 'directory';
        nodes.push(
          row(f.path, folder ? 'Folder' : `${f.size} bytes${f.executable ? ' · executable' : ''}`, () =>
            folder ? open('', f.path) : open(f.path, dir),
          ),
        );
      }
      return nodes;
    }
    const file = await ui.agents.read(agent, path);
    if (!pane.live()) return [];
    const text = input(file.content, 0, true);
    text.spellcheck = false;
    text.autocapitalize = 'off';
    text.className = 'ta-editor ta-code';
    const editable = meta?.source === 'user' && !file.executable;
    text.readOnly = !editable;
    if (editable)
      pane.action('Save file', () => {
        if (!confirm(`Update ${agent}/${path} for all workspaces? This edits the real agent.`)) return;
        pane.commit(() =>
          ui.agents.update(
            agent,
            { [path]: { content: text.value, executable: file.executable } },
            { ifMatch: { [path]: file.revision } },
          ),
        );
      });
    return [
      about,
      field(path, text),
      note(
        editable
          ? 'Native file · applies on the next chat turn. Review tool permissions carefully.'
          : 'Read-only here. Only non-executable user files can be edited.',
      ),
    ];
  });
}

export function jobs(ui, show) {
  const list = (offset = 0) => {
    const p = show('Scheduled jobs', 'All agents · read only');
    if (!p) return;
    p.load(async () => {
      const { items, total } = await ui.jobs.list({ limit: 30, offset });
      const result = (items || []).map((j) =>
        row(
          j.name,
          [
            j.agent || j.runnerType,
            j.enabled ? date(j.nextRunAt) || j.triggerType : 'Paused',
            j.lastRun?.status,
          ]
            .filter(Boolean)
            .join(' · '),
          () => details(j.id, offset),
        ),
      );
      if (!result.length) result.push(note('No jobs.'));
      if (offset) result.push(button('Previous', () => list(offset - 30), 'ta-link'));
      if (offset + 30 < total) result.push(button('Next', () => list(offset + 30), 'ta-link'));
      return result;
    });
  };
  function details(id, page, offset = 0) {
    const p = show('Schedule', 'Read only', null, () => list(page));
    if (!p) return;
    p.load(async () => {
      const [job, runs] = await Promise.all([
        ui.jobs.read(id),
        ui.jobs.runs({ jobId: id, limit: 20, offset }),
      ]);
      const nodes = [
        heading(job.name),
        note(
          [
            job.agent,
            job.runnerType,
            job.cronExpression || date(job.runAt) || job.triggerType,
            job.timezone,
          ]
            .filter(Boolean)
            .join(' · '),
        ),
        note(job.enabled ? (job.nextRunAt ? 'Next: ' + date(job.nextRunAt) : 'Enabled') : 'Paused'),
        heading('Runs'),
      ];
      const back = () => details(id, page, offset);
      for (const run of runs.items || [])
        nodes.push(row(run.status, date(run.startedAt || run.createdAt), () => inspect(run.id, back)));
      if (!runs.total) nodes.push(note('No runs yet.'));
      if (offset) nodes.push(button('Newer', () => details(id, page, offset - 20), 'ta-link'));
      if (offset + 20 < runs.total)
        nodes.push(button('Older', () => details(id, page, offset + 20), 'ta-link'));
      return nodes;
    });
  }
  function inspect(id, back) {
    const p = show('Run details', 'Read only', null, back);
    if (!p) return;
    p.load(async () => {
      const r = await ui.jobs.run(id);
      const nodes = [heading(r.status), note(date(r.startedAt || r.createdAt))];
      if (r.sessionId) nodes.push(source(ui, p, r.sessionId, 'Open run chat ↗'));
      if (r.outputUnavailable) nodes.push(note('Output unavailable.'));
      if (r.truncated || r.outputTruncated) nodes.push(note('Output shortened.'));
      for (const key of ['error', 'response', 'stdout', 'stderr'])
        if (r[key]) nodes.push(heading(key), el('pre', 'ta-output', r[key]));
      if (['running', 'queued', 'pending'].includes(r.status))
        nodes.push(button('Refresh run', () => inspect(id, back), 'ta-link'));
      return nodes;
    });
  }
  list();
}

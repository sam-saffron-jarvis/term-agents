import {
  el,
  button,
  field,
  input,
  row,
  note,
  heading,
  face,
  palette,
  moods,
  shapes,
} from './elements.js';
import { defaults, changes, key, pin, save } from './roster.js';
import { files, memories, memoryNote, jobs } from './inspect.js';

export function teamUI(ui, show, open, notice, subtitle, updated) {
  function edit(seat, tab = 'Profile', opts = {}) {
    const { agent, workspace } = seat;
    const p = show(
      seat.label,
      `${workspace ? 'Project' : 'Personal'} · ${agent}`,
      face(seat, 40),
      opts.back,
    );
    if (!p) return;
    for (const name of ['Profile', 'Prompt', 'Memory', 'Tools']) {
      const b = button(name, () => edit(seat, name), 'ta-tab');
      b.setAttribute('aria-pressed', String(tab === name));
      p.tabs.append(b);
    }
    if (tab === 'Memory') {
      memories(
        ui,
        p,
        agent,
        (path, query) => {
          const back = () => edit(seat, tab, { query });
          const detail = show(path ? 'Memory' : 'New memory', agent, face(seat), back);
          if (detail) memoryNote(ui, detail, agent, path, back);
        },
        opts.query,
      );
      return;
    }
    if (tab !== 'Profile') {
      const browse = (path, dir = '') => {
        const parent = path ? dir : dir ? dir.split('/').slice(0, -1).join('/') : null;
        edit(seat, 'Tools', { path, dir, back: parent === null ? null : () => browse('', parent) });
      };
      files(ui, p, agent, tab === 'Prompt' ? 'system.md' : opts.path, browse, opts.dir);
      return;
    }
    const draft = changes(seat);
    const preview = el('div', 'ta-preview');
    const form = el('div', 'ta-shapes'),
      colors = el('div', 'ta-colors'),
      eyes = el('div', 'ta-eyes');
    function options(container, prop, labels, icon) {
      container.replaceChildren(
        ...labels.map((label, i) => {
          const choice = button(
            label,
            () => {
              draft[prop] = i;
              p.changed();
              paint();
              container.children[i].focus({ preventScroll: true });
            },
            'ta-option',
            icon(i),
          );
          choice.setAttribute('aria-pressed', String(draft[prop] === i));
          return choice;
        }),
      );
    }
    function paint() {
      preview.replaceChildren(face(draft, 92));
      options(form, 'shape', shapes, (shape) => face({ ...draft, shape }, 32));
      options(colors, 'hue', palette, (hue) => {
        const swatch = el('span', 'ta-swatch');
        swatch.style.background = palette[hue];
        return swatch;
      });
      options(eyes, 'eyes', moods, (eyes) =>
        el('span', 'ta-eye', face({ ...draft, eyes }, 30), moods[eyes]),
      );
    }
    paint();
    const display = input(draft.label, 60),
      role = input(draft.role, 120),
      section = input(draft.section, 40),
      starters = input(draft.starters, 1400, true);
    const keep = input();
    keep.type = 'checkbox';
    keep.checked = !!seat.ongoing;
    const toggle = el(
      'label',
      'ta-toggle',
      el(
        'span',
        'ta-copy',
        el('strong', '', 'Keep one ongoing chat'),
        el('span', 'ta-sub', 'New chats stay separate. Turning this off keeps your bookmark.'),
      ),
      keep,
    );
    starters.placeholder = 'One question per line. Tap to draft, never auto-send.';
    section.placeholder = 'Optional group on this team';
    p.content.append(
      preview,
      heading('Appearance'),
      form,
      colors,
      eyes,
      field('Display name', display),
      toggle,
      field('Short description', role),
      field('Group', section),
      field('Conversation starters', starters),
      note(
        'Appearance and chat preference apply to this team. Prompt, memory and tools belong to the native agent.',
      ),
      button(
        'Remove from team',
        () => {
          if (
            confirm(
              `Remove ${seat.label} and this bookmark from the team? The agent, memories and chats stay intact.`,
            )
          )
            p.commit(() => save(ui, 'unpin', { ...key(seat), bookmark: seat.bookmark }));
        },
        'ta-danger',
      ),
    );
    p.action(
      'New chat',
      () => {
        p.close();
        if (!p.live()) open(seat, true);
      },
      'ta-secondary',
    );
    p.action('Save profile', () =>
      p.commit(async () => {
        if (!display.value.trim()) throw Error('Enter a display name.');
        const delta = {
          ...draft,
          label: display.value.trim(),
          role: role.value.trim(),
          section: section.value.trim(),
          ongoing: Number(keep.checked),
          starters: starters.value.trim(),
        };
        await save(ui, 'change', { ...key(seat), ...delta });
        updated(seat, { ...delta, revision: seat.revision + 1 });
      }),
    );
  }
  function picker(workspace, rows) {
    const p = show('Add agent', workspace ? 'This project' : 'Personal');
    if (!p) return;
    p.searchable();
    const find = input();
    find.type = 'search';
    find.placeholder = 'Find an installed agent';
    find.setAttribute('aria-label', 'Find agent');
    const list = el('div', 'ta-list');
    p.content.append(find, list);
    list.append(note('Loading agents…'));
    const names = ui.agents.list();
    if (!names.length) {
      list.replaceChildren(note('No selectable agents. Use a default agent instead of a server pin.'));
      return;
    }
    p.action('Create agent', () => create(workspace, () => picker(workspace, rows)));
    ui.agents
      .catalog()
      .then((catalog) => {
        if (!p.live()) return;
        const metadata = new Map(catalog.map((a) => [a.name, a]));
        const present = new Set(rows.map((r) => r.agent));
        function render() {
          const query = find.value.trim().toLowerCase();
          const options = names.filter(
            (n) =>
              !present.has(n) &&
              `${n} ${metadata.get(n)?.description || ''}`.toLowerCase().includes(query),
          );
          list.replaceChildren(
            ...options.map((n) => {
              const seat = defaults(n, workspace, metadata.get(n)?.description);
              return row(n, seat.role, () => p.commit(() => pin(ui, seat)), face(seat), '＋');
            }),
          );
          if (!options.length) list.append(note('No more matching agents.'));
        }
        find.oninput = render;
        render();
      })
      .catch((e) => {
        list.replaceChildren();
        p.fail(e);
      });
  }
  function create(workspace, back) {
    const p = show('Create agent', 'New native agent', null, back);
    if (!p) return;
    const id = input('', 48),
      role = input('', 120),
      prompt = input('', 16000, true);
    id.autocapitalize = 'off';
    id.spellcheck = false;
    prompt.placeholder = 'What should this agent do?';
    prompt.className = 'ta-editor';
    p.content.append(
      field('Name · lowercase, numbers and hyphens', id),
      field('Short description', role),
      field('System prompt', prompt),
      note(
        'Creates a real user agent requesting only ask_user. Edit agent.yaml in Tools to configure it.',
      ),
    );
    const submit = p.action('Create and add', () =>
      p.commit(async () => {
        const name = id.value.trim();
        if (!/^[a-z][a-z0-9-]{0,47}$/.test(name) || !prompt.value.trim())
          throw Error('Enter a valid name and prompt.');
        if (ui.agents.list().includes(name) || (await ui.agents.catalog()).some((a) => a.name === name))
          throw Error('That name is already in use.');
        await ui.agents.create(name, {
          'agent.yaml': `name: ${JSON.stringify(name)}\ndescription: ${JSON.stringify(role.value.trim())}\nskills: none\ntools:\n  enabled: [ask_user]\n`,
          'system.md': prompt.value,
        });
        submit.disabled = true;
        try {
          await pin(ui, defaults(name, workspace, role.value.trim()));
        } catch (e) {
          throw Error(`Created ${name}. Check the roster before adding it manually. ${e.message}`);
        }
        if (!ui.agents.list().includes(name)) notice('Agent created. Reload to refresh the agent list.');
      }),
    );
  }
  function consult(rows, current) {
    const session = ui.getContext().sessionId;
    const choices = ui.agents.list();
    rows = rows.filter((s) => s.agent !== current && choices.includes(s.agent));
    const p = show('Consult agents', 'In this chat · draft only');
    if (!p) return;
    p.searchable();
    if (!rows.length) {
      p.content.append(note('Add another available agent to this team to consult it.'));
      return;
    }
    const chosen = new Set();
    const insert = p.action('Insert request', () => {
      if (ui.getContext().sessionId !== session) {
        p.fail(Error('Chat changed. Reopen Consult in the intended chat.'));
        return;
      }
      const names = [...chosen]
        .map((n) => '@agent:' + (n.includes(' ') ? JSON.stringify(n) : n))
        .join(', ');
      const prefix = ui.root.querySelector('#promptInput')?.value ? '\n' : '';
      p.close();
      ui.insertComposerText(
        `${prefix}Consult ${names} using spawn_agent. Share only necessary context, ask for advice without taking external actions, then synthesise the replies. If unavailable, tell me.\n`,
      );
      ui.root.querySelector('#promptInput')?.focus();
    });
    insert.disabled = true;
    for (const seat of rows) {
      const b = row(
        seat.label,
        seat.role,
        () => {
          if (chosen.has(seat.agent)) chosen.delete(seat.agent);
          else chosen.add(seat.agent);
          b.lastChild.textContent = chosen.has(seat.agent) ? '✓' : '＋';
          b.setAttribute('aria-pressed', String(chosen.has(seat.agent)));
          insert.disabled = !chosen.size;
        },
        face(seat),
        '＋',
      );
      p.content.append(b);
    }
    p.content.append(
      note(
        'Adds a plain-text request to the composer. The current agent needs delegation tools. Nothing is sent until you press Send.',
      ),
    );
  }
  function menu(workspace, rows, current) {
    const p = show('Agents', workspace ? 'This project' : 'Personal');
    if (!p) return;
    for (const seat of rows) {
      p.content.append(
        el(
          'div',
          'ta-person',
          button(`Edit ${seat.label}`, () => edit(seat), 'ta-avatar', face(seat)),
          row(seat.label, subtitle(seat), () => {
            p.close();
            open(seat);
          }),
          button(
            `New chat with ${seat.label}`,
            () => {
              p.close();
              open(seat, true);
            },
            'ta-icon',
            ui.icon('edit'),
          ),
        ),
      );
    }
    if (rows.length)
      p.content.append(
        button('Consult agents', () => consult(rows, current), 'ta-item', '＠ Consult in this chat'),
      );
    p.content.append(button('Scheduled jobs', () => jobs(ui, show), 'ta-item'));
    p.action('Add agent', () => picker(workspace, rows));
  }
  return { edit, picker, menu, consult, jobs: () => jobs(ui, show) };
}

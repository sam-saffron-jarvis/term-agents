import { el, button, face, note } from './elements.js';
import { navigation } from './roster.js';
import { sheet } from './sheet.js';
import { topics } from './topics.js';
import { teamUI } from './team.js';

export function activate(ui) {
  if (!ui.db || !ui.agents || !ui.sessions || location.pathname.includes('/widgets/')) return;
  const { root } = ui;
  const sidebar = root.querySelector('#sidebarContent');
  if (!sidebar) throw Error('Agents: sidebar unavailable on this version of Term.');
  if (sidebar.querySelector('.ta-team')) return;
  const toast = el('div', 'ta ta-toast');
  toast.setAttribute('role', 'status');
  ui.mount.append(toast);
  let timer;
  function notice(text) {
    toast.textContent = text;
    clearTimeout(timer);
    timer = setTimeout(() => toast.replaceChildren(), 6000);
  }
  const nav = navigation(ui, notice);
  const recent = new Map();
  function open(seat, fresh = false) {
    root.querySelector('.sidebar.open .sidebar-close')?.click();
    return nav.open(seat, fresh);
  }
  const refreshers = new Map();
  const titles = topics(ui, sidebar);
  const team = teamUI(ui, sheet(ui), open, notice, titles.subtitle, (seat, delta) =>
    refreshers.get(seat.workspace)?.(seat.id, delta),
  );
  const personal = el('section', 'ta ta-team');
  const rail = el('nav', 'ta ta-rail');
  rail.setAttribute('aria-label', 'Personal agents');
  const track = el('div', 'ta-track');
  const phone = window.matchMedia('(max-width: 767px)');
  function sizeRail() {
    const visualHeight = window.visualViewport?.height || innerHeight;
    // Term has resized the chat for the keyboard. Check the bottom *before*
    // restoring the rail, or its height becomes a gap. Keep Term's own pin in
    // sync through the remaining resize events, but leave readers alone.
    const chat = phone.matches && rail.isConnected && !rail.hidden && root.querySelector('#chatScroll');
    const pinned = chat && Math.abs(chat.scrollHeight - chat.clientHeight - chat.scrollTop) <= 1;
    rail.classList.toggle('ta-compact', visualHeight <= 520 || innerHeight - visualHeight > 120);
    if (pinned) chat.dispatchEvent(new Event('term-llm:scroll-transcript-to-tail'));
  }
  window.visualViewport?.addEventListener('resize', sizeRail);
  window.addEventListener('resize', sizeRail);
  sizeRail();
  const badge = el('div', 'ta ta-badge');
  const hello = el('div', 'ta ta-hello');
  let home = [],
    activeKey = '',
    pending = false;
  const teams = new Map();
  let linkedId = '',
    linkedRows = [],
    stopLinked,
    railRows;
  function syncTitles() {
    // A loaded team owns its workspace, even when now empty after an unpin.
    const groups = [...teams.values()];
    if (linkedRows.length && !teams.has(linkedRows[0].workspace)) groups.push(linkedRows);
    titles.sync(groups);
  }
  // Pinned / Recent / Search rows do not carry a project ID. Only the native
  // breadcrumb plus an actual project bookmark can resolve a collapsed team.
  function trackProject(id) {
    if (id === linkedId) return;
    stopLinked?.();
    linkedId = id;
    linkedRows = [];
    syncTitles();
    if (id)
      stopLinked = ui.db.watch(
        'project_for_chat',
        { session: id },
        ({ rows }) => {
          if (linkedId !== id) return;
          linkedRows = rows;
          syncTitles();
          activeKey = '';
          schedule();
        },
        (e) => {
          if (linkedId !== id) return;
          linkedRows = [];
          syncTitles();
          notice(e.message);
        },
      );
  }
  function renderRail(scope, rows) {
    if (railRows === rows) return;
    railRows = rows;
    rail.setAttribute('aria-label', scope ? 'Project agents' : 'Personal agents');
    track.replaceChildren(
      ...rows.map((seat) => {
        const b = button(
          `Open ${seat.label}`,
          () => open(seat),
          'ta-quick',
          face(seat, 23),
          el('span', '', seat.label),
        );
        b.dataset.seat = seat.id;
        return b;
      }),
    );
    rail.replaceChildren(
      track,
      button(
        'Agents menu',
        () => team.menu(scope, rows, selected()?.agent),
        'ta-all',
        rows.length ? '•••' : '＋ Agents',
      ),
    );
  }
  function setup(workspace, container) {
    const section = el('div', 'ta-people');
    const name = workspace ? 'Project agents' : 'Agents';
    const expand = button(
      name,
      () => {
        section.hidden = !section.hidden;
        expand.setAttribute('aria-expanded', String(!section.hidden));
      },
      'ta-expand',
      name,
      ui.icon('chevron-down'),
    );
    expand.setAttribute('aria-expanded', 'true');
    let seats = [];
    const add = button(
      workspace ? 'Add project agent' : 'Add agent',
      () => team.picker(workspace, seats),
      'ta-icon',
      '+',
    );
    const tools = el('div', 'ta-tools', expand);
    if (!workspace) tools.append(button('Scheduled jobs', team.jobs, 'ta-icon', ui.icon('clock')));
    tools.append(add);
    container.append(tools, section);
    function renderSeats({ rows }) {
      seats = rows;
      teams.set(workspace, rows);
      const groups = new Map();
      for (const seat of rows) {
        if (!groups.has(seat.section)) groups.set(seat.section, []);
        groups.get(seat.section).push(seat);
      }
      section.replaceChildren();
      for (const [group, members] of groups) {
        if (group) section.append(el('div', 'ta-group', group));
        for (const seat of members) {
          const item = el(
            'div',
            'ta-person',
            button(`Edit ${seat.label}`, () => team.edit(seat), 'ta-avatar', face(seat)),
            button(
              `Chat with ${seat.label}`,
              () => open(seat),
              'ta-chat',
              el('strong', '', seat.label),
              el('span', 'ta-sub', titles.subtitle(seat)),
            ),
            button(`New chat with ${seat.label}`, () => open(seat, true), 'ta-fresh', ui.icon('edit')),
          );
          item.dataset.seat = seat.id;
          section.append(item);
        }
      }
      if (!rows.length)
        section.append(
          button('Choose agents', () => team.picker(workspace, seats), 'ta-empty', '＋ Choose agents'),
        );
      if (!workspace) home = rows;
      syncTitles();
      activeKey = '';
      schedule();
    }
    // Apply acknowledged local edits immediately, ahead of the batched watch.
    const refresh = (id, delta) =>
      renderSeats({
        rows: seats.map((r) => (r.id === id && r.revision < delta.revision ? { ...r, ...delta } : r)),
      });
    refreshers.set(workspace, refresh);
    const stop = ui.db.watch('roster', { workspace }, renderSeats, (e) => {
      renderSeats({ rows: [] });
      section.replaceChildren(note(`Agents: ${e.message}`));
    });
    return () => {
      stop();
      if (refreshers.get(workspace) === refresh) refreshers.delete(workspace);
      if (teams.get(workspace) === seats) teams.delete(workspace);
      syncTitles();
      activeKey = '';
      schedule();
    };
  }
  if (!ui.agents.list().length) {
    personal.append(note('Agents needs a selectable host. Use --default-agent instead of --agent.'));
    sidebar.querySelector('.sidebar-actions')?.after(personal);
    return;
  }
  setup('', personal);
  ui.projects?.mount(({ element, projectId }) => {
    const node = el('section', 'ta ta-team ta-project');
    element.append(node);
    const stop = setup(projectId, node);
    return () => {
      stop();
      node.remove();
    };
  });
  function selected() {
    const id = ui.getContext().sessionId;
    const inProject = !!root.querySelector('.header-crumb-project');
    if (!id) {
      if (inProject) return;
      const name = root.querySelector('.new-chat-agent-trigger .new-chat-project-value')?.textContent;
      return home.find((s) => s.agent === name);
    }
    const record = sidebar.querySelector('.session-btn.active')?.closest('[data-session-id]');
    const active = record?.dataset.sessionId === id ? record : null;
    const project = active?.closest('[data-project-id]')?.dataset.projectId;
    const candidates =
      project || inProject
        ? [...teams.values(), linkedRows].filter(
            (rs) => rs[0]?.workspace && (!project || rs[0].workspace === project),
          )
        : [home];
    const seats = candidates.flat();
    const match = seats.find((s) => s.bookmark === id);
    if (match && (!active?.dataset.sessionAgent || active.dataset.sessionAgent === match.agent))
      return match;
    // A project name is not a stable ID. Never fall through to Personal when
    // a project row loses its ancestor in Recent or a search result.
    if (active?.dataset.sessionAgent && (!inProject || project)) {
      const seat = seats.find((s) => s.agent === active.dataset.sessionAgent);
      if (seat) {
        recent.set(id, seat.id);
        if (recent.size > 64) recent.delete(recent.keys().next().value);
      }
      return seat;
    }
    return seats.find((s) => s.id === recent.get(id));
  }
  function render() {
    pending = false;
    // These are the only layout anchors. Never replace a native control, move
    // the composer, synthesise a send, or rebuild the selected conversation.
    const actions = sidebar.querySelector('.sidebar-actions');
    if (actions && !personal.isConnected) actions.after(personal);
    const header = root.querySelector('.main-header');
    if (header && !rail.isConnected) header.after(rail);
    const left = header?.querySelector('.header-left');
    if (left && !badge.isConnected) left.querySelector('.mobile-menu')?.after(badge);
    const search = sidebar.querySelector('.sidebar-search-input');
    personal.hidden = !!search?.value;
    const id = ui.getContext().sessionId;
    const inProject = !!root.querySelector('.header-crumb-project');
    trackProject(inProject ? id : '');
    titles.legacy();
    const seat = selected();
    const scope = seat?.workspace || '';
    const rows = scope
      ? [...teams.values(), linkedRows].find((rs) => rs[0]?.workspace === scope) || []
      : home;
    renderRail(scope, rows);
    rail.hidden = inProject && !scope;
    badge.hidden = inProject && !scope;
    const empty = root.querySelector('#messages .empty-chat');
    const ongoing = !!(seat?.ongoing && id && seat.bookmark === id);
    const key = `${seat?.id || '-'}:${ongoing}:${id}:${!!empty}`;
    if (key === activeKey && (!seat?.starters || !empty || hello.isConnected)) return;
    activeKey = key;
    for (const node of root.querySelectorAll('.ta [data-seat]')) {
      const on = node.dataset.seat === String(seat?.id);
      node.classList.toggle('ta-on', on);
      if (node.classList.contains('ta-quick')) node.setAttribute('aria-current', String(on));
    }
    const spot = track.querySelector('.ta-on');
    if (spot && spot.offsetWidth) {
      const x = spot.offsetLeft;
      if (x < track.scrollLeft || x + spot.offsetWidth > track.scrollLeft + track.clientWidth)
        track.scrollLeft = x - (track.clientWidth - spot.offsetWidth) / 2;
    }
    badge.replaceChildren();
    if (seat) {
      badge.append(
        button(`Settings for ${seat.label}`, () => team.edit(seat), 'ta-avatar', face(seat, 29)),
        button(
          'Agents menu',
          () => team.menu(scope, rows, seat?.agent),
          'ta-current',
          el('strong', '', seat.label),
          ui.icon('chevron-down'),
        ),
      );
      if (ongoing) badge.append(el('span', 'ta-mode', 'Ongoing'));
    } else
      badge.append(
        button(
          'Agents menu',
          () => team.menu('', home, selected()?.agent),
          'ta-current',
          'Agents',
          ui.icon('chevron-down'),
        ),
      );
    if (rows.length)
      badge.append(button('Consult agents', () => team.consult(rows, seat?.agent), 'ta-at', '@'));
    hello.remove();
    if (empty && seat?.starters && id && root.querySelector('#messages')?.dataset.sessionId === id) {
      hello.replaceChildren(
        button(`Configure ${seat.label}`, () => team.edit(seat), 'ta-avatar', face(seat, 66)),
        el('strong', '', seat.label),
        note(seat.role),
      );
      for (const line of seat.starters
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean)) {
        hello.append(
          button(
            line,
            () => {
              if (ui.getContext().sessionId !== id) return;
              ui.insertComposerText(
                (root.querySelector('textarea[aria-label="Message"]')?.value ? '\n' : '') + line,
              );
              root.querySelector('textarea[aria-label="Message"]')?.focus();
            },
            'ta-starter',
            el('span', '', line),
            el('span', 'ta-sub', '↗'),
          ),
        );
      }
      empty.append(hello);
    }
  }
  function schedule() {
    if (!pending) {
      pending = true;
      requestAnimationFrame(render);
    }
  }
  ui.onSessionChanged(() => {
    schedule();
  });
  sidebar.addEventListener('input', schedule);
  root.addEventListener(
    'click',
    (e) => {
      if (
        e.target.closest?.(
          '.session-btn,.new-chat-btn,.project-group-action,#sidebarRailNewChatBtn,.fork-of-badge,.project-menu button',
        )
      )
        nav.cancel();
    },
    true,
  );
  new MutationObserver((records) => {
    for (const mutation of records) {
      const node = mutation.target.nodeType === 1 ? mutation.target : mutation.target.parentElement;
      if (!node || node.closest('.ta')) continue;
      if (node.closest('.message,.message-content,.markdown-body')) continue;
      if (mutation.type === 'attributes' && !node.matches('.session-btn,[data-session-id]')) continue;
      schedule();
      break;
    }
  }).observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['data-session-id', 'data-session-agent', 'class'],
  });
  schedule();
}

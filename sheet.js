import { el, button, note } from './elements.js';

// Native modal for focus containment, inert background and Escape. Only the
// central body scrolls; the action bar tracks the visual viewport on iOS.
export function sheet(ui) {
  const dialog = el('dialog', 'ta ta-sheet');
  ui.mount.append(dialog);
  let active,
    dirty = false,
    busy = false;
  function leave() {
    return !busy && (!dirty || confirm('Discard your unsaved changes?'));
  }
  function close() {
    if (leave()) {
      dirty = false;
      dialog.close();
    }
  }
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) close();
  });
  const vv = window.visualViewport;
  function fit() {
    if (!vv || !dialog.open) return;
    dialog.classList.toggle('ta-keyboard', innerHeight - vv.height > 120);
    dialog.classList.toggle('ta-compact', vv.height <= 520);
    dialog.style.setProperty('--ta-height', `${vv.height}px`);
    dialog.style.setProperty('--ta-top', `${vv.offsetTop}px`);
  }
  vv?.addEventListener('resize', fit);
  vv?.addEventListener('scroll', fit);
  window.addEventListener('beforeunload', (e) => {
    if (dialog.open && (dirty || busy)) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  function show(title, subtitle, portrait = null, back = null) {
    if (dialog.open && !leave()) return null;
    dirty = false;
    const head = el(
      'div',
      'ta-head',
      back ? button('Back', back, 'ta-icon', '‹') : null,
      portrait,
      el('div', 'ta-copy', el('strong', '', title), subtitle ? el('span', 'ta-sub', subtitle) : null),
      button('Close', close, 'ta-icon', '×'),
    );
    const tabs = el('div', 'ta-tabs');
    const content = el('div', 'ta-body');
    const error = el('div', 'ta-warning');
    error.setAttribute('role', 'alert');
    const actions = el('div', 'ta-actions');
    const wrap = el('div', 'ta-frame', head, tabs, content, error, actions);
    dialog.replaceChildren(wrap);
    dialog.setAttribute('aria-label', title);
    if (!dialog.open) dialog.showModal();
    fit();
    head.tabIndex = -1;
    head.focus({ preventScroll: true });
    const live = () => dialog.open && active === wrap;
    active = wrap;
    const changed = (v = true) => {
      if (live()) dirty = v;
    };
    function fail(e) {
      if (live())
        error.textContent =
          e.status === 409
            ? 'Changed elsewhere. Copy your draft before reopening.'
            : e.message || String(e);
    }
    async function load(fn) {
      content.replaceChildren(note('Loading…'));
      try {
        const next = await fn();
        if (live()) content.replaceChildren(...next);
      } catch (e) {
        if (live()) {
          content.replaceChildren();
          fail(e);
        }
      }
    }
    // Never navigate or accept another write while a mutation is outstanding.
    async function commit(fn, done = () => dialog.close()) {
      if (!live() || busy) return;
      busy = true;
      wrap.inert = true;
      error.textContent = '';
      try {
        await fn();
        changed(false);
      } catch (e) {
        fail(e);
        return;
      } finally {
        busy = false;
        wrap.inert = false;
      }
      if (live()) done();
    }
    const edit = () => changed();
    content.addEventListener('input', edit);
    function searchable() {
      content.removeEventListener('input', edit);
    }
    function action(label, fn, cls = 'ta-primary') {
      const b = button(label, fn, cls);
      actions.append(b);
      return b;
    }
    return {
      content,
      tabs,
      actions,
      load,
      changed,
      fail,
      live,
      commit,
      action,
      searchable,
      close,
      leave,
    };
  }
  return show;
}

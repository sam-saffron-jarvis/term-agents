// No HTML interpolation. Labels, source excerpts, job output and file contents
// may contain arbitrary user text.
export function el(tag, cls = '', ...parts) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  node.append(...parts.filter((p) => p != null));
  return node;
}
export function button(label, action, cls = '', ...content) {
  const b = el('button', cls, ...(content.length ? content : [label]));
  b.type = 'button';
  b.title = label;
  b.setAttribute('aria-label', label);
  b.addEventListener('click', action);
  return b;
}
export const note = (...parts) => el('p', 'ta-note', ...parts);
export const heading = (title) => el('h3', '', title);
export const field = (label, input) => el('label', 'ta-field', el('span', '', label), input);
export function input(value = '', limit = 0, multi = false) {
  const box = el(multi ? 'textarea' : 'input');
  box.value = value;
  if (limit) box.maxLength = limit;
  return box;
}
export function row(title, sub, action, leading = null, trailing = '›') {
  return button(
    title,
    action,
    'ta-item',
    leading,
    el('span', 'ta-copy', el('strong', '', title), sub ? el('span', 'ta-sub', sub) : null),
    el('span', 'ta-sub', trailing),
  );
}
export const palette = [
  '#1b1c20',
  '#009574',
  '#ac315c',
  '#8260e8',
  '#3376df',
  '#dd7620',
  '#df4350',
  '#118b98',
  '#975b38',
];
export const shapes = ['Moon', 'Peak', 'Bloom', 'Star', 'Pebble', 'Square', 'Wave', 'Kite'];
export const moods = ['Classic', 'Curious', 'Happy', 'Focused'];
const paths = [
  'M4 33C3 15 16 4 33 4S61 17 60 33S47 61 31 60S5 51 4 33Z',
  'M6 42Q9 27 24 9Q33 -1 41 10Q59 32 59 44Q58 58 44 57H19Q4 56 6 42Z',
  'M32 10C41-2 58 7 54 22C68 27 62 46 49 46C49 60 35 64 27 54C15 63 2 52 9 40C-3 32 3 17 16 17C15 5 26 1 32 10Z',
  'M22 15Q32-9 43 15Q45 21 51 22Q74 32 50 43Q44 45 42 51Q32 73 22 50Q20 44 14 43Q-10 32 15 21Q20 20 22 15Z',
  'M5 31Q5 20 14 16L34 8Q54 3 59 24Q66 46 47 52L24 58Q4 62 5 31Z',
  'M7 19Q7 6 20 6H45Q58 6 58 19V45Q58 58 45 58H20Q7 58 7 45Z',
  'M6 30Q7 1 30 12Q57 2 58 28Q60 62 34 52Q6 63 6 30Z',
  'M5 26L25 6Q35 0 44 12L59 31Q65 41 53 49L40 58Q28 66 19 55L5 40Q0 33 5 26Z',
];
function svg(tag, attrs) {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
}
export function face({ shape: s, hue, eyes }, size = 34) {
  const icon = svg('svg', {
    class: 'ta-face',
    width: size,
    height: size,
    viewBox: '0 0 64 64',
    'aria-hidden': true,
  });
  const body = svg('g', { transform: `rotate(${[0, 11, -4, -7, 0, -20, 12, -6][s]} 32 32)` });
  const gaze = svg('g', {
    transform: `translate(${s === 0 ? 37 : 32} ${s === 0 ? 29 : 31}) rotate(${[-19, 14, -8, 15, 2, 1, 9, -16][s]})`,
    fill: 'white',
  });
  if (eyes === 0)
    for (const x of [-11, 4]) gaze.append(svg('rect', { x, y: -8, width: 7, height: 16, rx: 3.5 }));
  else if (eyes === 1)
    gaze.append(svg('circle', { cx: -7, cy: 1, r: 4.5 }), svg('circle', { cx: 8, cy: -2, r: 6 }));
  else
    gaze.append(
      svg('path', {
        d: eyes === 2 ? 'M-13 2q4.5-11 9 0M4 2q4.5-11 9 0' : 'M-13 -3l9 4M13 -3L4 1',
        fill: 'none',
        stroke: 'white',
        'stroke-width': 4.6,
        'stroke-linecap': 'round',
      }),
    );
  body.append(svg('path', { d: paths[s], fill: palette[hue] }), gaze);
  icon.append(body);
  return icon;
}

// 小さな DOM ヘルパー（フレームワークなし）

export function el(tag, attrs = {}, children = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2).toLowerCase(), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(children)) {
    if (c == null || c === false) continue;
    e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return e;
}

/** ラベル付きスライダー。返り値の .set(v) で外から値を変更できる */
export function slider({ label, min, max, step, value, format = (v) => v, onInput, hint }) {
  const out = el('span', { class: 'slider-val', text: format(value) });
  const input = el('input', { type: 'range', min, max, step, value });
  input.addEventListener('input', () => {
    const v = parseFloat(input.value);
    out.textContent = format(v);
    onInput(v);
  });
  const wrap = el('label', { class: 'slider', title: hint || null }, [
    el('span', { class: 'slider-head' }, [el('span', { class: 'slider-label', text: label }), out]),
    input,
  ]);
  wrap.set = (v) => {
    input.value = v;
    out.textContent = format(v);
  };
  return wrap;
}

export function section(title, children, extraClass = '') {
  return el('div', { class: 'sub ' + extraClass }, [el('h3', { text: title }), ...[].concat(children)]);
}

export function segmented(options, value, onChange) {
  const wrap = el('div', { class: 'seg' });
  const btns = options.map((o) =>
    el('button', {
      type: 'button',
      class: o.value === value ? 'on' : '',
      title: o.hint || null,
      text: o.label,
      onclick: () => {
        btns.forEach((b) => b.classList.remove('on'));
        btn(o.value).classList.add('on');
        onChange(o.value);
      },
    })
  );
  const btn = (v) => btns[options.findIndex((o) => o.value === v)];
  wrap.append(...btns);
  wrap.set = (v) => {
    btns.forEach((b) => b.classList.remove('on'));
    const b = btn(v);
    if (b) b.classList.add('on');
  };
  return wrap;
}

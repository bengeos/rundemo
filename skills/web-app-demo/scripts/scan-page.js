/* Page scan: lists what a demo can point at, with a ready-to-use selector for each element.
 * Run the whole file with the browser's JavaScript tool, or use `node run-demo.mjs --scan <url>...`.
 * Returns a JSON string: {url, title, headings: [text], elements: [[selector, kind, label]]}.
 * A selector of "?" means no stable one was found: write one by hand if the demo needs that element.
 */
(() => {
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  const visible = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0'; };
  const unique = sel => { try { return document.querySelectorAll(sel).length === 1; } catch (e) { return false; } };
  const isField = el => /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && !/^(button|submit|reset)$/.test(el.type);
  function label(el) {
    const own = isField(el) ? '' : (el.innerText || el.value); // never read what's typed into a field
    return clean(el.getAttribute('aria-label') || (el.labels && el.labels[0] && el.labels[0].innerText) ||
      el.getAttribute('placeholder') || own || el.getAttribute('title') || el.getAttribute('name')).slice(0, 60);
  }
  function selector(el, text) {
    if (el.id && !/\d{3,}|^:|^(radix|headlessui|react|mui)-/.test(el.id) && unique('#' + CSS.escape(el.id))) return '#' + CSS.escape(el.id);
    for (const a of ['data-testid', 'data-test', 'data-cy', 'aria-label', 'name', 'placeholder']) {
      const v = el.getAttribute(a);
      if (v && v.length <= 60) { const s = `[${a}="${v.replace(/["\\]/g, '\\$&')}"]`; if (unique(s)) return s; }
    }
    if (isField(el)) return '?'; // text= would match the field's label, not the field
    return text ? 'text=' + text : '?';
  }
  const pick = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab],[role=menuitem],[role=link],[role=checkbox],[role=switch],[role=combobox],[contenteditable=""],[contenteditable=true]';
  const seen = new Set(), elements = [];
  for (const el of document.querySelectorAll(pick)) {
    if (elements.length >= 120) break;
    if (!visible(el)) continue;
    const text = label(el), sel = selector(el, text);
    if (!text && sel === '?') continue;
    if (sel !== '?') { if (seen.has(sel)) continue; seen.add(sel); }
    const tag = el.tagName.toLowerCase();
    elements.push([sel, el.getAttribute('role') || (tag === 'input' ? 'input:' + el.type : tag), text]);
  }
  const headings = [...document.querySelectorAll('h1,h2,h3')].filter(visible).map(h => clean(h.innerText).slice(0, 80)).filter(Boolean).slice(0, 15);
  return JSON.stringify({ url: location.href, title: document.title, headings, elements });
})();

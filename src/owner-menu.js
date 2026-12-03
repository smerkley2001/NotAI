const groups = [
  ['Shop', [
    ['Dashboard', '/owner.html'],
    ['Orders', '/owner.html#orders'],
    ['Fulfillment desk', '/fulfillment.html'],
    ['Products and sizes', '/owner.html#products-and-sizes'],
    ['Occasions', '/owner-occasions.html']
  ]],
  ['Finances', [
    ['Shop finances', '/finances.html'],
    ['Record costs', '/finance-entry.html']
  ]],
  ['Administration', [
    ['Shipping and availability', '/owner.html#shipping-settings'],
    ['Payment setup', '/owner.html#payments'],
    ['Owner access', '/owner-access.html']
  ]]
];

export function mountOwnerMenu() {
  const main = document.querySelector('main');
  if (!main || main.parentElement.classList.contains('owner-layout')) return;

  const layout = document.createElement('div');
  layout.className = 'owner-layout';
  const nav = document.createElement('nav');
  nav.className = 'owner-menu';
  nav.setAttribute('aria-label', 'Owner menu');
  const title = document.createElement('span');
  title.className = 'owner-menu-title';
  title.textContent = 'Owner menu';
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.textContent = title.textContent;
  toggle.setAttribute('aria-controls', 'owner-menu-links');
  toggle.setAttribute('aria-expanded', 'false');
  const links = document.createElement('div');
  links.id = 'owner-menu-links';
  const anchors = [];
  for (const [heading, pages] of groups) {
    const label = document.createElement('p');
    label.className = 'owner-group-title';
    label.textContent = heading;
    const list = document.createElement('ul');
    list.setAttribute('aria-label', heading);
    for (const [name, href] of pages) {
      const item = document.createElement('li');
      const anchor = document.createElement('a');
      anchor.href = href;
      anchor.textContent = name;
      item.append(anchor);
      list.append(item);
      anchors.push(anchor);
    }
    links.append(label, list);
  }
  function closeMenu() { toggle.setAttribute('aria-expanded', 'false'); }
  toggle.onclick = () => toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'));
  nav.addEventListener('keydown', event => {
    if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
      closeMenu();
      toggle.focus();
    }
  });
  function markCurrent() {
    const matches = anchors.filter(a => a.pathname === location.pathname);
    const current = matches.find(a => a.hash === location.hash) || matches.find(a => !a.hash);
    for (const anchor of anchors) {
      if (anchor === current) anchor.setAttribute('aria-current', anchor.hash ? 'location' : 'page');
      else anchor.removeAttribute('aria-current');
    }
  }
  links.addEventListener('click', event => {
    const anchor = event.target.closest('a');
    if (anchor?.pathname === location.pathname && anchor.hash && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      closeMenu();
      document.getElementById(anchor.hash.slice(1))?.focus({preventScroll:true});
    }
  });
  window.addEventListener('hashchange', markCurrent);
  markCurrent();
  nav.append(title, toggle, links);
  main.before(layout);
  layout.append(nav, main);
  // Dashboard sections are hidden until owner access has been verified.
  if (location.pathname === '/owner.html' && location.hash) {
    requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView());
  }
}

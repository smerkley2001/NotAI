import {pageInfo, resultSummary, pageNumber, saveListQuery} from './owner-list-state.js';

// All owner lists share the same page controls, result count and loading behavior.
export function ownerPager({root, noun, label, onPage, summary = null}) {
  summary ||= document.createElement('p');
  summary.classList.add('owner-list-summary');
  summary.setAttribute('role', 'status');
  summary.tabIndex = -1;
  const pager = document.createElement('form');
  pager.className = 'owner-pager order-pager';
  pager.setAttribute('aria-label', label);
  pager.innerHTML = '<button class="secondary" type="button" name="prev">Previous</button><label>Page <input type="number" min="1" step="1" name="jump" required></label><span></span><button class="secondary" type="submit">Go</button><button class="secondary" type="button" name="next">Next</button>';
  if (!summary.isConnected) root.before(summary);
  root.after(pager);
  let info = pageInfo(0), pending = false;
  const controls = pager.elements;
  function enable() {
    controls.prev.disabled = pending || info.page <= 1;
    controls.next.disabled = pending || info.page >= info.pages;
    controls.jump.disabled = pending;
    pager.querySelector('[type=submit]').disabled = pending;
    root.setAttribute('aria-busy', String(pending));
    root.inert = pending;
  }
  function go(page) { if (!pending) onPage(page); }
  controls.prev.onclick = () => go(info.page - 1);
  controls.next.onclick = () => go(info.page + 1);
  pager.onsubmit = event => { event.preventDefault(); if (pager.reportValidity()) go(Number(controls.jump.value)); };
  pager.hidden = true;
  return {
    update(next, {prefix = '', suffix = '', focus = false} = {}) {
      info = next; pending = false; enable();
      summary.textContent = prefix + resultSummary(info, noun) + (suffix ? ' ' + suffix : '');
      pager.hidden = info.pages <= 1;
      controls.jump.max = info.pages; controls.jump.value = info.page;
      pager.querySelector('span').textContent = 'of ' + info.pages;
      if (focus) { summary.focus({preventScroll: true}); summary.scrollIntoView({block: 'start'}); }
    },
    pending(message = 'Updating results…') { pending = true; enable(); summary.textContent = message; },
    error(retry) {
      pending = true; enable();
      summary.textContent = 'Results could not be updated. ';
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'secondary'; button.textContent = 'Retry';
      button.onclick = retry; summary.append(button);
    }
  };
}

// Changes to selects/dates apply immediately; text waits briefly for typing to stop.
// Invalidate in-flight reads before the debounce so old results never replace newer input.
export function autoFilters(form, {apply, reset, pending = () => {}}) {
  form.classList.add('owner-filters');
  for(const label of [...form.querySelectorAll(':scope > label[for]')]){
    const input=document.getElementById(label.htmlFor);
    if(input?.parentElement===form)label.append(input);
  }
  const note = document.createElement('p');
  note.className = 'owner-filter-note'; note.textContent = 'Filters update automatically.';
  const error = document.createElement('p');
  error.className = 'owner-filter-error'; error.setAttribute('role', 'status');
  const clear = document.createElement('button');
  clear.type = 'button'; clear.className = 'secondary'; clear.textContent = 'Reset filters';
  const actions = document.createElement('div'); actions.className = 'card-actions'; actions.append(clear);
  form.append(actions, note, error);
  let timer;
  function run() {
    clearTimeout(timer);
    error.textContent = '';
    const dates = [...form.querySelectorAll('input[type=date]')];
    dates.forEach(input => input.setCustomValidity(''));
    if (dates.length === 2 && dates[0].value && dates[1].value && dates[1].value < dates[0].value) {
      dates[1].setCustomValidity('Choose an end date on or after the start date.');
    }
    for(const input of form.querySelectorAll('input[type=search]')){
      input.setCustomValidity('');
      if(input.value.trim()&&input.minLength>input.value.trim().length)input.setCustomValidity('Enter at least '+input.minLength+' characters to search.');
    }
    const invalid = [...form.elements].find(input => input.willValidate && !input.validity.valid);
    if (invalid) { error.textContent = invalid.validationMessage; pending('Adjust the filters to update results.'); return; }
    apply();
  }
  form.addEventListener('input', event => {
    if (!['text','search'].includes(event.target.type) || event.isComposing) return;
    pending(); clearTimeout(timer); timer = setTimeout(run, 250);
  });
  form.addEventListener('compositionend', () => { pending(); clearTimeout(timer); timer = setTimeout(run, 250); });
  form.addEventListener('change', event => {
    if (['text','search'].includes(event.target.type)) return;
    pending(); run();
  });
  form.onsubmit = event => { event.preventDefault(); pending(); run(); };
  clear.onclick = () => { clearTimeout(timer); pending(); reset(); run(); };
  return {cancel: () => clearTimeout(timer),actions,note};
}

export function localOwnerList({root, form, noun, label, rows, render, read, reset, defaults, summary, suffix = () => ''}) {
  let page = pageNumber(new URL(location.href).searchParams.get('page'));
  const paging = ownerPager({root, noun, label, summary,
    onPage: next => {page = next; draw(true);}});
  function draw(focus = false) {
    const matches = rows(), info = pageInfo(matches.length, page);
    page = info.page;
    render(matches.slice((page - 1) * info.page_size, page * info.page_size));
    paging.update(info, {suffix: suffix(matches), focus});
    saveListQuery({...read(), page}, {...defaults, page: 1});
  }
  autoFilters(form, {apply: () => {page = 1; draw();}, reset, pending: message => paging.pending(message)});
  return {refresh: () => draw()};
}

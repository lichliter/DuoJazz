const categories = [
  ['Classics', 'cmar bo hsr dlr tm cbc ssr jcdp bcf'],
  ['Minor', 'cmar emr mp ntp minor-rise-return lotus-inspired south-of-the-river'],
  ['Major', '1235 br ssr bb lg dct et ctdc'],
  ['ii–V–I & Turnarounds', 'gts acvl tm se sat tpr bcf nnr'],
  ['Enclosures & Chromatic', 'se ae fe ntp emr bcf acvl'],
  ['Arpeggios & Triads', 'tisc et sat tpr dct 1235 lg acvl'],
  ['Diminished & Altered', 'jcdp tdp ctdc dss ae'],
  ['Lines & Runs', 'bo gts jcdp dlr bcf mp nnr south-of-the-river'],
  ['Modern & Groove', 'lotus-inspired south-of-the-river minor-rise-return'],
];

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(label, action, className = 'library-action') {
  const node = element('button', className, label);
  node.type = 'button';
  node.onclick = action;
  return node;
}

const CHART_ROW_HEIGHT = 64;
const CHART_OVERSCAN = 8;

export function setupLibraryPicker({
  modules, charts, getRotation, getProgress, onEnrollment, onPick, currentId,
  engravePreview, previewAudio, chartKeyLabel, loadBrowseCharts, onNavigation,
}) {
  const dialog = document.getElementById('quick-view');
  const list = document.getElementById('quick-view-list');
  const title = document.getElementById('quick-view-title');
  const status = document.getElementById('library-status');
  const search = document.getElementById('library-search');
  const browseButton = document.getElementById('library-browse');
  const backButton = document.getElementById('library-back');
  const rotationBackButton = document.getElementById('library-rotation-back');
  const breadcrumbs = document.getElementById('library-category');
  const categoryToolbar = breadcrumbs.parentElement;
  const tabs = [...dialog.querySelectorAll('[data-library-tab]')];
  const licks = modules.filter(item => item.id !== 'chord-tones');
  let type = 'licks';
  let browsing = false;
  let category = null;
  let activePlay = null;
  let revealedRow = null;
  let closingForPick = false;
  let browseCharts = null;
  let browseState = 'idle';
  let chartBrowse = null;
  let chartScrollFrame = 0;
  let chartScrollListening = false;

  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      const module = licks.find(item => item.id === entry.target.dataset.lick);
      void engravePreview(entry.target, module).catch(() => {
        entry.target.textContent = 'Notation unavailable';
      });
    }
  }, { root: list, rootMargin: '160px' });

  function stop() {
    previewAudio.stop();
    if (!activePlay) return;
    activePlay.textContent = 'Play';
    activePlay.setAttribute('aria-label', activePlay.dataset.playLabel);
    activePlay = null;
  }
  previewAudio.onEnded = stop;

  function openItem(item, { preview = false } = {}) {
    stop();
    closingForPick = true;
    dialog.close();
    onPick(type, item.id, { preview });
  }

  function updateMembership(item, enrolled) {
    onEnrollment(type, item.id, enrolled, item);
    status.textContent = `${item.name ?? item.title} ${enrolled ? 'added to' : 'removed from'} My Rotation.`;
  }

  function chartItems() {
    return browseState === 'ready' && browseCharts ? browseCharts : charts;
  }

  function chartHaystack(item) {
    const label = typeof chartKeyLabel === 'function' ? chartKeyLabel(item) : '';
    const base = item.haystack
      || [item.name ?? item.title, item.composer, item.style, item.key, item.keyQuality, item.keyLabel, item.keyName]
        .filter(Boolean)
        .join(' ');
    return [base, label].filter(Boolean).join(' ').toLocaleLowerCase();
  }

  function noteNavigation() {
    onNavigation?.();
  }

  function retryOfflineBrowse() {
    if (type === 'charts' && browseState === 'offline') browseState = 'idle';
  }

  function unbindChartScroll() {
    if (chartScrollFrame) {
      globalThis.cancelAnimationFrame?.(chartScrollFrame);
      chartScrollFrame = 0;
    }
    if (chartScrollListening) {
      list.removeEventListener('scroll', onChartListScroll);
      chartScrollListening = false;
    }
    chartBrowse = null;
  }

  function chartWindowSize() {
    const viewport = list.clientHeight || (CHART_ROW_HEIGHT * 12);
    return Math.ceil(viewport / CHART_ROW_HEIGHT) + CHART_OVERSCAN * 2;
  }

  function chartWindowBounds(count) {
    const size = chartWindowSize();
    let start = Math.max(0, Math.floor((list.scrollTop || 0) / CHART_ROW_HEIGHT) - CHART_OVERSCAN);
    let end = Math.min(count, start + size);
    if (end - start < size) start = Math.max(0, end - size);
    end = Math.min(count, start + size);
    return [start, end];
  }

  function paintChartWindow() {
    if (!chartBrowse) return;
    const { matches, progress, offline } = chartBrowse;
    const [start, end] = chartWindowBounds(matches.length);
    if (chartBrowse.start === start && chartBrowse.end === end && list.querySelector('.library-chart-row')) return;
    chartBrowse.start = start;
    chartBrowse.end = end;
    const focusLabel = globalThis.document?.activeElement?.getAttribute?.('aria-label') ?? '';
    const top = element('div', 'library-chart-spacer');
    top.style.height = `${start * CHART_ROW_HEIGHT}px`;
    const bottom = element('div', 'library-chart-spacer');
    bottom.style.height = `${Math.max(0, matches.length - end) * CHART_ROW_HEIGHT}px`;
    const rows = matches.slice(start, end).map(item => exploreItem(
      item,
      getRotation(type).includes(item.id),
      progress[item.id],
      null,
    ));
    const nodes = [];
    if (offline) nodes.push(element('p', 'help library-browse-status', 'Offline · showing saved charts'));
    nodes.push(top, ...rows, bottom);
    list.replaceChildren(...nodes);
    if (!focusLabel) return;
    const next = [...list.querySelectorAll('button')].find(button => button.getAttribute('aria-label') === focusLabel);
    next?.focus();
  }

  function onChartListScroll() {
    if (chartScrollFrame || !chartBrowse) return;
    const schedule = globalThis.requestAnimationFrame ?? (fn => fn());
    chartScrollFrame = schedule(() => {
      chartScrollFrame = 0;
      paintChartWindow();
    }) || 0;
  }

  function renderVirtualCharts(matches, progress) {
    chartBrowse = { matches, progress, offline: browseState === 'offline', start: -1, end: -1 };
    if (!chartScrollListening) {
      list.addEventListener('scroll', onChartListScroll);
      chartScrollListening = true;
    }
    paintChartWindow();
  }

  function requestBrowseCharts() {
    if (browseState === 'ready' || browseState === 'loading' || typeof loadBrowseCharts !== 'function') return;
    browseState = 'loading';
    void Promise.resolve().then(() => loadBrowseCharts()).then(result => {
      browseCharts = result?.charts ?? [];
      browseState = 'ready';
      if (dialog.open && browsing && type === 'charts') render();
    }).catch(() => {
      browseState = 'offline';
      status.textContent = 'Offline · showing saved charts';
      if (dialog.open && browsing && type === 'charts') render();
    });
  }

  function actionsFor(item, enrolled, progress, moveItem) {
    const actions = element('div', 'library-actions');
    if (type === 'licks') {
      const play = button('Play', async () => {
        const wasPlaying = activePlay === play;
        stop();
        if (wasPlaying) return;
        activePlay = play;
        play.textContent = 'Stop';
        play.setAttribute('aria-label', `Stop ${item.name}`);
        try {
          await previewAudio.play(item);
        } catch {
          if (activePlay !== play) return;
          stop();
          status.textContent = 'Audio preview unavailable.';
        }
      });
      play.dataset.playLabel = `Play ${item.name}`;
      play.setAttribute('aria-label', play.dataset.playLabel);
      actions.append(play);
      if (progress > 0) actions.append(masteryBadge(progress));
      const toggle = button('', () => {
        enrolled = !enrolled;
        updateMembership(item, enrolled);
        renderToggle();
        moveItem(enrolled);
        toggle.focus();
      }, 'library-action library-item-action');
      function renderToggle() {
        const label = enrolled ? 'Remove' : 'Add';
        toggle.textContent = label;
        toggle.setAttribute('aria-label', `${label} ${item.name}`);
        toggle.classList.toggle('library-action-primary', !enrolled);
      }
      renderToggle();
      actions.append(toggle);
      return actions;
    }
    const open = button('Open', () => openItem(item), 'library-action library-item-action');
    open.setAttribute('aria-label', `Open ${item.name ?? item.title}`);
    if (enrolled) actions.append(open);
    else {
      const add = button('Add', () => {
        updateMembership(item, true);
        add.replaceWith(open);
        moveItem(true);
        open.focus();
      }, 'library-action library-item-action library-action-primary');
      add.setAttribute('aria-label', `Add ${item.name ?? item.title}`);
      actions.append(add);
    }
    return actions;
  }

  function masteryBadge(progress) {
    return element('span', 'library-mastery', progress === 100 ? 'Mastered' : `${progress}% mastered`);
  }

  function itemCopy(item) {
    const copy = element('span', 'module-sheet-copy');
    copy.append(element('span', 'module-sheet-name', item.name ?? item.title));
    if (type === 'charts') {
      copy.append(element('span', 'module-sheet-meta', [item.composer, chartKeyLabel(item)].filter(Boolean).join(' · ')));
    }
    return copy;
  }

  function revealRow(row) {
    if (revealedRow === row) return;
    if (revealedRow) delete revealedRow.dataset.revealed;
    revealedRow = row;
    if (row) row.dataset.revealed = 'true';
  }

  function enableSwipe(row, pick, remove, removeItem) {
    let gesture = null;
    let suppressClick = false;

    pick.addEventListener('click', event => {
      if (suppressClick && event.detail !== 0) event.stopImmediatePropagation();
    }, { capture: true });

    pick.onpointerdown = event => {
      if (!event.isPrimary || event.button !== 0) return;
      suppressClick = false;
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, start: revealedRow === row ? remove.offsetWidth : 0 };
    };

    pick.onpointermove = event => {
      if (gesture?.id !== event.pointerId || !event.buttons) return;
      const dx = gesture.x - event.clientX;
      const dy = Math.abs(gesture.y - event.clientY);
      if (!gesture.dragging) {
        if (Math.max(Math.abs(dx), dy) < 10) return;
        if (dy >= Math.abs(dx)) {
          gesture = null;
          return;
        }
        gesture.dragging = true;
        row.dataset.dragging = 'true';
        pick.setPointerCapture(event.pointerId);
      }
      const distance = Math.min(row.clientWidth, Math.max(0, gesture.start + dx));
      row.style.setProperty('--rotation-row-offset', `${-distance}px`);
    };

    function finishSwipe(event, cancelled) {
      if (gesture?.id !== event.pointerId) return;
      const { dragging, start, x } = gesture;
      gesture = null;
      if (!dragging) return;
      suppressClick = true;
      delete row.dataset.dragging;
      row.style.removeProperty('--rotation-row-offset');
      if (cancelled) return;
      const distance = start + x - event.clientX;
      if (distance >= Math.max(remove.offsetWidth + 32, row.clientWidth * 0.6)) {
        removeItem();
      } else {
        revealRow(distance >= remove.offsetWidth / 2 ? row : null);
      }
    }

    pick.onpointerup = event => finishSwipe(event, false);
    pick.onpointercancel = event => finishSwipe(event, true);
    pick.onlostpointercapture = event => {
      if (event.target === pick) finishSwipe(event, true);
    };
    remove.onfocus = () => revealRow(row);
    row.onfocusout = event => {
      if (revealedRow === row && !row.contains(event.relatedTarget)) revealRow(null);
    };
    pick.setAttribute('aria-keyshortcuts', 'ArrowLeft');
    row.onkeydown = event => {
      if (event.key === 'ArrowLeft' && event.target === pick) {
        event.preventDefault();
        remove.focus();
      } else if (event.key === 'ArrowRight' && revealedRow === row) {
        event.preventDefault();
        revealRow(null);
        pick.focus();
      }
    };
  }

  function rotationRow(item, progress) {
    const row = element('div', 'library-picker-row');
    row.dataset.current = String(item.id === currentId(type));
    const pick = button('', () => openItem(item), 'module-sheet-row');
    pick.dataset.testid = `quick-view-${type === 'licks' ? 'module' : 'chart'}-${item.id}`;
    pick.setAttribute('aria-current', item.id === currentId(type) ? 'page' : 'false');
    pick.append(itemCopy(item));
    if (progress > 0) pick.append(masteryBadge(progress));
    row.append(pick);
    if (item.id !== 'chord-tones') {
      const removeItem = () => {
        const next = row.nextElementSibling?.querySelector('button') ?? row.previousElementSibling?.querySelector('button');
        const nextId = next?.dataset.testid;
        updateMembership(item, false);
        render();
        (list.querySelector(`[data-testid="${nextId}"]`) ?? browseButton).focus();
      };
      const remove = button('Remove', removeItem, 'library-remove');
      remove.setAttribute('aria-label', `Remove ${item.name ?? item.title}`);
      row.append(remove);
      enableSwipe(row, pick, remove, removeItem);
    }
    return row;
  }

  function exploreItem(item, enrolled, progress, addedSection) {
    const isLick = type === 'licks';
    const row = element(isLick ? 'article' : 'div', isLick ? 'library-lick-card' : 'library-chart-row');
    let chartPick = null;
    if (isLick) {
      const staff = element('div', 'library-staff');
      staff.dataset.lick = item.id;
      staff.setAttribute('aria-label', `Sheet music for ${item.name}`);
      const heading = element('h3');
      heading.setAttribute('aria-label', item.name);
      const pick = button(item.name, () => openItem(item), 'library-card-open');
      pick.setAttribute('aria-label', `Open ${item.name}`);
      heading.append(pick);
      row.append(heading, staff);
      observer.observe(staff);
    } else {
      chartPick = button('', () => openItem(item, { preview: !enrolled }), 'library-chart-open');
      chartPick.append(itemCopy(item));
      chartPick.setAttribute('aria-label', `${enrolled ? 'Open' : 'Preview'} ${item.name ?? item.title}`);
      row.append(chartPick);
    }
    row.append(actionsFor(item, enrolled, progress, selected => {
      if (chartPick) {
        chartPick.onclick = () => openItem(item, { preview: !selected });
        chartPick.setAttribute('aria-label', `${selected ? 'Open' : 'Preview'} ${item.name ?? item.title}`);
      }
      if (!addedSection) return;
      if (selected) addedSection.append(row);
      else addedSection.before(row);
      addedSection.hidden = addedSection.childElementCount === 1;
    }));
    return row;
  }

  function render() {
    // A settings refresh or navigation can replace the button for an active preview.
    stop();
    observer.disconnect();
    unbindChartScroll();
    revealRow(null);
    const query = search.value.trim().toLocaleLowerCase();
    const rotation = getRotation(type);
    const progress = getProgress(type);
    const categoryName = category?.[0];
    const showTiles = browsing && type === 'licks' && !category && !query;
    dialog.dataset.mode = browsing ? 'browse' : 'rotation';
    list.dataset.layout = showTiles ? 'tiles' : browsing && type === 'licks' ? 'cards' : 'list';
    title.textContent = browsing ? (type === 'licks' ? 'Explore Licks' : 'Browse Charts') : 'My Rotation';
    breadcrumbs.hidden = !categoryName;
    breadcrumbs.textContent = categoryName ?? '';
    browseButton.hidden = browsing;
    browseButton.setAttribute('aria-label', type === 'licks' ? 'Explore licks' : 'Browse charts');
    rotationBackButton.hidden = !browsing || type !== 'charts';
    categoryToolbar.hidden = !browsing || type !== 'licks' || showTiles;
    for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.libraryTab === type));
    search.closest('label').hidden = !browsing;
    search.placeholder = type === 'licks' ? 'Search licks' : 'Search charts';
    if (browsing && type === 'charts' && browseState === 'idle') requestBrowseCharts();
    if (browsing && type === 'charts' && browseState === 'loading') {
      list.replaceChildren(element('p', 'help library-browse-status', 'Loading charts…'));
      return;
    }

    if (showTiles) {
      list.replaceChildren(...categories.flatMap(([label, ids], index) => {
        const categoryIds = ids.split(' ');
        const members = licks.filter(lick => categoryIds.includes(lick.id) || categoryIds.includes(lick.compositeId));
        if (!members.length) return [];
        const tile = button(label, () => {
          category = [label, members];
          render();
          list.scrollTop = 0;
          breadcrumbs.focus();
        }, 'library-tile');
        tile.dataset.sleeve = ['oxblood', 'teal', 'amber'][index % 3];
        tile.append(element('span', 'library-tile-count', `${members.length} licks`));
        return [tile];
      }));
      return;
    }

    const source = type === 'licks' ? (browsing ? licks : modules) : chartItems();
    const matches = browsing
      ? (category?.[1] ?? source).filter(item => (
        type === 'charts'
          ? !query || chartHaystack(item).includes(query)
          : [item.name ?? item.title, item.composer].some(text => text?.toLocaleLowerCase().includes(query))
      ))
      : rotation.map(id => source.find(item => item.id === id)).filter(Boolean);
    if (browsing && type === 'charts' && browseState === 'offline') {
      status.textContent = 'Offline · showing saved charts';
    }
    if (!matches.length) {
      const empty = element('p', 'help library-empty', browsing ? 'No matches. Try another search.' : 'What tunes are you working on?');
      if (browsing && type === 'charts' && browseState === 'offline') {
        list.replaceChildren(element('p', 'help library-browse-status', 'Offline · showing saved charts'), empty);
      } else {
        list.replaceChildren(empty);
      }
    } else if (browsing && type === 'charts') {
      renderVirtualCharts(matches, progress);
    } else if (browsing) {
      const addedSection = element('section', 'library-added-section');
      const heading = element('h3', '', 'Added');
      heading.id = 'library-added-title';
      addedSection.setAttribute('aria-labelledby', heading.id);
      addedSection.append(heading);
      addedSection.hidden = true;
      const available = [];
      for (const item of matches) {
        const enrolled = rotation.includes(item.id);
        const row = exploreItem(item, enrolled, progress[item.id], addedSection);
        if (enrolled) {
          addedSection.append(row);
          addedSection.hidden = false;
        } else {
          available.push(row);
        }
      }
      list.replaceChildren(...available, addedSection);
    } else {
      list.replaceChildren(...matches.map(item => rotationRow(item, progress[item.id])));
    }
  }

  function navigate() {
    category = null;
    search.value = '';
    list.scrollTop = 0;
    render();
  }

  search.addEventListener('input', () => {
    list.scrollTop = 0;
    render();
  });
  browseButton.onclick = () => {
    browsing = true;
    retryOfflineBrowse();
    noteNavigation();
    navigate();
    if (type === 'licks') void previewAudio.prepare().catch(() => {});
    (type === 'charts' ? search : title).focus();
  };
  backButton.onclick = () => {
    const previousCategory = category?.[0];
    noteNavigation();
    navigate();
    const tile = [...list.querySelectorAll('.library-tile')].find(item => item.firstChild.textContent === previousCategory);
    (tile ?? title).focus();
  };
  rotationBackButton.onclick = () => {
    browsing = false;
    noteNavigation();
    navigate();
    browseButton.focus();
  };
  for (const tab of tabs) {
    tab.onclick = () => {
      if (type === tab.dataset.libraryTab) return;
      type = tab.dataset.libraryTab;
      if (browsing) retryOfflineBrowse();
      noteNavigation();
      navigate();
      if (browsing && type === 'licks') void previewAudio.prepare().catch(() => {});
    };
  }
  dialog.addEventListener('pointerdown', event => {
    if (revealedRow && !revealedRow.contains(event.target)) revealRow(null);
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    const fromPick = closingForPick;
    closingForPick = false;
    observer.disconnect();
    unbindChartScroll();
    stop();
    if (!fromPick) noteNavigation();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && dialog.open) stop();
  });
  return {
    render,
    open(next, { browse = false } = {}) {
      closingForPick = false;
      type = next;
      browsing = browse;
      if (browse) retryOfflineBrowse();
      noteNavigation();
      if (!dialog.open) dialog.showModal();
      navigate();
      if (browse && type === 'licks') void previewAudio.prepare().catch(() => {});
      title.focus();
    },
  };
}

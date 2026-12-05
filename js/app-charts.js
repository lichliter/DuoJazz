import {
  describeChartApplicationChoice,
  findDefinitionVariant,
  groupChartApplications,
} from "./application-harmony.js";
import { chartGrid, chartTuneRow } from "./charts.js";
import { transposeToneKey } from "./chord-tones.js";
import { closeSheet } from "./dialogs.js";
import { compactChordSymbol, fillMusicLabel } from "./engrave.js";
import { displayKey, getKey } from "./music.js";
import {
  CHART_MODULES,
  MODULES,
  PRACTICE_CATALOG,
  applicationById,
  lessonById,
  lickById,
  moduleById,
} from "./registry.js";
import { moduleRoadNodes } from "./session.js";

const MARK_PATHS = {
  Segno: "M15.8 5.6c-1-4.2-9.1-3.4-8.7 1 .3 3.1 7.2 5 8.3 8.6 1.8 5.8-7 7.7-8.5 2.5M4 20 20 4M4.4 10h.2M19.4 14h.2",
  Coda: "M12 4.7a7.3 7.3 0 1 1 0 14.6 7.3 7.3 0 1 1 0-14.6ZM12 1v22M1 12h22",
  Fermata: "M2 15.5a10 10 0 0 1 20 0M11.6 15.5h.8",
};

function navigationMark(label) {
  const mark = document.createElement("span");
  mark.className = `ireal-mark ireal-${label.toLowerCase()}`;
  mark.setAttribute("role", "img");
  mark.setAttribute("aria-label", label);
  const ns = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(ns, "svg");
  icon.setAttribute("class", "ireal-glyph");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", MARK_PATHS[label]);
  icon.append(path);
  mark.append(icon);
  return mark;
}

function paintChordLabel(symbol, name) {
  const label = compactChordSymbol(name);
  fillMusicLabel(symbol, label);
  const parts = /^([A-G])(.+)$/u.exec(label);
  if (!parts) return;
  const suffix = document.createElement("span");
  suffix.className = "chart-chord-suffix";
  suffix.textContent = parts[2];
  symbol.replaceChildren(parts[1], suffix);
}

function appendAltLabel(parent, name) {
  const alt = document.createElement("span");
  alt.className = "ireal-alt";
  fillMusicLabel(alt, `(${compactChordSymbol(name)})`);
  parent.append(alt);
}

function showMeter(timeSignature, activeMeter) {
  if (!timeSignature) return false;
  if (timeSignature !== "4/4") return true;
  return activeMeter != null && timeSignature !== activeMeter;
}

export function chartScreenIsOpen(tuneId, charts, rotationChart) {
  const showingPreview = Boolean(tuneId && charts.some((chart) => chart.id === tuneId));
  return showingPreview || Boolean(rotationChart);
}

export function renderChartGrid(host, grid) {
  let chordIndex = 0;
  let activeMeter = null;
  host.replaceChildren(...grid.rows.map((row) => {
    const line = document.createElement("div");
    line.className = "ireal-row";
    for (const bar of row.bars) {
      const cell = document.createElement("div");
      cell.className = "ireal-bar";
      cell.dataset.bar = String(bar.number);
      if (bar.chords?.length >= 4) cell.classList.add("is-dense-bar");
      if (bar.doubleStart) cell.classList.add("is-double-start");
      if (bar.doubleEnd) cell.classList.add("is-double-end");
      if (bar.finalBar) cell.classList.add("is-final-bar");
      if (bar.ending != null) {
        const ending = document.createElement("span");
        ending.className = "ireal-ending";
        ending.textContent = `${bar.ending}.`;
        cell.append(ending);
      }
      if (showMeter(bar.timeSignature, activeMeter)) {
        const meter = document.createElement("span");
        meter.className = "ireal-meter";
        meter.textContent = bar.timeSignature;
        cell.append(meter);
      }
      if (bar.timeSignature) activeMeter = bar.timeSignature;
      if (bar.sectionLabel || bar.segno || bar.coda || bar.fermata) {
        const marks = document.createElement("span");
        marks.className = "ireal-marks";
        if (bar.sectionLabel) {
          const section = document.createElement("span");
          section.className = "ireal-section";
          section.textContent = bar.sectionLabel === "i" ? "Intro" : bar.sectionLabel;
          marks.append(section);
        }
        if (bar.segno) marks.append(navigationMark("Segno"));
        if (bar.coda) marks.append(navigationMark("Coda"));
        if (bar.fermata) marks.append(navigationMark("Fermata"));
        cell.append(marks);
      }
      const chords = document.createElement("div");
      chords.className = "ireal-chords";
      if (bar.repeatStart) {
        cell.classList.add("has-repeat-start");
        const mark = document.createElement("span");
        mark.className = "ireal-repeat start";
        mark.textContent = "|:";
        chords.append(mark);
      }
      if (bar.repeatEnd) {
        cell.classList.add("has-repeat-end");
        const mark = document.createElement("span");
        mark.className = "ireal-repeat end";
        mark.textContent = ":|";
        chords.append(mark);
      }
      if (bar.navigation) {
        const nav = document.createElement("span");
        nav.className = "ireal-nav";
        nav.textContent = bar.navigation;
        cell.append(nav);
      }
      for (const chord of bar.chords ?? []) {
        const symbol = document.createElement("span");
        symbol.className = "chord-symbol";
        symbol.dataset.chordIndex = String(chordIndex);
        chordIndex += 1;
        paintChordLabel(symbol, chord.name);
        if (chord.alt?.name) {
          const slot = document.createElement("span");
          slot.className = "ireal-chord-slot";
          slot.append(symbol);
          appendAltLabel(slot, chord.alt.name);
          chords.append(slot);
        } else {
          chords.append(symbol);
        }
      }
      cell.append(chords);
      if (bar.alternates?.length) {
        const alts = document.createElement("div");
        alts.className = "ireal-bar-alts";
        for (const name of bar.alternates) appendAltLabel(alts, name);
        cell.append(alts);
      }
      line.append(cell);
    }
    return line;
  }));
}

/** Create the charts detail view and lick-application picker modal controller. */
export function createChartsView({
  getPrefs,
  getRotationLicks,
  currentChart,
  chartConcertKey,
  chartKeyLabel,
  openChartKeyModal,
  isChartInRotation = () => true,
  addChartToRotation = () => {},
  keysByLesson,
  startChartTones,
  startPracticeApplication,
  moduleBanner,
  sleeveButton,
  openLickPicker,
  paintPathTrail,
}) {
  function chartApplications(chartId, moduleId) {
    return PRACTICE_CATALOG.groups
      .filter((group) => group.moduleId === moduleId)
      .flatMap((group) => group.choices.filter((choice) => choice.chartId === chartId).map((choice) => ({ group, choice })));
  }

  function buildFractionElement(info) {
    const fraction = document.createElement("span");
    fraction.className = "app-fraction";
    if (info.wideFraction) fraction.classList.add("is-wide");
    fraction.setAttribute("aria-hidden", "true");
    const top = document.createElement("span");
    top.className = "app-fraction-top";
    fillMusicLabel(top, info.top);
    const bar = document.createElement("span");
    bar.className = "app-fraction-bar";
    const bottom = document.createElement("span");
    bottom.className = "app-fraction-bottom";
    fillMusicLabel(bottom, info.bottom);
    fraction.append(top, bar, bottom);
    return fraction;
  }

  function openChartApplications(moduleId) {
    const chart = currentChart();
    const matches = chartApplications(chart.id, moduleId);
    if (!matches.length) return;

    const module = moduleById(moduleId);
    const prefs = getPrefs();
    const displayMode = prefs.instrumentId ?? prefs.displayMode ?? "piano";
    const chartKeyId = chartConcertKey(chart);
    const writtenChartKey = displayKey(getKey(chartKeyId), displayMode, chart.keyQuality).shortName;
    const delta = getKey(chartKeyId).pc - getKey(chart.key).pc;

    const dialog = document.getElementById("chart-applications");
    document.getElementById("chart-applications-title").textContent = module.name;
    fillMusicLabel(
      document.getElementById("chart-applications-description"),
      `${chart.title} · ${writtenChartKey}`,
    );

    const enriched = matches.map(({ group, choice }) => {
      const lesson = lessonById(choice.lessonId);
      const app = applicationById(lesson.applicationId);
      const lick = lickById(app.lickId);
      const { definition, variant } = findDefinitionVariant(app.workbookApplicationId, app.workbookVariantId);
      const concertKey = getKey(transposeToneKey(lesson.defaultKeyId, delta));
      const info = describeChartApplicationChoice({
        definition,
        variant,
        lick,
        application: app,
        concertKey,
        displayMode,
      });
      return { group, choice, info };
    });

    const renderChoiceButton = ({ group, choice, info }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "chart-application-choice";
      button.dataset.lesson = choice.lessonId;

      const version = group.variants.find((variant) => variant.id === choice.variantId);
      const titleText = group.variants.length > 1 && version
        ? `${group.label} · ${version.label}`
        : group.label;

      const body = document.createElement("div");
      body.className = "app-choice-body";
      const head = document.createElement("div");
      head.className = "app-choice-head";
      const title = document.createElement("strong");
      title.className = "app-choice-title";
      title.textContent = titleText;
      head.append(title);
      if (info.degreesLabel) {
        const degrees = document.createElement("span");
        degrees.className = "app-choice-degrees";
        fillMusicLabel(degrees, info.degreesLabel);
        head.append(degrees);
      }

      const concrete = document.createElement("span");
      concrete.className = "app-choice-concrete";
      if (info.concreteSummary && info.barsLabel) {
        fillMusicLabel(concrete, info.concreteSummary);
        const barsSpan = document.createElement("span");
        barsSpan.className = "app-choice-bars";
        barsSpan.textContent = info.barsLabel;
        concrete.append(" · ", barsSpan);
      } else {
        fillMusicLabel(concrete, info.line || choice.context);
      }

      body.append(head, concrete);
      button.append(buildFractionElement(info), body);
      button.setAttribute(
        "aria-label",
        [`Play ${info.spoken}`, titleText, info.line || choice.context].filter(Boolean).join(". "),
      );
      button.onclick = () => {
        closeSheet(dialog);
        startPracticeApplication(choice.lessonId);
      };
      return button;
    };

    const sections = groupChartApplications(enriched);
    const list = document.getElementById("chart-applications-list");
    if (sections.length > 1) {
      list.replaceChildren(...sections.map((section) => {
        const groupEl = document.createElement("section");
        groupEl.className = "chart-application-group";
        const heading = document.createElement("h3");
        heading.className = "chart-application-group-title";
        heading.textContent = section.heading;
        groupEl.append(heading, ...section.items.map(renderChoiceButton));
        return groupEl;
      }));
    } else {
      list.replaceChildren(...enriched.map(renderChoiceButton));
    }
    dialog.showModal();
  }

  function chartRotationAddButton(tune) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "rotation-add-button";
    button.dataset.testid = "add-chart-to-rotation";
    const plus = document.createElement("span");
    plus.className = "rotation-add-plus";
    plus.setAttribute("aria-hidden", "true");
    plus.textContent = "+";
    const label = document.createElement("span");
    label.textContent = "Add to My Rotation";
    button.append(plus, label);
    button.addEventListener("click", () => {
      addChartToRotation(tune);
      document.querySelector("#screen-charts .module-banner")?.focus({ preventScroll: true });
    });
    return button;
  }

  let disclosure = {};
  function syncScrollHints(grid) {
    const wrap = grid?.parentElement;
    if (!wrap) return;
    wrap.classList.toggle("can-scroll-up", !grid.hidden && grid.scrollTop > 2);
    wrap.classList.toggle("can-scroll-down", !grid.hidden && grid.scrollTop + grid.clientHeight < grid.scrollHeight - 2);
  }
  const gridObserver = typeof ResizeObserver === "function"
    ? new ResizeObserver(entries => entries.forEach(({ target }) => syncScrollHints(target)))
    : null;

  function chartPreviewCard(tune, preview, concertKeyId, instrumentId) {
    if (disclosure.tuneId !== tune.id || disclosure.preview !== preview) {
      disclosure = { tuneId: tune.id, preview, expanded: preview };
    }
    const { composer, style } = chartTuneRow(tune);
    const card = document.createElement("div");
    card.className = "chart-preview-card";
    const header = document.createElement("div");
    header.className = "chart-preview-header";
    const key = document.createElement("button");
    key.type = "button";
    key.className = "chart-preview-key";
    const label = chartKeyLabel(tune);
    fillMusicLabel(key, label);
    key.setAttribute("aria-label", `Change chart key, ${label}`);
    key.setAttribute("aria-haspopup", "dialog");
    key.setAttribute("aria-controls", "chart-key-modal");
    key.onclick = openChartKeyModal;
    const meta = document.createElement("span");
    meta.className = "chart-preview-meta";
    meta.textContent = [composer, style].filter(Boolean).join(" · ");
    meta.title = meta.textContent;
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "chart-preview-toggle";
    const wrap = document.createElement("div");
    wrap.className = "chart-preview-grid-wrap";
    const gridHost = document.createElement("div");
    wrap.append(gridHost);
    gridHost.addEventListener("scroll", () => syncScrollHints(gridHost), { passive: true });
    gridHost.id = "chart-preview-grid";
    gridHost.className = "ireal-grid";
    gridHost.dataset.testid = "chart-preview-grid";
    gridHost.tabIndex = 0;
    gridHost.setAttribute("role", "region");
    gridHost.setAttribute("aria-label", `${tune.title} chart changes`);
    toggle.setAttribute("aria-controls", gridHost.id);
    function showGrid(expanded) {
      disclosure.expanded = expanded;
      gridHost.hidden = !expanded;
      if (expanded && !gridHost.children.length) {
        renderChartGrid(gridHost, chartGrid(tune, { concertKeyId, instrumentId }));
      }
      toggle.setAttribute("aria-expanded", String(expanded));
      toggle.textContent = expanded ? "Hide chart" : "Show chart";
      syncScrollHints(gridHost);
    }
    showGrid(disclosure.expanded);
    toggle.onclick = () => {
      showGrid(!disclosure.expanded);
      requestAnimationFrame(paintPathTrail);
    };
    header.append(key, meta, toggle);
    card.append(header, wrap);
    return card;
  }

  function renderCharts() {
    const tune = currentChart();
    const prefs = getPrefs();
    const lickRotation = getRotationLicks();
    const chartConcertKeyId = chartConcertKey(tune);
    const parent = CHART_MODULES.find((module) => module.id === `chart-${tune.id}`);
    if (!parent) return;
    const previewing = !isChartInRotation(tune.id);
    const first = [
      parent.lessons.find((lesson) => lesson.kind === "learn"),
      parent.lessons.find((lesson) => lesson.chartPractice),
      parent.lessons.find((lesson) => lesson.chartTimed),
    ];
    const progress = keysByLesson();
    const delta = getKey(chartConcertKeyId).pc - getKey(tune.key).pc;
    const nodes = moduleRoadNodes({ ...parent, lessons: first }, prefs, {}).map((node, index) => {
      const kind = ["learn", "practice", "master"][index];
      const lessons = parent.lessons.filter((lesson) => (index === 2
        ? lesson.chartTimed
        : !lesson.chartTimed && (index === 1 ? lesson.chartPractice : lesson.kind === "learn")));
      const passed = lessons.filter((lesson) => progress[lesson.id]?.includes(transposeToneKey(lesson.defaultKeyId, delta))).length;
      const label = ["Learn", "Practice", "Master"][index];
      return {
        ...node,
        title: index === 2 ? "Master the changes from memory, in time" : `${label} chord tones`,
        coverTitle: label,
        passedCount: passed,
        keyTarget: lessons.length,
        progressUnit: index === 2 ? "runs" : "chords",
        complete: passed === lessons.length,
        vinylTier: passed === lessons.length ? "gold" : passed ? "bronze" : "black",
        onSelect: () => startChartTones(kind),
      };
    });
    const block = document.createElement("section");
    block.className = "module-block is-current";
    const header = document.createElement("div");
    header.className = "module-header";
    if (previewing) header.append(chartRotationAddButton(tune));
    header.append(moduleBanner({ ...parent, chart: true, preview: previewing }));
    block.append(header);
    const tree = document.getElementById("chart-tree");
    const previousScroll = disclosure.tuneId === tune.id && disclosure.preview === previewing
      ? tree.querySelector(".ireal-grid")?.scrollTop ?? 0
      : 0;
    block.append(chartPreviewCard(tune, previewing, chartConcertKeyId, prefs.instrumentId ?? prefs.displayMode ?? "piano"));
    const practice = document.createElement("section");
    practice.className = "lesson-section";
    const practiceHeading = document.createElement("h3");
    practiceHeading.className = "lesson-section-title";
    practiceHeading.id = `section-${parent.id}-practice`;
    practiceHeading.textContent = "Practice";
    practice.setAttribute("aria-labelledby", practiceHeading.id);
    practice.append(practiceHeading, ...nodes.map(sleeveButton));
    const integrate = document.createElement("section");
    integrate.className = "lesson-section";
    const favoritesHeader = document.createElement("div");
    favoritesHeader.className = "chart-favorites-header";
    const heading = document.createElement("h3");
    heading.className = "lesson-section-title";
    heading.textContent = "Integrate";
    heading.id = `section-${parent.id}-integrate`;
    integrate.setAttribute("aria-labelledby", heading.id);
    const manage = document.createElement("button");
    manage.type = "button";
    manage.className = "collection-action chart-favorites-manage";
    manage.textContent = "Manage";
    manage.setAttribute("aria-label", "Manage licks in My Rotation");
    manage.setAttribute("aria-haspopup", "dialog");
    manage.setAttribute("aria-controls", "quick-view");
    manage.onclick = () => openLickPicker();
    favoritesHeader.append(heading, manage);
    integrate.append(favoritesHeader);
    const favorites = MODULES.filter((module) => lickRotation.includes(module.id) && module.id !== "chord-tones");
    const matchingFavorites = favorites
      .map((module) => ({ module, matches: chartApplications(tune.id, module.id) }))
      .filter(({ matches }) => matches.length > 0);
    for (const [index, { module, matches }] of matchingFavorites.entries()) {
      const node = {
        id: `chart-favorite-${module.id}`,
        title: module.name,
        coverTitle: module.name,
        number: "Lick",
        practice: true,
        caption: `${matches.length} matching applications`,
        sleeve: ["oxblood", "amber", "teal"][index % 3],
        align: index % 2 ? "right" : "left",
        vinylTier: "black",
        onSelect: () => openChartApplications(module.id),
      };
      integrate.append(sleeveButton(node));
    }
    if (!matchingFavorites.length) {
      const empty = document.createElement("p");
      empty.className = "help library-empty";
      empty.textContent = favorites.length
        ? "No licks in My Rotation match this chart."
        : "Add licks to My Rotation to practice them on this chart.";
      integrate.append(empty);
    }
    block.append(practice, integrate);
    tree.replaceChildren(block);
    const grid = tree.querySelector(".ireal-grid");
    gridObserver?.disconnect();
    if (grid) {
      grid.scrollTop = previousScroll;
      syncScrollHints(grid);
      gridObserver?.observe(grid);
    }
    requestAnimationFrame(paintPathTrail);
  }

  return {
    openChartApplications,
    renderCharts,
  };
}

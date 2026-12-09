import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { chartScreenIsOpen, createChartsView, renderChartGrid } from "./app-charts.js";
import { createHomeView } from "./app-home.js";
import { chartKeyChoices } from "./charts.js";
import { buildChartChordToneModule, transposeToneKey } from "./chord-tones.js";
import { fillMusicLabel } from "./engrave.js";
import { writtenSemitones } from "./instruments.js";
import { setupLibraryPicker } from "./library-ui.js";
import { displayKey, getKey } from "./music.js";
import { CHART_LIBRARY, formBarStarts, formBeatsFor, formForApplication, lessonById } from "./registry.js";
import { TWELVE_KEY_IDS } from "./session.js";

const appSource = await readFile(new URL("./app.js", import.meta.url), "utf8");

function extractApp(names, overrides = {}) {
  const context = vm.createContext({
    render: () => {},
    ...overrides,
  });
  for (const name of names) {
    const match = new RegExp(`^function ${name}\\(`, "m").exec(appSource);
    assert.ok(match, name);
    const end = appSource.indexOf("\n}", match.index) + 2;
    vm.runInContext(appSource.slice(match.index, end), context);
  }
  return context;
}

class El {
  constructor(tag) {
    this.nodeType = 1;
    this.tagName = String(tag).toUpperCase();
    this.childNodes = [];
    this.parentElement = null;
    this.hidden = false;
    this.open = false;
    this.value = "";
    this.placeholder = "";
    this.scrollTop = 0;
    this.clientHeight = 0;
    this.attributes = new Map();
    this.listeners = new Map();
    this.style = { setProperty() {}, removeProperty() {} };
    this._classes = new Set();
    this.dataset = new Proxy({}, {
      set: (target, key, value) => {
        target[key] = String(value);
        this.attributes.set(`data-${String(key).replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`, String(value));
        return true;
      },
      get: (target, key) => target[key],
    });
    this.classList = {
      add: (...names) => { for (const name of names) if (name) this._classes.add(name); },
      remove: (...names) => { for (const name of names) this._classes.delete(name); },
      toggle: (name, force) => {
        const on = force ?? !this._classes.has(name);
        if (on) this._classes.add(name);
        else this._classes.delete(name);
        return on;
      },
      contains: (name) => this._classes.has(name),
    };
  }

  get className() { return [...this._classes].join(" "); }
  set className(value) { this._classes = new Set(String(value ?? "").split(/\s+/).filter(Boolean)); }
  get id() { return this.attributes.get("id") ?? ""; }
  set id(value) { this.setAttribute("id", value); }
  get textContent() {
    if (this.nodeType === 3) return this._text ?? "";
    return this.childNodes.map((node) => node.textContent ?? "").join("");
  }

  set textContent(value) {
    if (this.nodeType === 3) {
      this._text = String(value ?? "");
      return;
    }
    const text = new El("#text");
    text.nodeType = 3;
    text._text = String(value ?? "");
    text.parentElement = this;
    this.childNodes = [text];
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
    if (name === "id") this.ownerDocument?.register(this);
  }

  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  append(...nodes) {
    for (const node of nodes) this._place(node);
  }

  replaceChildren(...nodes) {
    this.childNodes = [];
    this.append(...nodes);
  }

  _place(node) {
    if (node == null) return;
    if (typeof node === "string" || typeof node === "number") {
      const text = new El("#text");
      text.nodeType = 3;
      text.textContent = String(node);
      text.parentElement = this;
      this.childNodes.push(text);
      return;
    }
    if (node.fragment) {
      for (const child of [...node.childNodes]) this._place(child);
      return;
    }
    if (node.parentElement) node.parentElement.childNodes = node.parentElement.childNodes.filter((child) => child !== node);
    node.parentElement = this;
    this.childNodes.push(node);
  }

  get children() { return this.childNodes.filter((node) => node.nodeType === 1); }
  get nextElementSibling() {
    const siblings = this.parentElement?.children ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }

  get previousElementSibling() {
    const siblings = this.parentElement?.children ?? [];
    return siblings[siblings.indexOf(this) - 1] ?? null;
  }

  matches(selector) { return matches(this, selector); }
  closest(selector) {
    let node = this;
    while (node) {
      if (node.nodeType === 1 && node.matches(selector)) return node;
      node = node.parentElement;
    }
    return null;
  }

  querySelector(selector) { return walk(this, selector)[0] ?? null; }
  querySelectorAll(selector) { return walk(this, selector); }
  addEventListener(type, fn) {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  removeEventListener(type, fn) {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(type, list.filter((item) => item !== fn));
  }

  dispatchEvent(event) {
    for (const fn of this.listeners.get(event.type) ?? []) fn(event);
  }

  showModal() { this.open = true; }
  close() {
    this.open = false;
    this.dispatchEvent({ type: "close", target: this });
  }

  focus() {}
  setPointerCapture() {}
  remove() {
    if (!this.parentElement) return;
    this.parentElement.childNodes = this.parentElement.childNodes.filter((child) => child !== this);
    this.parentElement = null;
  }

  replaceWith(...nodes) {
    const parent = this.parentElement;
    if (!parent) return;
    const index = parent.childNodes.indexOf(this);
    this.parentElement = null;
    const prepared = nodes.map((node) => {
      node.remove?.();
      node.parentElement = parent;
      return node;
    });
    parent.childNodes.splice(index, 1, ...prepared);
  }
}

function matches(el, selector) {
  if (selector.startsWith(".")) return el._classes?.has(selector.slice(1));
  if (selector.startsWith("#")) return el.id === selector.slice(1);
  if (selector.startsWith("[") && selector.endsWith("]")) {
    const body = selector.slice(1, -1);
    const eq = body.indexOf("=");
    if (eq < 0) return el.attributes.has(body);
    const value = body.slice(eq + 1).replace(/^"|"$/g, "");
    return el.attributes.get(body.slice(0, eq)) === value;
  }
  return el.tagName === selector.toUpperCase();
}

function walk(root, selector) {
  const found = [];
  const visit = (node) => {
    for (const child of node.children ?? []) {
      if (matches(child, selector)) found.push(child);
      visit(child);
    }
  };
  visit(root);
  return found;
}

function installDom(extra = {}) {
  const previous = {
    document: globalThis.document,
    IntersectionObserver: globalThis.IntersectionObserver,
    requestAnimationFrame: globalThis.requestAnimationFrame,
  };
  const registry = new Map();
  const observers = [];
  class Fragment {
    constructor() { this.fragment = true; this.childNodes = []; this.nodeType = 11; }
    append(...nodes) {
      for (const node of nodes) {
        if (node?.parentElement) node.parentElement.childNodes = node.parentElement.childNodes.filter((child) => child !== node);
        node.parentElement = null;
        this.childNodes.push(node);
      }
    }
  }
  class Observer {
    constructor(callback, options) {
      this.callback = callback;
      this.options = options;
      this.targets = [];
      observers.push(this);
    }

    observe(target) { this.targets.push(target); }
    unobserve(target) { this.targets = this.targets.filter((item) => item !== target); }
    disconnect() { this.targets = []; }
  }
  const documentListeners = new Map();
  const document = {
    hidden: false,
    createElement: (tag) => {
      const node = new El(tag);
      node.ownerDocument = document;
      return node;
    },
    createElementNS: (namespaceURI, tag) => {
      const node = document.createElement(tag);
      node.namespaceURI = namespaceURI;
      return node;
    },
    createDocumentFragment: () => new Fragment(),
    getElementById: (id) => registry.get(id) ?? null,
    register: (node) => { if (node.id) registry.set(node.id, node); },
    addEventListener: (type, fn) => {
      const list = documentListeners.get(type) ?? [];
      list.push(fn);
      documentListeners.set(type, list);
    },
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const mount = (id, tag = "div") => {
    const node = document.createElement(tag);
    node.id = id;
    return node;
  };
  const dialog = mount("quick-view", "dialog");
  const list = mount("quick-view-list");
  const title = mount("quick-view-title", "h2");
  const status = mount("library-status", "p");
  const count = mount("library-chart-count", "p");
  const search = mount("library-search", "input");
  const searchLabel = document.createElement("label");
  searchLabel.append(search);
  const browse = mount("library-browse", "button");
  const back = mount("library-back", "button");
  const rotationBack = mount("library-rotation-back", "button");
  const category = mount("library-category", "h3");
  const toolbar = document.createElement("div");
  toolbar.append(back, category);
  const lickTab = document.createElement("button");
  lickTab.dataset.libraryTab = "licks";
  const chartTab = document.createElement("button");
  chartTab.dataset.libraryTab = "charts";
  dialog.append(list, title, status, count, searchLabel, browse, rotationBack, toolbar, lickTab, chartTab);
  mount("chart-tree");
  for (const [id, node] of Object.entries(extra)) {
    registry.set(id, node);
  }
  globalThis.document = document;
  globalThis.IntersectionObserver = Observer;
  globalThis.requestAnimationFrame = (fn) => fn();
  return {
    document,
    list,
    count,
    dialog,
    search,
    observers,
    flushObservers() {
      const pending = observers.filter((observer) => observer.targets.length);
      for (const observer of pending) {
        observer.callback(observer.targets.map((target) => ({ target, isIntersecting: true })));
      }
    },
    restore() {
      globalThis.document = previous.document;
      globalThis.IntersectionObserver = previous.IntersectionObserver;
      globalThis.requestAnimationFrame = previous.requestAnimationFrame;
    },
  };
}

function libraryAudio() {
  return {
    stop() {},
    prepare: async () => {},
    play: async () => {},
    onEnded: null,
  };
}

test("renderChartGrid draws endings, meters, marks, barlines, and alternate chords", async () => {
  const dom = installDom();
  try {
    const host = document.createElement("div");
    renderChartGrid(host, {
      rows: [
        { bars: [
          { number: 1, timeSignature: "4/4", sectionLabel: "A", repeatStart: true, chords: [{ name: "Cmaj7" }] },
          { number: 2, timeSignature: "4/4", doubleStart: true, chords: [{ name: "D-7", alt: { name: "G7" } }] },
          { number: 3, ending: 1, segno: true, navigation: "D.S. al Coda", chords: [{ name: "G7" }] },
          {
            number: 4,
            ending: 2,
            timeSignature: "3/4",
            coda: true,
            fermata: true,
            finalBar: true,
            doubleEnd: true,
            repeatEnd: true,
            alternates: ["A-7"],
            chords: [{ name: "C6" }],
          },
        ] },
        { bars: [
          { number: 5, timeSignature: "4/4", sectionLabel: "i", chords: [{ name: "F7" }, { name: "Bb7" }, { name: "Eb7" }, { name: "Ab7" }] },
        ] },
      ],
    });
    const bars = host.querySelectorAll(".ireal-bar");
    assert.equal(bars.length, 5);
    assert.equal(bars[0].querySelector(".ireal-meter"), null);
    assert.equal(bars[0].querySelector(".ireal-section").textContent, "A");
    assert.equal(bars[0].classList.contains("has-repeat-start"), true);
    assert.equal(bars[0].classList.contains("has-repeat-end"), false);
    assert.equal(bars[0].querySelector(".ireal-repeat").textContent, "|:");
    assert.equal(bars[0].querySelector(".ireal-repeat").classList.contains("start"), true);
    assert.equal(bars[1].querySelector(".ireal-meter"), null);
    assert.equal(bars[1].classList.contains("is-double-start"), true);
    assert.equal(bars[1].querySelector(".ireal-alt").textContent, "(G7)");
    assert.equal(bars[2].querySelector(".ireal-ending").textContent, "1.");
    for (const label of ["Segno", "Coda", "Fermata"]) {
      const mark = host.querySelector(`.ireal-${label.toLowerCase()}`);
      assert.equal(mark.getAttribute("aria-label"), label);
      assert.equal(mark.getAttribute("role"), "img");
      const svg = mark.querySelector("svg");
      assert.equal(svg.namespaceURI, "http://www.w3.org/2000/svg");
      assert.equal(svg.getAttribute("aria-hidden"), "true");
      assert.ok(svg.querySelector("path").getAttribute("d"));
    }
    assert.equal(bars[4].querySelector(".ireal-section").textContent, "Intro");
    assert.equal(bars[1].querySelector(".chord-symbol").textContent, "D−7");
    assert.ok(bars[1].querySelector(".ireal-chord-slot").querySelector(".ireal-alt"));
    assert.equal(bars[2].querySelector(".ireal-nav").textContent, "D.S. al Coda");
    assert.equal(bars[3].querySelector(".ireal-ending").textContent, "2.");
    assert.equal(bars[3].querySelector(".ireal-meter").textContent, "3/4");
    assert.equal(bars[3].classList.contains("is-final-bar"), true);
    assert.equal(bars[3].classList.contains("is-double-end"), true);
    assert.equal(bars[3].classList.contains("has-repeat-end"), true);
    assert.equal(bars[3].querySelector(".ireal-repeat").textContent, ":|");
    assert.equal(bars[3].querySelector(".ireal-repeat").classList.contains("end"), true);
    assert.equal(bars[3].querySelector(".ireal-bar-alts").textContent, "(A−7)");
    assert.equal(bars[4].querySelector(".ireal-meter").textContent, "4/4");
    assert.equal(bars[4].classList.contains("is-dense-bar"), true);
    assert.equal(bars[4].querySelectorAll(".chord-symbol").length, 4);
    const css = await readFile(new URL("../css/hig.css", import.meta.url), "utf8");
    assert.match(css, /\.chart-preview-card \.ireal-bar \{[^}]*min-height: 3\.6rem;/);
    assert.match(css, /\.chart-preview-card \.ireal-bar \{[^}]*padding: 1\.35rem 0\.45rem 0\.45rem;/);
    assert.match(css, /\.ireal-bar\.has-repeat-start \.ireal-chords \{[^}]*padding-left: 1rem;/);
    assert.match(css, /\.ireal-bar\.has-repeat-end \.ireal-chords \{[^}]*padding-right: 1rem;/);
    assert.match(css, /\.ireal-repeat \{[^}]*top: 50%;\s*transform: translateY\(-50%\);/);
    assert.match(css, /\.ireal-repeat\.start \{[^}]*left: 0;/);
    assert.match(css, /\.ireal-repeat\.end \{[^}]*right: 0;/);
    assert.match(css, /\.ireal-bar\.is-dense-bar \.ireal-chords \{[^}]*grid-template-columns: repeat\(2, minmax\(0, auto\)\);/);
    assert.match(css, /\.ireal-bar\.is-double-start::before,\s*\.ireal-bar\.is-double-end:not\(\.is-final-bar\)::after \{[^}]*border-inline: 1px solid var\(--paper-ink\);/);
    assert.match(css, /\.ireal-bar\.is-double-start,[^{]*\{[^}]*padding-left: 0\.55rem;/);
    assert.match(css, /\.ireal-bar\.is-double-end:not\(\.is-final-bar\):has\(\+ \.is-double-start\)::after \{ display: none; \}/);
    assert.match(css, /\.ireal-bar\.is-final-bar:not\(\.has-repeat-end\)[^}]*padding-right: 0\.65rem;/);
    assert.match(css, /\.ireal-ending \{[^}]*top: 0\.14rem;\s*left: 0\.22rem;/);
    assert.match(css, /\.ireal-meter \{[^}]*top: 0\.16rem;\s*right: 0\.25rem;/);
  } finally {
    dom.restore();
  }
});

test("an empty rotation still opens when a chart is being previewed", () => {
  const charts = [{ id: "all-blues" }];
  assert.equal(chartScreenIsOpen("all-blues", charts, null), true);
  assert.equal(chartScreenIsOpen(null, charts, null), false);
  assert.equal(chartScreenIsOpen("missing", charts, null), false);
  assert.equal(chartScreenIsOpen(null, charts, { id: "blue-bossa" }), true);
});

test("chart preview and rotation share written metadata, key trigger, scroll hints, and a chart disclosure", () => {
  const dom = installDom();
  try {
    const tune = CHART_LIBRARY.find((chart) => chart.id === "blue-bossa");
    let enrolled = false;
    let keyOpens = 0;
    const prefs = { instrumentId: "trumpet" };
    const chartConcertKey = () => "Ab";
    const { chartKeyLabel } = extractApp(["chartKeyLabel"], { prefs, chartConcertKey, displayKey, getKey, writtenSemitones });
    const view = createChartsView({
      getPrefs: () => prefs,
      getRotationLicks: () => [],
      currentChart: () => tune,
      chartConcertKey,
      chartKeyLabel,
      openChartKeyModal: () => { keyOpens += 1; },
      isChartInRotation: () => enrolled,
      addChartToRotation: () => { enrolled = true; },
      keysByLesson: () => ({}),
      startChartTones: () => {},
      startPracticeApplication: () => {},
      moduleBanner: createHomeView({}).moduleBanner,
      sleeveButton: (node) => {
        const button = document.createElement("button");
        button.className = "sleeve-node";
        button.textContent = node.coverTitle;
        return button;
      },
      openLickPicker: () => {},
      paintPathTrail: () => {},
    });
    view.renderCharts();
    const tree = document.getElementById("chart-tree");
    const add = tree.querySelector("[data-testid=\"add-chart-to-rotation\"]");
    assert.equal(add.textContent, "+Add to My Rotation");
    assert.equal(tree.querySelector(".chord-symbol").textContent, "B♭−7");
    assert.equal(tree.querySelector(".banner-kicker").textContent, "Preview");
    const keyButton = tree.querySelector(".chart-preview-key");
    assert.equal(keyButton.textContent, "B♭ minor");
    assert.equal(keyButton.getAttribute("aria-haspopup"), "dialog");
    assert.equal(keyButton.getAttribute("aria-controls"), "chart-key-modal");
    assert.equal(keyButton.getAttribute("aria-label"), "Change chart key, B♭ minor");
    keyButton.onclick();
    assert.equal(keyOpens, 1);
    assert.equal(tree.querySelector(".chart-preview-meta").textContent, "Kenny Dorham · bossa");
    assert.equal(tree.querySelector(".chart-preview-toggle").textContent, "Hide chart");
    const wrap = tree.querySelector(".chart-preview-grid-wrap");
    const previewGrid = tree.querySelector(".ireal-grid");
    previewGrid.clientHeight = 200;
    previewGrid.scrollHeight = 520;
    previewGrid.scrollTop = 0;
    previewGrid.dispatchEvent({ type: "scroll" });
    assert.equal(wrap.classList.contains("can-scroll-up"), false);
    assert.equal(wrap.classList.contains("can-scroll-down"), true);
    previewGrid.scrollTop = 120;
    previewGrid.dispatchEvent({ type: "scroll" });
    assert.equal(wrap.classList.contains("can-scroll-up"), true);
    assert.equal(wrap.classList.contains("can-scroll-down"), true);
    previewGrid.scrollTop = 320;
    previewGrid.dispatchEvent({ type: "scroll" });
    assert.equal(wrap.classList.contains("can-scroll-up"), true);
    assert.equal(wrap.classList.contains("can-scroll-down"), false);
    assert.ok(tree.querySelector(".lesson-section"));
    add.dispatchEvent({ type: "click" });
    view.renderCharts();
    assert.equal(tree.querySelector("[data-testid=\"add-chart-to-rotation\"]"), null);
    assert.equal(tree.querySelector(".banner-kicker").textContent, "My Rotation");
    const toggle = tree.querySelector(".chart-preview-toggle");
    const grid = tree.querySelector(".ireal-grid");
    assert.equal(toggle.getAttribute("aria-controls"), grid.id);
    assert.equal(toggle.getAttribute("aria-expanded"), "false");
    assert.equal(toggle.textContent, "Show chart");
    assert.equal(grid.hidden, true);
    assert.equal(grid.children.length, 0);
    toggle.onclick();
    assert.equal(toggle.getAttribute("aria-expanded"), "true");
    assert.equal(grid.hidden, false);
    assert.equal(grid.querySelector(".chord-symbol").textContent, "B♭−7");
    assert.ok(tree.querySelector(".sleeve-node"));
    toggle.onclick();
    assert.equal(grid.hidden, true);
  } finally {
    dom.restore();
  }
});

test("adding a previewed corpus chart stores it for offline rotation", () => {
  const saved = [];
  const selected = [];
  let rendered = 0;
  const context = extractApp(["offlineChartViewerId", "rememberChartOffline", "addChartToRotation"], {
    isBuiltInChart: () => false,
    saveChartToOfflineCache: (chart) => { saved.push(chart.id); return true; },
    registerDynamicChart: () => Promise.resolve(),
    practiceUI: {
      getSelected: () => selected,
      setSelected(ids) { selected.splice(0, selected.length, ...ids); },
    },
    lastChartTune: null,
    nav: { tab: "charts", tune: null },
    rememberRotation: () => {},
    writeTabUrl: () => {},
    cloudSettings: { userId: null },
    localStorage: { getItem: () => null, setItem() {} },
    writeStoredJson: () => true,
    MY_CHARTS_KEY: "duojazz.myCharts.v1",
    render: () => { rendered += 1; },
  });
  context.addChartToRotation({ id: "corpus-blues", title: "Corpus Blues", sections: [] });
  assert.deepEqual(saved, ["corpus-blues"]);
  assert.deepEqual(selected, ["corpus-blues"]);
  assert.equal(context.nav.tune, "corpus-blues");
  assert.equal(rendered, 1);
});

test("browse charts stays windowed, searchable, and tappable before the full list is mounted", async () => {
  const dom = installDom();
  try {
    const charts = Array.from({ length: 1461 }, (_, index) => {
      const number = String(index).padStart(4, "0");
      if (index === 80) {
        return {
          id: "search-me",
          title: "Search Target",
          composer: "Shorter",
          style: "waltz",
          key: "A",
          keyQuality: "minor",
          sections: [],
        };
      }
      return {
        id: `tune-${number}`,
        title: `Tune ${number}`,
        composer: "Composer",
        style: "swing",
        key: "C",
        keyQuality: "major",
        haystack: `tune ${number} composer swing c`,
        sections: [],
      };
    });
    const picks = [];
    const enrolled = [];
    let release;
    const pending = new Promise((resolve) => { release = resolve; });
    const picker = setupLibraryPicker({
      modules: [{ id: "chord-tones", name: "Chord Tones", foundation: true }, { id: "alpha", name: "Alpha Lick" }, { id: "beta", name: "Beta Lick" }],
      charts: [{ id: "saved-blues", title: "Saved Blues", composer: "Dorham", style: "bossa", keyQuality: "minor" }],
      getRotation: (type) => (type === "charts" ? ["tune-0000"] : ["beta"]),
      getProgress: () => ({}),
      onEnrollment: (type, id, selected, item) => { if (selected) enrolled.push([type, id, item.title]); },
      onPick: (type, id, options) => picks.push([type, id, options.preview]),
      currentId: () => null,
      chartKeyLabel: (chart) => `${chart.key ?? "C"} ${chart.keyQuality === "major" ? "major" : "minor"}`,
      engravePreview: async () => {},
      previewAudio: libraryAudio(),
      loadBrowseCharts: () => pending,
    });
    dom.list.clientHeight = 640;
    picker.open("charts", { browse: true });
    assert.equal(dom.count.hidden, false);
    assert.equal(dom.count.textContent, "Loading charts…");
    assert.equal(dom.search.closest("label").hidden, false);
    release({ charts });
    await pending;
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
    assert.equal(dom.count.textContent, "1,461 charts");
    const css = await readFile(new URL("../css/hig.css", import.meta.url), "utf8");
    assert.match(css, /#library-chart-count \{[^}]*\sheight: [\d.]+rem;/);
    const windowed = dom.list.querySelectorAll(".library-chart-row");
    assert.equal(dom.list.querySelector(".library-added-section"), null);
    assert.equal(dom.list.querySelectorAll(".library-chart-spacer").length, 2);
    assert.ok(windowed.length >= 20 && windowed.length <= 45);
    assert.equal(windowed[0].querySelector(".library-chart-open").getAttribute("aria-label"), "Open Tune 0000");
    assert.match(windowed[1].textContent, /Add/);
    dom.flushObservers();
    assert.equal(dom.list.querySelectorAll(".library-chart-row").length, windowed.length);
    dom.list.scrollTop = 1460 * 64;
    dom.list.dispatchEvent({ type: "scroll" });
    const bottom = [...dom.list.querySelectorAll(".library-chart-row")];
    assert.ok(bottom.length <= 60);
    assert.ok(bottom.length >= 20);
    assert.match(bottom.at(-1).textContent, /Tune 1460/);
    dom.list.scrollTop = 0;

    dom.search.value = "composer";
    dom.search.dispatchEvent({ type: "input" });
    assert.equal(dom.count.textContent, "1,460 matches");
    dom.search.value = "shorter";
    dom.search.dispatchEvent({ type: "input" });
    assert.equal(dom.count.textContent, "1 match");
    const found = dom.list.querySelector(".library-chart-open");
    assert.equal(found.getAttribute("aria-label"), "Preview Search Target");
    found.onclick();
    assert.deepEqual(picks, [["charts", "search-me", true]]);

    dom.search.value = "waltz";
    dom.search.dispatchEvent({ type: "input" });
    assert.equal(dom.list.querySelectorAll(".library-chart-row").length, 1);
    dom.search.value = "minor";
    dom.search.dispatchEvent({ type: "input" });
    assert.equal(dom.list.querySelector(".library-chart-open").getAttribute("aria-label"), "Preview Search Target");
    dom.list.querySelector(".library-action-primary").onclick();
    assert.deepEqual(enrolled, [["charts", "search-me", "Search Target"]]);
  } finally {
    dom.restore();
  }
});

test("browse charts keeps the dialog usable when the catalog cannot load", async () => {
  const dom = installDom();
  try {
    const picker = setupLibraryPicker({
      modules: [{ id: "chord-tones", name: "Chord Tones", foundation: true }],
      charts: [
        { id: "blue-bossa", title: "Blue Bossa", composer: "Kenny Dorham", style: "bossa", keyQuality: "minor", haystack: "blue bossa kenny dorham bossa" },
        { id: "saved-waltz", title: "Saved Waltz", composer: "Shorter", style: "waltz", keyQuality: "major", haystack: "saved waltz shorter waltz" },
      ],
      getRotation: () => ["blue-bossa"],
      getProgress: () => ({}),
      onEnrollment: () => {},
      onPick: () => {},
      currentId: () => "blue-bossa",
      chartKeyLabel: () => "C minor",
      engravePreview: async () => {},
      previewAudio: libraryAudio(),
      loadBrowseCharts: () => Promise.reject(new Error("offline")),
    });
    picker.open("charts", { browse: true });
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
    assert.equal(dom.dialog.open, true);
    assert.equal(dom.count.textContent, "Offline · showing 2 saved charts");
    assert.match(dom.list.textContent, /Blue Bossa/);
    assert.match(dom.list.textContent, /Saved Waltz/);
    assert.equal(dom.search.closest("label").hidden, false);
    dom.search.value = "shorter";
    dom.search.dispatchEvent({ type: "input" });
    assert.match(dom.list.textContent, /Saved Waltz/);
    assert.doesNotMatch(dom.list.textContent, /Blue Bossa/);
  } finally {
    dom.restore();
  }
});

test("chart search matches a transposed key label and the concert key text", async () => {
  const dom = installDom();
  try {
    const picker = setupLibraryPicker({
      modules: [{ id: "chord-tones", name: "Chord Tones", foundation: true }],
      charts: [],
      getRotation: () => [],
      getProgress: () => ({}),
      onEnrollment: () => {},
      onPick: () => {},
      currentId: () => null,
      chartKeyLabel: (chart) => chart.writtenLabel,
      engravePreview: async () => {},
      previewAudio: libraryAudio(),
      loadBrowseCharts: async () => ({
        charts: [
          {
            id: "a-blossom-fell",
            title: "A Blossom Fell",
            composer: "Barnes-Cornelius",
            haystack: "a blossom fell barnes-cornelius ballad bb b♭ major",
            writtenLabel: "C major",
          },
          { id: "other", title: "Other Tune", haystack: "other tune", writtenLabel: "F major" },
        ],
      }),
    });
    picker.open("charts", { browse: true });
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
    dom.search.value = "Bb";
    dom.search.dispatchEvent({ type: "input" });
    assert.match(dom.list.textContent, /A Blossom Fell/);
    assert.doesNotMatch(dom.list.textContent, /Other Tune/);
    dom.search.value = "C major";
    dom.search.dispatchEvent({ type: "input" });
    assert.match(dom.list.textContent, /A Blossom Fell/);
    assert.doesNotMatch(dom.list.textContent, /Other Tune/);
  } finally {
    dom.restore();
  }
});

test("browse charts retries a failed catalog load when browse is opened again", async () => {
  const dom = installDom();
  try {
    let calls = 0;
    const picker = setupLibraryPicker({
      modules: [{ id: "chord-tones", name: "Chord Tones", foundation: true }],
      charts: [{ id: "blue-bossa", title: "Blue Bossa", composer: "Kenny Dorham", haystack: "blue bossa" }],
      getRotation: () => ["blue-bossa"],
      getProgress: () => ({}),
      onEnrollment: () => {},
      onPick: () => {},
      currentId: () => "blue-bossa",
      chartKeyLabel: () => "C minor",
      engravePreview: async () => {},
      previewAudio: libraryAudio(),
      loadBrowseCharts: () => {
        calls += 1;
        return Promise.reject(new Error("offline"));
      },
    });
    picker.open("charts", { browse: true });
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
    assert.equal(calls, 1);
    assert.equal(dom.count.textContent, "Offline · showing 1 saved chart");
    picker.open("charts", { browse: true });
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
    assert.equal(calls, 2);
    dom.dialog.querySelector('[data-library-tab="licks"]').onclick();
    dom.dialog.querySelector('[data-library-tab="charts"]').onclick();
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
    assert.equal(calls, 3);
  } finally {
    dom.restore();
  }
});

test("a newer chart navigation ignores a stale preview and preview resolve does not cache", async () => {
  const events = [];
  const context = extractApp(["bumpChartNav", "openResolvedChart", "ensureChartReady"], {
    chartById: () => null,
    chartLoads: new Map(),
    resolveChartById: (id, options) => {
      events.push(["resolve", id, options ?? null]);
      return Promise.resolve({ id, title: "Preview" });
    },
    selectTab(tab, options) {
      events.push(["select", tab, options?.tune]);
    },
    els: {
      charts: { querySelector: () => ({ focus() { events.push("focus"); } }) },
      quickView: { open: false },
    },
  });
  const stale = context.bumpChartNav();
  context.bumpChartNav();
  assert.equal(context.openResolvedChart("stale-chart", stale), false);
  assert.deepEqual(events, []);
  const current = context.bumpChartNav();
  assert.equal(context.openResolvedChart("fresh-chart", current), true);
  assert.deepEqual(events, [["select", "charts", "fresh-chart"], "focus"]);
  const chart = await context.ensureChartReady("preview-only");
  assert.equal(chart.id, "preview-only");
  assert.deepEqual(events.at(-1), ["resolve", "preview-only", null]);
});

test("minor chart labels stay singular and home key names are kept", () => {
  const context = extractApp(["chartKeyStorageKey", "chartConcertKey", "chartKeyLabel"], {
    prefs: { instrumentId: "piano" },
    cloudSettings: { userId: "guest" },
    unsavedChartKeys: new Map(),
    localStorage: { getItem: () => null },
    TWELVE_KEY_IDS,
    getKey,
    displayKey,
    writtenSemitones,
  });
  assert.equal(context.chartKeyLabel({ id: "miles", key: "E", keyQuality: "minor" }), "E minor");
  assert.equal(context.chartKeyLabel({ id: "blues", key: "A", keyQuality: "minor" }), "A minor");
  assert.equal(context.chartKeyLabel({ id: "mr-day", key: "F#", keyQuality: "major", keyName: "F♯ major" }), "F♯ major");
  assert.equal(context.chartKeyLabel({ id: "blossom", key: "Bb", keyQuality: "major" }), "B♭ major");
  assert.doesNotMatch(context.chartKeyLabel({ id: "miles", key: "E", keyQuality: "minor" }), /Em minor|Am minor/);
  context.prefs = { instrumentId: "trumpet" };
  assert.equal(context.chartKeyLabel({ id: "blossom", key: "Bb", keyQuality: "major", keyName: "B♭ major" }), "C major");
  context.prefs = { instrumentId: "bass" };
  assert.equal(context.chartKeyLabel({ id: "mr-day", key: "F#", keyQuality: "major", keyName: "F♯ major" }), "F♯ major");
});

test("switching library tabs or closing browse marks a newer navigation", () => {
  const dom = installDom();
  try {
    const marks = [];
    const picker = setupLibraryPicker({
      modules: [{ id: "chord-tones", name: "Chord Tones", foundation: true }, { id: "alpha", name: "Alpha Lick" }],
      charts: [{ id: "blue-bossa", title: "Blue Bossa" }],
      getRotation: () => [],
      getProgress: () => ({}),
      onEnrollment: () => {},
      onPick: () => {},
      currentId: () => null,
      chartKeyLabel: () => "C minor",
      engravePreview: async () => {},
      previewAudio: libraryAudio(),
      loadBrowseCharts: () => new Promise(() => {}),
      onNavigation: () => marks.push("nav"),
    });
    picker.open("charts", { browse: true });
    assert.equal(marks.length, 1);
    dom.dialog.querySelector('[data-library-tab="licks"]').onclick();
    assert.equal(marks.length, 2);
    dom.dialog.close();
    assert.equal(marks.length, 3);
  } finally {
    dom.restore();
  }
});

test("picking a chart does not navigate when close fires after openItem, and dismiss still does", () => {
  const dom = installDom();
  try {
    const marks = [];
    const picks = [];
    const queuedCloses = [];
    dom.dialog.close = () => {
      dom.dialog.open = false;
      queuedCloses.push(() => dom.dialog.dispatchEvent({ type: "close", target: dom.dialog }));
    };
    const picker = setupLibraryPicker({
      modules: [{ id: "chord-tones", name: "Chord Tones", foundation: true }],
      charts: [{ id: "blue-bossa", title: "Blue Bossa", composer: "Kenny Dorham" }],
      getRotation: () => ["blue-bossa"],
      getProgress: () => ({}),
      onEnrollment: () => {},
      onPick: (type, id) => picks.push([type, id]),
      currentId: () => "blue-bossa",
      chartKeyLabel: () => "C minor",
      engravePreview: async () => {},
      previewAudio: libraryAudio(),
      onNavigation: () => marks.push("nav"),
    });
    picker.open("charts");
    assert.deepEqual(marks, ["nav"]);
    dom.list.querySelector(".module-sheet-row").onclick();
    assert.deepEqual(picks, [["charts", "blue-bossa"]]);
    assert.equal(queuedCloses.length, 1);
    assert.deepEqual(marks, ["nav"]);
    queuedCloses.shift()();
    assert.deepEqual(marks, ["nav"]);

    dom.dialog.open = true;
    dom.dialog.close();
    queuedCloses.shift()();
    assert.deepEqual(marks, ["nav", "nav"]);
  } finally {
    dom.restore();
  }
});

test("previewing an unenrolled chart does not write last rotation", () => {
  const stored = new Map();
  const selected = ["blue-bossa"];
  const urls = [];
  let context;
  context = extractApp(["lastRotationKey", "rememberRotation", "selectTab", "addChartToRotation"], {
    LAST_ROTATION_KEY: "duojazz.lastRotation.v1",
    MY_CHARTS_KEY: "duojazz.myCharts.v1",
    CHART_LIBRARY,
    hasLaunchLink: false,
    practiceUI: {
      getSelected: () => selected,
      setSelected(ids) { selected.splice(0, selected.length, ...ids); },
    },
    nav: { tab: "licks", tune: null },
    lastChartTune: "blue-bossa",
    cloudSettings: {
      userId: null,
      set() { throw new Error("preview saved a chart selection"); },
    },
    saveTabScroll() {},
    restoreTabScroll() {},
    writeTabUrl() { urls.push({ ...context.nav }); },
    writeStoredJson(key, value) {
      stored.set(key, JSON.parse(JSON.stringify(value)));
      return true;
    },
    rememberChartOffline() {},
    registerDynamicChart: () => Promise.resolve(),
    render() {},
    openSettings() {},
  });
  context.selectTab("charts", { tune: "502-blues" });
  assert.equal(context.nav.tab, "charts");
  assert.equal(context.nav.tune, "502-blues");
  assert.equal(context.lastChartTune, "blue-bossa");
  assert.equal(urls.length, 1);
  assert.equal(urls[0].tab, "charts");
  assert.equal(urls[0].tune, "502-blues");
  assert.equal(stored.has("duojazz.lastRotation.v1"), false);

  context.selectTab("charts", { tune: "blue-bossa" });
  assert.equal(context.lastChartTune, "blue-bossa");
  assert.deepEqual(stored.get("duojazz.lastRotation.v1"), { tab: "charts", tune: "blue-bossa" });

  context.addChartToRotation({ id: "502-blues", title: "502 Blues", sections: [] });
  assert.equal(context.lastChartTune, "502-blues");
  assert.equal(context.nav.tune, "502-blues");
  assert.equal(stored.get("duojazz.lastRotation.v1").tune, "502-blues");
  assert.deepEqual(selected, ["blue-bossa", "502-blues"]);
});

test("ensureChartsReady caches only for the originating viewer and current enrollment", async () => {
  const saved = [];
  const loads = [];
  const selected = ["switched-chart"];
  const cloudSettings = { userId: "account-a" };
  const context = extractApp(["offlineChartViewerId", "rememberChartOffline", "ensureChartReady", "ensureChartsReady"], {
    cloudSettings,
    chartById: () => null,
    chartLoads: new Map(),
    isBuiltInChart: () => false,
    practiceUI: { getSelected: () => selected },
    els: { quickView: { open: false } },
    libraryPicker: { render() {} },
    render() {},
    saveChartToOfflineCache(chart, options) {
      saved.push({ id: chart.id, viewerId: options.viewerId, storage: options.storage });
      return true;
    },
    resolveChartById(id) {
      return new Promise((resolve) => { loads.push({ id, resolve }); });
    },
  });
  async function settle() {
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  }

  context.ensureChartsReady(["switched-chart"], { cacheIds: ["switched-chart"] });
  cloudSettings.userId = "account-b";
  loads[0].resolve({ id: "switched-chart", title: "Switched" });
  await settle();
  assert.deepEqual(saved, []);

  cloudSettings.userId = "account-a";
  selected.splice(0, selected.length, "removed-chart");
  context.ensureChartsReady(["removed-chart"], { cacheIds: ["removed-chart"] });
  selected.splice(0, selected.length);
  loads[1].resolve({ id: "removed-chart", title: "Removed" });
  await settle();
  assert.deepEqual(saved, []);

  selected.splice(0, selected.length, "kept-chart");
  context.ensureChartsReady(["kept-chart"], { cacheIds: ["kept-chart"] });
  loads[2].resolve({ id: "kept-chart", title: "Kept" });
  await settle();
  assert.deepEqual(saved, [{ id: "kept-chart", viewerId: "account-a", storage: undefined }]);
});

test("timed chart position uses real bar starts on 3/4 charts", async () => {
  const { COMPILED_TUNES } = await import("../catalog/ireal-tunes.js");
  const blues = COMPILED_TUNES.find((tune) => tune.title === "502 Blues");
  const built = buildChartChordToneModule(blues);
  const timed = built.lessons.find((lesson) => lesson.chartTimed);
  const form = built.forms[timed.applicationId];
  const starts = formBarStarts(form);
  assert.equal(starts.length, 20);
  assert.equal(starts[1].start, 3);

  const dom = installDom();
  try {
    const position = dom.document.createElement("p");
    position.id = "timed-chart-position";
    const progress = dom.document.createElement("progress");
    progress.id = "timed-chart-progress";
    const context = extractApp(["isTimedChart", "renderTimedPosition"], {
      session: { lessonId: timed.id },
      timedRunActive: false,
      document: dom.document,
      lessonById(id) {
        return built.lessons.find((lesson) => lesson.id === id) ?? lessonById(id);
      },
      formForApplication(id) {
        return built.forms[id] ?? formForApplication(id);
      },
      formBarStarts,
      formBeatsFor(id) {
        if (!built.forms[id]) return formBeatsFor(id);
        const rows = formBarStarts(built.forms[id]);
        const last = rows.at(-1);
        return last ? last.start + last.beats : 0;
      },
    });
    context.renderTimedPosition({ playing: false, beats: 0, inCountIn: false });
    assert.equal(position.textContent, "20 bars · one complete run");

    context.timedRunActive = true;
    context.renderTimedPosition({ playing: true, beats: 3, inCountIn: false });
    assert.equal(position.textContent, "Bar 2 of 20 · Beat 1");
    assert.equal(progress.value, 3 / 60);

    context.session = { lessonId: "tones-chart-blue-bossa-timed-master" };
    context.timedRunActive = false;
    context.renderTimedPosition({ playing: false, beats: 0, inCountIn: false });
    assert.equal(position.textContent, "16 bars · one complete run");
    context.timedRunActive = true;
    context.renderTimedPosition({ playing: true, beats: 4, inCountIn: false });
    assert.equal(position.textContent, "Bar 2 of 16 · Beat 1");
  } finally {
    dom.restore();
  }
});

test("offline chart helpers do not evaluate localStorage at the call site", () => {
  assert.equal(appSource.includes("storage: localStorage"), false);
});

test("wrap-up chart-integration and chart-tones actions guard lastRotation against unenrolled previews", () => {
  const integrationBlock = appSource.slice(
    appSource.indexOf('if (next.kind === "chart-integration")'),
    appSource.indexOf('if (next.kind === "explore-charts")'),
  );
  assert.match(integrationBlock, /practiceUI\.getSelected\(\)\.includes\(next\.chartId\)/);
  const tonesBlock = appSource.slice(
    appSource.indexOf('if (next.kind === "chart-tones")'),
    appSource.indexOf('if (next.kind === "chart-integration")'),
  );
  assert.match(tonesBlock, /practiceUI\.getSelected\(\)\.includes\(next\.chartId\)/);
});

test("explore licks still separates added licks from the available list", () => {
  const dom = installDom();
  try {
    const picker = setupLibraryPicker({
      modules: [
        { id: "scales", name: "Scales", foundation: true },
        { id: "chord-tones", name: "Chord Tones", foundation: true },
        { id: "alpha", name: "Alpha Lick" },
        { id: "beta", name: "Beta Lick" },
      ],
      charts: [],
      getRotation: (type) => (type === "charts" ? [] : ["scales", "chord-tones", "beta"]),
      getProgress: () => ({}),
      onEnrollment: () => {},
      onPick: () => {},
      currentId: () => "beta",
      chartKeyLabel: () => "",
      engravePreview: async () => {},
      previewAudio: libraryAudio(),
    });
    picker.open("licks");
    assert.equal(dom.list.querySelector('[aria-label="Remove Scales"]'), null);
    assert.equal(dom.list.querySelector('[aria-label="Remove Chord Tones"]'), null);
    picker.open("licks", { browse: true });
    assert.equal(dom.list.textContent.includes("Scales"), false);
    assert.equal(dom.list.textContent.includes("Chord Tones"), false);
    dom.search.value = "lick";
    dom.search.dispatchEvent({ type: "input" });
    const added = dom.list.querySelector(".library-added-section");
    assert.equal(added.hidden, false);
    assert.match(added.textContent, /Beta Lick/);
    assert.match(dom.list.textContent, /Alpha Lick/);
  } finally {
    dom.restore();
  }
});

test("openChartKeyModal transposes and resets charts directly from the Charts screen", () => {
  const dom = installDom();
  try {
    const chart = CHART_LIBRARY.find((item) => item.id === "blue-bossa");
    const chartKeyOptions = dom.document.createElement("div");
    const chartKeyReset = dom.document.createElement("button");
    const chartKeyModal = dom.document.createElement("dialog");
    const chartsScreen = dom.document.createElement("section");
    chartsScreen.hidden = false;
    let savedKey = chart.key;
    let renders = 0;
    let closes = 0;
    const context = extractApp(["openChartKeyModal"], {
      document: dom.document,
      session: null,
      els: {
        charts: chartsScreen,
        chartKeyOptions,
        chartKeyReset,
        chartKeyModal,
      },
      nav: { tune: chart.id },
      CHART_LIBRARY: [chart],
      prefs: { instrumentId: "piano" },
      chartScreenIsOpen,
      rotationChart: () => null,
      currentChart: () => chart,
      chartConcertKey: () => savedKey,
      saveChartConcertKey: (_c, keyId) => { savedKey = keyId; },
      chartKeyChoices,
      fillMusicLabel,
      getKey,
      transposeToneKey,
      closeSheet: (dialog) => { closes += 1; dialog.close(); },
      render: () => { renders += 1; },
    });

    context.openChartKeyModal();
    assert.equal(chartKeyModal.open, true);
    assert.equal(chartKeyReset.disabled, true);
    const chips = chartKeyOptions.querySelectorAll(".chip");
    assert.equal(chips.length, 12);
    const active = chips.find((chip) => chip.getAttribute("aria-pressed") === "true");
    assert.equal(active.textContent, "Cm");

    const dmChip = chips.find((chip) => chip.textContent === "Dm");
    dmChip.dispatchEvent({ type: "click" });
    assert.equal(savedKey, "D");
    assert.equal(renders, 1);
    assert.equal(closes, 1);
    assert.equal(chartKeyModal.open, false);

    context.openChartKeyModal();
    assert.equal(chartKeyReset.disabled, false);
    chartKeyReset.onclick();
    assert.equal(getKey(savedKey).pc, getKey(chart.key).pc);
    assert.equal(renders, 2);
    assert.equal(closes, 2);
  } finally {
    dom.restore();
  }
});

test("browse charts labels enrolled rows Open and unenrolled rows Preview", async () => {
  const dom = installDom();
  try {
    const picker = setupLibraryPicker({
      modules: [{ id: "chord-tones", name: "Chord Tones", foundation: true }],
      charts: [
        { id: "blue-bossa", title: "Blue Bossa", composer: "Kenny Dorham" },
        { id: "all-blues", title: "All Blues", composer: "Miles Davis" },
      ],
      loadBrowseCharts: async () => ({
        charts: [
          { id: "blue-bossa", title: "Blue Bossa", composer: "Kenny Dorham" },
          { id: "all-blues", title: "All Blues", composer: "Miles Davis" },
        ],
      }),
      getRotation: () => ["blue-bossa"],
      getProgress: () => ({}),
      onEnrollment: () => {},
      onPick: () => {},
      currentId: () => "blue-bossa",
      chartKeyLabel: () => "C minor",
      engravePreview: async () => {},
      previewAudio: libraryAudio(),
    });
    picker.open("charts", { browse: true });
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
    const buttons = dom.list.querySelectorAll(".library-chart-open");
    assert.equal(buttons[0].getAttribute("aria-label"), "Open Blue Bossa");
    assert.equal(buttons[1].getAttribute("aria-label"), "Preview All Blues");
  } finally {
    dom.restore();
  }
});

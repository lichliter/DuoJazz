#!/usr/bin/env node
/**
 * Coverage of catalog/ireal-tunes.js COMPILED_TUNES against every practice variant.
 * Opt-in: the live app does not import this file.
 *
 *   node tools/catalog-coverage.mjs
 *   node tools/catalog-coverage.mjs --json --out coverage.json
 *   node tools/catalog-coverage.mjs --catalog tools/fixtures/compiled-tunes-sample.js
 */

import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { collectPracticeDefinitions, formatCoverageReport } from "./catalog-match.mjs";

function parseArgs(argv) {
  const opts = {
    catalog: null,
    json: false,
    out: null,
    full: false,
    examples: 3,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg === "--json") opts.json = true;
    else if (arg === "--full") opts.full = true;
    else if (arg === "--catalog") opts.catalog = argv[++index];
    else if (arg.startsWith("--catalog=")) opts.catalog = arg.slice("--catalog=".length);
    else if (arg === "--out") opts.out = argv[++index];
    else if (arg.startsWith("--out=")) opts.out = arg.slice("--out=".length);
    else if (arg === "--examples") opts.examples = Number(argv[++index]);
    else if (arg.startsWith("--examples=")) opts.examples = Number(arg.slice("--examples=".length));
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (opts.catalog != null && !opts.catalog) throw new Error("--catalog needs a path");
  if (opts.out != null && !opts.out) throw new Error("--out needs a path");
  if (!Number.isInteger(opts.examples) || opts.examples < 0) throw new Error("--examples needs a non-negative integer");
  return opts;
}

function helpText() {
  return `Usage: node tools/catalog-coverage.mjs [options]

Scan catalog/ireal-tunes.js named export COMPILED_TUNES against every workbook,
extended, custom, and classic lick variant. Prints each lick, including those
with no placement. Without --full, stored placements are capped by --examples
and the counts still include every placement. --full keeps every placement.
Exit 2 when the catalog module is missing. Exit 0 when the
scan finishes, even if every lick is unmatched.

Options:
  --catalog <path>   Module exporting COMPILED_TUNES (default catalog/ireal-tunes.js)
  --json             Print the report as JSON
  --out <path>       Write the JSON report to a file
  --examples <n>     Placements to keep when --full is off, and rejection examples either way (default 3)
  --full             Keep and print every placement. Matches are not capped at --examples. Rejection examples stay at --examples.
  --help

Each tune needs 4/4 bars of chords with intervalFromTonic (or root), quality,
and durationBeats. Quality ids are the app's canonical names (minor7, dominant7alt).
Raw chord symbols are rejected instead of aliased.`;
}

function isMissingModule(error) {
  return error?.code === "ERR_MODULE_NOT_FOUND" || error?.cause?.code === "ERR_MODULE_NOT_FOUND";
}

async function importOptional(fileUrl) {
  try {
    return await import(fileUrl);
  } catch (error) {
    if (isMissingModule(error)) return null;
    throw error;
  }
}

export async function loadCoverageInputs(catalogPath) {
  const catalogUrl = pathToFileURL(catalogPath);
  if (!existsSync(catalogPath)) {
    const error = new Error(`Catalog module not found: ${catalogPath}\nExpected a named export COMPILED_TUNES. No fallback catalog was scanned.`);
    error.code = "MISSING_CATALOG";
    throw error;
  }
  let catalog;
  try {
    catalog = await import(catalogUrl);
  } catch (error) {
    if (isMissingModule(error)) {
      const missing = new Error(`Catalog module not found: ${catalogPath}\nExpected a named export COMPILED_TUNES. No fallback catalog was scanned.`);
      missing.code = "MISSING_CATALOG";
      throw missing;
    }
    throw error;
  }
  if (!Array.isArray(catalog.COMPILED_TUNES)) {
    throw new Error(`${catalogPath} must export COMPILED_TUNES as an array`);
  }
  const [{ LICKS, FRAGMENTS }, { CUSTOM_LICKS }, classic] = await Promise.all([
    import(new URL("../js/registry.js", import.meta.url)),
    import(new URL("../js/licks/custom-licks.js", import.meta.url)),
    importOptional(new URL("../js/licks/classic-vocabulary.js", import.meta.url)),
  ]);
  const classicEntries = classic?.CLASSIC_LICKS ?? [];
  if (classic && !Array.isArray(classic.CLASSIC_LICKS)) {
    throw new Error("js/licks/classic-vocabulary.js must export CLASSIC_LICKS as an array");
  }
  const collected = collectPracticeDefinitions({
    licks: LICKS,
    fragments: FRAGMENTS,
    customEntries: CUSTOM_LICKS,
    classicEntries,
  });
  return { tunes: catalog.COMPILED_TUNES, ...collected, classicLoaded: Boolean(classic) };
}

export async function runCoverage(argv = process.argv.slice(2), { stdout = console.log, stderr = console.error } = {}) {
  const opts = parseArgs(argv);
  if (opts.help) {
    stdout(helpText());
    return { exitCode: 0, report: null };
  }
  const catalogPath = path.resolve(opts.catalog ?? fileURLToPath(new URL("../catalog/ireal-tunes.js", import.meta.url)));
  let inputs;
  try {
    inputs = await loadCoverageInputs(catalogPath);
  } catch (error) {
    stderr(error.message ?? String(error));
    return { exitCode: error.code === "MISSING_CATALOG" ? 2 : 1, report: null };
  }
  const { scanCatalogCoverage } = await import("../js/application-harmony.js");
  const report = await scanCatalogCoverage({
    tunes: inputs.tunes,
    definitions: inputs.definitions,
    licks: inputs.licks,
    exampleLimit: opts.examples,
    matchLimit: opts.full ? null : opts.examples,
  });
  report.catalogPath = catalogPath;
  report.classicLicksLoaded = inputs.classicLoaded;
  if (opts.out) await writeFile(opts.out, `${JSON.stringify(report, null, 2)}\n`);
  if (opts.json) stdout(JSON.stringify(report, null, 2));
  else stdout(formatCoverageReport(report, { placementLimit: opts.full ? null : opts.examples }));
  return { exitCode: 0, report };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    const { exitCode } = await runCoverage();
    process.exitCode = exitCode;
  } catch (error) {
    console.error(error?.message ?? String(error));
    process.exitCode = 1;
  }
}

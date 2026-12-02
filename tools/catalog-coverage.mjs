#!/usr/bin/env node
/**
 * Coverage of catalog/ireal-tunes.js COMPILED_TUNES against every practice variant.
 * Opt-in: the live app does not import this file.
 *
 *   node tools/catalog-coverage.mjs
 *   node tools/catalog-coverage.mjs --json --out coverage.json
 *   node tools/catalog-coverage.mjs --catalog tools/fixtures/compiled-tunes-sample.js
 */

import { createWriteStream, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { collectPracticeDefinitions, formatCoverageReport } from "./catalog-match.mjs";

const JSON_CHUNK = 64 * 1024;
const JSON_SINGLE_CALL = 256 * 1024 * 1024;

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

function bufferedSink(push, limit = JSON_CHUNK) {
  let parts = [];
  let size = 0;
  const flush = async (force) => {
    if (!size || (!force && size < limit)) return;
    const payload = parts.length === 1 ? parts[0] : parts.join("");
    parts = [];
    size = 0;
    await push(payload);
  };
  return {
    async write(chunk) {
      if (!chunk) return;
      parts.push(chunk);
      size += chunk.length;
      if (size >= limit) await flush(true);
    },
    flush: () => flush(true),
  };
}

function jsonKeys(value) {
  const keys = [];
  for (const key of Object.keys(value)) {
    const item = value[key];
    if (item === undefined || typeof item === "function" || typeof item === "symbol") continue;
    keys.push(key);
  }
  return keys;
}

/** Pretty JSON identical to JSON.stringify(value, null, 2), written in chunks. */
export async function writeFormattedJson(sink, value, depth = 0) {
  if (value && typeof value.toJSON === "function") {
    const replaced = value.toJSON();
    if (replaced !== value) return writeFormattedJson(sink, replaced, depth);
  }
  if (value === null) {
    await sink.write("null");
    return;
  }
  const type = typeof value;
  if (type === "string" || type === "number" || type === "boolean") {
    await sink.write(JSON.stringify(value));
    return;
  }
  if (type === "bigint") throw new TypeError("Do not know how to serialize a BigInt");
  if (Array.isArray(value)) {
    if (value.length === 0) {
      await sink.write("[]");
      return;
    }
    const pad = "  ".repeat(depth);
    const inner = "  ".repeat(depth + 1);
    await sink.write("[\n");
    for (let index = 0; index < value.length; index += 1) {
      if (index) await sink.write(",\n");
      await sink.write(inner);
      const item = value[index];
      if (item === undefined || typeof item === "function" || typeof item === "symbol") await sink.write("null");
      else await writeFormattedJson(sink, item, depth + 1);
    }
    await sink.write(`\n${pad}]`);
    return;
  }
  if (type === "object") {
    const keys = jsonKeys(value);
    if (keys.length === 0) {
      await sink.write("{}");
      return;
    }
    const pad = "  ".repeat(depth);
    const inner = "  ".repeat(depth + 1);
    await sink.write("{\n");
    for (let index = 0; index < keys.length; index += 1) {
      if (index) await sink.write(",\n");
      await sink.write(inner);
      await sink.write(JSON.stringify(keys[index]));
      await sink.write(": ");
      await writeFormattedJson(sink, value[keys[index]], depth + 1);
    }
    await sink.write(`\n${pad}}`);
    return;
  }
  await sink.write("null");
}

function openStreamWriter(stream) {
  let failed = null;
  const onError = (error) => {
    failed = error;
  };
  stream.on("error", onError);
  const write = (chunk) => new Promise((resolve, reject) => {
    if (!chunk) {
      resolve();
      return;
    }
    if (failed) {
      reject(failed);
      return;
    }
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      stream.off("error", onWriteError);
      stream.off("drain", onDrain);
      if (error) reject(error);
      else resolve();
    };
    const onWriteError = (error) => finish(error);
    const onDrain = () => finish();
    stream.once("error", onWriteError);
    let accepted = false;
    try {
      accepted = stream.write(chunk);
    } catch (error) {
      finish(error);
      return;
    }
    if (settled) return;
    if (accepted) finish();
    else stream.once("drain", onDrain);
  });
  const close = () => new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      stream.off("error", onFinishError);
      if (error) reject(error);
      else resolve();
    };
    const onFinishError = (error) => finish(error);
    stream.once("error", onFinishError);
    stream.end(() => finish());
  });
  return {
    write,
    close,
    failed: () => failed,
    detach: () => stream.off("error", onError),
  };
}

async function streamFormattedJson(stream, value, { close = false, trailingNewline = false } = {}) {
  const writer = openStreamWriter(stream);
  try {
    const sink = bufferedSink(writer.write);
    await writeFormattedJson(sink, value);
    if (trailingNewline) await sink.write("\n");
    await sink.flush();
    if (writer.failed()) throw writer.failed();
    if (close) await writer.close();
  } catch (error) {
    if (close) stream.destroy();
    throw error;
  } finally {
    writer.detach();
  }
}

async function writeJsonFile(filePath, value) {
  const stream = createWriteStream(filePath);
  await streamFormattedJson(stream, value, { close: true, trailingNewline: true });
}

async function emitJson(stdout, value) {
  if (stdout == null || stdout === console.log) {
    await streamFormattedJson(process.stdout, value, { trailingNewline: true });
    return;
  }
  if (typeof stdout.write === "function" && typeof stdout !== "function") {
    await streamFormattedJson(stdout, value, { trailingNewline: true });
    return;
  }
  if (typeof stdout !== "function") throw new TypeError("stdout must be a function or a writable stream");
  const parts = [];
  let total = 0;
  let streaming = false;
  const sink = bufferedSink(async (chunk) => {
    if (streaming) {
      stdout(chunk);
      return;
    }
    if (total + chunk.length > JSON_SINGLE_CALL) {
      streaming = true;
      for (const part of parts) stdout(part);
      parts.length = 0;
      stdout(chunk);
      return;
    }
    parts.push(chunk);
    total += chunk.length;
  });
  await writeFormattedJson(sink, value);
  await sink.flush();
  if (!streaming) stdout(parts.join(""));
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
  if (opts.out) await writeJsonFile(opts.out, report);
  if (opts.json) await emitJson(stdout, report);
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

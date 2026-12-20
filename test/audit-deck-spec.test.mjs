import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const root = resolve(import.meta.dirname, "..");
const deckSpec = resolve(root, "decks/rag-vector-graph/deck-spec.json");

function composition(elements) {
  return {
    bands: [{ band: 5, lane: "composed", surfaceColor: "#ffffff", elements }],
  };
}

function drawingLine(id) {
  return {
    id,
    type: "line",
    x: 0.1,
    y: 0.2,
    width: 0.2,
    height: 0.1,
    points: [[0, 0], [1, 1]],
    customData: { beautidrawDrawing: true },
  };
}

function arrow(id) {
  return {
    id,
    type: "arrow",
    x: 0.1,
    y: 0.2,
    width: 0.2,
    height: 0.1,
    points: [[0, 0], [1, 1]],
  };
}

async function runAudit(t, elements) {
  const directory = await mkdtemp(join(tmpdir(), "beautidraw-audit-drawing-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const compositionPath = join(directory, "composition.json");
  await writeFile(compositionPath, JSON.stringify(composition(elements)));
  return spawnSync(process.execPath, [resolve(root, "scripts/audit-deck-spec.mjs"), deckSpec, compositionPath], {
    cwd: root,
    encoding: "utf8",
    timeout: 120_000,
  });
}

test("native drawing lines do not count as semantic connectors", async (t) => {
  const result = await runAudit(t, [drawingLine("drawing-a"), drawingLine("drawing-b"), drawingLine("drawing-c")]);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});

test("arrows remain subject to the connector budget", async (t) => {
  const result = await runAudit(t, [
    drawingLine("drawing-a"), drawingLine("drawing-b"), drawingLine("drawing-c"),
    arrow("arrow-a"), arrow("arrow-b"), arrow("arrow-c"), arrow("arrow-d"),
  ]);
  assert.notEqual(result.status, 0);
  assert.match(`${result.stdout}${result.stderr}`, /emits 4 connectors/);
});

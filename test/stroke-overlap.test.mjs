import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

import { withHarness } from "../scripts/harness-runner.mjs";

const root = resolve(import.meta.dirname, "..");

async function runDrawingComposition(t, elements) {
  const directory = await mkdtemp(join(tmpdir(), "beautidraw-drawing-stroke-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const specPath = join(directory, "spec.json");
  const generated = join(directory, "generated");
  const composition = join(directory, "composition.json");
  const output = join(directory, "composed");
  await writeFile(specPath, JSON.stringify({
    title: "Drawing stroke collision fixture",
    subtitle: "Native drawing and external connector geometry",
    footer: "Fixture",
    bands: [{
      heading: "Field",
      deck: "A field for a drawing stroke intersection regression",
      pattern: "canvas",
      accent: "blue",
      height: 720,
      visual: {
        family: "field",
        thesis: "The field reserves a readable surface for its relationship.",
        focus: "A measured field",
        axisX: "specificity →",
        axisY: "blast radius ↑",
        nodes: [{ label: "First", note: "First note" }, { label: "Second", note: "Second note" }],
        explanation: "The fixture keeps one line and one native drawing shape in a measured field.",
        example: "A segment must be checked against the real converted drawing bounds.",
        tradeoff: "Internal layers remain valid while external crossings fail.",
        inspect: "inspect the segment",
      },
    }],
  }));
  const generatedResult = spawnSync(process.execPath, [resolve(root, "scripts/generate.mjs"), specPath, generated], {
    cwd: root,
    encoding: "utf8",
    timeout: 120_000,
  });
  assert.equal(generatedResult.status, 0, `${generatedResult.stdout}\n${generatedResult.stderr}`);
  await writeFile(composition, JSON.stringify({ bands: [{ band: 0, lane: "composed", surfaceColor: "#ffffff", elements }] }));
  const composed = spawnSync(process.execPath, [resolve(root, "scripts/compose.mjs"), join(generated, "deck.excalidraw"), composition, output], {
    cwd: root,
    encoding: "utf8",
    timeout: 120_000,
  });
  return composed;
}

function drawingRectangle(id, x = 0.4, y = 0.35) {
  return {
    id,
    type: "rectangle",
    x,
    y,
    width: 0.2,
    height: 0.1,
    strokeColor: "#2563eb",
    backgroundColor: "#dbeafe",
    customData: { beautidrawDrawing: true },
  };
}

function drawingLine(id, x = 0.4, y = 0.35) {
  return {
    id,
    type: "line",
    x,
    y,
    width: 0.2,
    height: 0.1,
    points: [[0, 0], [1, 1]],
    strokeColor: "#2563eb",
    customData: { beautidrawDrawing: true },
  };
}

function externalLine(id, x = 0.1, y = 0.4, width = 0.8) {
  return {
    id,
    type: "line",
    x,
    y,
    width,
    height: 0.02,
    points: [[0, 0.5], [1, 0.5]],
    strokeColor: "#64748b",
    strokeWidth: 3,
  };
}

function externalCollinearLine(id, x = 0.4, y = 0.35) {
  return {
    id,
    type: "line",
    x,
    y,
    width: 0.2,
    height: 0.1,
    points: [[0, 0], [1, 1]],
    strokeColor: "#64748b",
    strokeWidth: 3,
  };
}

test("stroke intersection uses line segments and measured text bounds", async () => {
  const result = await withHarness(({ page }) => page.evaluate(() => {
    const text = { x: 100, y: 100, width: 200, height: 40 };
    const crossing = { x: 0, y: 120, strokeWidth: 3, points: [[0, 0], [400, 0]] };
    const below = { x: 0, y: 150, strokeWidth: 3, points: [[0, 0], [400, 0]] };
    return {
      crossing: window.__bdStrokeIntersectsText(crossing, text),
      below: window.__bdStrokeIntersectsText(below, text),
    };
  }));
  assert.deepEqual(result, { crossing: true, below: false });
});

test("stroke intersection handles collinear overlap without treating endpoint contact as a crossing", async () => {
  const result = await withHarness(({ page }) => page.evaluate(() => {
    const make = (x1, y1, x2, y2) => ({
      type: "line",
      x: 0,
      y: 0,
      points: [[x1, y1], [x2, y2]],
      customData: { beautidrawDrawing: true, beautidrawDrawingGroup: "drawing-a" },
    });
    const cases = {
      horizontal: [make(0, 0, 10, 0), make(4, 0, 8, 0)],
      reversed: [make(10, 0, 0, 0), make(8, 0, 4, 0)],
      vertical: [make(2, 0, 2, 10), make(2, 4, 2, 8)],
      diagonal: [make(0, 0, 10, 10), make(4, 4, 8, 8)],
      identical: [make(0, 0, 10, 10), make(0, 0, 10, 10)],
      endpointOnly: [make(0, 0, 4, 0), make(4, 0, 8, 0)],
      disjoint: [make(0, 0, 4, 0), make(5, 0, 8, 0)],
      parallel: [make(0, 0, 10, 0), make(4, 1, 8, 1)],
      pointOnSegment: [make(0, 0, 10, 0), make(4, 0, 4, 0)],
    };
    return Object.fromEntries(Object.entries(cases).map(([name, [first, second]]) => [
      name,
      window.__bdStrokeIntersectsElement(first, second),
    ]));
  }));
  assert.deepEqual(result, {
    horizontal: true,
    reversed: true,
    vertical: true,
    diagonal: true,
    identical: true,
    endpointOnly: false,
    disjoint: false,
    parallel: false,
    pointOnSegment: false,
  });
});

test("composition rejects a stroke that crosses measured text", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "beautidraw-stroke-overlap-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const specPath = join(directory, "spec.json");
  const generated = join(directory, "generated");
  const composition = join(directory, "composition.json");
  const output = join(directory, "composed");
  await writeFile(specPath, JSON.stringify({
    title: "Stroke collision fixture",
    subtitle: "Measured text and line geometry",
    footer: "Fixture",
    bands: [{
      heading: "Field",
      deck: "A field for a line intersection regression",
      pattern: "canvas",
      accent: "blue",
      height: 720,
      visual: {
        family: "field",
        thesis: "The field reserves a readable surface for its relationship.",
        focus: "A measured field",
        axisX: "specificity →",
        axisY: "blast radius ↑",
        nodes: [{ label: "First", note: "First note" }, { label: "Second", note: "Second note" }],
        explanation: "The fixture keeps one line crossing one measured text element.",
        example: "A segment must be checked against the real converted bounds.",
        tradeoff: "The detector should reject the collision before rendering.",
        inspect: "inspect the segment",
      },
    }],
  }));
  const generatedResult = spawnSync(process.execPath, [resolve(root, "scripts/generate.mjs"), specPath, generated], {
    cwd: root,
    encoding: "utf8",
    timeout: 120_000,
  });
  assert.equal(generatedResult.status, 0, `${generatedResult.stdout}\n${generatedResult.stderr}`);
  await writeFile(composition, JSON.stringify({
    bands: [{
      band: 0,
      lane: "composed",
      surfaceColor: "#ffffff",
      elements: [
        {
          id: "line-crosses-text",
          type: "line",
          x: 0.1,
          y: 0.30,
          width: 0.8,
          height: 0.02,
          points: [[0, 0.5], [1, 0.5]],
          strokeColor: "#64748b",
          strokeWidth: 3,
        },
        {
          id: "line-label",
          type: "text",
          x: 0.34,
          y: 0.27,
          text: "Measured label",
          fontSize: 23,
          fontFamily: 6,
          role: "prose",
          strokeColor: "#1e293b",
          customData: { beautidrawMeasuredText: true, beautidrawRole: "prose" },
        },
      ],
    }],
  }));
  const composed = spawnSync(process.execPath, [resolve(root, "scripts/compose.mjs"), join(generated, "deck.excalidraw"), composition, output], {
    cwd: root,
    encoding: "utf8",
    timeout: 120_000,
  });
  assert.notEqual(composed.status, 0, `${composed.stdout}\n${composed.stderr}`);
  assert.match(`${composed.stdout}\n${composed.stderr}`, /b0-line-crosses-text overlaps b0-line-label/);
  await readFile(join(generated, "deck.excalidraw"), "utf8");
});

test("composition rejects an external stroke that crosses a native drawing", async (t) => {
  const result = await runDrawingComposition(t, [drawingRectangle("drawing-rectangle"), externalLine("external-line")]);
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(`${result.stdout}\n${result.stderr}`, /b0-external-line overlaps b0-drawing-rectangle/);
});

test("composition rejects collinear overlap between differently grouped drawing strokes", async (t) => {
  const result = await runDrawingComposition(t, [
    drawingLine("drawing-line"),
    externalCollinearLine("external-line"),
  ]);
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(`${result.stdout}\n${result.stderr}`, /b0-external-line overlaps b0-drawing-line/);
});

test("composition allows native drawing layers and connector endpoints that only touch", async (t) => {
  const result = await runDrawingComposition(t, [
    drawingRectangle("drawing-rectangle"),
    drawingLine("drawing-layer"),
    externalLine("external-line", 0.1, 0.4, 0.3),
  ]);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});

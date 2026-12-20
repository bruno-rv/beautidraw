import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { explanatoryScene } from "../scripts/explanatory-scenes.mjs";

const root = resolve(import.meta.dirname, "..");

function fixture(visual = {}) {
  return {
    title: "Native drawing fixture",
    subtitle: "Editable visual marks explain the relationship",
    footer: "Fixture",
    bands: [{
      heading: "A visual relationship",
      deck: "A composed field uses a native drawing as an editable visual anchor.",
      pattern: "canvas",
      accent: "blue",
      height: 800,
      visual: {
        family: "field",
        focus: "A meaningful focus",
        thesis: "The field makes a choice visible.",
        axisX: "specificity →",
        axisY: "blast radius ↑",
        nodes: [
          { label: "Option one", note: "A concrete option" },
          { label: "Option two", note: "A bounded option" },
          { label: "Option three", note: "A third option" },
          { label: "Option four", note: "A final option" },
        ],
        explanation: "The visual anchor gives the audience a memorable handle for the relationship.",
        example: "A field places four choices on two meaningful dimensions.",
        tradeoff: "The dimensions make the boundary explicit.",
        inspect: "inspect the field",
        ...visual,
      },
    }],
  };
}

async function compose(visual) {
  const directory = await mkdtemp(join(tmpdir(), "beautidraw-native-drawing-"));
  const specPath = join(directory, "deck.json");
  const output = join(directory, "out");
  await writeFile(specPath, JSON.stringify(fixture(visual)));
  const generated = spawnSync(process.execPath, [resolve(root, "scripts/generate.mjs"), specPath, output], {
    cwd: root,
    encoding: "utf8",
    timeout: 120_000,
  });
  assert.equal(generated.status, 0, `${generated.stdout}\n${generated.stderr}`);
  const composed = spawnSync(process.execPath, [resolve(root, "scripts/auto-compose.mjs"), specPath, output], {
    cwd: root,
    encoding: "utf8",
    timeout: 120_000,
  });
  assert.equal(composed.status, 0, `${composed.stdout}\n${composed.stderr}`);
  const composition = JSON.parse(await readFile(join(output, "auto-composition-spec.json"), "utf8"));
  const deck = JSON.parse(await readFile(join(output, "deck.excalidraw"), "utf8"));
  await rm(directory, { recursive: true, force: true });
  return { composition: composition.bands[0], deck };
}

test("an explicit legacy drawing stays editable", { timeout: 120_000 }, async () => {
  const { composition, deck } = await compose({ drawing: { kind: "lens" } });
  const drawing = composition.elements.filter((element) => element.customData?.beautidrawDrawing === true);
  assert.ok(drawing.length >= 5, "the field should have a multi-part drawing");
  assert.ok(drawing.every((element) => ["ellipse", "diamond", "rectangle", "line"].includes(element.type)));
  assert.ok(drawing.every((element) => element.type !== "image"));
  assert.ok(drawing.every((element) => element.id.startsWith("drawing-")));
  const frameMembers = deck.elements.filter((element) => element.frameId === "b0-frame");
  assert.ok(frameMembers.filter((element) => element.customData?.beautidrawDrawing === true).length >= drawing.length);
});

test("untagged semantic frames do not receive a detached doodle", { timeout: 120_000 }, async () => {
  const { composition, deck } = await compose();
  assert.equal(composition.elements.filter((element) => element.customData?.beautidrawDrawing === true).length, 0);
  assert.equal(deck.elements.filter((element) => element.frameId === "b0-frame" && element.customData?.beautidrawDrawing === true).length, 0);
});

test("visual.drawing.kind overrides the family default and supports opt-out", { timeout: 120_000 }, async () => {
  const explicit = await compose({ drawing: { kind: "target" } });
  const targetIds = explicit.composition.elements
    .filter((element) => element.customData?.beautidrawDrawing === true)
    .map((element) => element.id);
  assert.ok(targetIds.includes("drawing-outer"));
  assert.ok(targetIds.includes("drawing-cross-x"));

  const optedOut = await compose({ drawing: false });
  assert.equal(optedOut.composition.elements.filter((element) => element.customData?.beautidrawDrawing === true).length, 0);
});

test("explicit legacy drawing keeps long text outside the reserved rail", { timeout: 120_000 }, async () => {
  const { composition } = await compose({
    drawing: { kind: "lens" },
    family: "pipeline",
    thesis: "Four mechanisms occupy a measured relationship.",
    focus: "The field keeps the roles inspectable.",
    nodes: [
      { label: "Import", note: "Gather records" },
      { label: "Check", note: "Check format" },
      { label: "Group", note: "Group records" },
      { label: "Rank", note: "Order passages" },
      { label: "Validate evidence trail", note: "Confirm every citation" },
    ],
    explanation: "The field compares four retrieval mechanisms so the audience can see how each role changes the evidence path and verification burden.",
    example: "A policy query can move from a handbook source to a dependency graph, then through a filter before the final answer is checked.",
    tradeoff: "More verification costs time, but skipping the check can preserve an attractive claim that does not fit the source.",
    inspect: "inspect field geometry and compare the selected evidence",
  });
  const railXNormalized = Math.min(...composition.elements
    .filter((element) => element.customData?.beautidrawDrawing === true && element.type !== "line")
    .map((element) => element.x));
  const bodyText = composition.elements.filter((element) => (
    element.type === "text" &&
    !["explanation", "inspect"].includes(element.id)
  ));
  assert.ok(bodyText.length > 0);
  for (const element of bodyText) {
    const maxWidth = element.customData?.beautidrawMaxWidth;
    assert.ok(Number.isFinite(maxWidth), `${element.id} must have an explicit width cap before the drawing rail`);
    assert.ok(element.x + maxWidth <= railXNormalized - 0.01, `${element.id} ${element.text ?? ""} reaches into the explicit drawing rail`);
  }
});

test("unsupported drawing kinds fail with an actionable error", { timeout: 120_000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), "beautidraw-invalid-drawing-"));
  const specPath = join(directory, "deck.json");
  await writeFile(specPath, JSON.stringify(fixture({ drawing: { kind: "not-a-drawing" } })));
  const output = join(directory, "out");
  const result = spawnSync(process.execPath, [resolve(root, "scripts/auto-compose.mjs"), specPath, output], {
    cwd: root,
    encoding: "utf8",
    timeout: 120_000,
  });
  await rm(directory, { recursive: true, force: true });
  assert.notEqual(result.status, 0);
  assert.match(`${result.stdout}${result.stderr}`, /visual\.drawing\.kind.*spark.*target.*bridge.*lens/i);
});

test("integrated threshold scenes do not imply a sequence and reject unsupported counts", () => {
  const text = (id, x, y, value, fontSize, strokeColor, role, customData) => ({
    id, type: "text", x, y, text: value, fontSize, strokeColor, role, customData,
  });
  const line = (id, x, y, width, height, points, strokeColor) => ({
    id, type: "line", x, y, width, height, points, strokeColor,
  });
  const meta = {
    family: "threshold", bandHeight: 1000, nodeCount: 3, dark: false,
    thesis: "A boundary changes the retrieval role.", focus: "Three distinct roles",
    nodes: [
      { label: "Known lookup", note: "Fetch a known value", object: "key" },
      { label: "Relevance search", note: "Rank candidate evidence", object: "search" },
      { label: "Action tool", note: "Trigger a side effect", object: "action" },
    ],
    explanation: "The role determines which guarantee the system can provide.",
    example: "A lookup reads one known record.", tradeoff: "Ranking costs more but finds relevant evidence.",
    inspect: "inspect the selected role", evidence: [],
  };
  const scene = explanatoryScene(meta, { text, line });
  assert.equal(scene.elements.filter((element) => element.type === "arrow").length, 0);
  const orbit = explanatoryScene({
    ...meta,
    family: "orbit",
    focusObject: "network",
    nodes: meta.nodes.slice(0, 3),
  }, { text, line });
  assert.equal(orbit.elements.filter((element) => element.type === "arrow").length, 0);
  const focusOnly = explanatoryScene({
    ...meta,
    family: "map",
    focusObject: "network",
    nodes: meta.nodes.slice(0, 3).map(({ label, note }) => ({ label, note })),
  }, { text, line });
  assert.equal(focusOnly.elements.filter((element) => element.customData?.beautidrawDrawing && element.id.startsWith("map-satellite-")).length, 0);
  assert.throws(() => explanatoryScene({ ...meta, nodes: [{ label: "Missing object" }, ...meta.nodes.slice(1)] }, { text, line }), /requires visual\.nodes\[\]\.object/);
  assert.throws(() => explanatoryScene({ ...meta, nodeCount: 4, nodes: [...meta.nodes, { label: "Extra", object: "key" }] }, { text, line }), /supports at most 3 explanatory objects/);
});

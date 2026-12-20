import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { explanatoryScene } from "../scripts/explanatory-scenes.mjs";

const root = resolve(import.meta.dirname, "..");

const nativeNode = (label, note, object) => ({ label, note, object });

function fixture() {
  return {
    title: "Object family labels",
    subtitle: "Authored labels must survive semantic composition",
    footer: "Regression fixture",
    bands: [
      {
        heading: "Threshold roles",
        deck: "Three roles need their authored boundary labels.",
        pattern: "canvas",
        accent: "blue",
        height: 800,
        visual: {
          family: "threshold",
          thesis: "The role determines the guarantee.",
          focus: "Known state, selected evidence, and side effects differ.",
          left: "Known lookup",
          middle: "Relevance search",
          right: "Action tool",
          axisX: "known key → candidate space",
          axisY: "selection effort ↑",
          nodes: [
            nativeNode("Lookup", "Read one current record", "document"),
            nativeNode("Search", "Rank candidate evidence", "search"),
            nativeNode("Action", "Change state deliberately", "action"),
          ],
          explanation: "A lookup reads known state while retrieval ranks evidence across many candidates and an action changes external state only after the selected role is understood.",
          example: "A policy question needs the relevant handbook passage, while a balance question reads one current record by its known employee identifier.",
          tradeoff: "Actions change state and need stronger safeguards because a wrong role can alter a real record instead of only returning evidence.",
          inspect: "inspect the role and selected evidence",
        },
      },
      {
        heading: "Matrix controls",
        deck: "Each control changes the evidence bundle.",
        pattern: "canvas",
        accent: "green",
        height: 800,
        visual: {
          family: "matrix",
          thesis: "Independent controls change retrieval quality.",
          focus: "Four controls shape the evidence bundle.",
          left: "Narrow pool",
          middle: "Balanced",
          right: "Wide pool",
          axisX: "specificity → broadness",
          axisY: "verification effort ↑",
          nodes: [
            nativeNode("Embed", "Map the query into semantic space", "query"),
            nativeNode("Filter", "Keep the current tenant", "filter"),
            nativeNode("Top K", "Choose enough passages", "rank"),
            nativeNode("Rerank", "Check the useful result", "verify"),
          ],
          explanation: "Embedding finds candidates, filters narrow scope, top-k sets context size, and reranking checks whether a surviving passage answers the question.",
          example: "A tenant filter removes another team's handbook before ranking the current policy and its exception.",
          tradeoff: "Wide recall can bury the answer, while tight filters can hide the only source.",
          inspect: "inspect retained passages and source metadata",
        },
      },
      {
        heading: "Question map",
        deck: "Question shape chooses the memory path.",
        pattern: "canvas",
        accent: "violet",
        height: 800,
        visual: {
          family: "map",
          thesis: "Question shape keeps each retrieval mechanism proportionate.",
          focus: "A router sends each question to its best memory.",
          focusObject: "query",
          axisX: "meaning → exact state",
          axisY: "path dependence ↑",
          nodes: [
            nativeNode("Document", "Retrieve a handbook passage", "document"),
            nativeNode("Relationship", "Traverse service ownership", "network"),
            nativeNode("Hybrid", "Merge signals and rerank", "merge"),
            nativeNode("Known state", "Read a current record", "action"),
          ],
          explanation: "Documents need passages, dependencies need graph paths, mixed questions need merged signals, and known state needs a current lookup before an answer is written.",
          example: "Ownership uses graph traversal while replica lag uses a keyed live lookup and a refund policy uses passages.",
          tradeoff: "Hybrid adds latency to keyed status reads and can include evidence that a simple lookup never needed.",
          inspect: "inspect the route and selected memory",
        },
      },
    ],
  };
}

test("object scenes preserve authored family labels and axes in a real build", { timeout: 180_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "beautidraw-object-family-labels-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const specPath = join(directory, "spec.json");
  const output = join(directory, "out");
  await writeFile(specPath, JSON.stringify(fixture(), null, 2));
  const result = spawnSync(process.execPath, [resolve(root, "scripts/build-deck.mjs"), specPath, output], {
    cwd: root,
    encoding: "utf8",
    timeout: 120_000,
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

  const composition = JSON.parse(await readFile(join(output, "auto-composition-spec.json"), "utf8"));
  const deck = JSON.parse(await readFile(join(output, "deck.excalidraw"), "utf8"));
  const expected = [
    ["Known lookup", "Relevance search", "Action tool", "known key → candidate space", "selection effort ↑"],
    ["Narrow pool", "Balanced", "Wide pool", "specificity → broadness", "verification effort ↑"],
    ["meaning → exact state", "path dependence ↑"],
  ];
  for (const [index, values] of expected.entries()) {
    const band = composition.bands.find((entry) => entry.band === index);
    assert.ok(band, `composition entry ${index} must exist`);
    const visible = band.elements.filter((element) => element.type === "text").map((element) => element.text).join(" ");
    for (const value of values) assert.match(visible, new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `${value} must survive in band ${index}`);
    const frameId = `b${index}-frame`;
    const frameText = deck.elements.filter((element) => element.frameId === frameId && element.type === "text").map((element) => element.text);
    for (const value of values) assert.equal(frameText.filter((text) => text.includes(value)).length, 1, `${value} must appear once in final frame ${index}`);
  }
});

test("an omitted zone does not create a phantom family label", () => {
  const text = (id, x, y, value, fontSize, strokeColor, role, customData) => ({ id, type: "text", x, y, text: value, fontSize, strokeColor, role, customData });
  const line = (id, x, y, width, height, points, strokeColor) => ({ id, type: "line", x, y, width, height, points, strokeColor });
  const scene = explanatoryScene({
    family: "threshold",
    bandHeight: 800,
    nodeCount: 3,
    dark: false,
    thesis: "A threshold separates three roles.",
    focus: "Known state, evidence, and action differ.",
    left: "Known lookup",
    middle: "Relevance search",
    right: "Action tool",
    leftAuthored: false,
    middleAuthored: true,
    rightAuthored: false,
    nodes: [
      nativeNode("Lookup", "Read one record", "document"),
      nativeNode("Search", "Rank evidence", "search"),
      nativeNode("Action", "Change state", "action"),
    ],
    explanation: "A role determines the guarantee.",
    example: "A policy query needs selected evidence.",
    tradeoff: "Actions change state.",
    inspect: "inspect the role",
    callouts: [],
    evidence: [],
  }, { text, line });
  const visible = scene.elements.filter((element) => element.type === "text").map((element) => element.text).join(" ");
  assert.match(visible, /Relevance search/);
  assert.doesNotMatch(visible, /Known lookup|Action tool/);
});

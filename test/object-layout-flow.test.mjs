import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const root = resolve(import.meta.dirname, "..");
const firstCalloutNote = "Check source\nCheck scope\nCheck date";

const defaultVisual = {
  family: "field",
  thesis: "Different retrieval mechanisms protect different kinds of evidence.",
  focus: "Meaning, paths, exact names, and merged signals occupy distinct roles.",
  axisX: "paraphrase → exact identifier",
  axisY: "path dependence ↑",
  nodes: [
    { label: "Vector", note: "Find a PTO rule despite different wording.", object: "search" },
    { label: "Graph", note: "Follow named ownership and dependency paths.", object: "network" },
    { label: "Keyword", note: "Protect exact identifiers such as SKU-9F2.", object: "key" },
    { label: "Hybrid", note: "Merge signals, then rerank the evidence.", object: "merge" },
  ],
  callouts: [
    { kind: "example", label: "Worked example", note: firstCalloutNote },
    { kind: "boundary", label: "Boundary", note: "Follow the evidence." },
  ],
  explanation: "Retrieval should match the question shape instead of forcing every query through one mechanism.",
  example: "A policy search finds the correct handbook and its exception.",
  tradeoff: "Excess context can crowd out evidence.",
  inspect: "inspect the source",
  evidence: ["Source and scope checked."],
};

function makeSpec(visual, height = 800) {
  return {
    title: "Bugbot layout regression",
    subtitle: "Measured semantic composition",
    footer: "Regression fixture",
    bands: [{
      heading: "Native object layout",
      deck: "Native objects retain authored support and clear gutters.",
      pattern: "canvas",
      accent: "blue",
      height,
      visual: { ...defaultVisual, ...visual },
    }],
  };
}

async function build(t, visual, height = 800) {
  const directory = await mkdtemp(join(tmpdir(), "beautidraw-object-layout-flow-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const specPath = join(directory, "deck-spec.json");
  const output = join(directory, "out");
  await writeFile(specPath, JSON.stringify(makeSpec(visual, height), null, 2));
  const result = spawnSync(process.execPath, [resolve(root, "scripts/build-deck.mjs"), "--debug", specPath, output], {
    cwd: root,
    encoding: "utf8",
    timeout: 120_000,
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return JSON.parse(await readFile(join(output, "deck.excalidraw")));
}

function membersOf(deck) {
  return deck.elements.filter((element) => element.frameId === "b0-frame");
}

function bounds(element) {
  return { x: element.x, y: element.y, width: element.width ?? 0, height: element.height ?? 0 };
}

function overlaps(first, second) {
  const a = bounds(first);
  const b = bounds(second);
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function assertTextDoesNotOverlapArtwork(members) {
  const texts = members.filter((element) => element.type === "text");
  const artwork = members.filter((element) => element.customData?.beautidrawDrawing === true && !["line", "arrow"].includes(element.type));
  for (const shape of artwork) {
    for (const text of texts) assert.equal(overlaps(shape, text), false, `${text.text} overlaps ${shape.id}`);
  }
}

function visibleText(members) {
  return members.filter((element) => element.type === "text").map((element) => element.text).join(" ").replace(/\s+/g, " ");
}

test("object callout rows cascade below wrapped notes and evidence follows the tallest column", { timeout: 180_000 }, async (t) => {
  const deck = await build(t, {});
  const members = membersOf(deck);
  const texts = members.filter((element) => element.type === "text");
  const firstNote = texts.find((element) => element.text === firstCalloutNote);
  const secondLabel = texts.find((element) => element.id === "b0-callout-2-label");
  const secondNote = texts.find((element) => element.id === "b0-callout-2-note");
  const evidence = texts.find((element) => element.id === "b0-evidence-1");
  assert.ok(firstNote && secondLabel && secondNote && evidence, "callouts and evidence must survive composition");
  assert.ok(secondLabel.y >= firstNote.y + firstNote.height - 0.5, "second callout label must follow measured first note");
  assert.ok(secondNote.y >= secondLabel.y + secondLabel.height - 0.5, "second callout note must follow its label");
  assert.ok(evidence.y >= secondNote.y + secondNote.height - 0.5, "evidence must follow the tallest callout column");
  assertTextDoesNotOverlapArtwork(members);
});

test("matrix and field grid labels wrap before the first artwork row", { timeout: 180_000 }, async (t) => {
  for (const family of ["matrix", "field"]) {
    const deck = await build(t, {
      family,
      left: "Approved source documents\nRelevant policy excerpts",
      middle: "Linked dependencies\nNamed ownership paths",
      right: "Current state\nFreshness check",
    }, 900);
    const members = membersOf(deck);
    const texts = members.filter((element) => element.type === "text");
    const zones = ["left", "middle", "right"].map((side) => texts.find((element) => element.id === `b0-${family}-${side}-zone`));
    const axisLabels = ["axis-x", "axis-y"].map((axis) => texts.find((element) => element.id === `b0-${family}-${axis}`));
    assert.ok(zones.every(Boolean) && axisLabels.every(Boolean), `${family} relationship labels must survive composition`);
    assert.ok(zones.every((zone) => zone.height > 40), `${family} relationship labels must measure as two lines`);
    const firstArtwork = members
      .filter((element) => element.customData?.beautidrawObject === `${family}-1` && !["line", "arrow"].includes(element.type))
      .sort((first, second) => first.y - second.y)[0];
    const firstNodeLabel = texts.find((element) => element.id === `b0-${family}-1-label`);
    assert.ok(firstArtwork && firstNodeLabel, `${family} first artwork and node label must survive composition`);
    const zoneBottom = Math.max(...zones.map((zone) => zone.y + zone.height));
    for (const element of [firstArtwork, firstNodeLabel]) {
      assert.ok(element.y - zoneBottom > 0.5, `${family} relationship labels need a genuine gap before ${element.id}`);
    }
    assertTextDoesNotOverlapArtwork(members);
  }
});

test("wrapped support rows remain ordered and evidence follows them", { timeout: 180_000 }, async (t) => {
  const deck = await build(t, {
    callouts: [],
    explanation: "Production access applies only to the dataset approved for this team. A shared reporting role cannot override access restrictions in a second project even when both projects use the same credentials and the same underlying source of business data.",
    example: "An analyst can see daily sales without opening individual customer records.",
    tradeoff: "Limiting columns protects customer details but makes reconciliation harder and requires a review after each access change.",
    inspect: "compare both grants",
    evidence: ["Evidence must identify the approved source."],
  });
  const members = membersOf(deck);
  const support = ["explanation", "example", "tradeoff", "inspect"].map((id) => members.find((element) => element.id === `b0-${id}`));
  const evidence = members.find((element) => element.id === "b0-evidence-1");
  assert.ok(support.every(Boolean) && evidence, "all support rows and evidence must survive composition");
  assert.ok(support[0].height > 30 && support[1].height > 30, "support must be measured and wrapped");
  assert.ok(evidence.y >= Math.max(...support.map((row) => row.y + row.height)) - 0.5, "evidence must sit below every support row");
  for (let index = 0; index < support.length; index += 1) {
    for (let next = index + 1; next < support.length; next += 1) assert.equal(overlaps(support[index], support[next]), false, `${support[index].id} overlaps ${support[next].id}`);
  }
});

test("spotlight preserves four object nodes and four callouts", { timeout: 180_000 }, async (t) => {
  const nodes = [
    { label: "Source", note: "Approved reference", object: "document" },
    { label: "Path", note: "Linked dependency", object: "network" },
    { label: "Filter", note: "Relevant subset", object: "filter" },
    { label: "Check", note: "Final verification", object: "verify" },
  ];
  const callouts = [
    { kind: "example", label: "Source", note: "Name the document or record." },
    { kind: "boundary", label: "Fit", note: "Reject a plausible but unrelated passage." },
    { kind: "inspect", label: "Freshness", note: "Read mutable state again when it can change." },
    { kind: "warning", label: "Refusal", note: "Admit a gap instead of inventing a value." },
  ];
  const deck = await build(t, {
    family: "spotlight",
    thesis: "Evidence quality depends on four independent checks.",
    focus: "A grounded answer needs source, fit, freshness, and refusal.",
    nodes,
    callouts,
    explanation: "Each check protects a different failure mode before evidence becomes an answer.",
    example: "A PTO answer should name the handbook passage and current employee balance.",
    tradeoff: "More checks cost time, but weak grounding is harder to detect later.",
    inspect: "inspect citation, fit, freshness, and refusal logs",
  }, 900);
  const members = membersOf(deck);
  const objects = new Set(members.filter((element) => element.customData?.beautidrawObject).map((element) => element.customData.beautidrawObject));
  assert.deepEqual([...objects].sort(), ["spotlight-1", "spotlight-2", "spotlight-3", "spotlight-4"], "all four native objects must survive composition");
  assert.equal(members.filter((element) => /^b0-callout-\d+-label$/.test(element.id)).length, 4, "all four callout labels must survive composition");
  assertTextDoesNotOverlapArtwork(members);
  for (const value of [
    ...nodes.flatMap((node) => [node.label, node.note]),
    ...callouts.flatMap((callout) => [callout.label, callout.note]),
    "Evidence quality depends on four independent checks.",
    "A grounded answer needs source, fit, freshness, and refusal.",
    "Each check protects a different failure mode before evidence becomes an answer.",
    "A PTO answer should name the handbook passage and current employee balance.",
    "More checks cost time, but weak grounding is harder to detect later.",
    "inspect citation, fit, freshness, and refusal logs",
  ]) {
    assert.ok(visibleText(members).includes(value), `missing authored spotlight text: ${value}`);
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { withHarness } from "../scripts/harness-runner.mjs";

const root = resolve(import.meta.dirname, "..");
const sourceAsset = join(root, "decks/rag-vector-graph/assets/evidence-selection.png");

function overlaps(a, b) {
  return Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0
    && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0;
}

async function buildIllustration(t, visual, { wide = false } = {}) {
  const directory = await mkdtemp(join(tmpdir(), "beautidraw-illustration-layout-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const asset = join(directory, wide ? "wide.png" : "evidence-selection.png");
  if (wide) {
    const dataUrl = await withHarness(({ page }) => page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 2400;
      canvas.height = 600;
      const context = canvas.getContext("2d");
      context.fillStyle = "#dbeafe";
      context.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/png");
    }));
    await writeFile(asset, Buffer.from(dataUrl.split(",")[1], "base64"));
  } else await cp(sourceAsset, asset);
  const specPath = join(directory, "deck-spec.json");
  const output = join(directory, "out");
  const image = {
    file: wide ? "wide.png" : "evidence-selection.png",
    side: visual.image?.side ?? "left",
    layout: visual.image?.layout ?? "side",
    use: "Show the visible relationship in the scene.",
    description: "A topic-specific scene supports the claim with a coherent visual relationship.",
    ...visual.image,
  };
  const spec = {
    title: "Illustration layout",
    subtitle: "Generated scenes keep their copy readable",
    footer: "Layout fixture",
    bands: [{
      heading: "A generated scene",
      deck: "A scene and its explanation share one frame",
      pattern: "canvas",
      accent: "blue",
      height: 940,
      visual: {
        family: "illustration",
        thesis: "The scene keeps a clear explanatory rail beside the image.",
        focus: "A visible claim with a measured text column",
        explanation: "The image carries the recognizable subject while the live copy carries exact wording.",
        example: "A reader can follow the scene and the labels without either covering the other.",
        tradeoff: "A narrower image preserves a stable text rail.",
        inspect: "inspect illustration bounds",
        ...visual,
        image,
      },
    }],
  };
  await writeFile(specPath, JSON.stringify(spec, null, 2));
  const result = spawnSync(process.execPath, [resolve(root, "scripts/build-deck.mjs"), "--debug", specPath, output], {
    cwd: root,
    encoding: "utf8",
    timeout: 120_000,
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return { deck: JSON.parse(await readFile(join(output, "deck.excalidraw"), "utf8")), output };
}

test("right-side wide illustration leaves a measured text gutter", { timeout: 120_000 }, async (t) => {
  const { deck } = await buildIllustration(t, {
    thesis: "A wide scene must leave a clear text gutter even when the claim wraps across several lines.",
    focus: "The supporting copy explains the visible mechanism in detail without touching the image.",
    image: { side: "right" },
  }, { wide: true });
  const image = deck.elements.find((element) => element.type === "image");
  assert.ok(image);
  for (const element of deck.elements.filter((element) => element.frameId === image.frameId && element.type === "text")) {
    assert.equal(overlaps(image, element), false, `${element.id} overlaps the right-side image`);
  }
});

test("annotated illustration rows cascade through long notes and keep the footer clear", { timeout: 120_000 }, async (t) => {
  const nodes = [
    { label: "Question about employee leave\ncarry-forward under current policy scope", note: "The request names the decision." },
    { label: "Evidence source", note: "This note keeps source context and consequence together while the audience checks the evidence." },
    { label: "Boundary condition", note: "This note keeps the exception and verification detail together while the measured rows move below it." },
    { label: "Decision", note: "This note explains what the reader should do after checking the evidence and boundary." },
  ];
  const { deck } = await buildIllustration(t, {
    image: { side: "left", layout: "annotated" },
    nodes,
  });
  const members = deck.elements.filter((element) => element.frameId === "b0-frame");
  const rows = nodes.map((_, index) => ({
    label: members.find((element) => element.id === `b0-annotated-node-${index + 1}-label`),
    note: members.find((element) => element.id === `b0-annotated-node-${index + 1}-note`),
  }));
  assert.ok(rows.every(({ label, note }) => label && note));
  assert.ok(rows.some(({ label }) => label.height > 45), "at least one label must wrap to multiple lines");
  assert.ok(rows.some(({ note }) => note.height > 45), "at least one note must wrap to multiple lines");
  const visible = members.map((element) => element.text ?? element.label?.text ?? "").join(" ").replace(/\s+/g, " ");
  for (const node of nodes) {
    assert.ok(visible.includes(node.label.replace(/\s+/g, " ")), `missing wrapped label ${node.label}`);
    assert.ok(visible.includes(node.note.replace(/\s+/g, " ")), `missing wrapped note ${node.note}`);
  }
  for (let index = 1; index < rows.length; index += 1) {
    assert.ok(rows[index].label.y >= rows[index - 1].note.y + rows[index - 1].note.height, `row ${index + 1} overlaps the preceding note`);
  }
  const footer = ["b0-explanation", "b0-inspect"].map((id) => members.find((element) => element.id === id));
  assert.ok(footer.every(Boolean), "editorial explanation and inspect text must survive");
  const footerTop = Math.min(...footer.map((element) => element.y));
  assert.ok(rows.at(-1).note.y + rows.at(-1).note.height <= footerTop, "the final note must clear the editorial footer");
  for (const footerElement of footer) for (const row of rows) assert.equal(overlaps(footerElement, row.note), false, `${footerElement.id} overlaps ${row.note.id}`);
});

test("annotated illustrations preserve singular and plural handwritten annotations", { timeout: 180_000 }, async (t) => {
  const annotationOne = "Handwritten review remains visible.";
  const annotationTwo = "Second review note remains editable.";
  const { deck } = await buildIllustration(t, {
    image: { side: "left", layout: "annotated" },
    nodes: [
      { label: "Question", note: "The question establishes the need." },
      { label: "Evidence", note: "The selected source supports the claim." },
    ],
    annotation: { text: annotationOne },
    annotations: [{ text: annotationTwo }],
  });
  const frame = deck.elements.find((element) => element.type === "frame" && element.id === "b0-frame");
  for (const value of [annotationOne, annotationTwo]) {
    const matches = deck.elements.filter((element) => element.frameId === frame.id && element.type === "text" && element.text === value);
    assert.equal(matches.length, 1, `${value} must survive as one text element`);
    assert.equal(matches[0].role, "handwritten");
    assert.equal(matches[0].customData?.beautidrawAnnotation, true);
  }
  await withHarness(async ({ page }) => {
    const fidelity = await page.evaluate((scene) => window.__bdLoadScene(scene), deck);
    assert.equal(fidelity.state, "ready");
    const report = fidelity.frames.find((entry) => entry.frameId === frame.id);
    assert.deepEqual(report.clippedElementIds, []);
    assert.deepEqual(report.overlapElementIds, []);
    assert.deepEqual(report.obscuredByChromeElementIds, []);
    assert.deepEqual(report.geometryElementIds, []);
    assert.ok(report.minimumEffectiveTextPx >= 12);
  }, { viewport: { width: 1280, height: 800 } });
});

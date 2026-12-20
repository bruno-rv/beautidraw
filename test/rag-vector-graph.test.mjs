import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { basename, join, resolve } from "node:path";
import { withHarness } from "../scripts/harness-runner.mjs";

const root = resolve(import.meta.dirname, "..");
const deckDir = resolve(root, "decks/rag-vector-graph");
const specPath = join(deckDir, "deck-spec.json");
const manifestPath = join(deckDir, "image-asset-manifest.json");
const assetDir = join(deckDir, "assets");

const expectedHeadings = [
  "RAG means relevance-selected evidence",
  "RAG versus a generic tool call",
  "Three questions that look alike",
  "Two pipelines, one handoff",
  "A vector is a point in meaning space",
  "Chunking controls signal quality",
  "Retrieval has several quality dials",
  "Where vector search lives",
  "Graph databases model connections directly",
  "One question can fan out across evidence types",
  "Vector, graph, keyword, hybrid",
  "From raw hits to usable context",
  "The litmus test: retrieve or look up?",
  "Choose memory by question shape",
  "Keep the answer honest",
];

const expectedImages = [
  ["RAG means relevance-selected evidence", "assets/evidence-selection.png"],
  ["RAG versus a generic tool call", "assets/lookup-search-action.png"],
  ["A vector is a point in meaning space", "assets/vector-meaning-space.png"],
  ["Retrieval has several quality dials", "assets/retrieval-controls.png"],
  ["Graph databases model connections directly", "assets/graph-traversal.png"],
  ["One question can fan out across evidence types", "assets/retriever-fanout.png"],
  ["Vector, graph, keyword, hybrid", "assets/retrieval-signals.png"],
  ["Choose memory by question shape", "assets/question-routing.png"],
  ["Keep the answer honest", "assets/evidence-check.png"],
];

const expectedAnnotatedImages = new Set([
  "assets/lookup-search-action.png",
  "assets/retrieval-controls.png",
  "assets/retrieval-signals.png",
  "assets/question-routing.png",
  "assets/evidence-check.png",
]);

const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));
const words = (value) => String(value ?? "").trim().split(/\s+/).filter(Boolean).length;
const portable = (value) => {
  assert.equal(typeof value, "string");
  assert.notEqual(value, "");
  assert.equal(value.startsWith("/"), false);
  assert.equal(value.startsWith("~"), false);
  assert.equal(value.split(/[\\/]/).includes(".."), false);
};

const elementBounds = (element) => {
  if (Array.isArray(element.points) && element.points.length > 1) {
    // The browser converter stores line points as pixel offsets from x/y.
    // Auto-composition specs use normalized points, but this test inspects the
    // final editable deck after conversion.
    const points = element.points.map(([x, y]) => [element.x + x, element.y + y]);
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    return {
      x: Math.min(...xs),
      y: Math.min(...ys),
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    };
  }
  return { x: element.x, y: element.y, width: element.width ?? 0, height: element.height ?? 0 };
};

const unionBounds = (elements) => {
  const bounds = elements.map(elementBounds);
  const left = Math.min(...bounds.map((box) => box.x));
  const top = Math.min(...bounds.map((box) => box.y));
  const right = Math.max(...bounds.map((box) => box.x + box.width));
  const bottom = Math.max(...bounds.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
};

const overlaps = (a, b) => (
  a.x < b.x + b.width && a.x + a.width > b.x &&
  a.y < b.y + b.height && a.y + a.height > b.y
);

const groupKey = (element) => (
  element.customData?.beautidrawDrawingGroup ||
  element.customData?.beautidrawObject ||
  (Array.isArray(element.groupIds) && element.groupIds.length ? element.groupIds.join("/") : null)
);

test("RAG, vector, and graph exemplar has a stable, image-led learning contract", async () => {
  const spec = await readJson(specPath);
  const manifest = await readJson(manifestPath);
  const bands = spec.bands ?? [];
  const canvas = bands.filter((band) => band.pattern === "canvas");
  const structured = bands.filter((band) => band.pattern !== "canvas");

  assert.equal(bands.length, 15);
  assert.equal(canvas.length, 12);
  assert.equal(structured.length, 3);
  assert.deepEqual(bands.map((band) => band.heading), expectedHeadings);

  let run = 0;
  let maxRun = 0;
  for (const band of bands) {
    run = band.pattern === "canvas" ? 0 : run + 1;
    maxRun = Math.max(maxRun, run);
  }
  assert.ok(maxRun <= 2, "structured frames must never run more than twice in sequence");

  const imageBands = bands.filter((band) => band.visual?.image);
  const assets = manifest.images ?? manifest.assets ?? [];
  assert.equal(imageBands.length, 9);
  assert.equal(assets.length, 9);
  assert.deepEqual(
    assets.map((asset) => asset.file ?? asset.path).sort(),
    imageBands.map((band) => band.visual.image.file).sort(),
  );
  // Each raster supports exactly one thesis: pin which image illustrates
  // which frame so a future spec edit cannot silently swap scenes.
  assert.deepEqual(
    imageBands.map((band) => [band.heading, band.visual.image.file]),
    expectedImages,
  );
  const bandNumber = (file) => bands.findIndex((band) => band.visual?.image?.file === file) + 1;
  for (const asset of assets) {
    assert.equal(asset.suggestedBand, bandNumber(asset.file ?? asset.path), `${asset.file ?? asset.path} suggestedBand must match its frame`);
  }
  for (const asset of assets) {
    const path = asset.file ?? asset.path;
    const visualImage = imageBands.find((band) => band.visual.image.file === path)?.visual.image;
    assert.ok(visualImage, `${path} must be used by one image band`);
    assert.equal(asset.use, visualImage.use);
    assert.equal(asset.description, visualImage.description);
    assert.notEqual(asset.use, asset.description);
    const bytes = await readFile(join(deckDir, path));
    assert.equal(createHash("sha1").update(bytes).digest("hex"), asset.sha1);
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    assert.equal(asset.dimensions.width, width);
    assert.equal(asset.dimensions.height, height);
    assert.ok(width >= 1200 && height >= 675, `${path} must remain presentation-resolution`);
    assert.ok(width / height > 1.65 && width / height < 1.82, `${path} must remain near 16:9`);
  }

  const listedFiles = assets.map((asset) => basename(asset.file ?? asset.path)).sort();
  const diskFiles = (await readdir(assetDir)).sort();
  assert.deepEqual(diskFiles, listedFiles, "asset directory must contain exactly the manifest files");

  const callouts = canvas.flatMap((band) => band.visual?.callouts ?? []);
  for (const callout of callouts) {
    assert.ok(["example", "boundary", "inspect", "warning"].includes(callout.kind));
    assert.ok(callout.label?.trim());
  }

  for (const band of canvas) {
    const visual = band.visual;
    assert.ok(visual, `${band.heading} canvas must have visual`);
    assert.ok(words(visual.explanation) >= 10, `${band.heading} explanation`);
    assert.ok(words(visual.example) >= 5, `${band.heading} example`);
    assert.ok(words(visual.tradeoff) >= 5, `${band.heading} tradeoff`);
    assert.ok(words(visual.inspect) >= 2, `${band.heading} inspect`);
    assert.ok(
      words(visual.explanation) + words(visual.example) + words(visual.tradeoff) + words(visual.inspect) >= 35,
      `${band.heading} canvas depth`,
    );
  }
  const nativeBands = canvas.filter((band) => !band.visual.image && band.visual.nodes?.some((node) => node.object));
  assert.equal(nativeBands.length, 3, "the RAG exemplar keeps native drawings for the process frames that benefit from editability");
  for (const band of nativeBands) {
    const visualObjects = band.visual.nodes.filter((node) => node.object).map((node) => node.object);
    assert.ok(visualObjects.length >= 3, `${band.heading} needs at least three concept-linked visual objects`);
    assert.ok(visualObjects.every((object) => typeof object === "string" && object.trim()), `${band.heading} has an invalid visual object`);
    if (["map", "evidence"].includes(band.visual.family)) {
      assert.ok(typeof band.visual.focusObject === "string" && band.visual.focusObject.trim(), `${band.heading} needs a visual focus object`);
    }
  }
  for (const band of imageBands.filter((candidate) => expectedAnnotatedImages.has(candidate.visual.image.file))) {
    assert.equal(band.visual.image.layout, "annotated", `${band.heading} must use the annotated image layout`);
    assert.ok(Array.isArray(band.visual.nodes) && band.visual.nodes.length >= 2 && band.visual.nodes.length <= 4, `${band.heading} needs paired image labels`);
    assert.ok(band.visual.nodes.every((node) => node.label?.trim() && node.note?.trim()), `${band.heading} image labels need notes`);
  }
  assert.equal(bands[2].pattern, "comparison");
  assert.equal(bands[7].pattern, "comparison");
  assert.equal(bands[12].pattern, "checklist");
  assert.doesNotMatch(JSON.stringify(spec), /assets\/backgrounds|blackboard-asset-manifest/i);
  assert.doesNotMatch(JSON.stringify(manifest), /assets\/backgrounds|blackboard-asset-manifest/i);
});

test("composed retrieval exemplar survives the golden build inside the real editor", { timeout: 300_000 }, async (t) => {
  const spec = await readJson(specPath);
  const manifest = await readJson(manifestPath);
  const assets = manifest.assets ?? manifest.images;

  const output = await mkdtemp(join(tmpdir(), "beautidraw-rag-contract-"));
  t.after(() => rm(output, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, [resolve(root, "scripts/build-deck.mjs"), specPath, output], {
    cwd: root,
    encoding: "utf8",
    timeout: 240_000,
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

  const deck = await readJson(join(output, "deck.excalidraw"));
  const compositionManifest = await readJson(join(output, "composition-manifest.json"));
  const outline = await readFile(join(output, "outline.md"), "utf8");
  const elements = deck.elements;
  const frames = elements.filter((element) => element.type === "frame");
  const expectedNames = spec.bands.map((band, index) => `${String(index + 1).padStart(2, "0")} ${band.heading}`);
  assert.equal(frames.length, 15);
  assert.deepEqual(frames.map((frame) => frame.name), expectedNames);
  assert.equal((await readdir(output)).filter((name) => /^band-\d+\.png$/.test(name)).length, 15);
  assert.equal(Object.keys(deck.files).length, 9);
  for (const asset of assets) assert.ok(deck.files[asset.sha1], `embedded file ${asset.file ?? asset.path} must use its SHA-1 id`);

  assert.equal(compositionManifest.images.length, 9);
  for (const asset of compositionManifest.images) {
    const manifestAsset = assets.find((candidate) => (candidate.file ?? candidate.path) === asset.path);
    assert.ok(manifestAsset, `${asset.path} composition metadata must have a matching manifest asset`);
    portable(asset.path);
    assert.equal(asset.use, manifestAsset.use, `${asset.path} composition use must match manifest metadata`);
    assert.equal(asset.description, manifestAsset.description, `${asset.path} composition description must match manifest metadata`);
    assert.equal(asset.sha1, manifestAsset.sha1, `${asset.path} composition SHA-1 must match manifest metadata`);
    assert.ok(asset.dimensions.width >= 1200 && asset.dimensions.height >= 675, `${asset.path} composition dimensions must remain presentation-resolution`);
    assert.ok(asset.dimensions.width / asset.dimensions.height > 1.65 && asset.dimensions.width / asset.dimensions.height < 1.82, `${asset.path} composition dimensions must remain near 16:9`);
  }
  assert.doesNotMatch(JSON.stringify(compositionManifest), /(?:^|[" ])\/(?:Users|private|tmp)\//);
  assert.doesNotMatch(outline, /\/(?:Users|private|tmp)\//);
  const outlineHeadingOffsets = expectedNames.map((name) => outline.indexOf(`## ${name.replace(/`/g, "")}`));
  assert.ok(outlineHeadingOffsets.every((offset) => offset >= 0), "outline is missing an expected frame heading");
  for (let index = 1; index < outlineHeadingOffsets.length; index += 1) {
    assert.ok(outlineHeadingOffsets[index] > outlineHeadingOffsets[index - 1], "outline frame headings must remain in frame order");
  }

  const frameById = new Map(frames.map((frame) => [frame.id, frame]));
  const imageElements = elements.filter((element) => element.type === "image");
  assert.equal(imageElements.length, 9, "each raster thesis must have one image element");
  for (const image of imageElements) {
    const frame = frameById.get(image.frameId);
    assert.ok(frame, `${image.id} must belong to a frame`);
    assert.ok(image.width >= frame.width * 0.40, `${image.id} must occupy a substantial frame width`);
    assert.ok(image.height >= frame.height * 0.24, `${image.id} must occupy a substantial frame height`);
  }

  for (const band of spec.bands.filter((candidate) => candidate.visual?.image?.layout === "annotated")) {
    const index = spec.bands.indexOf(band);
    const frame = frameById.get(`b${index}-frame`);
    const visible = elements
      .filter((element) => element.frameId === frame.id && element.type === "text")
      .map((element) => String(element.text ?? ""))
      .join(" ");
    for (const node of band.visual.nodes ?? []) {
      const label = String(node.label ?? "");
      const note = String(node.note ?? "");
      assert.ok(label && note, `${band.heading} annotated nodes need label and note`);
      assert.ok(visible.includes(label), `${band.heading} must preserve annotated label ${label}`);
      assert.ok(visible.includes(note), `${band.heading} must preserve annotated note ${note}`);
    }
  }

  const nativeBands = spec.bands
    .map((band, index) => ({ band, index }))
    .filter(({ band }) => band.pattern === "canvas" && !band.visual?.image && band.visual?.nodes?.some((node) => node.object));
  assert.equal(nativeBands.length, 3, "the generated RAG deck keeps native drawings for process frames that benefit from editability");
  for (const { band, index } of nativeBands) {
    const frame = frameById.get(`b${index}-frame`);
    assert.ok(frame, `${band.heading} must have a frame`);
    const members = elements.filter((element) => element.frameId === frame.id);
    const drawingElements = members.filter((element) => element.customData?.beautidrawDrawing === true);
    assert.ok(drawingElements.length >= 8, `${band.heading} needs a substantial editable drawing`);
    assert.ok(drawingElements.every((element) => Array.isArray(element.groupIds) && element.groupIds.length > 0), `${band.heading} drawing elements must retain Excalidraw group IDs`);
    const groups = new Map();
    for (const element of drawingElements) {
      const key = groupKey(element);
      assert.ok(key, `${band.heading} drawing elements must be grouped for editing`);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(element);
    }
    const expectedObjectCount = band.visual.nodes.filter((node) => node.object).length + (band.visual.focusObject ? 1 : 0);
    assert.ok(groups.size >= expectedObjectCount, `${band.heading} must keep distinct concept drawings, including its focus object`);
    const renderedObjectIds = new Set(drawingElements.map((element) => element.customData?.beautidrawObject).filter(Boolean));
    assert.ok(renderedObjectIds.size >= expectedObjectCount, `${band.heading} must retain an ID for every concept drawing`);
    assert.ok([...renderedObjectIds].every((id) => typeof id === "string" && id.trim()), `${band.heading} drawing IDs must be non-empty`);

    const compositionBox = unionBounds(drawingElements);
    assert.ok(compositionBox.width >= frame.width * 0.40, `${band.heading} drawing composition is too narrow`);
    const compositionMinHeight = band.visual.family === "pipeline" ? 0.10 : 0.18;
    assert.ok(compositionBox.height >= frame.height * compositionMinHeight, `${band.heading} drawing composition is too short`);

    const textElements = members.filter((element) => element.type === "text");
    const compactLayout = ["pipeline", "journey", "map", "evidence"].includes(band.visual.family);
    let largestGroup = null;
    for (const [key, group] of groups) {
      const box = unionBounds(group);
      assert.ok(box.width >= frame.width * (compactLayout ? 0.06 : 0.075), `${band.heading} drawing ${key} is too small to explain its concept`);
      assert.ok(box.height >= frame.height * (compactLayout ? 0.05 : 0.06), `${band.heading} drawing ${key} is too short to read`);
      if (!largestGroup || box.width * box.height > largestGroup.box.width * largestGroup.box.height) largestGroup = { key, box };
      const drawingCenter = [box.x + box.width / 2, box.y + box.height / 2];
      const nearLabel = textElements.some((element) => {
        const label = elementBounds(element);
        const labelCenter = [label.x + label.width / 2, label.y + label.height / 2];
        return Math.hypot(drawingCenter[0] - labelCenter[0], drawingCenter[1] - labelCenter[1]) <= Math.hypot(frame.width, frame.height) * 0.30;
      });
      assert.ok(nearLabel, `${band.heading} drawing ${key} must sit next to its explanatory label`);
      for (const element of group.filter((candidate) => !["line", "arrow"].includes(candidate.type))) {
        const shape = elementBounds(element);
        for (const label of textElements) {
          assert.equal(overlaps(shape, elementBounds(label)), false, `${band.heading} drawing ${key} overlaps text ${label.id}`);
        }
      }
    }
    assert.ok(largestGroup, `${band.heading} must have a drawing group`);
    const largeObjectMinWidth = {
      pipeline: 0.08,
      tension: 0.13,
      matrix: 0.09,
      field: 0.10,
      journey: 0.11,
      map: 0.10,
      evidence: 0.14,
    }[band.visual.family] ?? 0.14;
    assert.ok(largestGroup.box.width >= frame.width * largeObjectMinWidth, `${band.heading} needs at least one large explanatory object`);
    assert.ok(largestGroup.box.height >= frame.height * 0.10, `${band.heading} needs a vertically readable explanatory object`);
    const largestCenter = [largestGroup.box.x + largestGroup.box.width / 2, largestGroup.box.y + largestGroup.box.height / 2];
    assert.ok(textElements.some((element) => {
      const label = elementBounds(element);
      return Math.hypot(largestCenter[0] - (label.x + label.width / 2), largestCenter[1] - (label.y + label.height / 2)) <= Math.hypot(frame.width, frame.height) * 0.24;
    }), `${band.heading} large explanatory object must have a nearby label`);
  }

  for (const viewport of [{ width: 1600, height: 900 }, { width: 1280, height: 800 }]) {
    await withHarness(async ({ page }) => {
      const fidelity = await page.evaluate((scene) => window.__bdLoadScene(scene), deck);
      assert.equal(fidelity.state, "ready", `${viewport.width}x${viewport.height}: generated deck must reach Ready`);
      assert.equal(fidelity.frames.length, 15);
      assert.equal(fidelity.imageRegions.length, 9);
      for (const frame of fidelity.frames) {
        assert.ok(frame.minimumEffectiveTextPx >= 12, `${frame.frameId}: note text must remain legible`);
        assert.deepEqual(frame.clippedElementIds, []);
        assert.deepEqual(frame.overlapElementIds, []);
        assert.deepEqual(frame.obscuredByChromeElementIds, []);
        assert.deepEqual(frame.geometryElementIds, []);
      }
    }, { viewport });
  }
});

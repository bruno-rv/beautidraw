import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { access, cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";

const root = resolve(import.meta.dirname, "..");
const claudeSpecPath = resolve(root, "decks/claude-code-artifacts/deck-spec.json");

const exists = async (path) => {
  try {
    await access(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
};

test("a missing image preserves the previous output and leaves no stage residue", async () => {
  const tempRoot = await mkdtemp(join(tmpdir(), "beautidraw-build-recovery-"));
  const output = join(tempRoot, "out");
  const specPath = join(tempRoot, "broken.json");
  const spec = JSON.parse(await readFile(claudeSpecPath, "utf8"));
  const image = spec.bands.find((band) => band.visual?.image)?.visual.image;
  image.file = "assets/does-not-exist.png";
  await writeFile(specPath, JSON.stringify(spec));
  await (await import("node:fs/promises")).mkdir(output);
  await writeFile(join(output, "sentinel.txt"), "last good build");

  const result = spawnSync(process.execPath, [resolve(root, "scripts/build-deck.mjs"), specPath, output], {
    cwd: root,
    encoding: "utf8",
  });
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.equal(await readFile(join(output, "sentinel.txt"), "utf8"), "last good build");
  const siblings = await readdir(dirname(output));
  assert.equal(siblings.some((name) => name.includes("stage-") || name.includes("backup-")), false);
});

test("a successful Claude build replaces the output with all six deliverables", { timeout: 120_000 }, async () => {
  const tempRoot = await mkdtemp(join(tmpdir(), "beautidraw-build-success-"));
  const output = join(tempRoot, "out");
  const result = spawnSync(process.execPath, [resolve(root, "scripts/build-deck.mjs"), claudeSpecPath, output], {
    cwd: root,
    encoding: "utf8",
    timeout: 110_000,
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  for (const file of ["deck.excalidraw", "scene.png", "diagnostics.json", "composition-manifest.json", "outline.md"]) {
    assert.equal(await exists(join(output, file)), true, `${file} was not emitted`);
  }
  const deck = JSON.parse(await readFile(join(output, "deck.excalidraw"), "utf8"));
  const diagnostics = JSON.parse(await readFile(join(output, "diagnostics.json"), "utf8"));
  const frameCount = deck.elements.filter((element) => element.type === "frame").length;
  assert.equal(frameCount, 14);
  assert.equal(diagnostics.build.deliverables.bands.category, "band-png");
  assert.equal(diagnostics.build.deliverables.bands.count, frameCount);
  const composed = deck.elements.filter((element) => element.customData?.beautidrawComposition === true);
  const familyForRole = { prose: 6, mono: 3, handwritten: 5 };
  assert.ok(composed.filter((element) => element.type === "text").every((element) => ["prose", "mono", "handwritten"].includes(element.role)));
  assert.ok(composed.filter((element) => element.type === "text").every((element) => element.fontFamily === familyForRole[element.role]));
  assert.ok(composed.some((element) => element.type === "text" && element.role === "mono"));
  for (const container of composed.filter((element) => element.customData?.beautidrawAutoSize)) {
    const labelId = (container.boundElements ?? []).find((binding) => binding.type === "text")?.id;
    const label = composed.find((element) => element.id === labelId);
    assert.ok(label, `${container.id} has a converted label`);
    assert.ok(container.width >= label.width + 10 - 0.5, `${container.id} width is measured with padding`);
    assert.ok(container.height >= label.height + 10 - 0.5, `${container.id} height is measured with padding`);
  }
  assert.ok(composed.filter((element) => element.customData?.semanticKind).every((element) => ["example", "boundary", "inspect", "warning"].includes(element.customData.semanticKind)));
  for (let index = 1; index <= frameCount; index += 1) {
    assert.equal(await exists(join(output, `band-${String(index).padStart(2, "0")}.png`)), true);
  }
});

test("semantic composition preserves full authored text and handwritten annotations", { timeout: 120_000 }, async () => {
  const tempRoot = await mkdtemp(join(tmpdir(), "beautidraw-build-annotation-"));
  const output = join(tempRoot, "out");
  const spec = JSON.parse(await readFile(claudeSpecPath, "utf8"));
  const firstCanvas = spec.bands.find((band) => band.visual?.callouts?.length);
  firstCanvas.visual.callouts[0].note = "This authored label is intentionally long enough to prove that composition preserves every word without character-count ellipsis.";
  const orbitBand = spec.bands[1];
  orbitBand.visual.family = "orbit";
  orbitBand.visual.annotations = [
    { text: "Orbit annotation one", x: 0.41, y: 0.66 },
    { text: "Orbit annotation two" },
  ];
  const matrixBand = spec.bands.find((band) => band.visual?.family === "matrix");
  matrixBand.visual.annotations = [
    { text: "Matrix annotation one stays clear of quadrants.", x: 0.58, y: 0.51 },
    { text: "Matrix annotation two remains handwritten." },
  ];
  await cp(join(dirname(claudeSpecPath), "assets"), join(tempRoot, "assets"), { recursive: true });
  const specPath = join(tempRoot, "annotated.json");
  await writeFile(specPath, JSON.stringify(spec));
  const result = spawnSync(process.execPath, [resolve(root, "scripts/build-deck.mjs"), specPath, output], {
    cwd: root,
    encoding: "utf8",
    timeout: 110_000,
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const deck = JSON.parse(await readFile(join(output, "deck.excalidraw"), "utf8"));
  const composed = deck.elements.filter((element) => element.customData?.beautidrawComposition === true);
  const annotations = composed.filter((element) => element.type === "text" && element.role === "handwritten");
  assert.ok(annotations.some((element) => element.text.includes("Orbit annotation one")));
  assert.ok(annotations.some((element) => element.text.includes("Orbit annotation two")));
  assert.ok(annotations.findIndex((element) => element.text.includes("Orbit annotation one")) < annotations.findIndex((element) => element.text.includes("Orbit annotation two")));
  assert.ok(composed.some((element) => element.type === "text" && element.text.includes("without character-count ellipsis")));

  const overlaps = (a, b) =>
    Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0 &&
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0;
  for (const frameId of ["b1-frame", "b13-frame"]) {
    const frame = deck.elements.find((element) => element.id === frameId);
    const members = composed.filter((element) => element.frameId === frameId);
    const frameAnnotations = members.filter((element) => element.type === "text" && element.role === "handwritten");
    assert.ok(frameAnnotations.length >= 2, `${frameId} has handwritten annotations`);
    for (const annotation of frameAnnotations) {
      assert.equal(annotation.frameId, frameId);
      assert.equal(annotation.fontFamily, 5);
      assert.ok(frame.children.includes(annotation.id), `${annotation.id} is a frame child`);
      assert.ok(annotation.x >= frame.x && annotation.y >= frame.y);
      assert.ok(annotation.x + annotation.width <= frame.x + frame.width);
      assert.ok(annotation.y + annotation.height <= frame.y + frame.height);
      for (const other of members) {
        if (other.id === annotation.id || other.customData?.beautidrawCompositionKind === "surface") continue;
        if (["line", "arrow"].includes(other.type)) continue;
        if (other.containerId === annotation.id || annotation.containerId === other.id) continue;
        assert.equal(overlaps(annotation, other), false, `${annotation.id} overlaps ${other.id}`);
      }
    }
  }
});

test("a missing final artifact preserves the previous output", { timeout: 120_000 }, async () => {
  const tempRoot = await mkdtemp(join(tmpdir(), "beautidraw-build-final-artifact-"));
  const output = join(tempRoot, "out");
  await (await import("node:fs/promises")).mkdir(output);
  await writeFile(join(output, "sentinel.txt"), "last good build");
  const result = spawnSync(process.execPath, [resolve(root, "scripts/build-deck.mjs"), claudeSpecPath, output], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, BEAUTIDRAW_TEST_OMIT_FINAL_ARTIFACT: "scene.png" },
    timeout: 110_000,
  });
  assert.notEqual(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.equal(await readFile(join(output, "sentinel.txt"), "utf8"), "last good build");
  const siblings = await readdir(dirname(output));
  assert.equal(siblings.some((name) => name.includes("stage-") || name.includes("backup-")), false);
});

test("illustration fallback nodes preserve notes without padded phantom labels", { timeout: 300_000 }, async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "beautidraw-illustration-fallback-notes-"));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const fixtures = [
    {
      name: "illustration",
      specPath: resolve(root, "decks/claude-code-artifacts/deck-spec.json"),
      assetDir: join(root, "decks/claude-code-artifacts/assets"),
      find: (band) => band.visual?.family === "illustration" && !band.visual?.data,
    },
    {
      name: "spotlight",
      specPath: resolve(root, "decks/claude-code-artifacts/deck-spec.json"),
      assetDir: join(root, "decks/claude-code-artifacts/assets"),
      find: (band) => band.visual?.family === "spotlight",
    },
    {
      name: "data",
      specPath: resolve(root, "decks/llm-token-flow/deck-spec.json"),
      assetDir: join(root, "decks/llm-token-flow/assets"),
      find: (band) => band.visual?.data?.kind === "distribution",
    },
  ];
  for (const fixture of fixtures) {
    for (const count of [1, 2]) {
      const fixtureRoot = join(tempRoot, `${fixture.name}-${count}`);
      const spec = JSON.parse(await readFile(fixture.specPath, "utf8"));
      const bandIndex = spec.bands.findIndex(fixture.find);
      const band = spec.bands[bandIndex];
      assert.ok(band, `${fixture.name}: fixture band must exist`);
      band.visual.nodes = band.visual.nodes.slice(0, count);
      delete band.visual.callouts;
      const specPath = join(fixtureRoot, "spec.json");
      const output = join(fixtureRoot, "out");
      await mkdir(fixtureRoot, { recursive: true });
      await writeFile(specPath, JSON.stringify(spec));
      await cp(fixture.assetDir, join(fixtureRoot, "assets"), { recursive: true });
      const result = spawnSync(process.execPath, [resolve(root, "scripts/build-deck.mjs"), specPath, output], {
        cwd: root,
        encoding: "utf8",
        timeout: 120_000,
      });
      assert.equal(result.status, 0, `${fixture.name}-${count}: ${result.stdout}\n${result.stderr}`);
      const composition = JSON.parse(await readFile(join(output, "auto-composition-spec.json"), "utf8"));
      const entry = composition.bands.find((candidate) => candidate.band === bandIndex);
      assert.ok(entry, `${fixture.name}-${count}: composition entry must exist`);
      const visible = entry.elements.filter((element) => element.type === "text").map((element) => String(element.text ?? "")).join(" ").replace(/\s+/g, " ");
      for (const node of band.visual.nodes) {
        assert.match(visible, new RegExp(node.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
        assert.match(visible, new RegExp(node.note.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
      }
      assert.doesNotMatch(visible, /\b(?:Context|Decision|Result)\b/);
      const outline = await readFile(join(output, "outline.md"), "utf8");
      for (const node of band.visual.nodes) assert.match(outline, new RegExp(node.note.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    }
  }
});

test("tension preserves a fourth node beside an authored decision", { timeout: 300_000 }, async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "beautidraw-tension-fourth-node-"));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  for (const variant of ["four-with-decision", "three-with-decision", "four-without-decision"]) {
    const spec = JSON.parse(await readFile(resolve(root, "decks/rag-vector-graph/deck-spec.json"), "utf8"));
    const bandIndex = spec.bands.findIndex((band) => band.visual?.family === "tension");
    const band = spec.bands[bandIndex];
    assert.ok(band, "tension fixture must exist");
    const fourth = { label: "Measured chunk size", note: "Validate the tradeoff against retrieval evidence" };
    if (variant.startsWith("four")) band.visual.nodes = [...band.visual.nodes.slice(0, 3), fourth];
    else band.visual.nodes = band.visual.nodes.slice(0, 3);
    if (variant === "four-with-decision" || variant === "three-with-decision") band.visual.decision = "Choose the tested balance";
    else delete band.visual.decision;
    const fixtureRoot = join(tempRoot, variant);
    const specPath = join(fixtureRoot, "spec.json");
    const output = join(fixtureRoot, "out");
    await mkdir(fixtureRoot, { recursive: true });
    await writeFile(specPath, JSON.stringify(spec));
    await cp(join(root, "decks/rag-vector-graph/assets"), join(fixtureRoot, "assets"), { recursive: true });
    const result = spawnSync(process.execPath, [resolve(root, "scripts/build-deck.mjs"), specPath, output], {
      cwd: root,
      encoding: "utf8",
      timeout: 120_000,
    });
    assert.equal(result.status, 0, `${variant}: ${result.stdout}\n${result.stderr}`);
    const composition = JSON.parse(await readFile(join(output, "auto-composition-spec.json"), "utf8"));
    const entry = composition.bands.find((candidate) => candidate.band === bandIndex);
    const visible = entry.elements.filter((element) => element.type === "text").map((element) => String(element.text ?? "")).join(" ").replace(/\s+/g, " ");
    if (variant !== "four-without-decision") assert.match(visible, /Choose the tested balance/);
    if (variant.startsWith("four")) {
      assert.match(visible, /Measured chunk size/);
      assert.match(visible, /Validate the tradeoff against retrieval evidence/);
      if (variant === "four-without-decision") {
        assert.equal((visible.match(/Measured chunk size/g) ?? []).length, 1, "the takeaway must not be duplicated as an implicit decision");
      }
    }
  }
});

test("object scenes measure wrapped editorial support without overlap", { timeout: 300_000 }, async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "beautidraw-object-editorial-wrap-"));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const band = {
    heading: "Editorial support",
    deck: "Long support copy should flow by its measured bounds.",
    pattern: "canvas",
    accent: "blue",
    height: 800,
    visual: {
      family: "field",
      thesis: "This field keeps the relationship inspectable.",
      focus: "Four mechanisms occupy separate positions.",
      nodes: [
        { label: "Source", note: "The approved reference", object: "document" },
        { label: "Path", note: "The linked dependency", object: "network" },
        { label: "Filter", note: "The relevant subset", object: "filter" },
        { label: "Answer", note: "The final fit test", object: "verify" },
      ],
      explanation: "Production access applies only to the dataset approved for this team. A shared reporting role cannot override access restrictions in a second project even when both projects use the same credentials and the same underlying source of business data.",
      example: "An analyst can see daily sales without permission to open individual customer records.",
      tradeoff: "Limiting columns protects customer details but makes reconciliation harder.",
      inspect: "compare both grants",
    },
  };
  const spec = { title: "Editorial fixture", subtitle: "Measured support", footer: "Fixture", bands: [band] };
  const fixtureRoot = join(tempRoot, "wrapped-editorial");
  const specPath = join(fixtureRoot, "spec.json");
  const output = join(fixtureRoot, "out");
  await mkdir(fixtureRoot, { recursive: true });
  await writeFile(specPath, JSON.stringify(spec));
  await mkdir(join(fixtureRoot, "assets"), { recursive: true });
  const result = spawnSync(process.execPath, [resolve(root, "scripts/build-deck.mjs"), specPath, output], {
    cwd: root,
    encoding: "utf8",
    timeout: 120_000,
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const deck = JSON.parse(await readFile(join(output, "deck.excalidraw"), "utf8"));
  const frame = deck.elements.find((element) => element.type === "frame" && element.id === "b0-frame");
  assert.ok(frame);
  const members = deck.elements.filter((element) => element.frameId === frame.id);
  const bounds = (element) => ({ x: element.x, y: element.y, width: element.width ?? 0, height: element.height ?? 0 });
  const overlaps = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
  const support = ["explanation", "example", "tradeoff", "inspect"].map((id) => members.find((element) => element.id === `b0-${id}`));
  assert.ok(support.every(Boolean), "all editorial support blocks must survive composition");
  assert.ok(support[0].height > 84, "long explanation should wrap into at least three measured lines");
  assert.ok(support[1].height >= 40, "long example should wrap into measured height");
  assert.equal(support[2].customData?.beautidrawBelowTextId, "explanation", "tradeoff must follow measured explanation bounds");
  assert.equal(support[3].customData?.beautidrawBelowTextId, "example", "inspect must follow measured example bounds");
  for (let index = 0; index < support.length; index += 1) {
    for (let next = index + 1; next < support.length; next += 1) assert.equal(overlaps(bounds(support[index]), bounds(support[next])), false, `${support[index].text} overlaps ${support[next].text}`);
  }
  assert.ok(support[2].y >= support[0].y + support[0].height - 0.5, "tradeoff must start after the wrapped explanation");
  assert.ok(support[3].y >= support[1].y + support[1].height - 0.5, "inspect must start after the wrapped example");
});

test("evidence composition links only authored nodes from one through four", { timeout: 300_000 }, async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), "beautidraw-evidence3-"));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  await cp(join(dirname(claudeSpecPath), "assets"), join(tempRoot, "assets"), { recursive: true });
  const absolutePoints = (element) => element.points.map(([x, y]) => [element.x + x * element.width, element.y + y * element.height]);
  const distanceToBounds = ([x, y], element) => {
    const dx = Math.max(element.x - x, 0, x - (element.x + element.width));
    const dy = Math.max(element.y - y, 0, y - (element.y + element.height));
    return Math.hypot(dx, dy);
  };
  const touches = (points, element, tolerance = 0.005) => points.some((point) => distanceToBounds(point, element) <= tolerance);

  for (const count of [1, 2, 3, 4]) {
    const spec = JSON.parse(await readFile(claudeSpecPath, "utf8"));
    const evidenceBand = spec.bands.find((band) => band.visual?.family === "evidence");
    assert.ok(evidenceBand, "fixture must contain an evidence band");
    evidenceBand.visual.nodes = evidenceBand.visual.nodes.slice(0, count);
    const specPath = join(tempRoot, `evidence-${count}.json`);
    const output = join(tempRoot, `out-${count}`);
    await writeFile(specPath, JSON.stringify(spec));
    const result = spawnSync(process.execPath, [resolve(root, "scripts/build-deck.mjs"), specPath, output], {
      cwd: root,
      encoding: "utf8",
      timeout: 120_000,
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

    const composition = JSON.parse(await readFile(join(output, "auto-composition-spec.json"), "utf8"));
    const evidenceCompositions = composition.bands.filter(({ band }) => spec.bands[band].visual?.family === "evidence");
    assert.equal(evidenceCompositions.length, 2);
    for (const entry of evidenceCompositions) {
      const authoredCount = spec.bands[entry.band].visual.nodes.length;
      const nodes = entry.elements.filter((element) => /^evidence-\d+-label$/.test(element.id));
      const links = entry.elements.filter((element) => /^evidence-link-\d+$/.test(element.id));
      assert.equal(nodes.length, authoredCount);
      assert.equal(links.length, authoredCount < 3 ? authoredCount : 3);
      const linkPoints = links.flatMap(absolutePoints);
      const markers = Array.from({ length: 4 }, (_, index) => entry.elements.find((element) => element.id === `evidence-${index + 1}-mark`));
      assert.ok(markers.slice(0, authoredCount).every(Boolean), `${authoredCount}-node evidence must render every authored node mark`);
      for (const marker of markers.slice(authoredCount).filter(Boolean)) {
        assert.equal(touches(linkPoints, marker), false, `${authoredCount}-node evidence must not link an absent node`);
      }
      for (const [index, marker] of markers.slice(0, authoredCount).entries()) {
        assert.equal(touches(linkPoints, marker), true, `${authoredCount}-node evidence must connect authored node ${index + 1}`);
      }
      if (authoredCount === 3) {
        const thirdLink = links.find((element) => element.id === "evidence-link-3");
        const thirdLinkPoints = absolutePoints(thirdLink);
        assert.equal(touches(thirdLinkPoints, markers[2]), true, "the third authored node must have a meaningful connector");
        const claim = entry.elements.find((element) => element.id === "claim-mark");
        assert.ok(claim, "evidence must render its claim mark");
        assert.equal(touches(thirdLinkPoints, claim), true, "the third connector must attach to the rendered claim");
      }
    }

    const deck = JSON.parse(await readFile(join(output, "deck.excalidraw"), "utf8"));
    const frameIds = evidenceCompositions.map(({ band }) => `b${band}-frame`);
    for (const frameId of frameIds) {
      assert.ok(deck.elements.some((element) => element.id === frameId), `${frameId} must survive final composition`);
    }
  }
});

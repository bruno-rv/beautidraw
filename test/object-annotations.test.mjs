import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { withHarness } from "../scripts/harness-runner.mjs";

const root = resolve(import.meta.dirname, "..");

const annotationText = "Check the source first";
const calloutLabel = "Source requirement";
const calloutNote = "The route must remain inspectable.";

function fixture() {
  return {
    title: "Object annotation regression",
    subtitle: "Native objects, callouts, and handwritten review",
    footer: "Regression fixture",
    bands: [{
      heading: "A measured field",
      deck: "A document field keeps authored support visible.",
      pattern: "canvas",
      accent: "blue",
      height: 800,
      visual: {
        family: "field",
        thesis: "The field keeps the relationship inspectable.",
        focus: "One source role stays inspectable.",
        nodes: [
          { label: "Source document", note: "The approved reference", object: "document" },
        ],
        callouts: [{ kind: "boundary", label: calloutLabel, note: calloutNote }],
        annotations: [{ text: annotationText, x: 0.06, y: 0.66 }],
        explanation: "The field separates the source, path, candidate set, and final verification.",
        example: "A policy question can move from a handbook to a verified answer.",
        tradeoff: "More verification costs time but limits unsupported claims.",
        inspect: "inspect field geometry",
      },
    }],
  };
}

function exactTextElements(deck, value) {
  return deck.elements.filter((element) => element.type === "text" && element.text === value);
}

function assertTextState(elements, frame, value, source) {
  const matches = elements.filter((element) => element.type === "text" && element.text === value);
  assert.equal(matches.length, 1, source + ": " + value + " must be one editable text element");
  assert.notEqual(matches[0].isDeleted, true, source + ": " + value + " must be live");
  assert.notEqual(matches[0].locked, true, source + ": " + value + " must remain editable");
  assert.ok(matches[0].frameId === frame.id, source + ": " + value + " must belong to the fixture frame");
  assert.ok((matches[0].opacity ?? 100) > 0, source + ": " + value + " must be visible");
  assert.ok(matches[0].width > 0 && matches[0].height > 0, source + ": " + value + " must have measured bounds");
  return matches[0];
}

async function buildFixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "beautidraw-object-annotations-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const specPath = join(directory, "spec.json");
  const output = join(directory, "out");
  await writeFile(specPath, JSON.stringify(fixture(), null, 2));
  const result = spawnSync(process.execPath, [resolve(root, "scripts/build-deck.mjs"), specPath, output], {
    cwd: root,
    encoding: "utf8",
    timeout: 180_000,
  });
  assert.equal(result.status, 0, result.stdout + "\n" + result.stderr);
  return {
    output,
    deck: JSON.parse(await readFile(join(output, "deck.excalidraw"), "utf8")),
  };
}

test("object annotation, callout label, and note survive editor restoration", { timeout: 360_000 }, async (t) => {
  const { deck } = await buildFixture(t);
  const frame = deck.elements.find((element) => element.type === "frame" && element.id === "b0-frame");
  assert.ok(frame, "fixture frame must survive the build");
  const members = deck.elements.filter((element) => element.frameId === frame.id);
  const objectElements = members.filter((element) => element.customData?.beautidrawDrawing === true);
  assert.ok(objectElements.length > 0, "field must retain a native object scene");
  const drawingGroups = new Set(objectElements.flatMap((element) => element.groupIds ?? []));
  assert.ok(drawingGroups.size > 0, "the native object must retain an editable group");
  assert.ok(objectElements.every((element) => Array.isArray(element.groupIds) && element.groupIds.length), "native objects must remain grouped");

  for (const value of [annotationText, calloutLabel, calloutNote]) assertTextState(deck.elements, frame, value, "exported");
  const annotationElement = exactTextElements(deck, annotationText)[0];
  assert.equal(annotationElement.role, "handwritten");
  assert.equal(annotationElement.customData?.beautidrawAnnotation, true);

  for (const viewport of [{ width: 1600, height: 900 }, { width: 1280, height: 800 }]) {
    await t.test(viewport.width + "x" + viewport.height, async () => {
      await withHarness(async ({ page }) => {
        const fidelity = await page.evaluate(async (scene) => {
          const report = await window.__bdLoadScene(scene);
          const restored = window.__bdEditor.getSceneElements();
          return {
            report,
            restored: restored.map((element) => ({
              id: element.id,
              type: element.type,
              text: element.text,
              frameId: element.frameId,
              role: element.role,
              locked: element.locked,
              isDeleted: element.isDeleted,
              annotation: element.customData?.beautidrawAnnotation,
              opacity: element.opacity,
              width: element.width,
              height: element.height,
            })),
          };
        }, deck);
        assert.equal(fidelity.report.state, "ready", viewport.width + "x" + viewport.height + " must reach Ready");
        const report = fidelity.report.frames.find((entry) => entry.frameId === frame.id);
        assert.ok(report, "fixture fidelity report must include the frame");
        assert.deepEqual(report.clippedElementIds, []);
        assert.deepEqual(report.overlapElementIds, []);
        assert.deepEqual(report.obscuredByChromeElementIds, []);
        assert.deepEqual(report.geometryElementIds, []);
        assert.ok(report.minimumEffectiveTextPx >= 12);
        for (const value of [annotationText, calloutLabel, calloutNote]) assertTextState(fidelity.restored, frame, value, "restored");
        const restoredAnnotation = fidelity.restored.find((element) => element.text === annotationText);
        assert.equal(restoredAnnotation.role, "handwritten");
        assert.equal(restoredAnnotation.annotation, true);
      }, { viewport });
    });
  }
});

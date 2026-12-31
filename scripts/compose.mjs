// Fill `canvas` bands in a generated Beautidraw deck with deterministic,
// frame-relative Excalidraw compositions.
//
// Usage:
//   node scripts/compose.mjs <deck.excalidraw> <composition-spec.json> <outdir>

// Coordinates in composition-spec.json are normalized to the band's body
// area (0..1). The script converts them through Excalidraw's browser API,
// embeds PNG assets, preserves frame ordering, and rerenders the final deck.

import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, normalize, resolve } from "node:path";
import {
  BODY_INSET,
  BOUND_TEXT_PADDING,
  DATA_HEADER_IMAGE_GAP,
  DATA_IMAGE_MIN_HEIGHT,
  DECK_BODY_GAP,
  FRAME_PAD_BOTTOM,
  FONT,
  FONT_NAME,
  PAGE_WIDTH,
  RAMP,
  USABLE_H,
  USABLE_W,
} from "./layout.mjs";
import { runCli } from "./cli.mjs";
import { readJsonInput, resolveAssetWithinRoot } from "./preflight.mjs";

const usage = "usage: node scripts/compose.mjs <deck.excalidraw> <composition-spec.json> <outdir>\n       embeds composed canvas frames into a generated deck and rerenders it.";
const status = await runCli("compose", async ({ values }) => {
const { deckArg, compositionArg, outArg } = values;

const deckPath = resolve(deckArg);
const compositionPath = resolve(compositionArg);
const compositionDir = dirname(compositionPath);
const outDir = resolve(outArg);
async function readJsonOrExit(path, label) {
  return readJsonInput(path, { label });
}
const deck = await readJsonOrExit(deckPath, "deck");
const spec = await readJsonOrExit(compositionPath, "composition spec");
const diagnostics = await readJsonOrExit(resolve(dirname(deckPath), "diagnostics.json"), "layout diagnostics");

if (!Array.isArray(spec.bands) || spec.bands.length === 0) {
  throw new Error("composition-spec.bands must be a non-empty array");
}

const canvasBands = new Set(
  (diagnostics.diagnostics?.bands ?? [])
    .filter((band) => band.pattern === "canvas")
    .map((band) => band.index),
);
const requestedBands = new Set();
const imageModes = new Set(["scene", "side", "focal", "background"]);
const elementTypes = new Set(["text", "rectangle", "ellipse", "diamond", "triangle", "line", "arrow"]);
const existingIds = new Set(
  deck.elements
    .filter((element) => element.customData?.beautidrawComposition !== true)
    .map((element) => element.id),
);
const requestedIds = new Set();
const hexColor = /^#[0-9a-f]{6}$/i;

const normalized = (value, where, { positive = false } = {}) => {
  if (!Number.isFinite(value) || value < 0 || value > 1 || (positive && value === 0)) {
    throw new Error(`${where} must be ${positive ? "greater than 0 and " : ""}between 0 and 1`);
  }
  return value;
};

const frames = new Map(
  deck.elements.filter((element) => element.type === "frame").map((frame) => [frame.id, frame]),
);

const bodyForBand = (band) => {
  const frameId = `b${band}-frame`;
  const frame = frames.get(frameId);
  if (!frame) throw new Error(`composition band ${band}: frame ${frameId} not found`);
  const deckLine = deck.elements.find((element) => element.id === `b${band}-deck`);
  if (!deckLine) throw new Error(`composition band ${band}: deck line not found`);
  const x = frame.x + BODY_INSET;
  const y = deckLine.y + deckLine.height + DECK_BODY_GAP;
  return {
    frame,
    frameId,
    x,
    y,
    width: frame.width - 2 * BODY_INSET,
    height: frame.y + frame.height - FRAME_PAD_BOTTOM - y,
  };
};

const files = { ...(deck.files ?? {}) };
const manifest = [];
const prepared = [];
const portablePath = (value, where) => {
  if (
    typeof value !== "string" ||
    value.trim() === "" ||
    isAbsolute(value) ||
    value.startsWith("/") ||
    /^[A-Za-z]:[\\/]/.test(value) ||
    value.split(/[\\/]/).includes("..")
  ) {
    throw new Error(`${where} must be a deck-relative path`);
  }
  const normalized = normalize(value);
  if (normalized === ".." || normalized.startsWith("../") || normalized.startsWith("..\\")) {
    throw new Error(`${where} must stay inside the deck directory`);
  }
  return normalized;
};

for (const entry of spec.bands) {
  if (!Number.isInteger(entry.band) || entry.band < 0) {
    throw new Error("composition band must be a non-negative integer");
  }
  if (requestedBands.has(entry.band)) throw new Error(`composition band ${entry.band}: duplicate entry`);
  requestedBands.add(entry.band);
  if (!canvasBands.has(entry.band)) {
    throw new Error(`composition band ${entry.band}: target must use pattern \"canvas\"`);
  }
  if (entry.lane !== "composed" && entry.lane !== "hybrid") {
    throw new Error(`composition band ${entry.band}: lane must be \"composed\" or \"hybrid\"`);
  }
  if (typeof entry.surfaceColor !== "string" || !hexColor.test(entry.surfaceColor)) {
    throw new Error(`composition band ${entry.band}: surfaceColor must be a six-digit hex color`);
  }

  const body = bodyForBand(entry.band);
  const skeletons = [];
  const surfaceId = `b${entry.band}-composition-surface`;
  if (existingIds.has(surfaceId)) throw new Error(`band ${entry.band}: surface id collides with the base deck`);
  requestedIds.add(surfaceId);
  skeletons.push({
    id: surfaceId,
    type: "rectangle",
    x: body.x,
    y: body.y,
    width: body.width,
    height: body.height,
    strokeColor: entry.surfaceColor,
    backgroundColor: entry.surfaceColor,
    strokeWidth: 0,
    roughness: 0,
    customData: { beautidrawCompositionKind: "surface" },
  });

  if (entry.image) {
    const image = entry.image;
    const imageFile = portablePath(image.file, `band ${entry.band} image file`);
    const imagePath = await resolveAssetWithinRoot(compositionDir, imageFile, {
      label: `band ${entry.band} image file`,
    });
    const bytes = await readFile(imagePath);
    const pngSignature = bytes.subarray(0, 8).toString("hex");
    if (pngSignature !== "89504e470d0a1a0a") throw new Error(`${image.file}: only PNG assets are supported`);
    const pixelWidth = bytes.readUInt32BE(16);
    const pixelHeight = bytes.readUInt32BE(20);
    const x = normalized(image.x, `band ${entry.band} image.x`);
    const y = normalized(image.y, `band ${entry.band} image.y`);
    const width = normalized(image.width, `band ${entry.band} image.width`, { positive: true });
    const height = normalized(image.height, `band ${entry.band} image.height`, { positive: true });
    if (x + width > 1 || y + height > 1) throw new Error(`band ${entry.band} image exceeds body bounds`);
    if (!imageModes.has(image.mode)) {
      throw new Error(`band ${entry.band} image.mode must be scene, side, focal, or background`);
    }
    if (typeof image.use !== "string" || image.use.trim() === "") {
      throw new Error(`band ${entry.band} image requires use`);
    }
    if (typeof image.description !== "string" || image.description.trim() === "") {
      throw new Error(`band ${entry.band} image requires description distinct from use`);
    }
    if (image.description.trim() === image.use.trim()) {
      throw new Error(`band ${entry.band} image description must be distinct from use`);
    }
    if (!Number.isFinite(image.opacity ?? 100) || (image.opacity ?? 100) < 1 || (image.opacity ?? 100) > 100) {
      throw new Error(`band ${entry.band} image.opacity must be from 1 to 100`);
    }
    const targetWidth = body.width * width;
    const targetHeight = body.height * height;
    const aspectDelta = Math.abs(pixelWidth / pixelHeight - targetWidth / targetHeight) / (targetWidth / targetHeight);
    if (aspectDelta > 0.02) {
      throw new Error(
        `band ${entry.band} image aspect ${pixelWidth}x${pixelHeight} does not match target ${targetWidth.toFixed(1)}x${targetHeight.toFixed(1)}`,
      );
    }
    const digest = createHash("sha1").update(bytes).digest("hex");
    const id = `b${entry.band}-composition-image`;
    if (existingIds.has(id) || requestedIds.has(id)) {
      throw new Error(`band ${entry.band}: image id collides with the base deck`);
    }
    requestedIds.add(id);
    skeletons.push({
      id,
      type: "image",
      x: body.x + body.width * x,
      y: body.y + body.height * y,
      width: targetWidth,
      height: targetHeight,
      fileId: digest,
      status: "saved",
      scale: [1, 1],
      crop: null,
      opacity: image.opacity ?? 100,
      customData: { beautidrawCompositionKind: "image", mode: image.mode },
    });
    files[digest] = {
      id: digest,
      mimeType: "image/png",
      dataURL: `data:image/png;base64,${bytes.toString("base64")}`,
      created: Date.now(),
    };
    manifest.push({
      path: portablePath(image.path ?? image.file, `band ${entry.band} image path`),
      sha1: digest,
      band: entry.band,
      mode: image.mode,
      use: image.use,
      description: image.description,
      pixelWidth,
      pixelHeight,
      dimensions: { width: pixelWidth, height: pixelHeight },
      targetWidth,
      targetHeight,
    });
  }

  for (const element of entry.elements ?? []) {
    if (typeof element.id !== "string" || !/^[a-z0-9-]+$/.test(element.id)) {
      throw new Error(`band ${entry.band} element id must use lowercase letters, digits, and hyphens`);
    }
    if (!elementTypes.has(element.type)) {
      throw new Error(`band ${entry.band} ${element.id}: unsupported type "${element.type}"`);
    }
    const finalId = `b${entry.band}-${element.id}`;
    if (requestedIds.has(finalId)) {
      if (element.id === "composition-image" || element.id === "composition-surface") {
        throw new Error(`band ${entry.band}: element id "${element.id}" collides with a reserved composition id`);
      }
      throw new Error(`band ${entry.band}: duplicate element id "${element.id}"`);
    }
    if (existingIds.has(finalId)) throw new Error(`band ${entry.band}: element id "${element.id}" collides with the base deck`);
    requestedIds.add(finalId);
    const x = normalized(element.x, `band ${entry.band} ${element.id}.x`);
    const y = normalized(element.y, `band ${entry.band} ${element.id}.y`);
    const skeleton = {
      ...element,
      id: finalId,
      x: body.x + body.width * x,
      y: body.y + body.height * y,
    };
    if (skeleton.customData?.semanticLabelId || skeleton.customData?.semanticLabelFor) {
      skeleton.customData = {
        ...skeleton.customData,
        ...(skeleton.customData.semanticLabelId
          ? { semanticLabelId: `b${entry.band}-${skeleton.customData.semanticLabelId}` }
          : {}),
        ...(skeleton.customData.semanticLabelFor
          ? { semanticLabelFor: `b${entry.band}-${skeleton.customData.semanticLabelFor}` }
          : {}),
      };
    }
    if (element.width != null) {
      const width = normalized(element.width, `band ${entry.band} ${element.id}.width`, { positive: true });
      if (x + width > 1) throw new Error(`band ${entry.band} ${element.id} exceeds body width`);
      skeleton.width = body.width * width;
    }
    if (element.height != null) {
      const height = normalized(element.height, `band ${entry.band} ${element.id}.height`, { positive: true });
      if (y + height > 1) throw new Error(`band ${entry.band} ${element.id} exceeds body height`);
      skeleton.height = body.height * height;
    }
    if (Array.isArray(element.points)) {
      if (!Number.isFinite(element.width) || !Number.isFinite(element.height)) {
        throw new Error(`band ${entry.band} ${element.id}: points require width and height`);
      }
      if (
        element.points.length < 2 ||
        !element.points.every(
          (point) =>
            Array.isArray(point) &&
            point.length === 2 &&
            point.every((value) => Number.isFinite(value) && value >= 0 && value <= 1),
        )
      ) {
        throw new Error(`band ${entry.band} ${element.id}: points must be normalized [x,y] tuples`);
      }
      const scaledPoints = element.points.map(([px, py]) => [px * skeleton.width, py * skeleton.height]);
      // Excalidraw 0.18.1 binds linear elements relative to their first point
      // and assumes that point is [0, 0]. Preserve the authored geometry by
      // moving the skeleton origin to that first point, then retaining signed
      // offsets for every remaining point (including routed/reversed paths).
      const [originX, originY] = scaledPoints[0];
      skeleton.x += originX;
      skeleton.y += originY;
      skeleton.points = scaledPoints.map(([px, py]) => [px - originX, py - originY]);
    } else if (element.type === "line" || element.type === "arrow") {
      throw new Error(`band ${entry.band} ${element.id}: points are required for ${element.type}`);
    }
    delete skeleton.lane;
    skeletons.push(skeleton);
  }

  if (skeletons.length === 0) throw new Error(`composition band ${entry.band}: image or elements required`);
  prepared.push({ entry, body, skeletons });
}

for (const band of canvasBands) {
  if (!requestedBands.has(band)) throw new Error(`canvas band ${band} has no composition entry`);
}

// Composition emits text from semantic skeletons, which can use a different
// role/size corpus from the base layout. Keep the exact text descriptor (not a
// character approximation) so the browser gate verifies the same tuple the
// converter will measure.
const compositionFontRequirements = (() => {
  const seen = new Set();
  const requirements = [];
  const add = (descriptor, fallbackRole = "prose") => {
    if (!descriptor || typeof descriptor.text !== "string" || !descriptor.text.trim()) return;
    const role = descriptor.role === "mono" || descriptor.role === "handwritten" ? descriptor.role : fallbackRole;
    const size = descriptor.fontSize;
    if (!Number.isFinite(size)) return;
    const family = FONT_NAME[role] ?? FONT_NAME.prose;
    const key = JSON.stringify([role, family, size, descriptor.text]);
    if (seen.has(key)) return;
    seen.add(key);
    requirements.push({ role, family, size, text: descriptor.text });
  };
  for (const skeleton of prepared.flatMap((item) => item.skeletons)) {
    if (skeleton.type === "text") add(skeleton);
    if (skeleton.label) add(skeleton.label, skeleton.role ?? "prose");
  }
  return requirements;
})();

const { withHarness } = await import("./harness-runner.mjs");
const result = await withHarness(async ({ page }) =>
  page.evaluate(
    async ({ deck, prepared, files, fontRequirements, validationConfig }) => {
      const api = window.__bdApi;
      const roleFontFamily = validationConfig.fontFamily;
      await Promise.all(fontRequirements.map(({ family, size, text }) => document.fonts.load(`${size}px "${family}"`, text)));
      await document.fonts.ready;
      const missingFontTuples = fontRequirements.filter(({ family, size, text }) => !document.fonts.check(`${size}px "${family}"`, text));
      if (missingFontTuples.length) {
        const tuple = missingFontTuples[0];
        throw new Error(`composition font gate failed for ${tuple.role}:${tuple.family}@${tuple.size} "${tuple.text}"`);
      }
      const sizeFromConvertedBounds = (item, skeletons = item.skeletons) => skeletons.map((skeleton) => {
        if (skeleton.type === "text" && skeleton.customData?.beautidrawMeasuredText) {
          const role = skeleton.role ?? "prose";
          const fontFamily = roleFontFamily[role] ?? roleFontFamily.prose;
          const [measured] = api.convertToExcalidrawElements([{
            id: `${skeleton.id}-measurement`,
            type: "text",
            x: 0,
            y: 0,
            text: skeleton.text,
            fontSize: skeleton.fontSize,
            fontFamily,
            role,
            textAlign: skeleton.textAlign ?? "left",
          }], { regenerateIds: false });
          const x = skeleton.textAlign === "right" ? skeleton.x - measured.width : skeleton.x;
          const y = skeleton.y;
          const horizontalAvailable = skeleton.textAlign === "right"
            ? skeleton.x - item.body.x
            : item.body.x + item.body.width - x;
          const availableWidth = Math.min(
            horizontalAvailable,
            Number.isFinite(skeleton.customData?.beautidrawMaxWidth)
              ? skeleton.customData.beautidrawMaxWidth * item.body.width
              : Number.POSITIVE_INFINITY,
          );
          if (measured.width <= availableWidth + 0.5) {
            return {
              ...skeleton,
              x,
              width: measured.width,
              height: measured.height,
              role,
              fontFamily,
              textAlign: skeleton.textAlign === "right" ? "left" : skeleton.textAlign,
              customData: {
                ...(skeleton.customData ?? {}),
                beautidrawMeasuredBounds: { x, y, width: measured.width, height: measured.height },
              },
            };
          }
          if (availableWidth <= 2 * validationConfig.boundTextPadding) {
            throw new Error(`${skeleton.id}: converter-derived text has no available body width; shorten or reposition the authored text`);
          }
          const width = availableWidth;
          const containerX = skeleton.textAlign === "right" ? skeleton.x - width : skeleton.x;
          const [wrappedContainer] = api.convertToExcalidrawElements([{
            id: `${skeleton.id}-container-measurement`,
            type: "rectangle",
            x: 0,
            y: 0,
            width,
            strokeColor: "transparent",
            backgroundColor: "transparent",
            strokeWidth: 0,
            roughness: 0,
            label: {
              text: skeleton.text,
              fontSize: skeleton.fontSize,
              fontFamily,
              role,
              textAlign: skeleton.textAlign ?? "left",
              strokeColor: skeleton.strokeColor,
              roughness: 0,
            },
          }], { regenerateIds: false });
          const height = wrappedContainer.height;
          if (y + height > item.body.y + item.body.height + 0.5) {
            throw new Error(`${skeleton.id}: converter-derived text bounds exceed the composition body (y=${y.toFixed(1)}, height=${height.toFixed(1)}, bodyBottom=${(item.body.y + item.body.height).toFixed(1)}, fontSize=${skeleton.fontSize}, ff=${fontFamily}); shorten or reposition the authored text`);
          }
          return {
            id: skeleton.id,
            type: "rectangle",
            x: containerX,
            y,
            width,
            height,
            strokeColor: "transparent",
            backgroundColor: "transparent",
            strokeWidth: 0,
            roughness: 0,
            role,
            customData: {
              ...(skeleton.customData ?? {}),
              beautidrawTextContainer: true,
              beautidrawMeasuredBounds: { x: containerX, y, width, height },
            },
            label: {
              text: skeleton.text,
              fontSize: skeleton.fontSize,
              fontFamily,
              role,
              textAlign: skeleton.textAlign ?? "left",
              strokeColor: skeleton.strokeColor,
              roughness: 0,
            },
          };
        }
        if (skeleton.type === "text") {
          const role = skeleton.role ?? "prose";
          return { ...skeleton, role, fontFamily: roleFontFamily[role] ?? roleFontFamily.prose };
        }
        if (!skeleton.customData?.beautidrawAutoSize || !skeleton.label) return skeleton;
        const role = skeleton.label.role ?? skeleton.role ?? "prose";
        const fontFamily = roleFontFamily[role] ?? roleFontFamily.prose;
        const [measured] = api.convertToExcalidrawElements([{
          id: `${skeleton.id}-measurement`,
          type: "text",
          x: 0,
          y: 0,
          text: skeleton.label.text,
          fontSize: skeleton.label.fontSize,
          fontFamily,
          role,
        }], { regenerateIds: false });
        const x = skeleton.x;
        const y = skeleton.y;
        const availableWidth = Math.min(
          item.body.x + item.body.width - x,
          Number.isFinite(skeleton.width) ? skeleton.width : Number.POSITIVE_INFINITY,
        );
        // Skeleton width is only a maximum wrap width; the converter still
        // supplies the measured minimum width and resulting height.
        const width = Math.min(
          Math.max(measured.width + 2 * validationConfig.boundTextPadding, skeleton.width),
          availableWidth,
        );
        const [wrapped] = api.convertToExcalidrawElements([{
          id: `${skeleton.id}-container-measurement`,
          type: "rectangle",
          x: 0,
          y: 0,
          width,
          label: { ...skeleton.label, role, fontFamily, textAlign: skeleton.label.textAlign ?? "left" },
        }], { regenerateIds: false });
        const height = wrapped.height;
        if (y + height > item.body.y + item.body.height + 0.5) {
          throw new Error(`${skeleton.id}: converter-derived label bounds exceed the composition body (y=${y.toFixed(1)}, height=${height.toFixed(1)}, bodyBottom=${(item.body.y + item.body.height).toFixed(1)}); shorten or reposition the authored text`);
        }
        return {
          ...skeleton,
          width,
          height,
          role,
          fontFamily,
          label: { ...skeleton.label, role, fontFamily },
          customData: {
            ...(skeleton.customData ?? {}),
            beautidrawMeasuredBounds: { x, y, width, height },
          },
        };
      });
      const measureAtBody = (item, skeletons) => sizeFromConvertedBounds(
        item,
        skeletons.map((skeleton) => (
          skeleton.type === "text" || skeleton.customData?.beautidrawAutoSize
            ? { ...skeleton, y: item.body.y }
            : skeleton
        )),
      );
      const geometryBounds = (element) => {
        if ((element.type === "line" || element.type === "arrow") && Array.isArray(element.points) && element.points.length) {
          const xs = element.points.map(([x]) => x);
          const ys = element.points.map(([, y]) => y);
          const minX = Math.min(...xs);
          const minY = Math.min(...ys);
          return {
            x: element.x + minX,
            y: element.y + minY,
            width: Math.max(...xs) - minX,
            height: Math.max(...ys) - minY,
          };
        }
        return { x: element.x, y: element.y, width: element.width ?? 0, height: element.height ?? 0 };
      };
      const measuredLayout = (item, skeletons) => {
        const measured = measureAtBody(item, skeletons);
        return measured.map((element, index) => ({ ...element, y: skeletons[index].y }));
      };
      const editorialColumns = new Set(["left", "right", "callout", "callout2", "evidence"]);
      const editorialTag = (skeleton) => skeleton.customData?.beautidrawEditorialColumn;
      const positionBelowMeasuredText = (item, skeletons) => {
        const anchorRefs = skeletons
          .map((skeleton) => skeleton.customData?.beautidrawBelowTextId)
          .filter((id) => typeof id === "string" && id.trim() !== "");
        const anchorIds = new Set(anchorRefs.flatMap((id) => [id, `b${item.entry.band}-${id}`]));
        if (!anchorIds.size) return skeletons;
        const originalY = new Map(skeletons.map((skeleton) => [skeleton.id, skeleton.y]));
        let positioned = skeletons.map((skeleton) => ({ ...skeleton }));
        const notes = skeletons
          .filter((skeleton) => skeleton.customData?.beautidrawBelowTextId)
          .sort((left, right) => left.y - right.y);
        for (const noteSkeleton of notes) {
          const currentNote = positioned.find((skeleton) => skeleton.id === noteSkeleton.id);
          const anchorId = noteSkeleton.customData.beautidrawBelowTextId;
          const anchorSkeleton = positioned.find((skeleton) => skeleton.id === anchorId || skeleton.id === `b${item.entry.band}-${anchorId}`);
          if (!currentNote || !anchorSkeleton) throw new Error(`${noteSkeleton.id}: measured anchor ${anchorId} is missing`);
          const [anchor] = sizeFromConvertedBounds(item, [anchorSkeleton]);
          const gap = Number.isFinite(noteSkeleton.customData?.beautidrawBelowTextGap)
            ? noteSkeleton.customData.beautidrawBelowTextGap * item.body.height
            : 0;
          const targetY = Math.max(
            originalY.get(noteSkeleton.id) ?? currentNote.y,
            anchor.y + anchor.height + gap,
          );
          const delta = targetY - currentNote.y;
          const lane = noteSkeleton.customData?.beautidrawTextFlowLane;
          positioned = positioned.map((skeleton) => {
            if (skeleton.id === noteSkeleton.id) return { ...skeleton, y: targetY };
            if (
              delta > 0 && lane && skeleton.customData?.beautidrawTextFlowLane === lane &&
              (originalY.get(skeleton.id) ?? skeleton.y) > (originalY.get(noteSkeleton.id) ?? noteSkeleton.y)
            ) return { ...skeleton, y: skeleton.y + delta };
            return skeleton;
          });
        }
        return positioned;
      };
      const reflowEditorial = (item, skeletons) => {
        const tagged = skeletons.filter((skeleton) => editorialTag(skeleton) !== undefined);
        if (!tagged.length) return skeletons;
        for (const skeleton of tagged) {
          if (!editorialColumns.has(editorialTag(skeleton))) {
            throw new Error(`${skeleton.id}: unsupported editorial column "${editorialTag(skeleton)}"`);
          }
        }
        const measured = measuredLayout(item, tagged);
        const byId = new Map(measured.map((element) => [element.id, element]));
        const gap = Math.max(8, item.body.height * 0.012);
        const bodyBottom = item.body.y + item.body.height;
        const columns = ["left", "right", "callout", "callout2"].map((column) => tagged.filter((skeleton) => editorialTag(skeleton) === column));
        const evidence = tagged.filter((skeleton) => editorialTag(skeleton) === "evidence");
        const heightOf = (members) => members.reduce((height, skeleton, index) => {
          const element = byId.get(skeleton.id);
          if (!element) throw new Error(`${skeleton.id}: editorial text could not be measured`);
          return height + element.height + (index ? gap : 0);
        }, 0);
        const columnHeights = columns.map(heightOf);
        const evidenceHeight = heightOf(evidence);
        const tallestColumn = Math.max(0, ...columnHeights);
        const totalHeight = tallestColumn + (evidenceHeight ? gap + evidenceHeight : 0);
        const preferredStart = item.body.y + item.body.height * 0.76;
        const start = Math.min(preferredStart, bodyBottom - totalHeight);
        if (start < item.body.y - 0.5) {
          throw new Error(`band ${item.entry.band}: editorial support cannot fit inside the composition body; shorten the support text or grow the canvas height and rerun`);
        }
        const positions = new Map();
        const placeColumn = (members, origin) => {
          let cursor = origin;
          for (const skeleton of members) {
            const element = byId.get(skeleton.id);
            if (!element) throw new Error(`${skeleton.id}: editorial text could not be measured`);
            positions.set(skeleton.id, { ...skeleton, y: cursor });
            cursor += element.height + gap;
          }
          return cursor;
        };
        for (const column of columns) placeColumn(column, start);
        placeColumn(evidence, start + tallestColumn + (evidenceHeight ? gap : 0));
        return skeletons.map((skeleton) => positions.get(skeleton.id) ?? skeleton);
      };
      const fitGrid = (item, skeletons) => {
        const tagged = skeletons.filter((skeleton) => skeleton.customData?.beautidrawGridRow !== undefined);
        const zones = skeletons.filter((skeleton) => skeleton.customData?.beautidrawZone === true);
        if (!tagged.length) return skeletons;
        const rows = new Map();
        for (const skeleton of tagged) {
          const row = skeleton.customData.beautidrawGridRow;
          if (!Number.isInteger(row) || row < 0 || row > 1) {
            throw new Error(`${skeleton.id}: beautidrawGridRow must be numeric 0 or 1`);
          }
          if (!rows.has(row)) rows.set(row, []);
          rows.get(row).push(skeleton);
        }
        const rowEntries = [...rows.entries()].sort(([left], [right]) => left - right);
        const measured = measuredLayout(item, tagged);
        const measuredById = new Map(measured.map((element) => [element.id, element]));
        const zoneMeasured = measuredLayout(item, zones);
        const zoneBottom = zoneMeasured.reduce(
          (bottom, element) => Math.max(bottom, geometryBounds(element).y + geometryBounds(element).height),
          item.body.y,
        );
        const gutter = Math.max(16, item.body.height * 0.025);
        const footerTop = skeletons
          .filter((skeleton) => editorialTag(skeleton) !== undefined)
          .reduce((top, skeleton) => Math.min(top, skeleton.y), item.body.y + item.body.height);
        const gridTop = zones.length ? zoneBottom + gutter : Math.min(...tagged.map((skeleton) => skeleton.y));
        const gridBottom = footerTop - gutter;
        if (gridBottom <= gridTop + 1) {
          throw new Error(`band ${item.entry.band}: field/matrix grid has no room between measured zones and editorial support`);
        }
        const rowGap = Math.max(12, item.body.height * 0.018);
        const boundsFor = (skeleton, transformed) => {
          const measuredElement = measuredById.get(skeleton.id);
          return measuredElement && (skeleton.type === "text" || skeleton.label)
            ? geometryBounds({ ...measuredElement, y: transformed.y })
            : geometryBounds(transformed);
        };
        const artworkFor = (row) => row.filter((skeleton) => skeleton.type !== "text" && !skeleton.label);
        const artworkAnchors = (row) => {
          const groups = new Map();
          for (const skeleton of artworkFor(row)) {
            const key = skeleton.customData?.beautidrawObject ?? skeleton.id;
            const next = geometryBounds(skeleton);
            const bounds = groups.get(key);
            if (!bounds) {
              groups.set(key, { ...next });
              continue;
            }
            const minX = Math.min(bounds.x, next.x);
            const minY = Math.min(bounds.y, next.y);
            const maxX = Math.max(bounds.x + bounds.width, next.x + next.width);
            const maxY = Math.max(bounds.y + bounds.height, next.y + next.height);
            groups.set(key, { x: minX, y: minY, width: maxX - minX, height: maxY - minY });
          }
          return new Map([...groups].map(([key, bounds]) => [key, {
            x: bounds.x + bounds.width / 2,
            y: bounds.y,
          }]));
        };
        const scaleArtwork = (skeleton, anchors, scale) => {
          const anchor = anchors.get(skeleton.customData?.beautidrawObject ?? skeleton.id);
          if (!anchor || skeleton.type === "text" || skeleton.label) return skeleton;
          const next = {
            ...skeleton,
            x: anchor.x + (skeleton.x - anchor.x) * scale,
            y: anchor.y + (skeleton.y - anchor.y) * scale,
          };
          if (Number.isFinite(skeleton.width)) next.width = skeleton.width * scale;
          if (Number.isFinite(skeleton.height)) next.height = skeleton.height * scale;
          if (Array.isArray(skeleton.points)) next.points = skeleton.points.map(([x, y]) => [x * scale, y * scale]);
          return next;
        };
        const layoutAtScale = (scale) => {
          const positioned = new Map();
          let cursor = gridTop;
          for (const [, row] of rowEntries) {
            const anchors = artworkAnchors(row);
            const transformed = row.map((skeleton) => scaleArtwork(skeleton, anchors, scale));
            const rowBounds = transformed.map((element, index) => boundsFor(row[index], element));
            const rowMin = Math.min(...rowBounds.map((bounds) => bounds.y));
            const rowMax = Math.max(...rowBounds.map((bounds) => bounds.y + bounds.height));
            const delta = cursor - rowMin;
            transformed.forEach((skeleton) => positioned.set(skeleton.id, { ...skeleton, y: skeleton.y + delta }));
            cursor = rowMax + delta + rowGap;
          }
          return { positioned, bottom: cursor - rowGap };
        };
        const currentRows = rowEntries.map(([, row]) => {
          const rowBounds = row.map((skeleton) => boundsFor(skeleton, skeleton));
          return {
            top: Math.min(...rowBounds.map((bounds) => bounds.y)),
            bottom: Math.max(...rowBounds.map((bounds) => bounds.y + bounds.height)),
          };
        });
        const currentFits = currentRows.every((row, index) =>
          row.top >= gridTop - 0.5 && row.bottom <= gridBottom + 0.5 &&
          (index === 0 || row.top >= currentRows[index - 1].bottom + rowGap - 0.5),
        );
        if (currentFits) return skeletons;
        let layout = layoutAtScale(1);
        if (layout.bottom > gridBottom + 0.5) {
          const minimum = 0.50;
          if (layoutAtScale(minimum).bottom > gridBottom + 0.5) {
            throw new Error(`band ${item.entry.band}: field/matrix grid cannot fit between measured zones and editorial support without shrinking text; shorten the labels or grow the canvas height and rerun`);
          }
          let low = minimum;
          let high = 1;
          for (let attempt = 0; attempt < 28; attempt += 1) {
            const mid = (low + high) / 2;
            if (layoutAtScale(mid).bottom <= gridBottom + 0.5) low = mid;
            else high = mid;
          }
          layout = layoutAtScale(low);
        }
        return skeletons.map((skeleton) => layout.positioned.get(skeleton.id) ?? skeleton);
      };
      const imageAdjustments = [];
      const positionDataImageBelowHeader = (item) => {
        const anchorId = item.entry.image?.anchorBelow;
        if (!anchorId) return;
        const image = item.skeletons.find((skeleton) => skeleton.type === "image");
        const anchor = item.skeletons.find((skeleton) => skeleton.id === `b${item.entry.band}-${anchorId}`);
        if (!image || !anchor) throw new Error(`band ${item.entry.band}: data header/image anchor is missing`);
        const [measuredHeader] = sizeFromConvertedBounds(item, [anchor]);
        const originalY = image.y;
        const originalBottom = image.y + image.height;
        const targetY = Math.max(
          originalY,
          measuredHeader.y + measuredHeader.height + item.body.height * validationConfig.dataHeaderImageGap,
        );
        if (targetY <= originalY + 0.5) return;
        const availableHeight = originalBottom - targetY;
        const minimumHeight = item.body.height * validationConfig.dataImageMinHeight;
        if (availableHeight < minimumHeight) {
          throw new Error(`band ${item.entry.band}: data header leaves insufficient room for the illustration image; shorten the thesis/focus or grow the canvas height and rerun`);
        }
        const scale = Math.min(1, availableHeight / image.height);
        const height = image.height * scale;
        const width = image.width * scale;
        const x = item.entry.image.side === "right" ? image.x + image.width - width : image.x;
        imageAdjustments.push({ band: item.entry.band, targetWidth: width, targetHeight: height });
        item.skeletons = item.skeletons.map((skeleton) => skeleton === image ? { ...skeleton, x, y: targetY, width, height } : skeleton);
      };
      const annotationCandidates = [
        [0.05, 0.18], [0.30, 0.18], [0.55, 0.18],
        [0.05, 0.30], [0.30, 0.30], [0.55, 0.30],
        [0.05, 0.42], [0.30, 0.42], [0.55, 0.42],
        [0.05, 0.54], [0.30, 0.54], [0.55, 0.54],
        [0.05, 0.60], [0.30, 0.60], [0.55, 0.60],
        [0.05, 0.66], [0.30, 0.66], [0.55, 0.66],
        [0.05, 0.70], [0.30, 0.70], [0.55, 0.70],
      ];
      const annotationOverlaps = (a, b) => {
        if (!Number.isFinite(a.width) || !Number.isFinite(a.height) ||
          !Number.isFinite(b.width) || !Number.isFinite(b.height)) return false;
        if (b.type === "line" || b.type === "arrow") return window.__bdStrokeIntersectsText(b, a);
        return Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0 &&
          Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0;
      };
      const inside = (bounds, item) => {
        const { body } = item;
        const { frame } = body;
        return (
          bounds.x >= body.x - 0.5 &&
          bounds.y >= body.y - 0.5 &&
          bounds.x + bounds.width <= body.x + body.width + 0.5 &&
          bounds.y + bounds.height <= body.y + body.height + 0.5 &&
          bounds.x >= frame.x - 0.5 &&
          bounds.y >= frame.y - 0.5 &&
          bounds.x + bounds.width <= frame.x + frame.width + 0.5 &&
          bounds.y + bounds.height <= frame.y + frame.height + 0.5
        );
      };
      const byFrame = new Map();
      for (const item of prepared) {
        positionDataImageBelowHeader(item);
        const annotationSkeletons = item.skeletons.filter((skeleton) => skeleton.customData?.beautidrawAnnotation === true);
        const familySkeletons = item.skeletons.filter((skeleton) => skeleton.customData?.beautidrawAnnotation !== true);
        const footerSkeletons = familySkeletons.filter((skeleton) => editorialTag(skeleton) !== undefined);
        const nonFooterSkeletons = familySkeletons.filter((skeleton) => editorialTag(skeleton) === undefined);
        const positionedNonFooterSkeletons = positionBelowMeasuredText(item, nonFooterSkeletons);
        const flowedFamilySkeletons = reflowEditorial(item, [...positionedNonFooterSkeletons, ...footerSkeletons]);
        const flowedById = new Map(flowedFamilySkeletons.map((skeleton) => [skeleton.id, skeleton]));
        const orderedFlowSkeletons = familySkeletons.map((skeleton) => flowedById.get(skeleton.id) ?? skeleton);
        const positionedFamilySkeletons = fitGrid(item, orderedFlowSkeletons);
        const familySized = sizeFromConvertedBounds(item, positionedFamilySkeletons);
        const familyConverted = api.convertToExcalidrawElements(familySized, { regenerateIds: false });
        const familyCollisionElements = familyConverted.filter(
          (element) => element && element.customData?.beautidrawCompositionKind !== "surface",
        );
        const placedAnnotationBounds = [];
        const annotationConverted = [];
        for (const skeleton of annotationSkeletons) {
          const requested = [
            (skeleton.x - item.body.x) / item.body.width,
            (skeleton.y - item.body.y) / item.body.height,
          ];
          const candidates = [requested, ...annotationCandidates].filter(([x, y], index, all) =>
            Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 1 && y >= 0 && y <= 1 &&
            all.findIndex(([otherX, otherY]) => otherX === x && otherY === y) === index,
          );
          let placed = null;
          for (const [x, y] of candidates) {
            const candidateSkeleton = {
              ...skeleton,
              x: item.body.x + item.body.width * x,
              y: item.body.y + item.body.height * y,
            };
            try {
              const sized = sizeFromConvertedBounds(item, [candidateSkeleton]);
              const [candidateBounds] = sized;
              if (!candidateBounds) continue;
              if (!inside(candidateBounds, item)) {
                continue;
              }
              if ([...familyCollisionElements, ...placedAnnotationBounds].filter(Boolean).some((element) => annotationOverlaps(candidateBounds, element))) {
                continue;
              }
              placed = { sized, candidateBounds };
              break;
            } catch {
              // A measured candidate that cannot fit is rejected like any other
              // collision; the field-addressed error below is the only output.
            }
          }
          if (!placed) {
            const field = skeleton.customData?.beautidrawAnnotationField ?? `band ${item.entry.band} ${skeleton.id}`;
            throw new Error(`${field}: annotation has no collision-free placement inside its frame/body`);
          }
          placedAnnotationBounds.push(placed.candidateBounds);
          annotationConverted.push(...api.convertToExcalidrawElements(placed.sized, { regenerateIds: false }));
        }
        const converted = [...familyConverted, ...annotationConverted].map((element) => {
          const isNativeDrawing = element.customData?.beautidrawDrawing === true;
          if (isNativeDrawing && ["text", "image"].includes(element.type)) {
            throw new Error(`band ${item.entry.band} ${element.id}: native drawings cannot contain ${element.type} elements`);
          }
          const drawingObject = typeof element.customData?.beautidrawObject === "string" &&
            element.customData.beautidrawObject.trim() !== ""
            ? element.customData.beautidrawObject.trim()
            : "";
          const drawingGroupId = drawingObject
            ? `b${item.entry.band}-native-drawing-${drawingObject}`
            : `b${item.entry.band}-native-drawing`;
          return {
            ...element,
            ...(isNativeDrawing ? { groupIds: [drawingGroupId] } : {}),
            frameId: item.body.frameId,
            boundElements: element.boundElements ?? [],
            customData: {
              ...(element.customData ?? {}),
              beautidrawComposition: true,
              lane: item.entry.lane,
              ...(isNativeDrawing ? { beautidrawDrawingGroup: drawingGroupId } : {}),
            },
          };
        });
        byFrame.set(item.body.frameId, converted);
      }

      const oldCompositionIds = new Set(
        deck.elements
          .filter((element) => element.customData?.beautidrawComposition === true)
          .map((element) => element.id),
      );
      const clean = deck.elements.filter((element) => !oldCompositionIds.has(element.id));
      const output = [];
      for (const element of clean) {
        if (element.type === "frame" && byFrame.has(element.id)) {
          const additions = byFrame.get(element.id);
          const baseChildren = (element.children ?? []).filter((id) => !oldCompositionIds.has(id));
          output.push(...additions);
          output.push({
            ...element,
            children: [...new Set([...baseChildren, ...additions.map((item) => item.id)])],
          });
        } else {
          output.push(element);
        }
      }

      const roleById = new Map(
        prepared.flatMap((item) => item.skeletons)
          .filter((element) => element.role || element.customData?.beautidrawRole)
          .map((element) => [element.id, element.role ?? element.customData.beautidrawRole]),
      );
      const restored = api.restoreElements(output, null).map((element) => {
        const role = element.role ?? element.customData?.beautidrawRole ?? roleById.get(element.id) ?? roleById.get(element.containerId) ??
          (element.type === "text" && element.customData?.beautidrawComposition === true ? "prose" : undefined);
        if (!role) return { ...element, boundElements: element.boundElements ?? [] };
        return {
          ...element,
          role,
          fontFamily: roleFontFamily[role] ?? roleFontFamily.prose,
          customData: { ...(element.customData ?? {}), beautidrawRole: role },
          boundElements: element.boundElements ?? [],
        };
      });
      const frames = restored.filter((element) => element.type === "frame");
      const frameById = new Map(frames.map((frame) => [frame.id, frame]));
      const elementById = new Map(restored.map((element) => [element.id, element]));
      const preparedByFrame = new Map(prepared.map((item) => [item.body.frameId, item]));
      const failures = [];
      const semanticKinds = new Set(["example", "boundary", "inspect", "warning"]);
      for (const icon of restored.filter((element) => element.customData?.semanticKind !== undefined)) {
        const kind = icon.customData.semanticKind;
        if (!semanticKinds.has(kind)) failures.push(`${icon.id}: unsupported semantic icon kind "${kind}"`);
        if (!icon.frameId) failures.push(`${icon.id}: semantic icon must belong to a frame`);
        const labelId = icon.customData.semanticLabelId;
        const labeledElement = labelId ? elementById.get(labelId) : null;
        const boundLabelId = (labeledElement?.boundElements ?? []).find((binding) => binding.type === "text")?.id;
        const label = (labeledElement?.type === "text" ? labeledElement : null) ??
          (boundLabelId ? elementById.get(boundLabelId) : null) ?? restored.find(
          (element) => element.type === "text" && (
            element.containerId === icon.id || element.customData?.semanticLabelFor === icon.id
          ),
        );
        if (!label || label.type !== "text" || typeof label.text !== "string" || label.text.trim() === "") {
          failures.push(`${icon.id}: semantic icon must have a visible label`);
        }
      }

      for (const element of restored) {
        if (element.customData?.beautidrawComposition !== true || element.type !== "text") continue;
        const expectedFamily = roleFontFamily[element.role];
        if (!expectedFamily) failures.push(`${element.id}: unsupported text role "${element.role}"`);
        else if (element.fontFamily !== expectedFamily) {
          failures.push(`${element.id}: role "${element.role}" requires fontFamily ${expectedFamily}, got ${element.fontFamily}`);
        }
      }
      for (const container of restored.filter((element) => element.customData?.beautidrawAutoSize === true)) {
        const labelId = (container.boundElements ?? []).find((binding) => binding.type === "text")?.id;
        const label = labelId ? elementById.get(labelId) : null;
        if (!label) {
          failures.push(`${container.id}: converter-sized container is missing its bound label`);
          continue;
        }
        if (container.width + 0.5 < label.width + 2 * validationConfig.boundTextPadding) {
          failures.push(`${container.id}: converted label width exceeds measured container bounds`);
        }
        if (container.height + 0.5 < label.height + 2 * validationConfig.boundTextPadding) {
          failures.push(`${container.id}: converted label height exceeds measured container bounds`);
        }
      }

      const channel = (hex) => {
        const value = Number.parseInt(hex, 16) / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      };
      const luminance = (color) =>
        0.2126 * channel(color.slice(1, 3)) +
        0.7152 * channel(color.slice(3, 5)) +
        0.0722 * channel(color.slice(5, 7));
      const contrast = (a, b) => {
        const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (light + 0.05) / (dark + 0.05);
      };
      const overlaps = (a, b) =>
        Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0 &&
        Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0;
      for (const [frameId, item] of preparedByFrame) {
        const frame = frameById.get(frameId);
        const members = restored.filter(
          (element) =>
            element.frameId === frameId && element.customData?.beautidrawComposition === true,
        );
        for (const element of members) {
          const bounds = geometryBounds(element);
          const outside =
            bounds.x < item.body.x - 0.5 ||
            bounds.y < item.body.y - 0.5 ||
            bounds.x + bounds.width > item.body.x + item.body.width + 0.5 ||
            bounds.y + bounds.height > item.body.y + item.body.height + 0.5;
          if (outside) failures.push(`${element.id}: outside body bounds`);
          if (element.containerId && !elementById.has(element.containerId)) {
            failures.push(`${element.id}: bound-text container ${element.containerId} is missing`);
          }
          if (element.type === "text") {
            if (["prose", "mono"].includes(element.role) && element.fontSize < validationConfig.noteFontSize) {
              failures.push(`${element.id}: body text role "${element.role}" must use the shared note ramp ${validationConfig.noteFontSize}px`);
            }
            const zoom = Math.min(
              validationConfig.usableWidth / validationConfig.pageWidth,
              validationConfig.usableHeight / frame.height,
            );
            if (element.fontSize * zoom < 12) {
              failures.push(`${element.id}: effective text size ${(element.fontSize * zoom).toFixed(2)} is below 12px`);
            }
            if (!/^#[0-9a-f]{6}$/i.test(element.strokeColor)) {
              failures.push(`${element.id}: text color must be a six-digit hex color`);
              continue;
            }
            const container = element.containerId ? elementById.get(element.containerId) : null;
            const surface =
              container && /^#[0-9a-f]{6}$/i.test(container.backgroundColor)
                ? container.backgroundColor
                : item.entry.surfaceColor;
            if (contrast(element.strokeColor, surface) < 4.5) {
              failures.push(`${element.id}: text contrast is below 4.5:1`);
            }
          }
        }
        for (let i = 0; i < members.length; i++) {
          for (let j = i + 1; j < members.length; j++) {
            const a = members[i];
            const b = members[j];
            if (a.id === b.containerId || b.id === a.containerId) continue;
            const aStroke = a.type === "line" || a.type === "arrow";
            const bStroke = b.type === "line" || b.type === "arrow";
            if (aStroke || bStroke) {
              const strokeDrawingPair = window.__bdStrokeDrawingPair(a, b);
              if (strokeDrawingPair && window.__bdStrokeIntersectsElement(strokeDrawingPair.stroke, strokeDrawingPair.drawing)) {
                failures.push(`${strokeDrawingPair.stroke.id} overlaps ${strokeDrawingPair.drawing.id}`);
              }
              if (aStroke && bStroke) continue;
              const stroke = aStroke ? a : b;
              const text = a.type === "text" ? a : b.type === "text" ? b : null;
              if (text) {
                if (window.__bdStrokeIntersectsText(stroke, text)) failures.push(`${stroke.id} overlaps ${text.id}`);
                continue;
              }
              continue;
            }
            const aDrawing = a.customData?.beautidrawDrawing === true &&
              !["text", "image"].includes(a.type) ? a.customData.beautidrawDrawingGroup : "";
            const bDrawing = b.customData?.beautidrawDrawing === true &&
              !["text", "image"].includes(b.type) ? b.customData.beautidrawDrawingGroup : "";
            if (aDrawing && aDrawing === bDrawing) continue;
            if (
              a.customData?.beautidrawCompositionKind === "surface" ||
              b.customData?.beautidrawCompositionKind === "surface"
            ) {
              continue;
            }
            const image = a.type === "image" ? a : b.type === "image" ? b : null;
            if (image && ["scene", "background"].includes(image.customData?.mode)) {
              const other = image === a ? b : a;
              if (other.type === "text" && overlaps(a, b)) {
                if (!other.containerId) {
                  failures.push(`${other.id}: direct text over an image requires a filled callout`);
                } else {
                  const container = elementById.get(other.containerId);
                  if (
                    !container ||
                    !/^#[0-9a-f]{6}$/i.test(container.backgroundColor) ||
                    container.opacity !== 100
                  ) {
                    failures.push(
                      `${other.id}: image-overlapping callout requires an opaque six-digit hex fill`,
                    );
                  }
                }
              }
              continue;
            }
            if (overlaps(a, b)) failures.push(`${a.id} overlaps ${b.id}`);
          }
        }
        if (frame.children && new Set(frame.children).size !== frame.children.length) {
          failures.push(`${frame.id}: duplicate child references`);
        }
      }
      if (failures.length) {
        throw new Error(`COMPOSITION VALIDATION FAILED:\n${failures.map((failure) => `- ${failure}`).join("\n")}`);
      }

      const bandPngs = [];
      for (const frame of frames) {
        const canvas = await api.exportToCanvas({
          elements: restored,
          appState: { exportBackground: true, viewBackgroundColor: "#ffffff" },
          files,
          exportingFrame: frame,
        });
        bandPngs.push(canvas.toDataURL("image/png"));
      }
      const scene = await api.exportToCanvas({
        elements: restored,
        appState: { exportBackground: true, viewBackgroundColor: "#ffffff" },
        files,
        exportPadding: 10,
      });
      return {
        deck: JSON.parse(api.serializeAsJSON(restored, deck.appState ?? { viewBackgroundColor: "#ffffff" }, files, "local")),
        bandPngs,
        scenePng: scene.toDataURL("image/png"),
        imageAdjustments,
      };
    },
    {
      deck,
      prepared,
      files,
      fontRequirements: compositionFontRequirements,
      validationConfig: {
        pageWidth: PAGE_WIDTH,
        usableWidth: USABLE_W,
        usableHeight: USABLE_H,
        boundTextPadding: BOUND_TEXT_PADDING,
        dataHeaderImageGap: DATA_HEADER_IMAGE_GAP,
        dataImageMinHeight: DATA_IMAGE_MIN_HEIGHT,
        noteFontSize: RAMP.note,
        fontFamily: { prose: FONT.prose, mono: FONT.mono, handwritten: FONT.handwritten },
      },
    },
  ),
);

await mkdir(outDir, { recursive: true });
for (const adjustment of result.imageAdjustments ?? []) {
  const asset = manifest.find((candidate) => candidate.band === adjustment.band);
  if (!asset) throw new Error(`band ${adjustment.band}: adjusted image manifest entry is missing`);
  asset.targetWidth = adjustment.targetWidth;
  asset.targetHeight = adjustment.targetHeight;
}
// Same orphan rule as generate.mjs: a composition with fewer bands than the
// previous render must not leave stale band-NN.png files beside it.
const staleBand = (name) => /^band-\d{2}\.png$/.exec(name);
for (const name of await readdir(outDir)) {
  if (staleBand(name) && Number(staleBand(name)[1]) > result.bandPngs.length) {
    await rm(resolve(outDir, name));
  }
}
await writeFile(resolve(outDir, "deck.excalidraw"), JSON.stringify(result.deck, null, 2) + "\n");
for (let i = 0; i < result.bandPngs.length; i++) {
  await writeFile(
    resolve(outDir, `band-${String(i + 1).padStart(2, "0")}.png`),
    Buffer.from(result.bandPngs[i].split(",")[1], "base64"),
  );
}
await writeFile(resolve(outDir, "scene.png"), Buffer.from(result.scenePng.split(",")[1], "base64"));
await writeFile(
  resolve(outDir, "composition-manifest.json"),
  JSON.stringify({
    version: 1,
    assets: manifest,
    images: manifest,
    bands: spec.bands.map(({ band, lane }) => ({ band, lane })),
  }, null, 2) + "\n",
);
console.error(`OK: composed ${prepared.length} canvas bands in ${resolve(outDir, "deck.excalidraw")}`);
return 0;
}, { argv: process.argv.slice(2), usage, positional: ["deckArg", "compositionArg", "outArg"] });

process.exitCode = status;

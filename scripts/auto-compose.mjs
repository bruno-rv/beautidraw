// Turn semantic `visual` declarations in deck-spec.json into deterministic
// composed frames. The model describes the visual thesis; this file owns all
// normalized geometry and chooses a varied composition family.
//
// Usage:
//   node scripts/auto-compose.mjs <deck-spec.json> <outdir>

import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  BODY_INSET,
  PAGE_WIDTH,
  RAMP,
  automaticEditorialLayout,
  automaticInspectY,
  dataHeaderGeometry,
  dataImageGeometry,
  fontForRole,
} from "./layout.mjs";
import { CliError, runCli } from "./cli.mjs";
import { normalizeAnnotations } from "./outline.mjs";
import { preflightDeck, readJsonInput, resolveAssetWithinRoot } from "./preflight.mjs";
import { renderDataVignette } from "./data-vignettes.mjs";
import { objectKinds } from "./scene-art.mjs";
import { explanatoryScene } from "./explanatory-scenes.mjs";

const exec = promisify(execFile);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const usage = "usage: node scripts/auto-compose.mjs <deck-spec.json> <outdir>\n       turns semantic `visual` declarations into composed canvas frames\n       (writes auto-composition-spec.json, then runs compose.mjs).";
const status = await runCli("auto-compose", async ({ values, debug }) => {
const { specArg, outArg } = values;

let spec;
try {
  spec = await readJsonInput(specArg, { label: "deck spec" });
} catch (error) {
  throw error;
}
const preflight = await preflightDeck({ specPath: specArg, spec });
if (!preflight.ok) {
  throw new CliError({
    command: "auto-compose",
    stage: "preflight",
    input: specArg,
    reason: preflight.failures.map((failure) => `${failure.field}: ${failure.reason}`).join("; "),
    recovery: "Fix the deck spec and rerun composition.",
  });
}
const specDir = dirname(resolve(specArg));
const outDir = resolve(outArg);
const families = ["illustration", "orbit", "field", "spotlight", "constellation", "evidence", "matrix", "threshold", "map"];
const sequentialFamilies = new Set(["pipeline", "journey"]);
const allowedFamilies = new Set([...families, "pipeline", "journey", "tension"]);
const explanatoryFamilies = new Set(["orbit", "field", "spotlight", "constellation", "evidence", "matrix", "threshold", "map", "pipeline", "journey", "tension"]);
const lightSurface = "#ffffff";
const darkSurface = "#0f172a";
const lightText = "#1e293b";
const darkText = "#f8fafc";
const SEMANTIC_KINDS = new Set(["example", "boundary", "inspect", "warning"]);

const palette = {
  blue: { stroke: "#1e3a5f", fill: "#dbeafe", dark: "#1e3a5f" },
  green: { stroke: "#047857", fill: "#d1fae5", dark: "#064e3b" },
  amber: { stroke: "#b45309", fill: "#fef3c7", dark: "#78350f" },
  red: { stroke: "#b91c1c", fill: "#fee2e2", dark: "#7f1d1d" },
  violet: { stroke: "#5b21b6", fill: "#ede9fe", dark: "#4c1d95" },
  slate: { stroke: "#334155", fill: "#e2e8f0", dark: "#1e293b" },
};
const accentOrder = ["blue", "violet", "green", "amber", "red", "slate"];

// Native drawings give composed frames a memorable visual anchor while keeping
// every stroke editable in Excalidraw. They are intentionally small and
// semantic, so they can sit beside the authored explanation without becoming a
// wallpaper layer.
const DEFAULT_DRAWINGS = Object.freeze({
  orbit: "target",
  field: "lens",
  spotlight: "spark",
  constellation: "constellation",
  evidence: "lens",
  matrix: "target",
  threshold: "bridge",
  map: "constellation",
  pipeline: "stack",
  journey: "trail",
  tension: "balance",
});
const DRAWING_KINDS = new Set(["spark", "target", "bridge", "lens", "constellation", "stack", "trail", "balance"]);

function clean(value, fallback) {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function normalizeNode(node, index) {
  if (typeof node === "string") return { label: node, note: "" };
  const object = node?.object == null ? "" : clean(node.object, "");
  if (object && !objectKinds.has(object)) {
    throw new Error(`node ${index + 1}: object must be one of ${[...objectKinds].join(", ")}`);
  }
  return {
    label: clean(node?.label, `Node ${index + 1}`),
    note: clean(node?.note, ""),
    ...(object ? { object } : {}),
    ...(node?.tone ? { tone: clean(node.tone, "") } : {}),
  };
}

function normalizeDrawing(value, family, bandIndex) {
  if (value === false || value === "none") return null;
  // Procedural marks are opt-in. Image-led frames and semantic scenes should
  // not receive a detached legacy doodle unless the author explicitly asks
  // for one with visual.drawing.
  if (value === undefined) return null;
  if (
    typeof value !== "string" &&
    (value === null || typeof value !== "object" || Array.isArray(value) || typeof value.kind !== "string")
  ) {
    throw new Error(`band ${bandIndex}: visual.drawing must be a kind string or an object with a kind string`);
  }
  const requested = typeof value === "string" ? value : value?.kind;
  const kind = clean(requested, DEFAULT_DRAWINGS[family] ?? "spark");
  if (!DRAWING_KINDS.has(kind)) {
    throw new Error(`band ${bandIndex}: visual.drawing.kind must be one of ${[...DRAWING_KINDS].join(", ")}`);
  }
  return { kind };
}

function colorFor(meta, index, dark = false) {
  const token = meta.nodes[index]?.tone ?? accentOrder[index % accentOrder.length];
  const chosen = palette[token] ?? palette.blue;
  const darkStroke = {
    blue: "#93c5fd",
    violet: "#c4b5fd",
    green: "#6ee7b7",
    amber: "#fcd34d",
    red: "#fda4af",
    slate: "#cbd5e1",
  }[token] ?? "#f8fafc";
  return { ...chosen, stroke: dark ? darkStroke : chosen.stroke, text: dark ? darkText : lightText };
}

function text(id, x, y, value, fontSize, strokeColor, role = "prose", customData = {}, textAlign = "left") {
  return {
    id,
    type: "text",
    x,
    y,
    text: value,
    fontSize,
    fontFamily: fontForRole(role).family,
    role,
    textAlign,
    strokeColor,
    customData: { ...customData, beautidrawRole: role, beautidrawMeasuredText: true },
  };
}

function mark(id, type, x, y, width, height, colors, customData = {}) {
  return {
    id,
    type,
    x,
    y,
    width,
    height,
    strokeColor: colors.stroke,
    strokeWidth: customData.semanticKind ? 3 : 2,
    roughness: 0,
    backgroundColor: colors.fill ?? "transparent",
    customData: { ...customData },
    ...(type === "line" || type === "arrow" ? { points: [[0, 0.5], [1, 0.5]] } : {}),
  };
}

function drawingShape(id, type, x, y, width, height, colors, options = {}) {
  const { fill = "transparent", strokeWidth = 3, roughness = 1 } = options;
  return {
    ...mark(id, type, x, y, width, height, {
      ...colors,
      fill,
    }, {
      beautidrawDrawing: true,
      ...(options.customData ?? {}),
    }),
    strokeWidth,
    roughness,
  };
}

function drawingPath(id, points, strokeColor, customData = {}) {
  return {
    ...routedLine(id, points, strokeColor),
    strokeWidth: 3,
    roughness: 1,
    customData: { beautidrawDrawing: true, ...customData },
  };
}

function drawingPlacement(meta) {
  // Legacy semantic frames reserve a deliberate visual rail for their one
  // declared drawing. The old 7.5% rail rendered as a corner glyph and left
  // the drawing disconnected from the frame's claim. Keep the physical aspect
  // close to square, then let reserveDrawingZone keep the authored diagram out
  // of this rail.
  const bodyAspect = (PAGE_WIDTH - 2 * BODY_INSET) / Math.max(meta.bandHeight, 1);
  const width = Math.min(0.15, 0.38 / bodyAspect);
  const height = width * bodyAspect;
  return {
    x: 0.97 - width,
    y: 0.18,
    width,
    height,
  };
}

function reserveDrawingZone(elements, meta) {
  const contentLeft = 0;
  const contentScale = 0.84;
  const railX = drawingPlacement(meta).x;
  return elements.map((element) => {
    const next = { ...element, customData: element.customData ? { ...element.customData } : {} };
    if (Number.isFinite(next.x)) next.x = contentLeft + next.x * contentScale;
    if (Number.isFinite(next.width)) next.width *= contentScale;
    let widthLimit = Number.isFinite(next.customData.beautidrawMaxWidth)
      ? next.customData.beautidrawMaxWidth * contentScale
      : Number.POSITIVE_INFINITY;
    if (next.id === "threshold-focus") {
      next.x = 0.32;
      next.y = 0.11;
      widthLimit = 0.20;
    }
    if (next.id === "threshold-axis-right") {
      next.x = 0.58;
      widthLimit = Math.min(widthLimit, 0.22);
    }
    if (next.type === "text") {
      if (next.textAlign === "right" && next.x > railX - 0.02) next.x = railX - 0.02;
      const availableWidth = Math.max(
        0.02,
        next.textAlign === "right" ? next.x - contentLeft - 0.02 : railX - next.x - 0.02,
      );
      next.customData.beautidrawMaxWidth = Math.min(widthLimit, availableWidth);
    }
    return next;
  });
}

function nativeDrawing(meta) {
  if (!meta.drawing) return [];
  const { x, y, width, height } = drawingPlacement(meta);
  const primary = colorFor(meta, 1, meta.dark);
  const secondary = colorFor(meta, 2, meta.dark);
  const stroke = meta.dark ? "#cbd5e1" : primary.stroke;
  const soft = meta.dark ? "#334155" : primary.fill;
  const accent = meta.dark ? "#fbbf24" : secondary.stroke;
  const id = "drawing";
  const cx = x + width / 2;
  const cy = y + height / 2;
  const shape = (suffix, type, sx, sy, sw, sh, colors = primary, options = {}) =>
    drawingShape(`${id}-${suffix}`, type, sx, sy, sw, sh, colors, options);
  const path = (suffix, points, color = stroke) => drawingPath(`${id}-${suffix}`, points, color);

  switch (meta.drawing.kind) {
    case "spark": {
      const rays = [
        [[cx, y], [cx, y + height * 0.18]],
        [[x + width, cy], [x + width * 0.82, cy]],
        [[cx, y + height], [cx, y + height * 0.82]],
        [[x, cy], [x + width * 0.18, cy]],
        [[x + width * 0.13, y + height * 0.16], [x + width * 0.28, y + height * 0.29]],
        [[x + width * 0.87, y + height * 0.16], [x + width * 0.72, y + height * 0.29]],
      ];
      return [
        ...rays.map((points, index) => path(`ray-${index + 1}`, points, accent)),
        shape("halo", "ellipse", x + width * 0.16, y + height * 0.10, width * 0.68, height * 0.80, primary, { fill: "transparent" }),
        shape("core", "ellipse", x + width * 0.33, y + height * 0.26, width * 0.34, height * 0.48, secondary, { fill: secondary.fill }),
        shape("core-mark", "diamond", x + width * 0.44, y + height * 0.40, width * 0.12, height * 0.16, { stroke: accent, fill: "transparent" }),
      ];
    }
    case "target": {
      return [
        shape("outer", "ellipse", x + width * 0.08, y + height * 0.06, width * 0.84, height * 0.84, primary, { fill: "transparent" }),
        shape("middle", "ellipse", x + width * 0.24, y + height * 0.22, width * 0.52, height * 0.52, secondary, { fill: soft }),
        shape("inner", "ellipse", x + width * 0.39, y + height * 0.37, width * 0.22, height * 0.22, { stroke: accent, fill: accent }),
        path("cross-x", [[x + width * 0.02, cy], [x + width * 0.98, cy]], stroke),
        path("cross-y", [[cx, y + height * 0.02], [cx, y + height * 0.98]], stroke),
      ];
    }
    case "bridge": {
      return [
        // Two piers, a deck, and the large arch underneath make the object
        // read as a bridge at a glance instead of three disconnected blocks.
        shape("left", "rectangle", x + width * 0.13, y + height * 0.40, width * 0.14, height * 0.39, primary, { fill: primary.fill }),
        shape("middle", "rectangle", x + width * 0.24, y + height * 0.32, width * 0.52, height * 0.11, secondary, { fill: secondary.fill }),
        shape("right", "rectangle", x + width * 0.73, y + height * 0.40, width * 0.14, height * 0.39, primary, { fill: primary.fill }),
        path("rail", [[x + width * 0.16, y + height * 0.28], [x + width * 0.50, y + height * 0.28], [x + width * 0.84, y + height * 0.28]], accent),
        path("left-post", [[x + width * 0.22, y + height * 0.28], [x + width * 0.22, y + height * 0.34]], stroke),
        path("right-post", [[x + width * 0.78, y + height * 0.28], [x + width * 0.78, y + height * 0.34]], stroke),
        path("arch", [
          [x + width * 0.25, y + height * 0.49],
          [x + width * 0.34, y + height * 0.68],
          [x + width * 0.50, y + height * 0.76],
          [x + width * 0.66, y + height * 0.68],
          [x + width * 0.75, y + height * 0.49],
        ], accent),
        path("base", [[x + width * 0.08, y + height * 0.82], [x + width * 0.92, y + height * 0.82]], stroke),
        path("water", [
          [x + width * 0.08, y + height * 0.91],
          [x + width * 0.22, y + height * 0.87],
          [x + width * 0.36, y + height * 0.91],
          [x + width * 0.50, y + height * 0.87],
          [x + width * 0.64, y + height * 0.91],
          [x + width * 0.78, y + height * 0.87],
          [x + width * 0.92, y + height * 0.91],
        ], secondary.stroke),
      ];
    }
    case "lens": {
      return [
        // A single glass rim, off-axis highlights, and a double-line handle
        // read as a magnifying glass instead of a target with a dot in it.
        shape("glass", "ellipse", x + width * 0.06, y + height * 0.05, width * 0.58, height * 0.58, primary, { fill: soft }),
        shape("iris", "ellipse", x + width * 0.14, y + height * 0.13, width * 0.42, height * 0.42, secondary, { fill: "transparent" }),
        shape("pupil", "ellipse", x + width * 0.20, y + height * 0.17, width * 0.12, height * 0.06, { stroke: accent, fill: accent }),
        path("handle", [[x + width * 0.56, y + height * 0.56], [x + width * 0.94, y + height * 0.94]], accent),
        path("handle-edge", [[x + width * 0.62, y + height * 0.55], [x + width * 0.99, y + height * 0.89]], stroke),
        path("glint", [[x + width * 0.18, y + height * 0.20], [x + width * 0.27, y + height * 0.12], [x + width * 0.37, y + height * 0.11]], stroke),
      ];
    }
    case "constellation": {
      const dots = [[0.18, 0.25], [0.72, 0.16], [0.38, 0.56], [0.83, 0.72]];
      const points = dots.map(([px, py]) => [x + width * px, y + height * py]);
      return [
        path("link-a", [points[0], points[1], points[2]], stroke),
        path("link-b", [points[2], points[3]], accent),
        ...points.map(([px, py], index) => shape(`star-${index + 1}`, index === 2 ? "diamond" : "ellipse", px - width * 0.07, py - height * 0.07, width * 0.14, height * 0.14, index % 2 ? secondary : primary, { fill: index === 2 ? accent : soft })),
        shape("halo", "ellipse", x + width * 0.29, y + height * 0.39, width * 0.18, height * 0.18, { stroke: accent, fill: "transparent" }),
      ];
    }
    case "stack": {
      return [
        // Staggered pages and small page marks turn the generic rectangles
        // into a recognizable stack of documents or layers.
        shape("back", "rectangle", x + width * 0.21, y + height * 0.08, width * 0.60, height * 0.23, secondary, { fill: secondary.fill }),
        shape("middle", "rectangle", x + width * 0.10, y + height * 0.37, width * 0.70, height * 0.24, primary, { fill: primary.fill }),
        shape("front", "rectangle", x + width * 0.20, y + height * 0.68, width * 0.60, height * 0.23, secondary, { fill: soft }),
        path("spine", [[x + width * 0.21, y + height * 0.08], [x + width * 0.10, y + height * 0.37], [x + width * 0.20, y + height * 0.68]], accent),
        shape("spine-top", "diamond", x + width * 0.17, y + height * 0.02, width * 0.12, height * 0.12, { stroke: accent, fill: accent }),
        path("back-lines", [[x + width * 0.31, y + height * 0.16], [x + width * 0.68, y + height * 0.16]], stroke),
        path("middle-lines", [[x + width * 0.22, y + height * 0.46], [x + width * 0.62, y + height * 0.46]], stroke),
        path("front-lines", [[x + width * 0.32, y + height * 0.77], [x + width * 0.68, y + height * 0.77]], stroke),
      ];
    }
    case "trail": {
      const points = [[x + width * 0.06, y + height * 0.76], [x + width * 0.30, y + height * 0.26], [x + width * 0.56, y + height * 0.66], [x + width * 0.94, y + height * 0.18]];
      return [
        path("route", points, accent),
        ...points.map(([px, py], index) => shape(`step-${index + 1}`, index === points.length - 1 ? "diamond" : "ellipse", px - width * 0.08, py - height * 0.08, width * 0.16, height * 0.16, index % 2 ? secondary : primary, { fill: index === points.length - 1 ? accent : soft })),
        path("underline", [[x + width * 0.10, y + height * 0.92], [x + width * 0.90, y + height * 0.92]], stroke),
      ];
    }
    case "balance": {
      return [
        // A slightly sloped beam, hanging cords, and bowl-shaped pans make
        // the balance readable while retaining a visible sense of tension.
        path("beam", [[x + width * 0.10, y + height * 0.24], [x + width * 0.90, y + height * 0.31]], accent),
        path("stem", [[cx, y + height * 0.28], [cx, y + height * 0.84]], stroke),
        shape("pivot", "diamond", cx - width * 0.08, y + height * 0.20, width * 0.16, height * 0.16, secondary, { fill: accent }),
        shape("left-pan", "ellipse", x + width * 0.04, y + height * 0.48, width * 0.28, height * 0.18, primary, { fill: primary.fill }),
        shape("right-pan", "ellipse", x + width * 0.68, y + height * 0.48, width * 0.28, height * 0.18, secondary, { fill: secondary.fill }),
        path("left-cord", [[x + width * 0.18, y + height * 0.25], [x + width * 0.18, y + height * 0.48]], stroke),
        path("right-cord", [[x + width * 0.82, y + height * 0.31], [x + width * 0.82, y + height * 0.48]], stroke),
        path("left-bowl", [[x + width * 0.05, y + height * 0.54], [x + width * 0.10, y + height * 0.72], [x + width * 0.18, y + height * 0.77], [x + width * 0.26, y + height * 0.72], [x + width * 0.31, y + height * 0.54]], accent),
        path("right-bowl", [[x + width * 0.69, y + height * 0.54], [x + width * 0.74, y + height * 0.72], [x + width * 0.82, y + height * 0.77], [x + width * 0.90, y + height * 0.72], [x + width * 0.95, y + height * 0.54]], accent),
        path("base", [[x + width * 0.30, y + height * 0.90], [x + width * 0.70, y + height * 0.90]], stroke),
      ];
    }
    default:
      return [];
  }
}

function nodeBlock(id, node, meta, { x, y, width, index, marker = "ellipse", labelSize = RAMP.label, markerSide = "left", flowLane = null } = {}) {
  const colors = colorFor(meta, index, meta.dark);
  const markerSize = marker === "line" ? 0.028 : 0.022;
  const markerY = y + (marker === "line" ? 0.018 : 0.006);
  const markerX = markerSide === "right" ? x + width - markerSize : x;
  const textX = markerSide === "right" ? markerX - 0.012 : x + markerSize + 0.018;
  const textWidth = Math.max(0.08, width - markerSize - 0.018);
  const muted = meta.dark ? "#cbd5e1" : "#475569";
  const flowData = flowLane ? { beautidrawTextFlowLane: flowLane } : {};
  const elements = [mark(`${id}-mark`, marker, markerX, markerY, markerSize, marker === "line" ? 0.006 : markerSize, colors, flowData)];
  elements.push(text(`${id}-label`, textX, y, node.label, labelSize, colors.text, "prose", {
    beautidrawMaxWidth: textWidth,
    ...flowData,
  }, markerSide === "right" ? "right" : "left"));
  if (node.note) {
    elements.push(text(`${id}-note`, textX, y + 0.075, node.note, RAMP.note, muted, "prose", {
      beautidrawMaxWidth: textWidth,
      beautidrawBelowTextId: `${id}-label`,
      beautidrawBelowTextGap: 0.018,
      ...flowData,
    }, markerSide === "right" ? "right" : "left"));
  }
  return elements;
}

function nodeAnchor(x, y, width, markerSide = "left") {
  return [markerSide === "right" ? x + width - 0.011 : x + 0.011, y + 0.017];
}

function sequenceNode(id, node, meta, { x, y, width, index, marker = "ellipse", labelSize = RAMP.note } = {}) {
  return nodeBlock(id, node, meta, { x, y, width, index, marker, labelSize });
}

function arrowBetween(id, ax, ay, bx, by, strokeColor = "#94a3b8") {
  const x = Math.min(ax, bx);
  const y = Math.min(ay, by);
  const width = Math.max(Math.abs(bx - ax), 0.01);
  const height = Math.max(Math.abs(by - ay), 0.01);
  return {
    id,
    type: "arrow",
    x,
    y,
    width,
    height,
    points: [[(ax - x) / width, (ay - y) / height], [(bx - x) / width, (by - y) / height]],
    strokeColor,
    strokeWidth: 3,
  };
}

function routedArrow(id, points, strokeColor = "#94a3b8") {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const width = Math.max(Math.max(...xs) - x, 0.01);
  const height = Math.max(Math.max(...ys) - y, 0.01);
  return {
    id,
    type: "arrow",
    x,
    y,
    width,
    height,
    points: points.map(([px, py]) => [(px - x) / width, (py - y) / height]),
    strokeColor,
    strokeWidth: 3,
  };
}

function routedLine(id, points, strokeColor = "#94a3b8") {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const width = Math.max(Math.max(...xs) - x, 0.01);
  const height = Math.max(Math.max(...ys) - y, 0.01);
  return {
    id,
    type: "line",
    x,
    y,
    width,
    height,
    points: points.map(([px, py]) => [(px - x) / width, (py - y) / height]),
    strokeColor,
    strokeWidth: 3,
  };
}

function line(id, x, y, width, height, points, strokeColor = "#94a3b8") {
  return { id, type: "line", x, y, width, height, points, strokeColor, strokeWidth: 3 };
}

function thesisLine(meta) {
  return meta.thesis
    ? [text("thesis", 0.05, 0.04, meta.thesis, 23, meta.dark ? darkText : lightText)]
    : [];
}

function metaForBand(band, index) {
  const visual = band.visual ?? {};
  const rawNodes = visual.nodes ?? band.nodes ?? [];
  const nodeCount = rawNodes.length;
  const nodes = rawNodes.map(normalizeNode);
  while (nodes.length < 3) nodes.push({ label: ["Context", "Decision", "Result"][nodes.length], note: "" });
  const family = clean(visual.family, families[index % families.length]);
  if (!allowedFamilies.has(family)) throw new Error(`band ${index}: visual.family must be one of ${[...allowedFamilies].join(", ")}`);
  const focusObject = visual.focusObject == null ? "" : clean(visual.focusObject, "");
  if (focusObject && !objectKinds.has(focusObject)) {
    throw new Error(`band ${index}: visual.focusObject must be one of ${[...objectKinds].join(", ")}`);
  }
  if (focusObject && !["map", "evidence"].includes(family)) {
    throw new Error(`band ${index}: visual.focusObject is supported only for map and evidence families`);
  }
  const declaredObjects = nodes.filter((node) => node.object).length;
  if ((declaredObjects || focusObject) && (!explanatoryFamilies.has(family) || family === "illustration")) {
    throw new Error(`band ${index}: visual.nodes[].object and visual.focusObject require an explanatory semantic family, not ${family}`);
  }
  const dark = visual.surface === "dark" || (!visual.surface && ["orbit", "tension"].includes(family) && index % 2 === 0);
  const imageLayout = visual.image?.layout == null ? "side" : clean(visual.image.layout, "side");
  if (!["side", "annotated"].includes(imageLayout)) {
    throw new Error(`band ${index}: visual.image.layout must be side or annotated`);
  }
  if (imageLayout === "annotated" && family !== "illustration") {
    throw new Error(`band ${index}: visual.image.layout=annotated requires the illustration family`);
  }
  if (imageLayout === "annotated" && visual.data) {
    throw new Error(`band ${index}: visual.image.layout=annotated cannot be combined with visual.data`);
  }
  if (imageLayout === "annotated" && (nodeCount < 2 || nodeCount > 4)) {
    throw new Error(`band ${index}: annotated illustration requires 2 to 4 live visual nodes`);
  }
  return {
    family,
    drawing: normalizeDrawing(visual.drawing, family, index),
    focusObject,
    dark,
    thesis: clean(visual.thesis, ""),
    focus: clean(visual.focus, band.heading),
    caption: clean(visual.caption, band.deck),
    explanation: clean(visual.explanation, band.deck),
    callouts: (Array.isArray(visual.callouts) ? visual.callouts : []).map((callout, calloutIndex) => {
      if (!callout || typeof callout !== "object" || Array.isArray(callout)) {
        throw new Error(`band ${index} callout ${calloutIndex + 1}: callout must declare kind and label`);
      }
      if (!Object.prototype.hasOwnProperty.call(callout, "kind")) {
        throw new Error(`band ${index} callout ${calloutIndex + 1}: kind is required`);
      }
      const kind = clean(callout.kind, "");
      if (!kind) throw new Error(`band ${index} callout ${calloutIndex + 1}: kind is required`);
      if (!SEMANTIC_KINDS.has(kind)) throw new Error(`band ${index} callout ${calloutIndex + 1}: unsupported semantic icon kind "${kind}"`);
      const label = clean(callout?.label, "");
      if (!label) throw new Error(`band ${index} callout ${calloutIndex + 1}: label is required`);
      return { kind, label, note: clean(callout?.note ?? callout?.text, "") };
    }),
    evidence: (visual.evidence ?? []).map((item) => clean(item, "")).filter(Boolean),
    data: visual.data ?? null,
    tradeoff: clean(visual.tradeoff, ""),
    example: clean(visual.example, ""),
    inspect: clean(visual.inspect, ""),
    annotations: [
      ...normalizeAnnotations(visual.annotation).map((annotation, annotationIndex) => ({
        ...annotation,
        field: `bands[${index}].visual.annotation${Array.isArray(visual.annotation) ? `[${annotationIndex}]` : ""}`,
      })),
      ...normalizeAnnotations(visual.annotations).map((annotation, annotationIndex) => ({
        ...annotation,
        field: `bands[${index}].visual.annotations[${annotationIndex}]`,
      })),
    ],
    image: visual.image ?? null,
    imageLayout,
    bandHeight: band.height,
    nodeCount,
    nodes,
    left: clean(visual.left, nodes[0]?.label),
    middle: clean(visual.middle, nodes[1]?.label),
    right: clean(visual.right, nodes[2]?.label),
    decision: clean(visual.decision, nodes[3]?.label ?? "Effective choice"),
    decisionAuthored: typeof visual.decision === "string" && visual.decision.trim() !== "",
    axisX: clean(visual.axisX, "specificity →"),
    axisY: clean(visual.axisY, "blast radius ↑"),
    axisXAuthored: typeof visual.axisX === "string" && visual.axisX.trim() !== "",
    axisYAuthored: typeof visual.axisY === "string" && visual.axisY.trim() !== "",
    thesisAuthored: typeof visual.thesis === "string" && visual.thesis.trim() !== "",
    focusAuthored: typeof visual.focus === "string" && visual.focus.trim() !== "",
    explanationAuthored: typeof visual.explanation === "string" && visual.explanation.trim() !== "",
    exampleAuthored: typeof visual.example === "string" && visual.example.trim() !== "",
    tradeoffAuthored: typeof visual.tradeoff === "string" && visual.tradeoff.trim() !== "",
    inspectAuthored: typeof visual.inspect === "string" && visual.inspect.trim() !== "",
    leftAuthored: typeof visual.left === "string" && visual.left.trim() !== "",
    middleAuthored: typeof visual.middle === "string" && visual.middle.trim() !== "",
    rightAuthored: typeof visual.right === "string" && visual.right.trim() !== "",
    zoneFieldsAuthored: [visual.left, visual.middle, visual.right].some((value) => typeof value === "string" && value.trim() !== ""),
  };
}

function annotationElements(meta, { x = 0.05, y = 0.66, maxWidth, fontSize = 18 } = {}) {
  return meta.annotations.map((annotation, index) => text(
    `annotation-${index + 1}`,
    Number.isFinite(annotation.x) ? annotation.x : x,
    Number.isFinite(annotation.y) ? annotation.y : y + index * 0.04,
    annotation.text,
    fontSize,
    meta.dark ? darkText : lightText,
    "handwritten",
    {
      beautidrawAnnotation: true,
      beautidrawAnnotationField: annotation.field,
      ...(maxWidth ? { beautidrawMaxWidth: maxWidth } : {}),
    },
  ));
}

function normalizedCoverageText(value) {
  return String(value ?? "").replace(/-\s+/g, "-").replace(/\s+/g, " ").trim();
}

function assertAuthoredVisibleContent(meta, elements, bandIndex) {
  const visible = elements.filter((element) => element.type === "text").map((element) => normalizedCoverageText(element.text)).join(" ");
  const requireText = (field, value) => {
    if (typeof value === "string" && value.trim() && !visible.includes(normalizedCoverageText(value))) {
      throw new Error(`band ${bandIndex}: authored ${field} is missing from composed visible text`);
    }
  };
  if (meta.thesisAuthored) requireText("visual.thesis", meta.thesis);
  if (meta.focusAuthored) requireText("visual.focus", meta.focus);
  if (meta.explanationAuthored) requireText("visual.explanation", meta.explanation);
  if (meta.exampleAuthored) requireText("visual.example", meta.example);
  if (meta.tradeoffAuthored) requireText("visual.tradeoff", meta.tradeoff);
  if (meta.inspectAuthored) requireText("visual.inspect", meta.inspect);
  for (const item of meta.evidence) requireText("visual.evidence", item);
  for (const callout of meta.callouts) {
    requireText("visual.callouts.label", callout.label);
    if (callout.note) requireText("visual.callouts.note", callout.note);
  }
  for (const annotation of meta.annotations) requireText("visual.annotation", annotation.text);
  if (["threshold", "matrix"].includes(meta.family)) {
    if (meta.leftAuthored) requireText("visual.left", meta.left);
    if (meta.middleAuthored) requireText("visual.middle", meta.middle);
    if (meta.rightAuthored) requireText("visual.right", meta.right);
  }
  if (["field", "matrix", "threshold", "map"].includes(meta.family)) {
    if (meta.axisXAuthored) requireText("visual.axisX", meta.axisX);
    if (meta.axisYAuthored) requireText("visual.axisY", meta.axisY);
  }

  const nodeDriven = new Set(["orbit", "field", "constellation", "evidence", "matrix", "threshold", "map", "pipeline", "journey", "tension"]);
  const fallbackCount = meta.family === "illustration" && meta.imageLayout === "annotated"
    ? meta.nodeCount
    : meta.callouts.length === 0 && ["illustration", "spotlight"].includes(meta.family)
      ? Math.min(meta.nodeCount, meta.family === "illustration" ? 2 : 4)
    : 0;
  const nodeCount = nodeDriven.has(meta.family) ? meta.nodeCount : fallbackCount;
  for (const node of meta.nodes.slice(0, nodeCount)) {
    requireText("visual.nodes.label", node.label);
    if (node.note) requireText("visual.nodes.note", node.note);
  }
}

function footerInspectY(meta) {
  return automaticInspectY(meta.bandHeight);
}

function semanticIcon(kind, {
  id,
  x,
  y,
  size,
  label,
  strokeColor = "#475569",
  labelColor = strokeColor,
  fontSize = RAMP.note,
  maxWidth = 0.34,
  fill = "transparent",
}) {
  if (!SEMANTIC_KINDS.has(kind)) throw new Error(`unsupported semantic icon kind "${kind}"`);
  const type = { example: "ellipse", boundary: "diamond", inspect: "line", warning: "rectangle" }[kind];
  const iconId = `${id}-icon`;
  const labelId = `${id}-label`;
  const icon = mark(iconId, type, x, y, size, type === "line" ? 0.01 : size, {
    stroke: strokeColor,
    fill,
  }, { semanticKind: kind, semanticLabelId: labelId });
  const labelText = kind[0].toUpperCase() + kind.slice(1);
  const labelElement = text(
    labelId,
    x + size + 0.012,
    y,
    `${labelText}: ${label}`,
    fontSize,
    labelColor,
    "prose",
    { semanticLabelFor: iconId, beautidrawMaxWidth: maxWidth },
  );
  return [icon, labelElement];
}

function semanticCalloutShape(id, callout, x, y, width, _height, colors, fontSize) {
  const iconSize = Math.min(width, 0.022);
  const elements = semanticIcon(callout.kind, {
    id,
    x,
    y,
    size: iconSize,
    label: callout.label,
    strokeColor: colors.stroke,
    labelColor: colors.text,
    fontSize,
    maxWidth: Math.max(0.08, width - 0.034),
    fill: "transparent",
  });
  if (callout.note) elements.push(text(`${id}-note`, x + iconSize + 0.012, y + 0.075, callout.note, RAMP.note, colors.text, "prose", {
    beautidrawMaxWidth: Math.max(0.08, width - 0.034),
    beautidrawBelowTextId: `${id}-label`,
    beautidrawBelowTextGap: 0.018,
  }));
  return elements;
}

function dataElements(data, viewport) {
  const elements = renderDataVignette(data, { idPrefix: "data", ...viewport })
    .filter((element) => !(data.kind === "distribution" && /data-candidate-\d+-baseline$/.test(element.id)));
  const shift = data.kind === "lookup" ? viewport.height * 0.06 : 0;
  const lift = 0;
  return elements.map((element) => {
    const id = element.id;
    const move = data.kind === "lookup"
      ? /data-(?:row-\d+|selected-arrow|result-|lookup-note)/.test(id)
      : data.kind === "distribution"
        ? /data-candidate-\d+|data-selected-note/.test(id)
        : /data-(?:piece-guide|piece-|id-|alignment-note)/.test(id);
    const note = /data-(?:lookup-note|selected-note|alignment-note)$/.test(id);
    const noteAdjustment = id === "data-lookup-note" ? -viewport.height * 0.08 : 0;
    return move ? { ...element, y: element.y + (note ? 0 : shift) + noteAdjustment + lift } : { ...element, y: element.y + lift };
  });
}

function finish(meta, elements, extra = {}) {
  const textColor = meta.dark ? darkText : "#475569";
  // Semantic families own their geometry. The explanatory-scene lane handles
  // authored object layouts explicitly, while legacy families keep their
  // measured coordinates intact so connectors cannot be shifted into labels.
  if (meta.drawing) {
    const reserved = reserveDrawingZone(elements, meta);
    elements.length = 0;
    elements.push(...reserved, ...nativeDrawing(meta));
  }
  elements.push(...annotationElements(meta, { y: 0.57 }));
  const editorialParts = [
    meta.explanation,
    meta.example ? `Example — ${meta.example}` : "",
    meta.tradeoff ? `Boundary — ${meta.tradeoff}` : "",
    ...meta.evidence.map((item) => `Evidence — ${item}`),
    ...(!["illustration", "spotlight"].includes(meta.family)
      ? meta.callouts.map((callout) => `Callout — ${callout.label}${callout.note ? `: ${callout.note}` : ""}`)
      : []),
  ].filter(Boolean);
  const editorialLayout = automaticEditorialLayout(meta.family);
  if (editorialParts.length) elements.push(text("explanation", 0.05, editorialLayout.y, editorialParts.join("  •  "), editorialLayout.fontSize, textColor, "prose", { beautidrawMaxWidth: editorialLayout.maxWidth }));
  if (meta.inspect) elements.push(text("inspect", 0.05, footerInspectY(meta), `Inspect: ${meta.inspect}`, 23, textColor, "mono", { beautidrawMaxWidth: 0.90 }));
  return {
    lane: sequentialFamilies.has(meta.family) || meta.family === "matrix" ? "hybrid" : "composed",
    surfaceColor: meta.dark ? darkSurface : lightSurface,
    elements,
    ...extra,
  };
}

// Concept-first family renderers. Labels and notes stay open and are measured
// independently; marks and connectors carry the topology instead of a prose
// container carrying both content and geometry.
function conceptOrbit(meta) {
  const elements = thesisLine(meta);
  const stroke = meta.dark ? "#94a3b8" : "#64748b";
  const hub = { x: 0.46, y: 0.40 };
  elements.push(mark("focus-mark", "ellipse", hub.x, hub.y, 0.07, 0.07, {
    stroke: meta.dark ? "#f8fafc" : "#1e3a5f", fill: "transparent",
  }));
  elements.push(text("focus-label", 0.38, 0.30, meta.focus, RAMP.label, meta.dark ? darkText : lightText, "prose", { beautidrawMaxWidth: 0.24 }));
  const positions = [[0.05, 0.20], [0.69, 0.20], [0.05, 0.42], [0.69, 0.42], [0.20, 0.55], [0.58, 0.55]];
  const anchors = positions.slice(0, Math.min(meta.nodeCount, positions.length)).map(([x, y]) => nodeAnchor(x, y, 0.25, x < 0.5 ? "right" : "left"));
  const maxPairs = anchors.length / 2;
  for (let index = 0; index < Math.min(anchors.length, maxPairs * 2); index += 2) {
    const pair = anchors.slice(index + 1, index + 2);
    elements.push(routedLine(`orbit-link-${index / 2 + 1}`, [anchors[index], [anchors[index][0], 0.46], [hub.x + 0.035, 0.46], ...(pair.length ? [[pair[0][0], 0.46], pair[0]] : [])], stroke));
  }
  positions.slice(0, Math.min(meta.nodeCount, positions.length)).forEach(([x, y], index) => {
    elements.push(...nodeBlock(`node-${index + 1}`, meta.nodes[index], meta, { x, y, width: 0.25, index, markerSide: x < 0.5 ? "right" : "left" }));
  });
  return finish(meta, elements);
}

function conceptField(meta) {
  const textColor = meta.dark ? darkText : lightText;
  const axisColor = meta.dark ? "#94a3b8" : "#64748b";
  const elements = thesisLine(meta);
  elements.push(line("field-x", 0.08, 0.49, 0.84, 0.01, [[0, 0.5], [1, 0.5]], axisColor));
  elements.push(line("field-y", 0.50, 0.17, 0.01, 0.46, [[0.5, 0], [0.5, 1]], axisColor));
  elements.push(text("field-x-label", 0.69, 0.08, meta.axisX, RAMP.note, textColor, "prose", { beautidrawMaxWidth: 0.23 }));
  elements.push(text("field-y-label", 0.05, 0.11, meta.axisY, RAMP.note, textColor, "prose", { beautidrawMaxWidth: 0.22 }));
  elements.push(text("field-focus", 0.36, 0.12, meta.focus, RAMP.note, textColor, "prose", { beautidrawMaxWidth: 0.28 }));
  const positions = [[0.08, 0.20], [0.59, 0.20], [0.10, 0.36], [0.60, 0.36], [0.20, 0.55], [0.61, 0.55]];
  positions.slice(0, Math.min(meta.nodeCount, positions.length)).forEach(([x, y], index) => {
    elements.push(...nodeBlock(`field-${index + 1}`, meta.nodes[index], meta, {
      x, y, width: 0.28, index, flowLane: x < 0.5 ? "field-left" : "field-right",
    }));
  });
  return finish(meta, elements);
}

function conceptSpotlight(meta) {
  const elements = thesisLine(meta);
  const textColor = meta.dark ? darkText : lightText;
  const stroke = meta.dark ? "#94a3b8" : "#64748b";
  elements.push(mark("spotlight-mark", "diamond", 0.475, 0.42, 0.05, 0.05, {
    stroke: meta.dark ? "#f8fafc" : "#047857", fill: "transparent",
  }));
  elements.push(text("spotlight-focus", 0.30, 0.34, meta.focus, 30, textColor, "prose", { beautidrawMaxWidth: 0.40 }));
  const positions = [[0.05, 0.14], [0.66, 0.14], [0.05, 0.44], [0.66, 0.44]];
  const callouts = meta.callouts.length
    ? meta.callouts.slice(0, positions.length)
    : meta.nodes.slice(0, Math.min(meta.nodeCount, positions.length)).map((node) => ({ kind: "example", label: node.label, note: node.note }));
  const connectorBudget = 3;
  callouts.forEach((callout, index) => {
    const [x, y] = positions[index];
    const colors = colorFor(meta, index + 1, meta.dark);
    elements.push(...semanticCalloutShape(`callout-${index + 1}`, callout, x, y, 0.29, 0.04, colors, RAMP.note));
    if (index < connectorBudget) {
      const start = [x + 0.011, y + 0.011];
      const routeY = 0.42;
      const route = [start, [start[0], routeY], [0.50, routeY]];
      elements.push(routedArrow(`spotlight-arrow-${index + 1}`, route, stroke));
    }
  });
  return finish(meta, elements);
}

function conceptConstellation(meta) {
  const elements = thesisLine(meta);
  const stroke = meta.dark ? "#94a3b8" : "#64748b";
  elements.push(text("constellation-focus", 0.36, meta.thesis ? 0.12 : 0.04, meta.focus, RAMP.note, meta.dark ? darkText : lightText, "prose", { beautidrawMaxWidth: 0.30 }));
  const positions = [[0.08, 0.29], [0.38, 0.27], [0.68, 0.29], [0.08, 0.50], [0.38, 0.45], [0.68, 0.51]];
  const nodes = meta.nodes.slice(0, Math.min(meta.nodeCount, positions.length));
  const anchors = positions.slice(0, nodes.length).map(([x, y]) => [x + 0.011, y + 0.017]);
  const upperRail = 0.215;
  const routes = [];
  if (anchors.length >= 2) {
    routes.push([anchors[0], [anchors[0][0], upperRail], [anchors[1][0], upperRail], anchors[1]]);
  }
  if (anchors.length >= 3) {
    const route = [anchors[1], [anchors[1][0], 0.34], [anchors[2][0], 0.34], anchors[2]];
    if (anchors.length >= 5) route.push([anchors[2][0], 0.40], [anchors[4][0], 0.40], anchors[4]);
    routes.push(route);
  }
  if (anchors.length >= 4) {
    const route = [anchors[3], [anchors[3][0], 0.42]];
    if (anchors.length >= 6) {
      route.push([anchors[2][0], 0.42], anchors[5]);
    } else {
      route.push([0.02, 0.42], [0.02, anchors[0][1]], anchors[0]);
    }
    routes.push(route);
  }
  routes.slice(0, 3).forEach((points, index) => elements.push(routedLine(`constellation-link-${index + 1}`, points, stroke)));
  nodes.forEach((node, index) => elements.push(...nodeBlock(`star-${index + 1}`, node, meta, {
    x: positions[index][0], y: positions[index][1], width: 0.24, index, markerSide: "left",
  })));
  return finish(meta, elements);
}

function conceptEvidence(meta) {
  const elements = thesisLine(meta);
  const stroke = meta.dark ? "#94a3b8" : "#64748b";
  const positions = meta.drawing
    ? [[0.05, 0.24], [0.62, 0.24], [0.05, 0.49], [0.62, 0.49]]
    : [[0.05, 0.18], [0.69, 0.18], [0.05, 0.48], [0.69, 0.48]];
  const nodeWidth = meta.drawing ? 0.18 : 0.25;
  const nodes = meta.nodes.slice(0, Math.min(meta.nodeCount, positions.length));
  const anchors = positions.slice(0, nodes.length).map(([x, y]) => [x + 0.013, y + 0.018]);
  if (anchors.length > 0) elements.push(routedLine("evidence-link-1", [anchors[0], [anchors[0][0], 0.43], [0.49, 0.43]], stroke));
  if (anchors.length > 1) elements.push(routedLine("evidence-link-2", [anchors[1], [anchors[1][0], 0.43], [0.53, 0.43]], stroke));
  if (anchors.length === 3) elements.push(routedLine("evidence-link-3", [anchors[2], [anchors[2][0], 0.67], [0.49, 0.67], [0.49, 0.43]], stroke));
  if (anchors.length === 4) elements.push(routedLine("evidence-link-3", [anchors[2], [anchors[2][0], 0.67], [anchors[3][0], 0.67], anchors[3]], stroke));
  // The upper evidence routes terminate on the claim diamond's centre. Keep
  // the marker on the same rail as those links so the stroke never crosses the
  // claim label above it.
  elements.push(mark("claim-mark", "diamond", 0.49, 0.41, 0.04, 0.04, {
    stroke: meta.dark ? "#f8fafc" : "#047857", fill: "transparent",
  }));
  elements.push(text(
    "claim",
    meta.drawing ? 0.05 : 0.30,
    meta.drawing ? 0.10 : 0.23,
    meta.focus,
    30,
    meta.dark ? darkText : lightText,
    "prose",
    { beautidrawMaxWidth: meta.drawing ? 0.70 : 0.22 },
  ));
  nodes.forEach((source, index) => {
    const [x, y] = positions[index];
    elements.push(...nodeBlock(`evidence-${index + 1}`, source, meta, { x, y, width: nodeWidth, index }));
  });
  return finish(meta, elements);
}

function conceptThreshold(meta) {
  const stroke = meta.dark ? "#94a3b8" : "#64748b";
  const textColor = meta.dark ? darkText : lightText;
  const elements = thesisLine(meta);
  elements.push(line("threshold-axis", 0.50, 0.20, 0.01, 0.05, [[0.5, 0], [0.5, 1]], stroke));
  elements.push(line("threshold-axis-bottom", 0.50, 0.53, 0.01, 0.05, [[0.5, 0], [0.5, 1]], stroke));
  if (meta.axisXAuthored) elements.push(text("threshold-axis-left", 0.09, 0.10, meta.axisX, RAMP.note, textColor, "prose", { beautidrawMaxWidth: 0.30 }));
  if (meta.axisYAuthored) elements.push(text("threshold-axis-right", 0.61, 0.10, meta.axisY, RAMP.note, textColor, "prose", { beautidrawMaxWidth: 0.30 }));
  elements.push(text("threshold-focus", 0.32, 0.11, meta.focus, RAMP.note, textColor, "prose", { beautidrawMaxWidth: 0.20 }));
  const zones = [
    ["left-zone", meta.left, 0.08, 0.30, "rectangle"],
    ["threshold", meta.middle, 0.39, 0.20, "diamond"],
    ["right-zone", meta.right, 0.61, 0.30, "rectangle"],
  ];
  zones.forEach(([id, label, x, width], index) => {
    elements.push(text(`${id}-heading`, x, 0.255, label, RAMP.note, textColor, "prose", { beautidrawMaxWidth: width }));
    if (index >= meta.nodeCount) return;
    elements.push(...nodeBlock(id, meta.nodes[index], meta, {
      x, y: index === 1 ? 0.34 : 0.32, width, index,
      marker: index === 1 ? "diamond" : "rectangle",
      ...(index === 1 ? { labelSize: RAMP.note } : {}),
    }));
  });
  return finish(meta, elements);
}

async function conceptIllustration(meta) {
  if (!meta.image?.file) throw new Error("illustration family requires visual.image.file");
  const imagePath = resolve(outDir, meta.image.file);
  const bytes = await readFile(imagePath);
  if (bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw new Error(`${meta.image.file}: illustration assets must be PNG`);
  const pixelWidth = bytes.readUInt32BE(16);
  const pixelHeight = bytes.readUInt32BE(20);
  const imageAspect = pixelWidth / pixelHeight;
  const dataMode = Boolean(meta.data);
  const annotated = !dataMode && meta.imageLayout === "annotated";
  const dataViewportWidth = 0.68;
  const dataViewportGutter = 0.03;
  const dataViewportMargin = 0.03;
  const side = meta.image.side === "right" ? "right" : "left";
  const dataImage = dataMode
    ? dataImageGeometry({ pixelWidth, pixelHeight, bodyHeight: meta.bandHeight, side })
    : null;
  const bodyAspect = (PAGE_WIDTH - 2 * BODY_INSET) / meta.bandHeight;
  let height = dataImage?.height ?? 0.62;
  let width = dataImage?.width ?? imageAspect * height / bodyAspect;
  if (!dataMode) {
    // Give the scene the main visual weight. The old fixed 0.50-height
    // treatment became a small thumbnail on wide, short frames. A bounded
    // physical height keeps the title and editorial copy clear while allowing
    // taller illustration bands to grow toward half the canvas width.
    const maxImageWidth = annotated || (side === "right" && !dataMode) ? 0.50 : 0.56;
    const maxImageHeight = 0.62;
    width = Math.min(maxImageWidth, width);
    height = Math.min(maxImageHeight, width * bodyAspect / imageAspect);
    width = height * imageAspect / bodyAspect;
  }
  const x = dataImage?.x ?? (side === "left" ? 0.035 : 0.965 - width);
  // Keep the hero above the shared editorial footer emitted by finish().
  const y = dataImage?.y ?? 0.12;
  const textX = annotated
    ? (side === "left" ? x + width + 0.025 : 0.05)
    : side === "left" ? (dataMode ? Math.max(0.30, x + width + 0.03) : Math.max(0.56, x + width + 0.025)) : 0.05;
  const rightImageTextWidth = 0.39;
  const textWidth = annotated
    ? Math.min(0.46, side === "left" ? 0.965 - textX : Math.max(0.18, x - textX - 0.025))
    : Math.min(dataMode ? dataViewportWidth : rightImageTextWidth, 0.965 - textX);
  const textColor = meta.dark ? darkText : lightText;
  const mutedText = meta.dark ? "#cbd5e1" : "#475569";
  const callouts = meta.callouts.length
    ? meta.callouts
    : meta.nodes.slice(0, Math.min(meta.nodeCount, 2)).map((node) => ({ kind: "example", label: node.label, note: node.note }));
  const dataViewport = dataMode ? {
    x: side === "left" ? textX : dataViewportMargin,
    y: 0.07,
    width: dataViewportWidth,
    height: 0.76,
    dark: meta.dark,
  } : null;
  const elements = [];
  let lastAnnotatedTextId = "";
  if (!dataMode) {
    if (meta.thesis) elements.push(text("thesis", annotated ? 0.05 : textX, annotated ? 0.015 : 0.06, meta.thesis, 29, textColor, "prose", { beautidrawMaxWidth: annotated ? 0.90 : textWidth }));
    elements.push(text("focus", textX, annotated ? 0.09 : meta.thesis ? 0.18 : 0.08, meta.focus, RAMP.label, textColor, "prose", {
      beautidrawMaxWidth: textWidth,
      ...(meta.thesis && !annotated ? { beautidrawBelowTextId: "thesis", beautidrawBelowTextGap: 0.018 } : {}),
    }));
    if (annotated) {
      const nodeY = [0.17, 0.28, 0.39, 0.50];
      meta.nodes.slice(0, meta.nodeCount).forEach((node, index) => {
        const labelId = `annotated-node-${index + 1}-label`;
        const y = nodeY[index];
        const previousTextId = lastAnnotatedTextId || (index === 0 && meta.focus ? "focus" : "");
        elements.push(text(labelId, textX, y, node.label, RAMP.note, colorFor(meta, index + 1, meta.dark).stroke, "prose", {
          beautidrawMaxWidth: textWidth,
          ...(previousTextId ? { beautidrawBelowTextId: previousTextId, beautidrawBelowTextGap: 0.012 } : {}),
        }));
        if (node.note) elements.push(text(
          `annotated-node-${index + 1}-note`,
          textX,
          y + 0.052,
          node.note,
          RAMP.note,
          textColor,
          "prose",
          { beautidrawMaxWidth: textWidth, beautidrawBelowTextId: labelId, beautidrawBelowTextGap: 0.012 },
        ));
        lastAnnotatedTextId = node.note ? `annotated-node-${index + 1}-note` : labelId;
      });
    }
  }
  if (dataMode) {
    const header = [meta.thesis, meta.focus].filter(Boolean).join("  •  ");
    const headerGeometry = dataHeaderGeometry({ side });
    if (header) elements.push(text(
      "data-header",
      headerGeometry.x,
      headerGeometry.y,
      header,
      headerGeometry.fontSize,
      textColor,
      "prose",
      { beautidrawMaxWidth: headerGeometry.maxWidth },
    ));
  }
  if (!dataMode && !annotated) elements.push(...annotationElements(meta, { x: textX, y: 0.52, maxWidth: textWidth }));
  else if (annotated) elements.push(...annotationElements(meta, { x: 0.05, y: 0.73, maxWidth: 0.90, fontSize: RAMP.note }));
  else if (dataMode) elements.push(...annotationElements(meta, { x: side === "left" ? 0.03 : 0.73, y: 0.22, maxWidth: 0.24 }));
  if (!dataMode && !annotated) callouts.slice(0, 2).forEach((callout, index) => {
    elements.push(...semanticCalloutShape(`callout-${index + 1}`, callout, textX, 0.28 + index * 0.18, textWidth, 0.04, colorFor(meta, index + 1, meta.dark), RAMP.note));
  });
  if (dataViewport) elements.push(...dataElements(meta.data, dataViewport));
  const depthParts = [meta.explanation, meta.example ? `Example — ${meta.example}` : "", meta.tradeoff ? `Boundary — ${meta.tradeoff}` : "", ...meta.evidence.map((item) => `Evidence — ${item}`)].filter(Boolean);
  const longDepth = depthParts.join(" ").length > 210;
  if (dataMode) {
    const explanationParts = [meta.explanation, meta.example ? `Example — ${meta.example}` : ""].filter(Boolean).join("  •  ");
    const boundaryParts = [
      meta.tradeoff ? `Boundary — ${meta.tradeoff}` : "",
      ...meta.evidence.map((item) => `Evidence — ${item}`),
      ...callouts.map((callout) => `Callout — ${callout.label}${callout.note ? `: ${callout.note}` : ""}`),
    ].filter(Boolean).join("  •  ");
    if (explanationParts) elements.push(text("explanation", 0.03, 0.84, explanationParts, 26, mutedText, "prose", { beautidrawMaxWidth: 0.46 }));
    if (boundaryParts) elements.push(text("boundary", 0.52, 0.76, boundaryParts, 23, mutedText, "prose", { beautidrawMaxWidth: 0.44 }));
    if (meta.inspect) elements.push(text("inspect", 0.52, footerInspectY(meta), `Inspect — ${meta.inspect}`, 23, mutedText, "mono", { beautidrawMaxWidth: 0.44 }));
  } else {
    const editorialParts = [
      meta.explanation,
      meta.example ? `Example — ${meta.example}` : "",
      meta.tradeoff ? `Boundary — ${meta.tradeoff}` : "",
      ...meta.evidence.map((item) => `Evidence — ${item}`),
      ...(annotated ? meta.callouts.map((callout) => `Callout — ${callout.label}${callout.note ? `: ${callout.note}` : ""}`) : []),
    ].filter(Boolean);
    const supportAnchor = annotated && lastAnnotatedTextId ? { beautidrawBelowTextId: lastAnnotatedTextId, beautidrawBelowTextGap: 0.018 } : {};
    if (editorialParts.length) elements.push(text("explanation", 0.05, 0.76, editorialParts.join("  •  "), annotated ? RAMP.note : 28, mutedText, "prose", { beautidrawMaxWidth: 0.90, ...supportAnchor }));
    if (meta.inspect) elements.push(text("inspect", 0.05, footerInspectY(meta), `Inspect: ${meta.inspect}`, 23, mutedText, "mono", {
      beautidrawMaxWidth: 0.90,
      ...(editorialParts.length ? { beautidrawBelowTextId: "explanation", beautidrawBelowTextGap: 0.018 } : supportAnchor),
    }));
  }
  return { lane: "composed", surfaceColor: meta.dark ? darkSurface : lightSurface, image: {
    file: meta.image.file, path: meta.image.path, mode: "side", use: clean(meta.image.use, meta.caption),
    description: clean(meta.image.description, ""), layout: meta.imageLayout, x, y, width, height, opacity: 100,
    ...(dataMode ? { anchorBelow: "data-header", side } : {}),
  }, elements };
}

function conceptPipeline(meta) {
  const elements = thesisLine(meta);
  elements.push(text("pipeline-focus", 0.05, 0.13, meta.focus, RAMP.note, meta.dark ? darkText : lightText, "prose", { beautidrawMaxWidth: 0.90 }));
  const nodes = meta.nodes.slice(0, Math.min(meta.nodeCount, 6));
  const stepWidth = nodes.length > 5 ? 0.145 : 0.17;
  const stepGap = nodes.length > 5 ? 0.165 : 0.20;
  nodes.forEach((node, index) => {
    const x = 0.03 + index * stepGap;
    elements.push(...sequenceNode(`stage-${index + 1}`, node, meta, { x, y: 0.29, width: stepWidth, index, marker: "rectangle", labelSize: RAMP.note }));
    if (index < nodes.length - 1) elements.push(arrowBetween(`stage-arrow-${index + 1}`, x + 0.09, 0.246, x + stepGap + 0.05, 0.246, meta.dark ? "#94a3b8" : "#64748b"));
  });
  return finish(meta, elements);
}

function conceptMap(meta) {
  const elements = thesisLine(meta);
  const stroke = meta.dark ? "#94a3b8" : "#64748b";
  const hub = { x: 0.46, y: 0.38, width: 0.06, height: 0.06 };
  const hubRail = [hub.x + hub.width / 2, hub.y + hub.height];
  elements.push(mark("hub-mark", "diamond", hub.x, hub.y, hub.width, hub.height, {
    stroke: meta.dark ? "#f8fafc" : "#047857", fill: "transparent",
  }));
  if (meta.axisXAuthored) elements.push(text("map-axis-x", 0.05, 0.10, meta.axisX, RAMP.note, meta.dark ? darkText : lightText, "prose", { beautidrawMaxWidth: 0.28 }));
  if (meta.axisYAuthored) elements.push(text("map-axis-y", 0.68, 0.10, meta.axisY, RAMP.note, meta.dark ? darkText : lightText, "prose", { beautidrawMaxWidth: 0.27 }));
  elements.push(text("hub-label", 0.37, 0.30, meta.focus, RAMP.label, meta.dark ? darkText : lightText, "prose", { beautidrawMaxWidth: 0.25 }));
  const positions = [[0.04, 0.19], [0.68, 0.19], [0.04, 0.48], [0.68, 0.48], [0.35, 0.58], [0.35, 0.16]];
  const anchors = positions.slice(0, Math.min(meta.nodeCount, positions.length)).map(([x, y]) => nodeAnchor(x, y, 0.28, x < 0.5 ? "right" : "left"));
  for (let index = 0; index < anchors.length; index += 2) {
    const pair = anchors.slice(index + 1, index + 2);
    elements.push(routedLine(`map-link-${index / 2 + 1}`, [anchors[index], [anchors[index][0], hubRail[1]], hubRail, ...(pair.length ? [[pair[0][0], hubRail[1]], pair[0]] : [])], stroke));
  }
  positions.slice(0, Math.min(meta.nodeCount, positions.length)).forEach(([x, y], index) => {
    elements.push(...nodeBlock(`satellite-${index + 1}`, meta.nodes[index], meta, { x, y, width: 0.28, index, markerSide: x < 0.5 ? "right" : "left" }));
  });
  return finish(meta, elements);
}

function conceptJourney(meta) {
  const elements = thesisLine(meta);
  const axisColor = meta.dark ? "#94a3b8" : "#64748b";
  elements.push(text("journey-focus", 0.36, 0.12, meta.focus, RAMP.note, meta.dark ? darkText : lightText, "prose", { beautidrawMaxWidth: 0.30 }));
  const journeyEnd = meta.drawing ? 0.70 : 0.92;
  elements.push(line("journey-axis", 0.07, 0.44, journeyEnd - 0.07, 0.01, [[0, 0.5], [1, 0.5]], axisColor));
  const nodes = meta.nodes.slice(0, Math.min(meta.nodeCount, 6));
  nodes.forEach((node, index) => {
    const x = 0.08 + index * ((journeyEnd - 0.08) / Math.max(nodes.length - 1, 1));
    const y = index % 2 ? 0.50 : 0.20;
    elements.push(mark(`moment-${index + 1}-axis-mark`, "ellipse", x - 0.014, 0.425, 0.028, 0.028, colorFor(meta, index, meta.dark)));
    elements.push(...sequenceNode(`moment-${index + 1}`, node, meta, { x: Math.max(0.01, x - 0.11), y, width: 0.22, index, marker: "rectangle", labelSize: RAMP.note }));
    if (index < nodes.length - 1) {
      const nextX = 0.08 + (index + 1) * ((journeyEnd - 0.08) / Math.max(nodes.length - 1, 1));
      elements.push(arrowBetween(`journey-arrow-${index + 1}`, x + 0.014, 0.439, nextX - 0.014, 0.439, axisColor));
    }
  });
  return finish(meta, elements);
}

function conceptTension(meta) {
  const elements = thesisLine(meta);
  const stroke = meta.dark ? "#94a3b8" : "#64748b";
  elements.push(text("tension-focus", 0.36, 0.12, meta.focus, RAMP.note, meta.dark ? darkText : lightText, "prose", { beautidrawMaxWidth: 0.30 }));
  elements.push(line("tension-boundary", 0.50, 0.22, 0.01, 0.10, [[0.5, 0], [0.5, 1]], stroke));
  elements.push(line("tension-boundary-bottom", 0.50, 0.57, 0.01, 0.07, [[0.5, 0], [0.5, 1]], stroke));
  elements.push(...nodeBlock("left", meta.nodes[0], meta, { x: 0.07, y: 0.30, width: 0.31, index: 0, marker: "rectangle" }));
  elements.push(...nodeBlock("decision", meta.nodes[1], meta, { x: 0.39, y: 0.30, width: 0.20, index: 1, marker: "diamond", labelSize: RAMP.note }));
  elements.push(...nodeBlock("right", meta.nodes[2], meta, { x: 0.61, y: 0.30, width: 0.31, index: 2, marker: "rectangle" }));
  elements.push(mark("outcome-mark", "ellipse", 0.49, 0.57, 0.04, 0.04, colorFor(meta, 3, meta.dark)));
  elements.push(text("outcome", 0.35, 0.62, meta.decision, RAMP.label, meta.dark ? darkText : lightText, "prose", { beautidrawMaxWidth: 0.30 }));
  if (meta.nodeCount > 3 && meta.decisionAuthored) {
    elements.push(text("outcome-source", 0.68, 0.44, meta.nodes[3].label, RAMP.note, meta.dark ? darkText : lightText, "prose", { beautidrawMaxWidth: 0.24 }));
    if (meta.nodes[3].note) elements.push(text("outcome-source-note", 0.68, 0.55, meta.nodes[3].note, RAMP.note, meta.dark ? "#cbd5e1" : "#475569", "prose", {
      beautidrawMaxWidth: 0.30,
      beautidrawBelowTextId: "outcome-source",
      beautidrawBelowTextGap: 0.018,
    }));
  } else if (meta.nodes[3]?.note) {
    elements.push(text("outcome-note", 0.35, 0.68, meta.nodes[3].note, RAMP.note, meta.dark ? "#cbd5e1" : "#475569", "prose", {
      beautidrawMaxWidth: 0.30,
      beautidrawBelowTextId: "outcome",
      beautidrawBelowTextGap: 0.018,
    }));
  }
  return finish(meta, elements);
}

function conceptMatrix(meta) {
  const elements = thesisLine(meta);
  const axisColor = meta.dark ? "#94a3b8" : "#64748b";
  const labelColor = meta.dark ? darkText : "#475569";
  elements.push(line("x-axis", 0.06, 0.49, 0.88, 0.01, [[0, 0.5], [1, 0.5]], axisColor));
  elements.push(line("y-axis", 0.50, 0.15, 0.01, 0.55, [[0.5, 0], [0.5, 1]], axisColor));
  elements.push(text("axis-x-label", 0.69, 0.08, meta.axisX, RAMP.note, labelColor, "prose", { beautidrawMaxWidth: 0.24 }));
  elements.push(text("axis-y-label", 0.04, 0.08, meta.axisY, RAMP.note, labelColor, "prose", { beautidrawMaxWidth: 0.24 }));
  const positions = meta.zoneFieldsAuthored
    ? [[0.08, 0.26], [0.59, 0.26], [0.08, 0.57], [0.59, 0.57]]
    : [[0.08, 0.19], [0.59, 0.19], [0.08, 0.55], [0.59, 0.55]];
  if (meta.zoneFieldsAuthored) {
    for (const [id, label, x, width] of [
      ["matrix-left-heading", meta.left, 0.08, 0.25],
      ["matrix-middle-heading", meta.middle, 0.38, 0.24],
      ["matrix-right-heading", meta.right, 0.68, 0.25],
    ]) elements.push(text(id, x, 0.16, label, RAMP.note, labelColor, "prose", { beautidrawMaxWidth: width }));
  }
  meta.nodes.slice(0, Math.min(meta.nodeCount, 4)).forEach((node, index) => elements.push(...nodeBlock(`quadrant-${index + 1}`, node, meta, {
    x: positions[index][0], y: positions[index][1], width: 0.30, index,
  })));
  elements.push(mark("marker", "ellipse", 0.49, 0.43, 0.04, 0.04, { stroke: "#047857", fill: "transparent" }));
  elements.push(text("marker-label", 0.54, 0.39, meta.focus, RAMP.note, labelColor, "prose", { beautidrawMaxWidth: 0.27 }));
  return finish(meta, elements);
}

const conceptBuilders = {
  illustration: conceptIllustration,
  orbit: conceptOrbit,
  field: conceptField,
  spotlight: conceptSpotlight,
  constellation: conceptConstellation,
  evidence: conceptEvidence,
  matrix: conceptMatrix,
  threshold: conceptThreshold,
  map: conceptMap,
  pipeline: conceptPipeline,
  journey: conceptJourney,
  tension: conceptTension,
};

async function buildComposition(band, index) {
  const meta = metaForBand(band, index);
  if (meta.data && meta.family !== "illustration") {
    throw new Error(`band ${index}: visual.data is supported only with the illustration family; choose family illustration or remove visual.data`);
  }
  if (meta.family === "illustration") {
    const source = await resolveAssetWithinRoot(specDir, meta.image.file, {
      label: `band ${index} image file`,
    });
    const stagedRelative = `__build-assets/band-${index}-${basename(meta.image.file)}`;
    const staged = resolve(outDir, stagedRelative);
    await mkdir(dirname(staged), { recursive: true });
    await copyFile(source, staged);
    meta.image = { ...meta.image, file: stagedRelative, path: meta.image.file };
  }
  const hasExplanatoryObjects = Boolean(meta.focusObject || meta.nodes.some((node) => node.object));
  const composition = hasExplanatoryObjects
    ? explanatoryScene(meta, {
      text,
      line,
      annotationElements,
    })
    : await conceptBuilders[meta.family](meta);
  assertAuthoredVisibleContent(meta, composition.elements, index);
  return { band: index, ...composition };
}

const canvasBands = (spec.bands ?? []).map((band, index) => ({ band, index })).filter(({ band }) => band.pattern === "canvas");
const composition = { bands: await Promise.all(canvasBands.map(({ band, index }) => buildComposition(band, index))) };
await mkdir(outDir, { recursive: true });
const compositionPath = resolve(outDir, "auto-composition-spec.json");
await writeFile(compositionPath, JSON.stringify(composition, null, 2) + "\n");

try {
  if (canvasBands.length) {
    await exec(process.execPath, [
      resolve(ROOT, "scripts/compose.mjs"),
      resolve(outDir, "deck.excalidraw"),
      compositionPath,
      outDir,
      ...(debug ? ["--debug"] : []),
    ], { stdio: "inherit" });
  }
} finally {
  await rm(resolve(outDir, "__build-assets"), { recursive: true, force: true });
}

console.error(`AUTO-COMPOSE OK — ${canvasBands.length} semantic canvas bands rendered via ${[...new Set(composition.bands.map((band) => band.elements.find((element) => element.id === "thesis")?.text ?? ""))].length} visual plans`);
return 0;
}, { argv: process.argv.slice(2), usage, positional: ["specArg", "outArg"] });

process.exitCode = status;

import { drawObject } from "./scene-art.mjs";
import { BODY_INSET, PAGE_WIDTH, RAMP } from "./layout.mjs";

const LIGHT_TEXT = "#1e293b";
const DARK_TEXT = "#f8fafc";
const RULE = "#94a3b8";
const ACCENTS = ["#1e3a5f", "#5b21b6", "#047857", "#b45309", "#b91c1c"];

function value(value, fallback = "") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function nodesFor(meta, limit = 6) {
  const count = Number.isFinite(meta.nodeCount) ? Math.max(meta.nodeCount, 0) : meta.nodes?.length ?? 0;
  if (count === 0) return [];
  const maximum = {
    threshold: 3,
    tension: 4,
    pipeline: 5,
    journey: 4,
    field: 4,
    matrix: 4,
    map: 4,
    evidence: 4,
  }[meta.family] ?? 4;
  if (count > maximum || count > limit) {
    throw new Error(`family ${meta.family} supports at most ${Math.min(maximum, limit)} explanatory objects, received ${count}`);
  }
  return (meta.nodes ?? []).slice(0, count);
}

function kindFor(meta, node) {
  const declared = value(node?.object, "");
  if (declared) return declared;
  if (meta.focusObject) return null;
  throw new Error(`family ${meta.family} requires visual.nodes[].object for every explanatory node`);
}

function colorFor(index, dark) {
  return dark ? ["#fbbf24", "#c4b5fd", "#6ee7b7", "#fdba74"][index % 4] : ACCENTS[index % ACCENTS.length];
}

function route(line, id, points, stroke = RULE) {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const width = Math.max(Math.max(...xs) - minX, 0.006);
  const height = Math.max(Math.max(...ys) - minY, 0.006);
  return line(id, minX, minY, width, height, points.map(([x, y]) => [(x - minX) / width, (y - minY) / height]), stroke);
}

function sequenceSegment(line, id, x1, y1, x2, y2, stroke = RULE) {
  return { ...route(line, id, [[x1, y1], [x2, y2]], stroke), type: "arrow", endArrowhead: "arrow" };
}

function artHeight(meta, width, cap = 0.32) {
  const bodyAspect = (PAGE_WIDTH - 2 * BODY_INSET) / Math.max(Number(meta.bandHeight) || 1000, 1);
  return Math.min(cap, width * bodyAspect / 1.25);
}

function artBox(meta, x, y, width, cap = 0.32) {
  return { x, y, width, height: artHeight(meta, width, cap) };
}

function drawing(kind, id, box, dark) {
  const elements = drawObject(kind, id, box, dark);
  if (!Array.isArray(elements) || elements.length === 0) {
    throw new Error(`scene-art produced no elements for ${kind}`);
  }
  return elements;
}

function artwork(meta, node, id, box) {
  const kind = kindFor(meta, node);
  return kind ? drawing(kind, id, box, meta.dark) : [];
}

function label(text, id, x, y, valueText, color, maxWidth, fontSize = 23, belowTextId = "") {
  return text(id, x, y, valueText, fontSize, color, "prose", {
    beautidrawMaxWidth: maxWidth,
    ...(belowTextId ? { beautidrawBelowTextId: belowTextId, beautidrawBelowTextGap: 0.014 } : {}),
  });
}

function tag(elements, values) {
  return elements.map((element) => ({
    ...element,
    customData: { ...(element.customData ?? {}), ...values },
  }));
}

function editorial(meta, { text, y = 0.76, color, maxWidth = 0.43 } = {}) {
  const elements = [];
  const calloutCount = (meta.callouts ?? []).length;
  const hasCallouts = calloutCount > 0;
  const wideCalloutColumns = calloutCount >= 3;
  const x = 0.05;
  const right = wideCalloutColumns ? 0.28 : hasCallouts ? 0.355 : 0.52;
  const columnWidth = wideCalloutColumns ? 0.21 : hasCallouts ? 0.285 : maxWidth;
  const add = (column, ...args) => {
    const element = label(text, ...args);
    element.customData = { ...(element.customData ?? {}), beautidrawEditorialColumn: column };
    elements.push(element);
  };
  if (meta.explanation) add("left", "explanation", x, y, meta.explanation, color, columnWidth, 24);
  if (meta.example) add("right", "example", right, y, `Example — ${meta.example}`, color, columnWidth, 24);
  if (hasCallouts) {
    const previousCalloutTextIds = new Map();
    for (const [index, callout] of meta.callouts.entries()) {
      const id = "callout-" + (index + 1);
      const calloutColumn = wideCalloutColumns ? (index < 2 ? "callout" : "callout2") : "callout";
      const calloutX = wideCalloutColumns ? (index < 2 ? 0.51 : 0.74) : 0.66;
      const anchor = previousCalloutTextIds.get(calloutColumn) ?? "";
      add(calloutColumn, id + "-label", calloutX, y, callout.label, color, columnWidth, RAMP.note, anchor);
      if (callout.note) add(calloutColumn, id + "-note", calloutX, y, callout.note, color, columnWidth, RAMP.note, id + "-label");
      previousCalloutTextIds.set(calloutColumn, callout.note ? id + "-note" : id + "-label");
    }
  }
  if (meta.tradeoff) add("left", "tradeoff", x, y + (hasCallouts ? 0.12 : 0.105), `Boundary — ${meta.tradeoff}`, color, columnWidth, 23, meta.explanation ? "explanation" : "");
  if (meta.inspect) add("right", "inspect", right, y + (hasCallouts ? 0.12 : 0.105), `Inspect — ${meta.inspect}`, color, columnWidth, RAMP.note, meta.example ? "example" : "");
  let previousEvidenceTextId = "";
  for (const [index, item] of (meta.evidence ?? []).entries()) {
    add("evidence", `evidence-${index + 1}`, x, y, `Evidence — ${item}`, color, 0.90, 24, previousEvidenceTextId);
    previousEvidenceTextId = `evidence-${index + 1}`;
  }
  return elements;
}

function heading(meta, text, color) {
  const elements = [];
  const compact = ["threshold", "field", "matrix", "map"].includes(meta.family) &&
    (meta.axisXAuthored || meta.axisYAuthored || meta.zoneFieldsAuthored);
  if (meta.thesis) elements.push(label(text, "thesis", 0.05, compact ? 0.015 : 0.035, meta.thesis, color, 0.90, 26));
  if (meta.focus) elements.push(label(text, "focus", 0.05, compact ? 0.075 : 0.115, meta.focus, color, 0.90, 30));
  return elements;
}

function relationshipLabels(meta, text, family, color) {
  if (!new Set(["threshold", "field", "matrix", "map"]).has(family)) return [];
  const elements = [];
  const axisY = family === "map" ? 0.68 : 0.145;
  const axisWidth = 0.40;
  if (meta.axisXAuthored && meta.axisX) elements.push(label(text, `${family}-axis-x`, 0.05, axisY, meta.axisX, color, axisWidth, RAMP.note));
  if (meta.axisYAuthored && meta.axisY) elements.push(label(text, `${family}-axis-y`, 0.55, axisY, meta.axisY, color, axisWidth, RAMP.note));
  if (family !== "map") {
    for (const [id, zone, x] of [["left", meta.left, 0.05], ["middle", meta.middle, 0.355], ["right", meta.right, 0.66]]) {
      if (meta[`${id}Authored`] && zone) elements.push(...tag([label(text, `${family}-${id}-zone`, x, 0.21, zone, color, 0.28, RAMP.note)], { beautidrawZone: true }));
    }
  }
  return elements;
}

function nodeLabel(meta, text, node, id, x, y, width, color, index, labelFontSize = 30) {
  const elements = [label(text, `${id}-label`, x, y, value(node?.label, `Node ${index + 1}`), colorFor(index, meta.dark), width, labelFontSize)];
  if (node?.note) elements.push(label(text, `${id}-note`, x, y + 0.060, node.note, color, width, 24, `${id}-label`));
  return elements;
}

function objectWithLabel(meta, helpers, node, index, box, labelBox, id, color) {
  return [
    ...artwork(meta, node, id, box),
    ...nodeLabel(meta, helpers.text, node, id, labelBox.x, labelBox.y, labelBox.width, color, index),
  ];
}

function rowScene(meta, helpers, nodes, { objectWidth = 0.13, y = 0.25, gap = 0.045, idPrefix = "stage", labelWidth = objectWidth, labelFontSize = 30, connect = true } = {}) {
  const elements = [];
  const total = nodes.length * objectWidth + (nodes.length - 1) * gap;
  const start = Math.max(0.05, (1 - total) / 2);
  nodes.forEach((node, index) => {
    const x = start + index * (objectWidth + gap);
    const art = artBox(meta, x, y, objectWidth);
    elements.push(...artwork(meta, node, `${idPrefix}-${index + 1}`, art));
    elements.push(...nodeLabel(meta, helpers.text, node, `${idPrefix}-${index + 1}`, x - (labelWidth - objectWidth) / 2, y + art.height + 0.02, labelWidth, helpers.textColor, index, labelFontSize));
    if (connect && ["pipeline", "journey"].includes(meta.family) && index < nodes.length - 1) {
      elements.push(sequenceSegment(helpers.line, `${idPrefix}-link-${index + 1}`, x + objectWidth + 0.01, y + art.height * 0.5, x + objectWidth + gap - 0.01, y + art.height * 0.5, colorFor(index + 1, meta.dark)));
    }
  });
  return elements;
}

function thresholdScene(meta, helpers, nodes) {
  const elements = [];
  const xs = [0.07, 0.385, 0.70];
  const hasRelationshipLabels = meta.leftAuthored || meta.middleAuthored || meta.rightAuthored || meta.axisXAuthored || meta.axisYAuthored;
  const artY = hasRelationshipLabels ? 0.27 : 0.20;
  const labelY = hasRelationshipLabels ? 0.61 : 0.57;
  nodes.slice(0, 3).forEach((node, index) => {
    const x = xs[index];
    elements.push(...objectWithLabel(meta, helpers, node, index, artBox(meta, x, artY, 0.20), { x, y: labelY, width: 0.23 }, `threshold-${index + 1}`, helpers.textColor));
  });
  elements.push(...relationshipLabels(meta, helpers.text, "threshold", helpers.textColor));
  return elements;
}

function tensionScene(meta, helpers, nodes) {
  if (nodes.length < 3 || nodes.length > 4) {
    throw new Error(`family tension requires 3 primary nodes and at most one optional takeaway, received ${nodes.length}`);
  }
  const elements = [];
  const specs = [
    { x: 0.08, width: 0.13, y: 0.25 },
    { x: 0.37, width: 0.19, y: 0.19 },
    { x: 0.71, width: 0.13, y: 0.25 },
  ];
  specs.forEach((box, index) => {
    const art = artBox(meta, box.x, box.y, box.width);
    const labelWidth = index === 1 ? 0.15 : box.width + 0.08;
    elements.push(...objectWithLabel(meta, helpers, nodes[index], index, art, { x: box.x, y: 0.55, width: labelWidth }, `tension-${index + 1}`, helpers.textColor));
  });
  if (meta.decisionAuthored) elements.push(label(helpers.text, "decision", 0.68, 0.18, meta.decision, colorFor(2, meta.dark), 0.27, 27));
  if (nodes[3]) elements.push(...nodeLabel(meta, helpers.text, nodes[3], "tension-takeaway", 0.54, 0.57, 0.15, helpers.textColor, 3));
  return elements;
}

function gridScene(meta, helpers, nodes, family) {
  const elements = [];
  const positions = [[0.08, 0.24], [0.54, 0.24], [0.08, 0.49], [0.54, 0.49]];
  positions.slice(0, nodes.length).forEach(([x, y], index) => {
    const box = artBox(meta, x, y, 0.13, 0.28);
    const rowElements = [
      ...artwork(meta, nodes[index], `${family}-${index + 1}`, box),
      ...nodeLabel(meta, helpers.text, nodes[index], `${family}-${index + 1}`, x + 0.16, y + 0.012, 0.25, helpers.textColor, index),
    ];
    elements.push(...tag(rowElements, { beautidrawGridRow: index < 2 ? 0 : 1 }));
  });
  elements.push(...relationshipLabels(meta, helpers.text, family, helpers.textColor));
  return elements;
}

function hubScene(meta, helpers, nodes, family) {
  const elements = [];
  const centerKind = value(meta.focusObject, "network");
  const centerWidth = family === "evidence" ? 0.23 : 0.19;
  const center = artBox(meta, 0.5 - centerWidth / 2, 0.25, centerWidth);
  elements.push(...drawing(centerKind, `${family}-focus`, center, meta.dark));
  elements.push(...relationshipLabels(meta, helpers.text, family, helpers.textColor));
  // Keep the focus in the frame heading. The center art is the referent, so a
  // second label beneath it would compete with the peripheral explanations.
  const satellite = [[0.18, 0.18], [0.71, 0.18], [0.18, 0.42], [0.71, 0.42]];
  nodes.slice(0, 4).forEach((node, index) => {
    const [x, y] = satellite[index];
    const art = artBox(meta, x, y, 0.11, 0.20);
    elements.push(...artwork(meta, node, `${family}-satellite-${index + 1}`, art));
    const labelX = index % 2 ? 0.84 : 0.02;
    elements.push(...nodeLabel(meta, helpers.text, node, `${family}-satellite-${index + 1}`, labelX, y + art.height * 0.08, index % 2 ? 0.14 : 0.15, helpers.textColor, index));
  });
  const satelliteHeight = artHeight(meta, 0.11, 0.20);
  const leftTop = [satellite[0][0] + 0.11, satellite[0][1] + satelliteHeight * 0.5];
  const leftBottom = [satellite[2][0] + 0.11, satellite[2][1] + satelliteHeight * 0.5];
  const rightTop = [satellite[1][0], satellite[1][1] + satelliteHeight * 0.5];
  const rightBottom = [satellite[3][0], satellite[3][1] + satelliteHeight * 0.5];
  const centerY = center.y + center.height * 0.5;
  if (nodes.length >= 4) {
    elements.push(route(helpers.line, `${family}-left-route`, [leftTop, [0.34, leftTop[1]], [center.x, centerY], [0.34, leftBottom[1]], leftBottom], colorFor(0, meta.dark)));
    elements.push(route(helpers.line, `${family}-right-route`, [rightTop, [0.66, rightTop[1]], [center.x + center.width, centerY], [0.66, rightBottom[1]], rightBottom], colorFor(1, meta.dark)));
  } else {
    const anchors = [leftTop, rightTop, leftBottom];
    nodes.forEach((_, index) => {
      const [x, y] = anchors[index];
      const targetX = x < center.x ? center.x : center.x + center.width;
      elements.push(route(helpers.line, `${family}-link-${index + 1}`, [[x, y], [targetX, centerY]], colorFor(index, meta.dark)));
    });
  }
  return elements;
}

export function explanatoryScene(meta, helpers) {
  if (!meta || !helpers?.text || !helpers?.line) throw new Error("explanatoryScene requires meta and text/line helpers");
  const textColor = meta.dark ? DARK_TEXT : LIGHT_TEXT;
  const sceneHelpers = { ...helpers, textColor };
  const nodes = nodesFor(meta, 6);
  const elements = heading(meta, helpers.text, textColor);
  if (meta.family === "threshold") elements.push(...thresholdScene(meta, sceneHelpers, nodes));
  else if (meta.family === "tension") elements.push(...tensionScene(meta, sceneHelpers, nodes));
  else if (["field", "matrix"].includes(meta.family)) elements.push(...gridScene(meta, sceneHelpers, nodes, meta.family));
  else if (["map", "evidence"].includes(meta.family)) elements.push(...hubScene(meta, sceneHelpers, nodes, meta.family));
  else if (["pipeline", "journey"].includes(meta.family)) elements.push(...rowScene(meta, sceneHelpers, nodes, {
    idPrefix: meta.family,
    objectWidth: meta.family === "pipeline" ? 0.12 : 0.15,
    gap: meta.family === "pipeline" ? 0.045 : 0.075,
    labelWidth: meta.family === "pipeline" ? 0.16 : 0.18,
    labelFontSize: meta.family === "pipeline" ? 26 : 30,
  }));
  else elements.push(...rowScene(meta, sceneHelpers, nodes.slice(0, 4), { idPrefix: meta.family, objectWidth: 0.15, gap: 0.06, connect: false }));
  elements.push(...editorial(meta, {
    text: helpers.text,
    color: textColor,
    y: 0.76,
  }));
  if (typeof helpers.annotationElements === "function") {
    elements.push(...helpers.annotationElements(meta, { y: 0.60, maxWidth: 0.42, fontSize: RAMP.note }));
  }
  return {
    lane: ["pipeline", "journey", "matrix"].includes(meta.family) ? "hybrid" : "composed",
    surfaceColor: meta.dark ? "#0f172a" : "#ffffff",
    elements,
  };
}

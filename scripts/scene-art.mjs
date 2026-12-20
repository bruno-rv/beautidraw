// Reusable, text-free native illustrations for semantic canvas frames.
// Every mark remains an editable Excalidraw primitive. Coordinates supplied to
// drawObject are normalized to the frame body and all returned elements stay
// inside that rectangle.

const inkLight = "#1e293b";
const inkDark = "#e2e8f0";
const lightColors = {
  blue: { stroke: "#2563eb", fill: "#dbeafe" },
  violet: { stroke: "#7c3aed", fill: "#ede9fe" },
  green: { stroke: "#059669", fill: "#d1fae5" },
  amber: { stroke: "#d97706", fill: "#fef3c7" },
  coral: { stroke: "#e11d48", fill: "#ffe4e6" },
  slate: { stroke: "#475569", fill: "#e2e8f0" },
  cyan: { stroke: "#0891b2", fill: "#cffafe" },
};

// Pastel fills stay legible on dark navy surfaces, while these brighter
// outlines keep the object silhouette visible at presentation scale.
const darkColors = {
  blue: { stroke: "#93c5fd", fill: lightColors.blue.fill },
  violet: { stroke: "#c4b5fd", fill: lightColors.violet.fill },
  green: { stroke: "#6ee7b7", fill: lightColors.green.fill },
  amber: { stroke: "#fcd34d", fill: lightColors.amber.fill },
  coral: { stroke: "#fda4af", fill: lightColors.coral.fill },
  slate: { stroke: "#cbd5e1", fill: lightColors.slate.fill },
  cyan: { stroke: "#67e8f9", fill: lightColors.cyan.fill },
};

const objectKinds = new Set([
  "document", "index", "query", "search", "network", "answer", "filter", "rank",
  "key", "action", "chunks", "window", "archive", "match", "merge", "verify",
]);

function palette(dark) {
  return {
    ink: dark ? inkDark : inkLight,
    paper: dark ? "#1e293b" : "#ffffff",
    faint: dark ? "#334155" : "#f8fafc",
  };
}

function elementData(id, objectId, extra = {}) {
  return {
    id: `${objectId}-${id}`,
    customData: {
      beautidrawDrawing: true,
      beautidrawObject: objectId,
      ...extra,
    },
  };
}

function shape(id, objectId, type, box, stroke, fill, options = {}) {
  const [x, y, width, height] = box;
  return {
    ...elementData(id, objectId, options.customData),
    type,
    x,
    y,
    width: Math.max(width, 0.001),
    height: Math.max(height, 0.001),
    strokeColor: stroke,
    strokeWidth: options.strokeWidth ?? 2.5,
    roughness: options.roughness ?? 1,
    backgroundColor: fill ?? "transparent",
    fillStyle: fill && fill !== "transparent" ? "solid" : "hachure",
    ...(options.opacity ? { opacity: options.opacity } : {}),
  };
}

function localShape(id, objectId, type, zone, stroke, fill, options = {}) {
  const [x, y, width, height] = options.viewport;
  const [rx, ry, rw, rh] = zone;
  return shape(id, objectId, type, [x + rx * width, y + ry * height, rw * width, rh * height], stroke, fill, options);
}

function path(id, objectId, points, viewport, stroke, options = {}) {
  const [x, y, width, height] = viewport;
  const absolute = points.map(([px, py]) => [x + px * width, y + py * height]);
  const xs = absolute.map(([px]) => px);
  const ys = absolute.map(([, py]) => py);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const pathWidth = Math.max(Math.max(...xs) - minX, 0.001);
  const pathHeight = Math.max(Math.max(...ys) - minY, 0.001);
  return {
    ...elementData(id, objectId, options.customData),
    type: "line",
    x: minX,
    y: minY,
    width: pathWidth,
    height: pathHeight,
    points: absolute.map(([px, py]) => [(px - minX) / pathWidth, (py - minY) / pathHeight]),
    strokeColor: stroke,
    strokeWidth: options.strokeWidth ?? 2.5,
    roughness: options.roughness ?? 1,
    backgroundColor: options.fill ?? "transparent",
    fillStyle: options.fill ? "solid" : "hachure",
    ...(options.opacity ? { opacity: options.opacity } : {}),
  };
}

const line = (id, objectId, points, viewport, stroke, options = {}) => path(id, objectId, points, viewport, stroke, options);

function addPaperLines(elements, objectId, viewport, x, y, width, count = 4, color = "#94a3b8", prefix = "paper-line") {
  for (let index = 0; index < count; index += 1) {
    const end = width * (index % 2 ? 0.82 : 0.94);
    elements.push(line(`${prefix}-${index}`, objectId, [[x, y + index * 0.075], [x + end, y + index * 0.075]], viewport, color, { strokeWidth: 1.5 }));
  }
}

function documentArt(objectId, viewport, dark) {
  const colors = dark ? darkColors : lightColors;
  const p = palette(dark);
  const elements = [];
  elements.push(localShape("paper-shadow", objectId, "rectangle", [0.13, 0.12, 0.68, 0.76], p.ink, dark ? "#0f172a" : "#cbd5e1", { viewport, roughness: 2 }));
  elements.push(localShape("paper", objectId, "rectangle", [0.10, 0.08, 0.68, 0.76], p.ink, p.paper, { viewport, roughness: 1 }));
  elements.push(path("fold", objectId, [[0.58, 0.08], [0.78, 0.08], [0.78, 0.27], [0.58, 0.08]], viewport, p.ink, { strokeWidth: 2.5, fill: dark ? "#334155" : "#e2e8f0" }));
  elements.push(localShape("highlight", objectId, "rectangle", [0.20, 0.38, 0.42, 0.13], colors.amber.stroke, colors.amber.fill, { viewport, strokeWidth: 2 }));
  addPaperLines(elements, objectId, viewport, 0.20, 0.22, 0.46, 3, p.ink);
  addPaperLines(elements, objectId, viewport, 0.20, 0.58, 0.46, 2, p.ink, "paper-bottom-line");
  elements.push(line("highlight-underline", objectId, [[0.21, 0.53], [0.56, 0.53]], viewport, colors.coral.stroke, { strokeWidth: 3 }));
  return elements;
}

function indexArt(objectId, viewport, dark) {
  const colors = dark ? darkColors : lightColors;
  const p = palette(dark);
  const elements = [];
  elements.push(localShape("database-body", objectId, "rectangle", [0.18, 0.24, 0.60, 0.55], p.ink, p.paper, { viewport, roughness: 1 }));
  [0.27, 0.43, 0.59, 0.75].forEach((cy, index) => {
    elements.push(localShape(`disk-${index}`, objectId, "ellipse", [0.18, cy - 0.07, 0.60, 0.14], inkLight, [colors.blue.fill, colors.violet.fill, colors.green.fill, colors.amber.fill][index], { viewport, strokeWidth: 2.5 }));
  });
  elements.push(localShape("selected", objectId, "ellipse", [0.25, 0.36, 0.46, 0.14], colors.coral.stroke, colors.coral.fill, { viewport, strokeWidth: 3 }));
  elements.push(line("selected-tick", objectId, [[0.31, 0.43], [0.36, 0.49], [0.48, 0.32]], viewport, inkLight, { strokeWidth: 3.5 }));
  return elements;
}

function queryArt(objectId, viewport, dark) {
  const colors = dark ? darkColors : lightColors;
  const p = palette(dark);
  const elements = [];
  elements.push(path("bubble", objectId, [[0.18, 0.28], [0.23, 0.19], [0.38, 0.14], [0.60, 0.16], [0.76, 0.27], [0.79, 0.45], [0.72, 0.59], [0.59, 0.65], [0.45, 0.64], [0.31, 0.80], [0.33, 0.62], [0.22, 0.55], [0.17, 0.43], [0.18, 0.28]], viewport, colors.blue.stroke, { strokeWidth: 3.5, fill: colors.blue.fill }));
  elements.push(line("question-arc", objectId, [[0.42, 0.34], [0.44, 0.28], [0.49, 0.25], [0.55, 0.27], [0.58, 0.32], [0.57, 0.38], [0.53, 0.42], [0.49, 0.45]], viewport, inkLight, { strokeWidth: 4, roughness: 1.5 }));
  elements.push(line("question-stem", objectId, [[0.49, 0.46], [0.49, 0.54]], viewport, inkLight, { strokeWidth: 4 }));
  elements.push(localShape("question-dot", objectId, "ellipse", [0.465, 0.57, 0.05, 0.05], colors.coral.stroke, colors.coral.fill, { viewport, strokeWidth: 2.5 }));
  return elements;
}

function searchArt(objectId, viewport, dark) {
  const colors = dark ? darkColors : lightColors;
  const p = palette(dark);
  const elements = documentArt(objectId, viewport, dark);
  elements.push(localShape("glass", objectId, "ellipse", [0.49, 0.18, 0.30, 0.30], colors.cyan.stroke, colors.cyan.fill, { viewport, strokeWidth: 4, opacity: 82 }));
  elements.push(localShape("glass-inner", objectId, "ellipse", [0.55, 0.24, 0.18, 0.18], inkLight, "transparent", { viewport, strokeWidth: 2 }));
  elements.push(line("handle", objectId, [[0.72, 0.44], [0.92, 0.70]], viewport, colors.cyan.stroke, { strokeWidth: 7 }));
  elements.push(line("handle-cap", objectId, [[0.88, 0.67], [0.95, 0.74]], viewport, p.ink, { strokeWidth: 3 }));
  return elements;
}

function networkArt(objectId, viewport, dark) {
  const colors = dark ? darkColors : lightColors;
  const p = palette(dark);
  const elements = [];
  const nodes = [[0.18, 0.28], [0.48, 0.18], [0.79, 0.30], [0.29, 0.70], [0.59, 0.54], [0.84, 0.76]];
  [[0, 1], [1, 2], [0, 3], [1, 4], [3, 4], [4, 5], [2, 5]].forEach(([a, b], index) => {
    const selected = index === 1 || index === 3 || index === 5;
    elements.push(line(`edge-${index}`, objectId, [nodes[a], nodes[b]], viewport, selected ? colors.coral.stroke : "#94a3b8", { strokeWidth: selected ? 4 : 2 }));
  });
  nodes.forEach(([x, y], index) => elements.push(localShape(`node-${index}`, objectId, index === 4 ? "diamond" : "ellipse", [x - 0.07, y - 0.07, 0.14, 0.14], index === 4 ? colors.coral.stroke : inkLight, index === 4 ? colors.coral.fill : colors.blue.fill, { viewport, strokeWidth: 3 })));
  elements.push(localShape("selected-halo", objectId, "ellipse", [0.51, 0.46, 0.16, 0.16], colors.amber.stroke, "transparent", { viewport, strokeWidth: 2 }));
  return elements;
}

function answerArt(objectId, viewport, dark) {
  const colors = dark ? darkColors : lightColors;
  const p = palette(dark);
  const elements = [];
  elements.push(localShape("bubble", objectId, "rectangle", [0.10, 0.20, 0.70, 0.48], colors.green.stroke, colors.green.fill, { viewport, roughness: 2, strokeWidth: 3 }));
  elements.push(localShape("tail", objectId, "triangle", [0.62, 0.57, 0.18, 0.22], colors.green.stroke, colors.green.fill, { viewport }));
  elements.push(localShape("check-circle", objectId, "ellipse", [0.27, 0.29, 0.28, 0.28], inkLight, "transparent", { viewport, strokeWidth: 3 }));
  elements.push(line("check", objectId, [[0.34, 0.43], [0.43, 0.53], [0.61, 0.32]], viewport, inkLight, { strokeWidth: 5 }));
  elements.push(line("citation", objectId, [[0.58, 0.78], [0.80, 0.78]], viewport, p.ink, { strokeWidth: 2 }));
  elements.push(localShape("citation-dot", objectId, "ellipse", [0.51, 0.735, 0.05, 0.09], colors.amber.stroke, colors.amber.fill, { viewport, strokeWidth: 2 }));
  return elements;
}

function filterArt(objectId, viewport, dark) {
  const colors = dark ? darkColors : lightColors;
  const elements = [];
  elements.push(path("funnel", objectId, [[0.14, 0.16], [0.86, 0.16], [0.59, 0.62], [0.59, 0.86], [0.41, 0.86], [0.41, 0.62], [0.14, 0.16]], viewport, colors.violet.stroke, { strokeWidth: 3.5, fill: colors.violet.fill }));
  [[0.25, 0.11, colors.coral], [0.42, 0.08, colors.amber], [0.59, 0.11, colors.blue], [0.75, 0.08, colors.green]].forEach(([x, size, color], index) => elements.push(localShape(`candidate-${index}`, objectId, "ellipse", [x, 0.05, size, size], color.stroke, color.fill, { viewport, strokeWidth: 2.5 })));
  elements.push(localShape("kept", objectId, "diamond", [0.45, 0.87, 0.10, 0.08], colors.green.stroke, colors.green.fill, { viewport, strokeWidth: 3 }));
  return elements;
}

function rankArt(objectId, viewport, dark) {
  const colors = dark ? darkColors : lightColors;
  const p = palette(dark);
  const elements = [];
  const bars = [[0.24, 0.70, colors.blue], [0.40, 0.58, colors.violet], [0.56, 0.43, colors.green], [0.72, 0.28, colors.amber]];
  bars.forEach(([y, width, color], index) => {
    elements.push(localShape(`bar-${index}`, objectId, "rectangle", [0.23, y - 0.06, width, 0.10], color.stroke, color.fill, { viewport, strokeWidth: 2.5 }));
    elements.push(localShape(`rank-${index}`, objectId, "ellipse", [0.10, y - 0.065, 0.08, 0.08], index === 0 ? colors.coral.stroke : p.ink, index === 0 ? colors.coral.fill : p.paper, { viewport, strokeWidth: 2 }));
  });
  elements.push(line("bracket", objectId, [[0.18, 0.15], [0.18, 0.83]], viewport, p.ink, { strokeWidth: 2 }));
  return elements;
}

function keyArt(objectId, viewport, dark) {
  const colors = dark ? darkColors : lightColors;
  const p = palette(dark);
  const elements = [];
  elements.push(localShape("key-head", objectId, "ellipse", [0.12, 0.30, 0.28, 0.28], colors.amber.stroke, colors.amber.fill, { viewport, strokeWidth: 4 }));
  elements.push(localShape("key-hole", objectId, "ellipse", [0.22, 0.40, 0.08, 0.08], p.ink, p.paper, { viewport, strokeWidth: 2 }));
  elements.push(path("toothed-shaft", objectId, [[0.34, 0.39], [0.91, 0.39], [0.91, 0.50], [0.86, 0.50], [0.86, 0.63], [0.76, 0.63], [0.76, 0.50], [0.68, 0.50], [0.68, 0.58], [0.58, 0.58], [0.58, 0.50], [0.34, 0.50], [0.34, 0.39]], viewport, colors.amber.stroke, { strokeWidth: 3.5, fill: colors.amber.fill }));
  elements.push(line("shine", objectId, [[0.19, 0.34], [0.29, 0.31]], viewport, "#fff7ed", { strokeWidth: 3 }));
  return elements;
}

function actionArt(objectId, viewport, dark) {
  const colors = dark ? darkColors : lightColors;
  const p = palette(dark);
  const elements = [];
  const gearPoints = [];
  for (let index = 0; index < 24; index += 1) {
    const angle = -Math.PI / 2 + (index / 24) * Math.PI * 2;
    const radius = index % 2 ? 0.29 : 0.37;
    gearPoints.push([0.44 + Math.cos(angle) * radius, 0.51 + Math.sin(angle) * radius]);
  }
  gearPoints.push(gearPoints[0]);
  elements.push(path("gear", objectId, gearPoints, viewport, colors.amber.stroke, { strokeWidth: 3.5, fill: colors.amber.fill }));
  elements.push(localShape("gear-hole", objectId, "ellipse", [0.36, 0.42, 0.16, 0.16], p.ink, p.paper, { viewport, strokeWidth: 3 }));
  elements.push(path("bolt", objectId, [[0.61, 0.08], [0.44, 0.43], [0.58, 0.43], [0.39, 0.91], [0.68, 0.49], [0.53, 0.49], [0.61, 0.08]], viewport, colors.coral.stroke, { strokeWidth: 3.5, fill: colors.coral.fill }));
  return elements;
}

function chunksArt(objectId, viewport, dark) {
  const colors = dark ? darkColors : lightColors;
  const p = palette(dark);
  const elements = [];
  [[0.12, 0.16, colors.blue], [0.37, 0.24, colors.violet], [0.62, 0.34, colors.green]].forEach(([x, y, color], index) => {
    elements.push(path(`chunk-${index}`, objectId, [[x, y], [x + 0.23, y], [x + 0.23, y + 0.43], [x + 0.19, y + 0.47], [x + 0.14, y + 0.44], [x + 0.09, y + 0.49], [x + 0.04, y + 0.44], [x, y + 0.48], [x, y]], viewport, color.stroke, { strokeWidth: 3, fill: color.fill }));
    addPaperLines(elements, objectId, viewport, x + 0.04, y + 0.10, 0.15, 3, inkLight, `chunk-${index}-line`);
  });
  return elements;
}

function windowArt(objectId, viewport, dark) {
  const colors = dark ? darkColors : lightColors;
  const p = palette(dark);
  const elements = [];
  elements.push(localShape("page", objectId, "rectangle", [0.12, 0.11, 0.74, 0.78], p.ink, p.paper, { viewport, strokeWidth: 3 }));
  addPaperLines(elements, objectId, viewport, 0.22, 0.23, 0.53, 5, p.ink, "window-paper-line");
  elements.push(path("context-window", objectId, [[0.17, 0.35], [0.81, 0.35], [0.78, 0.69], [0.20, 0.69], [0.17, 0.35]], viewport, colors.cyan.stroke, { opacity: 62, strokeWidth: 4, fill: colors.cyan.fill }));
  elements.push(localShape("window-handle", objectId, "ellipse", [0.13, 0.48, 0.08, 0.08], colors.coral.stroke, colors.coral.fill, { viewport, strokeWidth: 2.5 }));
  elements.push(localShape("window-handle-right", objectId, "ellipse", [0.79, 0.48, 0.08, 0.08], colors.coral.stroke, colors.coral.fill, { viewport, strokeWidth: 2.5 }));
  elements.push(line("window-top", objectId, [[0.17, 0.37], [0.81, 0.37]], viewport, inkLight, { strokeWidth: 3 }));
  elements.push(line("window-bottom", objectId, [[0.17, 0.67], [0.81, 0.67]], viewport, inkLight, { strokeWidth: 3 }));
  return elements;
}

function archiveArt(objectId, viewport, dark) {
  const colors = dark ? darkColors : lightColors;
  const p = palette(dark);
  const elements = [];
  [0.22, 0.31, 0.40].forEach((x, index) => {
    elements.push(localShape(`page-${index}`, objectId, "rectangle", [x, 0.10 + index * 0.02, 0.48, 0.56], index === 2 ? inkLight : p.ink, index === 2 ? colors.cyan.fill : p.paper, { viewport, strokeWidth: 2.5 }));
    addPaperLines(elements, objectId, viewport, x + 0.06, 0.22 + index * 0.02, 0.30, 2, index === 2 ? inkLight : p.ink, `archive-page-${index}-line`);
  });
  elements.push(path("folder", objectId, [[0.12, 0.31], [0.25, 0.31], [0.31, 0.24], [0.53, 0.24], [0.60, 0.31], [0.88, 0.31], [0.82, 0.83], [0.14, 0.83], [0.12, 0.31]], viewport, colors.amber.stroke, { strokeWidth: 3.5, fill: colors.amber.fill }));
  elements.push(path("folder-tab", objectId, [[0.13, 0.31], [0.23, 0.16], [0.49, 0.16], [0.58, 0.31], [0.13, 0.31]], viewport, colors.amber.stroke, { strokeWidth: 3, fill: colors.amber.fill }));
  elements.push(path("tab-highlight", objectId, [[0.21, 0.33], [0.51, 0.33], [0.48, 0.43], [0.24, 0.43], [0.21, 0.33]], viewport, colors.coral.stroke, { strokeWidth: 2.5, fill: colors.coral.fill }));
  return elements;
}

function matchArt(objectId, viewport, dark) {
  const colors = dark ? darkColors : lightColors;
  const p = palette(dark);
  const elements = [];
  elements.push(localShape("cluster-a", objectId, "ellipse", [0.10, 0.24, 0.45, 0.45], colors.blue.stroke, "transparent", { viewport, strokeWidth: 3 }));
  elements.push(localShape("cluster-b", objectId, "ellipse", [0.45, 0.24, 0.45, 0.45], colors.violet.stroke, "transparent", { viewport, strokeWidth: 3 }));
  [[0.21, 0.42], [0.32, 0.55], [0.43, 0.38], [0.56, 0.50], [0.68, 0.40], [0.77, 0.57]].forEach(([x, y], index) => elements.push(localShape(`dot-${index}`, objectId, "ellipse", [x, y, 0.07, 0.07], index === 2 || index === 3 ? colors.coral.stroke : inkLight, index === 2 || index === 3 ? colors.coral.fill : colors.blue.fill, { viewport, strokeWidth: 2 })));
  elements.push(line("match-link", objectId, [[0.44, 0.42], [0.58, 0.50]], viewport, colors.coral.stroke, { strokeWidth: 4 }));
  return elements;
}

function mergeArt(objectId, viewport, dark) {
  const colors = dark ? darkColors : lightColors;
  const p = palette(dark);
  const elements = [];
  elements.push(path("stream-a", objectId, [[0.10, 0.20], [0.34, 0.30], [0.56, 0.50]], viewport, colors.blue.stroke, { strokeWidth: 5 }));
  elements.push(path("stream-b", objectId, [[0.10, 0.80], [0.34, 0.68], [0.56, 0.50]], viewport, colors.violet.stroke, { strokeWidth: 5 }));
  elements.push(localShape("bundle", objectId, "ellipse", [0.48, 0.38, 0.20, 0.24], colors.green.stroke, colors.green.fill, { viewport, strokeWidth: 4 }));
  elements.push(path("bundle-ribbon", objectId, [[0.54, 0.44], [0.59, 0.52], [0.65, 0.42], [0.70, 0.51]], viewport, inkLight, { strokeWidth: 2 }));
  elements.push(localShape("answer-card", objectId, "rectangle", [0.73, 0.31, 0.18, 0.38], colors.amber.stroke, colors.amber.fill, { viewport, strokeWidth: 3 }));
  elements.push(line("answer-check", objectId, [[0.77, 0.50], [0.82, 0.56], [0.88, 0.42]], viewport, colors.green.stroke, { strokeWidth: 3.5 }));
  return elements;
}

function verifyArt(objectId, viewport, dark) {
  const colors = dark ? darkColors : lightColors;
  const p = palette(dark);
  const elements = [];
  elements.push(path("shield", objectId, [[0.23, 0.14], [0.77, 0.14], [0.82, 0.53], [0.50, 0.87], [0.18, 0.53], [0.23, 0.14]], viewport, colors.green.stroke, { strokeWidth: 4 }));
  elements.push(localShape("shield-fill", objectId, "ellipse", [0.28, 0.25, 0.44, 0.44], colors.green.stroke, colors.green.fill, { viewport, opacity: 55, strokeWidth: 2 }));
  elements.push(line("check", objectId, [[0.31, 0.52], [0.45, 0.65], [0.70, 0.35]], viewport, inkLight, { strokeWidth: 6 }));
  elements.push(localShape("seal", objectId, "diamond", [0.75, 0.70, 0.13, 0.13], colors.amber.stroke, colors.amber.fill, { viewport, strokeWidth: 2.5 }));
  return elements;
}

const drawers = {
  document: documentArt,
  index: indexArt,
  query: queryArt,
  search: searchArt,
  network: networkArt,
  answer: answerArt,
  filter: filterArt,
  rank: rankArt,
  key: keyArt,
  action: actionArt,
  chunks: chunksArt,
  window: windowArt,
  archive: archiveArt,
  match: matchArt,
  merge: mergeArt,
  verify: verifyArt,
};

export { objectKinds };

export function drawObject(kind, id, viewport, dark = false) {
  if (!objectKinds.has(kind)) throw new Error(`Unknown scene-art kind: ${kind}`);
  if (!viewport || !["x", "y", "width", "height"].every((key) => Number.isFinite(viewport[key]) && viewport[key] > 0)) {
    throw new Error("scene-art viewport must contain positive x, y, width, and height");
  }
  if (typeof id !== "string" || !id.trim()) throw new Error("scene-art id must be a non-empty string");
  const zone = [viewport.x, viewport.y, viewport.width, viewport.height];
  return drawers[kind](id.trim(), zone, Boolean(dark));
}

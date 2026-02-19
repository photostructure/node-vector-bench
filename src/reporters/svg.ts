/**
 * SVG chart reporter — generates bar and line charts from benchmark results
 *
 * Copyright 2026 PhotoStructure Inc.
 * MIT License (see LICENSE file)
 */

import type { BenchmarkResult, ExportedResults } from "../config.js";

// Brand-aligned palette with good contrast on white
const LIBRARY_COLORS: Record<string, string> = {
  "sqlite-vec": "#1B6B8A", // dark cyan (SQLite logo)
  usearch: "#444444",       // dark gray (Unum — no brand color)
  lancedb: "#E86030",       // orange (LanceDB spot color)
  "duckdb-vss": "#B89B0B",  // dark gold (DuckDB yellow, darkened for contrast)

};

const FALLBACK_COLORS = ["#CC79A7", "#56B4E9", "#D55E00", "#F0E442"];

const BAR_LAYOUT = {
  width: 640,
  marginTop: 52,
  marginRight: 90,
  marginBottom: 32,
  marginLeft: 110,
  barHeight: 28,
  barGap: 10,
} as const;

const FONT = `system-ui, -apple-system, 'Segoe UI', sans-serif`;

function libraryColor(library: string): string {
  if (library in LIBRARY_COLORS) return LIBRARY_COLORS[library];
  const idx =
    Object.keys(LIBRARY_COLORS).length +
    [...library].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  return FALLBACK_COLORS[idx % FALLBACK_COLORS.length];
}

/**
 * Pick "nice" round tick values for an axis from 0 to maxValue.
 */
function niceScale(maxValue: number, targetTicks = 5): number[] {
  if (maxValue <= 0) return [0];
  const roughStep = maxValue / targetTicks;
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const residual = roughStep / mag;
  const niceStep =
    residual <= 1.5 ? mag : residual <= 3 ? 2 * mag : residual <= 7 ? 5 * mag : 10 * mag;

  const ticks: number[] = [];
  for (let v = 0; v <= maxValue * 1.05; v += niceStep) {
    ticks.push(Math.round(v * 1e6) / 1e6); // avoid floating-point dust
  }
  return ticks;
}

function formatPercent(n: number): string {
  // Drop the decimal when it adds no information (e.g., 100.0% → 100%)
  return n % 1 === 0 ? `${n}%` : `${n.toFixed(1)}%`;
}

function formatNumber(n: number): string {
  if (n === 0) return "0";
  // 3 significant figures — enough to distinguish, easy to scan
  const s = +n.toPrecision(3);
  if (s >= 1000) return s.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (s >= 100) return s.toFixed(0);
  if (s >= 10) return s.toFixed(1);
  if (s >= 1) return s.toFixed(2);
  return s.toPrecision(3);
}

/**
 * Format a vector count as a compact label (e.g., 1000 → "1k", 1000000 → "1M").
 */
function formatVectorCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n % 1_000 === 0 ? 0 : 1)}k`;
  return String(n);
}


/**
 * Pick nice tick values spanning [min, max].
 */
function niceTicks(min: number, max: number, targetTicks = 4): number[] {
  if (min === 0) return niceScale(max, targetTicks);
  const range = max - min;
  if (range <= 0) return [min];
  const roughStep = range / targetTicks;
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const residual = roughStep / mag;
  const step =
    residual <= 1.5 ? mag : residual <= 3 ? 2 * mag : residual <= 7 ? 5 * mag : 10 * mag;

  const first = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let v = first; v <= max + step * 0.01; v += step) {
    ticks.push(+(v).toFixed(6));
  }
  return ticks;
}

/**
 * Pick a "nice" floor for a recall axis: round down to the nearest 5%,
 * then subtract 5% for padding. Clamp to 0.
 */
function recallFloor(values: number[]): number {
  const min = Math.min(...values);
  // Round down to nearest 5, then subtract 5 for breathing room
  return Math.max(0, Math.floor(min / 5) * 5 - 5);
}

interface BarDatum {
  label: string;
  value: number;
  color: string;
}

function renderChart(opts: {
  title: string;
  subtitle: string;
  bars: BarDatum[];
  unit: string;
  fixedMax?: number;
  fixedMin?: number;
  hint?: string;
}): string {
  const { title, subtitle, bars, unit, fixedMax, fixedMin, hint } = opts;
  const { width, marginTop, marginRight, marginBottom, marginLeft, barHeight, barGap } = BAR_LAYOUT;

  const contentHeight = bars.length * (barHeight + barGap) - barGap;
  const height = marginTop + contentHeight + marginBottom;
  const plotWidth = width - marginLeft - marginRight;

  const minValue = fixedMin ?? 0;
  const maxValue = fixedMax ?? Math.max(...bars.map((b) => b.value), 1);
  const ticks = niceTicks(minValue, maxValue);
  const scaleMin = Math.min(ticks[0], minValue);
  const scaleMax = Math.max(ticks[ticks.length - 1], maxValue);

  const scaleRange = scaleMax - scaleMin;
  const scaleX = (v: number) => (scaleRange === 0 ? 0 : ((v - scaleMin) / scaleRange) * plotWidth);
  const px = (v: number) => +(marginLeft + scaleX(v)).toFixed(2);

  const lines: string[] = [];
  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" font-family="${FONT}">`,
  );
  lines.push(`  <title>${escXml(title)}</title>`);

  // Background
  lines.push(`  <rect width="${width}" height="${height}" fill="#fff" rx="6" />`);

  // Title + subtitle + hint
  lines.push(
    `  <text x="${width / 2}" y="20" text-anchor="middle" font-size="15" font-weight="600" fill="#222">${escXml(title)}</text>`,
  );
  const subtitleParts = [subtitle, hint].filter(Boolean).join(" · ");
  lines.push(
    `  <text x="${width / 2}" y="36" text-anchor="middle" font-size="11" fill="#888">${escXml(subtitleParts)}</text>`,
  );

  // Grid lines
  for (const tick of ticks) {
    const x = px(tick);
    lines.push(
      `  <line x1="${x}" y1="${marginTop - 4}" x2="${x}" y2="${marginTop + contentHeight + 4}" stroke="#e8e8e8" stroke-width="1" />`,
    );
  }

  // Bars
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    const y = marginTop + i * (barHeight + barGap);
    const barWidth = +Math.max(scaleX(bar.value), 2).toFixed(2);

    // Label (left)
    lines.push(
      `  <text x="${marginLeft - 8}" y="${y + barHeight / 2 + 5}" text-anchor="end" font-size="13" fill="#444">${escXml(bar.label)}</text>`,
    );

    // Bar
    lines.push(
      `  <rect x="${marginLeft}" y="${y}" width="${barWidth}" height="${barHeight}" fill="${bar.color}" rx="3" opacity="0.88" />`,
    );

    // Value label (right of bar)
    const valueText = unit === "%" ? formatPercent(bar.value) : `${formatNumber(bar.value)} ${unit}`;
    const valueLabelX = +(marginLeft + barWidth + 6).toFixed(2);
    lines.push(
      `  <text x="${valueLabelX}" y="${y + barHeight / 2 + 5}" font-size="12" fill="#555">${escXml(valueText)}</text>`,
    );
  }

  // X-axis tick labels
  for (const tick of ticks) {
    const x = px(tick);
    const label = unit === "%" ? `${tick}%` : formatNumber(tick);
    lines.push(
      `  <text x="${x}" y="${marginTop + contentHeight + 20}" text-anchor="middle" font-size="10" fill="#999">${escXml(label)}</text>`,
    );
  }

  lines.push("</svg>");
  return lines.join("\n");
}

function escXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Emit a label with a semi-transparent white backdrop so it's readable over lines. */
function labelWithBackdrop(
  out: string[],
  x: number, y: number,
  anchor: string, text: string, color: string,
  fontSize = 10,
): void {
  const charW = fontSize * 0.55;
  const w = text.length * charW + 4;
  const h = fontSize + 4;
  // Compute rect x based on anchor
  const rx = anchor === "start" ? x - 2
    : anchor === "end" ? x - w + 2
    : x - w / 2;
  const ry = y - h + 3; // baseline is near bottom of text
  out.push(
    `  <rect x="${+rx.toFixed(2)}" y="${+ry.toFixed(2)}" width="${+w.toFixed(2)}" height="${h}" fill="#fff" opacity="0.75" rx="2" />`,
  );
  out.push(
    `  <text x="${+x.toFixed(2)}" y="${+y.toFixed(2)}" text-anchor="${anchor}" font-size="${fontSize}" font-weight="500" fill="${color}">${escXml(text)}</text>`,
  );
}

/** Short abbreviation for chart labels. */
function libraryAbbrev(name: string): string {
  const abbrevs: Record<string, string> = {
    "sqlite-vec": "vec",
    usearch: "usearch",
    lancedb: "lance",
    "duckdb-vss": "duckdb",
  };
  return abbrevs[name] ?? name;
}

// ── Line chart (scaling view) ────────────────────────────────────────

const LINE_LAYOUT = {
  width: 640,
  height: 320,
  marginTop: 60,
  marginRight: 24,
  marginBottom: 52,
  marginLeft: 72,
  legendHeight: 28,
} as const;

interface LineSeries {
  label: string;
  color: string;
  /** Points sorted by x. */
  points: Array<{ x: number; y: number }>;
}

/**
 * Render a line chart with log-scale X axis (dataset sizes) and linear Y axis.
 */
function renderLineChart(opts: {
  title: string;
  series: LineSeries[];
  xLabel: string;
  yLabel: string;
  yUnit: string;
  fixedYMin?: number;
  fixedYMax?: number;
  yLogScale?: boolean;
  hint?: string;
}): string {
  const { title, series, xLabel, yLabel, yUnit, fixedYMin, fixedYMax, yLogScale, hint } = opts;
  const L = LINE_LAYOUT;
  const legendCols = Math.min(series.length, 5);
  const legendRows = Math.ceil(series.length / legendCols);
  const totalHeight = L.height + legendRows * L.legendHeight;
  const plotW = L.width - L.marginLeft - L.marginRight;
  const plotH = L.height - L.marginTop - L.marginBottom;

  // Collect all unique x values across series (dataset sizes)
  const allX = [...new Set(series.flatMap((s) => s.points.map((p) => p.x)))].sort((a, b) => a - b);
  const allY = series.flatMap((s) => s.points.map((p) => p.y));
  const yMin = fixedYMin ?? (yLogScale ? Math.max(Math.min(...allY), 0.01) : 0);
  const yMax = fixedYMax ?? Math.max(...allY, 1);

  // Ordinal X mapping — equal spacing for each dataset size
  const xIndex = new Map(allX.map((x, i) => [x, i]));
  const mapX = (x: number) => {
    const i = xIndex.get(x) ?? 0;
    const frac = allX.length <= 1 ? 0.5 : i / (allX.length - 1);
    return +(L.marginLeft + frac * plotW).toFixed(2);
  };

  // Y mapping
  const yTicks = yLogScale
    ? logTicks(yMin, yMax)
    : niceTicks(yMin, yMax);
  const scaleYMin = Math.min(yTicks[0], yMin);
  const scaleYMax = Math.max(yTicks[yTicks.length - 1], yMax);

  const mapY = (y: number) => {
    if (yLogScale) {
      const logMin = Math.log10(Math.max(scaleYMin, 0.01));
      const logMax = Math.log10(Math.max(scaleYMax, 0.02));
      const frac = logMax === logMin ? 0.5 : (Math.log10(Math.max(y, 0.01)) - logMin) / (logMax - logMin);
      return +(L.marginTop + plotH - frac * plotH).toFixed(2);
    }
    const frac = scaleYMax === scaleYMin ? 0.5 : (y - scaleYMin) / (scaleYMax - scaleYMin);
    return +(L.marginTop + plotH - frac * plotH).toFixed(2);
  };

  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${L.width} ${totalHeight}" role="img" font-family="${FONT}">`,
  );
  out.push(`  <title>${escXml(title)}</title>`);
  out.push(`  <rect width="${L.width}" height="${totalHeight}" fill="#fff" rx="6" />`);

  // Title + hint
  out.push(
    `  <text x="${L.width / 2}" y="22" text-anchor="middle" font-size="15" font-weight="600" fill="#222">${escXml(title)}</text>`,
  );
  if (hint) {
    out.push(
      `  <text x="${L.width / 2}" y="37" text-anchor="middle" font-size="10" font-style="italic" fill="#aaa">${escXml(hint)}</text>`,
    );
  }

  // Y grid lines + labels
  const yTicksToUse = yLogScale ? logTicks(yMin, scaleYMax) : yTicks;
  for (const tick of yTicksToUse) {
    const y = mapY(tick);
    out.push(
      `  <line x1="${L.marginLeft}" y1="${y}" x2="${L.marginLeft + plotW}" y2="${y}" stroke="#e8e8e8" stroke-width="1" />`,
    );
    const label = yUnit === "%" ? `${tick}%` : formatNumber(tick);
    out.push(
      `  <text x="${L.marginLeft - 8}" y="${+(y + 4).toFixed(2)}" text-anchor="end" font-size="10" fill="#999">${escXml(label)}</text>`,
    );
  }

  // X grid lines + labels
  for (const x of allX) {
    const px = mapX(x);
    out.push(
      `  <line x1="${px}" y1="${L.marginTop}" x2="${px}" y2="${L.marginTop + plotH}" stroke="#e8e8e8" stroke-width="1" />`,
    );
    out.push(
      `  <text x="${px}" y="${L.marginTop + plotH + 24}" text-anchor="middle" font-size="11" fill="#666">${escXml(formatVectorCount(x))}</text>`,
    );
  }

  // Axis labels
  if (xLabel) {
    out.push(
      `  <text x="${L.width / 2}" y="${L.marginTop + plotH + 40}" text-anchor="middle" font-size="12" fill="#888">${escXml(xLabel)}</text>`,
    );
  }
  out.push(
    `  <text x="16" y="${L.marginTop + plotH / 2}" text-anchor="middle" font-size="12" fill="#888" transform="rotate(-90, 16, ${L.marginTop + plotH / 2})">${escXml(yLabel)}</text>`,
  );

  // Plot area border
  out.push(
    `  <rect x="${L.marginLeft}" y="${L.marginTop}" width="${plotW}" height="${plotH}" fill="none" stroke="#ddd" stroke-width="1" />`,
  );

  // Collect all labels for 2D collision avoidance
  interface PlacedLabel {
    cx: number; // dot center
    cy: number; // dot center
    lx: number; // label x
    ly: number; // label y (baseline)
    anchor: string; // text-anchor
    label: string;
    color: string;
  }
  const allLabels: PlacedLabel[] = [];
  const lineSegments: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

  // Lines + dots
  for (const s of series) {
    if (s.points.length === 0) continue;

    // Polyline — also collect segments for label-line avoidance
    if (s.points.length > 1) {
      const mapped = s.points.map((p) => ({ px: mapX(p.x), py: mapY(p.y) }));
      const pathParts = mapped.map((m) => `${m.px},${m.py}`).join(" ");
      out.push(
        `  <polyline points="${pathParts}" fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" opacity="0.85" />`,
      );
      for (let i = 0; i < mapped.length - 1; i++) {
        lineSegments.push({ x1: mapped[i].px, y1: mapped[i].py, x2: mapped[i + 1].px, y2: mapped[i + 1].py });
      }
    }

    // Dots (rendered immediately) + labels (deferred for collision avoidance)
    for (const p of s.points) {
      const cx = mapX(p.x);
      const cy = mapY(p.y);
      out.push(
        `  <circle cx="${cx}" cy="${cy}" r="4.5" fill="${s.color}" stroke="#fff" stroke-width="1.5" />`,
      );
      const value = yUnit === "%" ? formatPercent(p.y) : formatNumber(p.y);
      const label = `${libraryAbbrev(s.label)} ${value}`;
      // Initial placement: above the dot, centered
      allLabels.push({ cx, cy, lx: cx, ly: cy - 10, anchor: "middle", label, color: s.color });
    }
  }

  // Group labels by X column — any column with 2+ labels gets a callout box
  const labelMinDY = 14; // vertical spacing between stacked labels
  const colGroups = new Map<number, typeof allLabels>();
  for (const lb of allLabels) {
    const key = Math.round(lb.cx);
    const arr = colGroups.get(key);
    if (arr) arr.push(lb);
    else colGroups.set(key, [lb]);
  }

  const clusteredLabels: typeof allLabels = []; // rendered as callout stacks
  const individualLabels: typeof allLabels = []; // rendered with individual placement

  for (const group of colGroups.values()) {
    if (group.length <= 1) {
      individualLabels.push(...group);
    } else {
      clusteredLabels.push(...group);
    }
  }

  // X-axis tick labels are obstacles too (prevent data labels from overlapping "10k" etc.)
  const xAxisObstacles = allX.map((x) => ({
    cx: mapX(x), cy: L.marginTop + plotH + 24,
    lx: mapX(x), ly: L.marginTop + plotH + 24,
    anchor: "middle", label: formatVectorCount(x), color: "",
  }));

  // Render clustered labels as callout stacks
  // Group clustered labels by column for rendering
  const clusteredCols = new Map<number, typeof allLabels>();
  for (const lb of clusteredLabels) {
    const key = Math.round(lb.cx);
    const arr = clusteredCols.get(key);
    if (arr) arr.push(lb);
    else clusteredCols.set(key, [lb]);
  }

  // Track callout stack bboxes to avoid cross-column overlap
  const calloutObstacles: typeof xAxisObstacles = [];
  const placedBoxes: Array<{ left: number; right: number; top: number; bottom: number }> = [];

  // Check if a proposed callout box overlaps any already-placed box
  const boxOverlaps = (left: number, right: number, top: number, bottom: number) =>
    placedBoxes.some((b) => left < b.right && right > b.left && top < b.bottom && bottom > b.top);

  // Process columns left-to-right so rightward callouts from earlier columns are known
  const sortedCols = [...clusteredCols.entries()].sort((a, b) => a[0] - b[0]);

  for (const [, cluster] of sortedCols) {
    cluster.sort((a, b) => a.cy - b.cy); // top (highest value) first

    const centroidX = cluster[0].cx;
    const centroidY = cluster.reduce((sum, lb) => sum + lb.cy, 0) / cluster.length;

    const stackH = cluster.length * labelMinDY;
    const pad = 8; // horizontal padding around callout box for collision checks
    const maxLabelW = Math.max(...cluster.map((lb) => lb.label.length * 5.5 + 4)) + pad * 2;
    const gap = 8;

    // Center the stack vertically on the centroid, clamped to bounds
    let stackTopY = centroidY - stackH / 2 + labelMinDY / 2;
    stackTopY = Math.max(stackTopY, L.marginTop - 4);
    stackTopY = Math.min(stackTopY, L.marginTop + plotH + 8 - stackH);

    // Try right, left, below, above — pick first that doesn't overlap
    const halfW = maxLabelW / 2;
    const minY = cluster[0].cy;
    const maxY = cluster[cluster.length - 1].cy;
    const boundsTop = L.marginTop - 4;
    const boundsBottom = L.marginTop + plotH + 8;

    const candidates = [
      // Right of dots
      { x: centroidX + gap, anchor: "start", ty: stackTopY,
        box: (ty: number) => ({ left: centroidX + gap, right: centroidX + gap + maxLabelW, top: ty - 4, bottom: ty + stackH }) },
      // Left of dots
      { x: centroidX - gap, anchor: "end", ty: stackTopY,
        box: (ty: number) => ({ left: centroidX - gap - maxLabelW, right: centroidX - gap, top: ty - 4, bottom: ty + stackH }) },
      // Below dots (centered)
      { x: centroidX, anchor: "middle", ty: maxY + gap + labelMinDY,
        box: (ty: number) => ({ left: centroidX - halfW, right: centroidX + halfW, top: ty - 4, bottom: ty + stackH }) },
      // Above dots (centered)
      { x: centroidX, anchor: "middle", ty: minY - gap - stackH,
        box: (ty: number) => ({ left: centroidX - halfW, right: centroidX + halfW, top: ty - 4, bottom: ty + stackH }) },
    ];

    const boundsLeft = L.marginLeft;
    const boundsRight = L.marginLeft + plotW + 4;

    // Default: left of dots (safe fallback — always fits since labels are end-anchored)
    let stackX = centroidX - gap;
    let stackAnchor = "end";
    let chosenBox = { left: centroidX - gap - maxLabelW, right: centroidX - gap, top: stackTopY - 4, bottom: stackTopY + stackH };

    for (const cand of candidates) {
      let ty = Math.max(cand.ty, boundsTop);
      ty = Math.min(ty, boundsBottom - stackH);
      const b = cand.box(ty);
      if (b.left >= boundsLeft && b.right <= boundsRight &&
          b.top >= boundsTop && !boxOverlaps(b.left, b.right, b.top, b.bottom)) {
        stackX = cand.x;
        stackAnchor = cand.anchor;
        stackTopY = ty;
        chosenBox = b;
        break;
      }
    }
    placedBoxes.push(chosenBox);

    // Draw single leader line from centroid to nearest edge of stack
    const stackMidY = stackTopY + stackH / 2 - labelMinDY / 2;
    const leaderEndX = stackAnchor === "start" ? stackX - 4
      : stackAnchor === "end" ? stackX + 4
      : centroidX; // middle (above/below) — straight vertical
    const leaderEndY = stackAnchor === "middle"
      ? (stackTopY < centroidY ? stackTopY + stackH : stackTopY - 4)
      : stackMidY;
    out.push(
      `  <line x1="${+centroidX.toFixed(2)}" y1="${+centroidY.toFixed(2)}" x2="${+leaderEndX.toFixed(2)}" y2="${+leaderEndY.toFixed(2)}" stroke="#999" stroke-width="0.75" opacity="0.4" />`,
    );

    // Render stacked labels
    for (let i = 0; i < cluster.length; i++) {
      const lb = cluster[i];
      const ly = +(stackTopY + i * labelMinDY).toFixed(2);
      labelWithBackdrop(out, stackX, ly, stackAnchor, lb.label, lb.color);
      calloutObstacles.push({
        cx: stackX, cy: ly, lx: stackX, ly, anchor: stackAnchor, label: lb.label, color: "",
      });
    }
  }

  // Resolve individual (non-clustered) labels with collision avoidance
  const allObstacles = [...xAxisObstacles, ...calloutObstacles];
  resolveLabels(individualLabels, {
    top: L.marginTop - 8,
    bottom: L.marginTop + plotH + 8,
    left: L.marginLeft,
    right: L.marginLeft + plotW + 4,
  }, lineSegments, allObstacles);

  // Render individual labels with leader lines
  for (const lb of individualLabels) {
    const dist = Math.hypot(lb.lx - lb.cx, lb.ly - lb.cy);
    if (dist > 20) {
      const dx = lb.lx - lb.cx;
      const dy = lb.ly - lb.cy;
      const len = Math.hypot(dx, dy);
      const sx = +(lb.cx + (dx / len) * 6).toFixed(2);
      const sy = +(lb.cy + (dy / len) * 6).toFixed(2);
      const ex = +(lb.lx - (dx / len) * 2).toFixed(2);
      const ey = +(lb.ly - (dy / len) * 2 + 3).toFixed(2);
      out.push(
        `  <line x1="${sx}" y1="${sy}" x2="${ex}" y2="${ey}" stroke="${lb.color}" stroke-width="0.75" opacity="0.5" />`,
      );
    }
    labelWithBackdrop(out, lb.lx, lb.ly, lb.anchor, lb.label, lb.color);
  }

  // Legend (below chart)
  const legendY = L.height + 4;
  const colWidth = L.width / legendCols;
  for (let i = 0; i < series.length; i++) {
    const s = series[i];
    const col = i % legendCols;
    const row = Math.floor(i / legendCols);
    const lx = +(colWidth * col + colWidth / 2 - 40).toFixed(2);
    const ly = legendY + row * L.legendHeight;
    out.push(`  <circle cx="${lx}" cy="${ly + 8}" r="5" fill="${s.color}" />`);
    out.push(
      `  <text x="${lx + 10}" y="${ly + 12}" font-size="12" fill="#444">${escXml(s.label)}</text>`,
    );
  }

  out.push("</svg>");
  return out.join("\n");
}

/**
 * Minimum distance from point (px, py) to line segment (x1,y1)-(x2,y2).
 */
function pointToSegmentDist(
  px: number, py: number,
  x1: number, y1: number, x2: number, y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/**
 * Resolve overlapping labels using greedy placement with line-segment avoidance.
 *
 * Each label tries 12 candidate positions around its anchor dot. Candidates are
 * scored by: distance from dot, overlap with already-placed labels, proximity to
 * polyline segments, and out-of-bounds penalty.
 */
function resolveLabels(
  labels: Array<{ cx: number; cy: number; lx: number; ly: number; anchor: string; label: string }>,
  bounds: { top: number; bottom: number; left: number; right: number },
  lineSegments: Array<{ x1: number; y1: number; x2: number; y2: number }> = [],
  fixedObstacles: Array<{ cx: number; cy: number; lx: number; ly: number; anchor: string; label: string }> = [],
): void {
  const minDY = 14; // min vertical gap between label baselines
  const minDX = 6; // min horizontal gap

  // Estimate label width in px (~5.5px per char at font-size 10)
  const estWidth = (text: string) => text.length * 5.5 + 2;

  // Check if two labels overlap (axis-aligned bounding box)
  const overlaps = (a: typeof labels[0], b: typeof labels[0]) => {
    const aw = estWidth(a.label) / 2 + minDX / 2;
    const bw = estWidth(b.label) / 2 + minDX / 2;
    return Math.abs(a.lx - b.lx) < aw + bw && Math.abs(a.ly - b.ly) < minDY;
  };

  // Check if label bbox overlaps any line segment (label center ± half-width, baseline ± half-height)
  const labelLineOverlap = (lx: number, ly: number, text: string) => {
    const hw = estWidth(text) / 2;
    const hh = 6; // half the font height (~12px for font-size 10)
    // Check if any segment passes through the label bbox
    // Use center-of-label as the reference point for distance check
    const centerY = ly - hh; // baseline is at bottom of text; center is above
    let minDist = Infinity;
    for (const seg of lineSegments) {
      const d = pointToSegmentDist(lx, centerY, seg.x1, seg.y1, seg.x2, seg.y2);
      if (d < minDist) minDist = d;
    }
    // Penalize if line passes within the label bounding box
    return minDist < Math.max(hw, hh) ? (Math.max(hw, hh) - minDist) * 5 : 0;
  };

  // Candidate positions — spacing must be >= minDY (14px) to avoid self-overlap
  const candidates = (lb: typeof labels[0]) => {
    const hw = estWidth(lb.label) / 2;
    const cands: Array<{ lx: number; ly: number; anchor: string }> = [];
    // Above / below (centered, 14px apart)
    for (const dy of [-14, -28, -42, -56]) cands.push({ lx: lb.cx, ly: lb.cy + dy, anchor: "middle" });
    for (const dy of [20, 34, 48, 62]) cands.push({ lx: lb.cx, ly: lb.cy + dy, anchor: "middle" });
    // Right / left (14px apart vertically)
    for (const dy of [-14, 0, 14, 28]) {
      cands.push({ lx: lb.cx + hw + 8, ly: lb.cy + dy, anchor: "start" });
      cands.push({ lx: lb.cx - hw - 8, ly: lb.cy + dy, anchor: "end" });
    }
    return cands;
  };

  // Score: lower is better
  const score = (lb: typeof labels[0], cand: { lx: number; ly: number; anchor: string }) => {
    const dist = Math.hypot(cand.lx - lb.cx, cand.ly - lb.cy);
    // Compute label's actual left/right edges based on anchor
    const w = estWidth(lb.label);
    const labelLeft = cand.anchor === "end" ? cand.lx - w
      : cand.anchor === "start" ? cand.lx
      : cand.lx - w / 2;
    const labelRight = labelLeft + w;
    // Penalize out-of-bounds (using actual bbox, not just anchor point)
    const oob =
      (cand.ly < bounds.top ? (bounds.top - cand.ly) * 10 : 0) +
      (cand.ly > bounds.bottom ? (cand.ly - bounds.bottom) * 10 : 0) +
      (labelLeft < bounds.left ? (bounds.left - labelLeft) * 10 : 0) +
      (labelRight > bounds.right ? (labelRight - bounds.right) * 10 : 0);
    // Penalize proximity to line segments
    const linePenalty = labelLineOverlap(cand.lx, cand.ly, lb.label);
    return dist + oob + linePenalty;
  };

  // Group labels by X column (same cx), process columns independently then merge
  // Within a column, sort by cy so nearby dots get spread apart
  const colMap = new Map<number, number[]>();
  for (let i = 0; i < labels.length; i++) {
    const key = Math.round(labels[i].cx); // snap to integer to group
    const arr = colMap.get(key);
    if (arr) arr.push(i);
    else colMap.set(key, [i]);
  }

  // Process columns left-to-right; within each column, sort by Y ascending
  const columnKeys = [...colMap.keys()].sort((a, b) => a - b);
  // Seed placed list with fixed obstacles (x-axis labels, etc.) so data labels avoid them
  const placed: typeof labels = [...fixedObstacles];

  for (const colKey of columnKeys) {
    const colIndices = colMap.get(colKey)!;
    colIndices.sort((a, b) => labels[a].cy - labels[b].cy);

    for (const idx of colIndices) {
      const lb = labels[idx];
      const cands = candidates(lb);

      let bestCand = cands[0];
      let bestScore = Infinity;

      for (const c of cands) {
        const testLabel = { ...lb, lx: c.lx, ly: c.ly, anchor: c.anchor };
        const overlapCount = placed.reduce((n, p) => n + (overlaps(testLabel, p) ? 1 : 0), 0);
        const s = score(lb, c) + overlapCount * 1000;
        if (s < bestScore) {
          bestScore = s;
          bestCand = c;
        }
      }

      lb.lx = bestCand.lx;
      lb.ly = bestCand.ly;
      lb.anchor = bestCand.anchor;
      placed.push(lb);
    }
  }
}

/**
 * Generate log-scale tick values between min and max.
 * Uses [1, 2, 5] sub-ticks for narrow ranges, [1, 10] for wide ranges.
 */
function logTicks(min: number, max: number): number[] {
  const ticks: number[] = [];
  const minExp = Math.floor(Math.log10(Math.max(min, 0.01)));
  const maxExp = Math.ceil(Math.log10(Math.max(max, 0.02)));
  const span = maxExp - minExp;
  // Use fewer sub-ticks when the range spans many decades
  const multipliers = span > 3 ? [1] : span > 2 ? [1, 5] : [1, 2, 5];
  for (let exp = minExp; exp <= maxExp; exp++) {
    const base = Math.pow(10, exp);
    for (const mult of multipliers) {
      const val = +(base * mult).toPrecision(6);
      if (val >= min * 0.9 && val <= max * 1.1) {
        ticks.push(val);
      }
    }
  }
  return ticks.length > 0 ? ticks : [min, max];
}

// ── Scaling chart generation (multi-profile) ─────────────────────────

interface ProfileResults {
  vectorCount: number;
  results: BenchmarkResult[];
}

/**
 * Generate scaling charts from multiple profile runs.
 *
 * @param profiles - Array of exported results from different profile sizes
 * @returns Map of filename → SVG content
 */
export function generateScalingCharts(profiles: ExportedResults[]): Map<string, string> {
  const charts = new Map<string, string>();

  // Extract vector count and results, picking most recent per profile name
  const byProfile = new Map<string, ProfileResults>();
  for (const exported of profiles) {
    if (exported.results.length === 0) continue;
    const name = exported.results[0].config.name;
    const vectorCount = exported.results[0].config.dataset.count;
    if (vectorCount === 0) continue;

    const existing = byProfile.get(name);
    if (!existing) {
      byProfile.set(name, { vectorCount, results: exported.results });
    }
    // If duplicate profile, the caller should have already picked the latest
  }

  // Filter to the most common dimension (excludes e.g. XS/128d from 512d scaling charts)
  const dimCounts = new Map<number, number>();
  for (const exported of profiles) {
    if (exported.results.length === 0) continue;
    const dim = exported.results[0].config.dataset.dim;
    if (dim > 0) dimCounts.set(dim, (dimCounts.get(dim) ?? 0) + 1);
  }
  const majorityDim = [...dimCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;

  const profileData = [...byProfile.values()]
    .filter((p) => {
      const dim = p.results[0].config.dataset.dim;
      return dim === majorityDim;
    })
    .sort((a, b) => a.vectorCount - b.vectorCount);
  if (profileData.length < 2) return charts; // need at least 2 sizes for a scaling chart

  // Collect all libraries across all profiles
  const libraries = [
    ...new Set(profileData.flatMap((p) => p.results.map((r) => r.library))),
  ];

  // Find common k values across all profiles
  const kSets = profileData.map(
    (p) => new Set(p.results.flatMap((r) => r.search.map((s) => s.k))),
  );
  const commonK = [...kSets[0]].filter((k) => kSets.every((s) => s.has(k))).sort((a, b) => a - b);

  // QPS scaling (one per common k)
  for (const k of commonK) {
    const series: LineSeries[] = libraries.map((lib) => ({
      label: lib,
      color: libraryColor(lib),
      points: profileData
        .map((p) => {
          const r = p.results.find((r) => r.library === lib);
          const s = r?.search.find((s) => s.k === k);
          return s ? { x: p.vectorCount, y: s.qps } : null;
        })
        .filter((pt): pt is { x: number; y: number } => pt != null),
    }));

    charts.set(
      `scaling-qps-k${k}.svg`,
      renderLineChart({
        title: `QPS Scaling (k=${k})`,
        series,
        xLabel: "",
        yLabel: "Queries / sec (log scale)",
        yUnit: "",
        yLogScale: true,
        hint: "higher is better",
      }),
    );
  }

  // Recall scaling (one per common k)
  for (const k of commonK) {
    const series: LineSeries[] = libraries
      .map((lib) => ({
        label: lib,
        color: libraryColor(lib),
        points: profileData
          .map((p) => {
            const r = p.results.find((r) => r.library === lib);
            const s = r?.search.find((s) => s.k === k);
            return s?.recall != null ? { x: p.vectorCount, y: s.recall * 100 } : null;
          })
          .filter((pt): pt is { x: number; y: number } => pt != null),
      }))
      .filter((s) => s.points.length > 0);

    if (series.length > 0) {
      const allRecallValues = series.flatMap((s) => s.points.map((p) => p.y));
      const floor = recallFloor(allRecallValues);
      charts.set(
        `scaling-recall-k${k}.svg`,
        renderLineChart({
          title: `Recall Scaling (k=${k})`,
          series,
          xLabel: "",
          yLabel: "Recall",
          yUnit: "%",
          fixedYMin: floor,
          fixedYMax: 100,
          hint: "higher is better",
        }),
      );
    }
  }

  // Build time scaling
  {
    const series: LineSeries[] = libraries.map((lib) => ({
      label: lib,
      color: libraryColor(lib),
      points: profileData
        .map((p) => {
          const r = p.results.find((r) => r.library === lib);
          return r ? { x: p.vectorCount, y: r.buildTime / 1000 } : null;
        })
        .filter((pt): pt is { x: number; y: number } => pt != null),
    }));

    charts.set(
      "scaling-build-time.svg",
      renderLineChart({
        title: "Build Time Scaling",
        series,
        xLabel: "",
        yLabel: "Build time (s)",
        yUnit: "",
        hint: "lower is better",
      }),
    );
  }

  // Index size scaling
  {
    const series: LineSeries[] = libraries.map((lib) => ({
      label: lib,
      color: libraryColor(lib),
      points: profileData
        .map((p) => {
          const r = p.results.find((r) => r.library === lib);
          return r ? { x: p.vectorCount, y: r.indexSize / 1024 / 1024 } : null;
        })
        .filter((pt): pt is { x: number; y: number } => pt != null),
    }));

    charts.set(
      "scaling-index-size.svg",
      renderLineChart({
        title: "Index Size Scaling",
        series,
        xLabel: "",
        yLabel: "Index size, MB (log scale)",
        yUnit: "",
        yLogScale: true,
        hint: "lower is better",
      }),
    );
  }

  // Peak RSS scaling (only if resource usage data available)
  {
    const series: LineSeries[] = libraries
      .map((lib) => ({
        label: lib,
        color: libraryColor(lib),
        points: profileData
          .map((p) => {
            const r = p.results.find((r) => r.library === lib);
            return r?.resourceUsage
              ? { x: p.vectorCount, y: r.resourceUsage.peakRssKb / 1024 }
              : null;
          })
          .filter((pt): pt is { x: number; y: number } => pt != null),
      }))
      .filter((s) => s.points.length > 0);

    if (series.length > 0) {
      charts.set(
        "scaling-peak-rss.svg",
        renderLineChart({
          title: "Peak Memory (RSS) Scaling",
          series,
          xLabel: "",
          yLabel: "Peak RSS, MB",
          yUnit: "",
          hint: "lower is better",
        }),
      );
    }
  }

  return charts;
}

/**
 * Generate all SVG charts from benchmark results.
 *
 * @returns Map of filename → SVG content
 */
export function generateSvgCharts(results: BenchmarkResult[]): Map<string, string> {
  const charts = new Map<string, string>();
  if (results.length === 0) return charts;

  const datasetName = results[0].config.name;
  // Extract short prefix from name like "M (100k vectors, ...)" → "m"
  const prefix = (datasetName.match(/^(\S+)/)?.[1] ?? "").toLowerCase();

  // Collect all k values present
  const kValues = [...new Set(results.flatMap((r) => r.search.map((s) => s.k)))].sort(
    (a, b) => a - b,
  );

  // QPS charts (one per k)
  for (const k of kValues) {
    const bars: BarDatum[] = results
      .map((r) => {
        const s = r.search.find((s) => s.k === k);
        return s ? { label: r.library, value: s.qps, color: libraryColor(r.library) } : null;
      })
      .filter((b): b is BarDatum => b != null)
      .sort((a, b) => b.value - a.value);

    if (bars.length > 0) {
      charts.set(
        `${prefix}-qps-k${k}.svg`,
        renderChart({
          title: `Queries per Second (k=${k})`,
          subtitle: datasetName,
          bars,
          unit: "QPS",
          hint: "higher is better",
        }),
      );
    }
  }

  // Recall charts (one per k)
  for (const k of kValues) {
    const bars: BarDatum[] = results
      .map((r) => {
        const s = r.search.find((s) => s.k === k);
        return s?.recall != null
          ? { label: r.library, value: s.recall * 100, color: libraryColor(r.library) }
          : null;
      })
      .filter((b): b is BarDatum => b != null)
      .sort((a, b) => b.value - a.value);

    if (bars.length > 0) {
      const floor = recallFloor(bars.map((b) => b.value));
      charts.set(
        `${prefix}-recall-k${k}.svg`,
        renderChart({
          title: `Recall@${k}`,
          subtitle: datasetName,
          bars,
          unit: "%",
          fixedMin: floor,
          fixedMax: 100,
          hint: "higher is better",
        }),
      );
    }
  }

  // Build time chart
  {
    const bars: BarDatum[] = results
      .map((r) => ({
        label: r.library,
        value: r.buildTime / 1000, // ms → seconds
        color: libraryColor(r.library),
      }))
      .sort((a, b) => b.value - a.value);

    charts.set(
      `${prefix}-build-time.svg`,
      renderChart({
        title: "Index Build Time",
        subtitle: datasetName,
        bars,
        unit: "s",
        hint: "lower is better",
      }),
    );
  }

  // Index size chart
  {
    const bars: BarDatum[] = results
      .map((r) => ({
        label: r.library,
        value: r.indexSize / 1024 / 1024, // bytes → MB
        color: libraryColor(r.library),
      }))
      .sort((a, b) => b.value - a.value);

    charts.set(
      `${prefix}-index-size.svg`,
      renderChart({
        title: "Index Size",
        subtitle: datasetName,
        bars,
        unit: "MB",
        hint: "lower is better",
      }),
    );
  }

  // Peak RSS chart (only if resource usage data available)
  {
    const bars: BarDatum[] = results
      .filter((r) => r.resourceUsage != null)
      .map((r) => ({
        label: r.library,
        value: r.resourceUsage!.peakRssKb / 1024, // KB → MB
        color: libraryColor(r.library),
      }))
      .sort((a, b) => b.value - a.value);

    if (bars.length > 0) {
      charts.set(
        `${prefix}-peak-rss.svg`,
        renderChart({
          title: "Peak Memory (RSS)",
          subtitle: datasetName,
          bars,
          unit: "MB",
          hint: "lower is better",
        }),
      );
    }
  }

  return charts;
}

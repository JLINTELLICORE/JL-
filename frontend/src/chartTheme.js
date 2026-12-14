// ======================================================================
// CHART THEME  -  one place to control how EVERY chart looks.
// Colours here match the theme tokens in index.css (:root --chart-*).
// To re-theme the charts, change the values below. Nothing else needed.
// ======================================================================

// ---------- Palette ----------
export const CHART_COLORS = {
    primary: "#1D5FE8",   // brand blue
    success: "#16A34A",   // green  (converted / sale / high)
    info:    "#0EA5E9",   // sky    (secondary series)
    warning: "#F59E0B",   // amber  (pending / medium / on hold)
    danger:  "#EF4444",   // red    (lost / low / overdue)
    neutral: "#64748B",   // slate  (new / unknown)
    navy:    "#172F70"    // deep blue (extra series if needed)
};

// ---------- Neutral chart chrome ----------
export const CHART_UI = {
    grid:    "#E3EAF4",
    axis:    "#5F6F8A",
    text:    "#34425E",
    cursor:  "rgba(29, 95, 232, 0.07)"
};

// ---------- Meaning-based colour sets (used by several pages) ----------
export const OUTCOME_COLORS = [
    CHART_COLORS.success,   // Sale
    CHART_COLORS.primary,   // Interested
    CHART_COLORS.info,      // Callback Requested
    CHART_COLORS.warning,   // No Answer
    CHART_COLORS.danger     // Not Interested
];

export const STATUS_COLORS = [
    CHART_COLORS.neutral,   // New
    CHART_COLORS.primary,   // Interested
    CHART_COLORS.info,      // Follow-up
    CHART_COLORS.success,   // Converted
    CHART_COLORS.danger,    // Not Interested
    CHART_COLORS.warning    // On Hold
];

// ---------- Shared props (spread onto recharts components) ----------

// Grid: soft horizontal dashed lines only
export const GRID_PROPS = {
    stroke: CHART_UI.grid,
    strokeDasharray: "3 3",
    vertical: false
};

// Axes: same font size / colour everywhere, no axis line, no tick marks
const AXIS_BASE = {
    tick: { fontSize: 12, fill: CHART_UI.axis },
    axisLine: false,
    tickLine: false
};
export const X_AXIS_PROPS = { ...AXIS_BASE, tickMargin: 8 };
export const Y_AXIS_PROPS = { ...AXIS_BASE, tickMargin: 4, allowDecimals: false };

// Tooltip: clean white card, soft highlight instead of a crosshair cursor
export const TOOLTIP_PROPS = {
    cursor: { fill: CHART_UI.cursor, stroke: "none" },
    contentStyle: {
        background: "#FFFFFF",
        border: "1px solid #DCE4F0",
        borderRadius: 12,
        boxShadow: "0 8px 24px rgba(15, 27, 51, 0.10)",
        fontSize: 13,
        padding: "8px 12px"
    },
    labelStyle: { color: "#0F1B33", fontWeight: 700, marginBottom: 2 },
    itemStyle: { color: CHART_UI.text, padding: 0 }
};

// Legend: small round markers, same size everywhere
export const LEGEND_PROPS = {
    iconType: "circle",
    iconSize: 8,
    wrapperStyle: { fontSize: 12, color: CHART_UI.text, paddingTop: 8 }
};

// Pie / donut: NO leader lines / pointer lines from the slices to the labels
export const PIE_PROPS = {
    labelLine: false,
    label: true,
    stroke: "#FFFFFF",
    strokeWidth: 2
};

// Bars: same rounded top corners everywhere
export const BAR_RADIUS = [6, 6, 0, 0];

// Lines / areas: same stroke weight everywhere
export const LINE_WIDTH = 2.5;
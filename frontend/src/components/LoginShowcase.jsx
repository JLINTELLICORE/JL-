import { useRef } from "react";

export default function LoginShowcase() {
  const ref = useRef(null);

  const handleMove = (e) => {
    const r = ref.current.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    ref.current.style.setProperty("--mx", x.toFixed(3));
    ref.current.style.setProperty("--my", y.toFixed(3));
  };

  const handleLeave = () => {
    ref.current.style.setProperty("--mx", 0);
    ref.current.style.setProperty("--my", 0);
  };

  const bars = [40, 65, 50, 85, 60, 95];
  const performers = [
    { name: "Sarah Johnson", amount: "$52,640", pct: "18%" },
    { name: "David Kim", amount: "$47,210", pct: "12%" },
    { name: "Emily Davis", amount: "$43,870", pct: "10%" },
  ];

  return (
    <div
      className="sc-wrap"
      ref={ref}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
    >
      <div className="sc-board">
        <div className="sc-grid">

          <div className="sc-card sc-purple sc-d1">
            <span className="sc-label">Total Sales</span>
            <strong className="sc-big">$169,374</strong>
            <span className="sc-growth">+12.5%</span>
          </div>

          <div className="sc-card sc-d2">
            <span className="sc-label dark">Conversion Rate</span>
            <strong className="sc-big dark">78%</strong>
            <svg viewBox="0 0 200 80" className="sc-line">
              <defs>
                <linearGradient id="scFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#1D5FE8" stopOpacity="0.35" />
                  <stop offset="100%" stopColor="#1D5FE8" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path
                className="sc-area"
                d="M0 65 C25 55, 35 35, 60 45 S100 70, 125 40 S170 15, 200 10 L200 80 L0 80 Z"
                fill="url(#scFill)"
              />
              <path
                className="sc-stroke"
                d="M0 65 C25 55, 35 35, 60 45 S100 70, 125 40 S170 15, 200 10"
                fill="none"
                stroke="#1D5FE8"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </svg>
          </div>

          <div className="sc-card sc-d3">
            <span className="sc-label dark">Active Pipelines</span>
            <div className="sc-bars">
              {bars.map((h, i) => (
                <div
                  key={i}
                  className="sc-bar"
                  style={{ height: `${h}%`, animationDelay: `${i * 0.1}s` }}
                />
              ))}
            </div>
          </div>

        </div>

        <div className="sc-card sc-table sc-d1">
          <div className="sc-table-head">
            <span className="sc-label dark strong">Top Performers</span>
            <span className="sc-viewall">View All →</span>
          </div>
          {performers.map((p, i) => (
            <div className="sc-row" key={i}>
              <span className="sc-cell name">{p.name}</span>
              <span className="sc-cell">{p.amount}</span>
              <span className="sc-pill">+{p.pct}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="sc-card sc-float sc-d4">
        <span className="sc-label dark strong">New Customers</span>
        <div className="sc-donut-wrap">
          <svg viewBox="0 0 100 100" className="sc-donut">
            <circle cx="50" cy="50" r="40" fill="none" stroke="#BCD3FF" strokeWidth="12" />
            <circle
              className="sc-seg"
              cx="50" cy="50" r="40" fill="none"
              stroke="#1D5FE8" strokeWidth="12" strokeLinecap="round"
              strokeDasharray="190 251"
              transform="rotate(-90 50 50)"
            />
          </svg>
          <div className="sc-donut-text">
            <strong>1,248</strong>
            <span>+16%</span>
          </div>
        </div>
      </div>
    </div>
  );
}
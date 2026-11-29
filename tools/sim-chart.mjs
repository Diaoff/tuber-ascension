/**
 * 把两份 sim 输出画成曲线：每波结束的气血百分比 + 均伤 DPS。
 * 用法：node tools/sim-chart.mjs [a.txt] [b.txt] [out.png]
 */
import playwright from "playwright";
import fs from "node:fs";

const A = process.argv[2] || ".sim/final-a.txt";
const B = process.argv[3] || ".sim/final-b.txt";
const OUT = process.argv[4] || "docs/m25-curve.png";

function parse(file) {
  const txt = fs.readFileSync(file, "utf8");
  const rows = [];
  for (const line of txt.split(/\r?\n/)) {
    const m = line.match(/^\s*(\d+)\s+wave\s+([\d.]+)\s+(\d+)\s+(\d+)\/(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+([\d.]+)\s*$/);
    if (!m) continue;
    const sec = Number(m[2]);
    if (sec < 1) continue; // 跳过波次切换的 0.0 秒过渡行
    rows.push({ wave: Number(m[1]), hp: Number(m[4]), max: Number(m[5]), dps: Number(m[9]) });
  }
  const outcome = (txt.match(/结果：(\w+)/) || [, "?"])[1];
  const label = (txt.match(/策略 (\w+) · 道体 (\w+)/) || [, "?", "?"]);
  return { rows, outcome, label: `${label[1]} · ${label[2]}` };
}

const a = parse(A);
const b = parse(B);

const { chromium } = playwright;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1120, height: 620 } });
await page.setContent(`<body style="margin:0;background:#12100e"><canvas id="c" width="1120" height="620"></canvas></body>`);
await page.evaluate(({ a, b }) => {
  const c = document.getElementById("c");
  const g = c.getContext("2d");
  g.fillStyle = "#12100e";
  g.fillRect(0, 0, 1120, 620);

  const L = 66, R = 1080, T = 96, H = 330;
  const x = (w) => L + ((w - 1) / 19) * (R - L);
  const yHp = (p) => T + H - (p / 100) * H;
  g.strokeStyle = "#2a2620";
  g.lineWidth = 1;
  for (let p = 0; p <= 100; p += 25) {
    const y = yHp(p);
    g.beginPath();
    g.moveTo(L, y);
    g.lineTo(R, y);
    g.stroke();
    g.fillStyle = "#6d665a";
    g.font = "12px Microsoft YaHei";
    g.fillText(`${p}%`, 30, y + 4);
  }
  for (const boss of [5, 10, 15, 20]) {
    g.strokeStyle = "rgba(200,162,74,0.35)";
    g.beginPath();
    g.moveTo(x(boss), T);
    g.lineTo(x(boss), T + H);
    g.stroke();
    g.fillStyle = "#c8a74a";
    g.fillText("劫", x(boss) - 6, T - 8);
  }
  for (let w = 1; w <= 20; w++) {
    g.fillStyle = "#6d665a";
    g.font = "12px Microsoft YaHei";
    g.fillText(String(w), x(w) - 5, T + H + 18);
  }

  const line = (rows, color, width) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    rows.forEach((r, i) => {
      const px = x(r.wave), py = yHp((r.hp / Math.max(1, r.max)) * 100);
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    });
    g.stroke();
    g.fillStyle = color;
    for (const r of rows) {
      const px = x(r.wave), py = yHp((r.hp / Math.max(1, r.max)) * 100);
      g.beginPath();
      g.arc(px, py, 3, 0, Math.PI * 2);
      g.fill();
    }
  };
  line(a.rows, "#79c98a", 2);
  line(b.rows, "#5fc6d8", 2);

  // 下半：DPS
  const T2 = 500, H2 = 78;
  const maxDps = Math.max(...a.rows.map((r) => r.dps), ...b.rows.map((r) => r.dps), 100);
  const yDps = (d) => T2 + H2 - (d / maxDps) * H2;
  g.fillStyle = "#6d665a";
  g.font = "12px Microsoft YaHei";
  g.fillText(`伤害 DPS（峰值 ${Math.round(maxDps)}）`, L, T2 - 10);
  for (const set of [a, b]) {
    g.strokeStyle = set === a ? "#c9b892" : "#8fb8c8";
    g.lineWidth = 2;
    g.beginPath();
    set.rows.forEach((r, i) => {
      const px = x(r.wave), py = yDps(r.dps);
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    });
    g.stroke();
  }

  g.fillStyle = "#e8e2d6";
  g.font = "bold 20px Microsoft YaHei";
  g.fillText("重设后的 20 波压力曲线", L, 44);
  g.font = "14px Microsoft YaHei";
  g.fillStyle = "#79c98a";
  g.fillText(`● ${a.label}（${a.outcome}）`, L, 68);
  g.fillStyle = "#5fc6d8";
  g.fillText(`● ${b.label}（${b.outcome}）`, L + 250, 68);
  g.fillStyle = "#6d665a";
  g.font = "12px Microsoft YaHei";
  g.fillText("纵轴为每波结束时气血占上限的百分比；劫主波（5/10/15/20）", L, 590);
}, { a, b });

await page.screenshot({ path: OUT });
await browser.close();
console.log("saved", OUT, "| A", a.label, a.outcome, a.rows.length, "| B", b.label, b.outcome, b.rows.length);

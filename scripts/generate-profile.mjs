#!/usr/bin/env node
/**
 * Gera os SVGs minimalistas (dark + light) do perfil GitHub @barbaro-br
 * a partir dos dados reais de contribuições da API GraphQL do GitHub.
 *
 * Uso:
 *   GITHUB_TOKEN=... node scripts/generate-profile.mjs
 *   INPUT_JSON=/caminho/contrib.json node scripts/generate-profile.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const USERNAME = process.env.GITHUB_USERNAME || 'barbaro-br';

const MESES_PT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const TEMAS = {
  dark: {
    bg: '#0d1117',
    surface: '#161b22',
    border: '#30363d',
    borderSoft: '#21262d',
    text: '#e6edf3',
    textSoft: '#c9d1d9',
    muted: '#8b949e',
    dim: '#6e7681',
    accent: '#58a6ff',
    green: '#3fb950',
    purple: '#a371f7',
    dot1: '#30363d',
    dot2: '#30363d',
    dot3: '#30363d',
    levels: {
      NONE: '#161b22',
      FIRST_QUARTILE: '#0e4429',
      SECOND_QUARTILE: '#006d32',
      THIRD_QUARTILE: '#26a641',
      FOURTH_QUARTILE: '#39d353',
    },
    cellStroke: 'rgba(255,255,255,0.04)',
  },
  light: {
    bg: '#ffffff',
    surface: '#f6f8fa',
    border: '#d0d7de',
    borderSoft: '#e5e9ee',
    text: '#1f2328',
    textSoft: '#32383f',
    muted: '#59636e',
    dim: '#6e7781',
    accent: '#0969da',
    green: '#1a7f37',
    purple: '#8250df',
    dot1: '#d0d7de',
    dot2: '#d0d7de',
    dot3: '#d0d7de',
    levels: {
      NONE: '#ebedf0',
      FIRST_QUARTILE: '#9be9a8',
      SECOND_QUARTILE: '#40c463',
      THIRD_QUARTILE: '#30a14e',
      FOURTH_QUARTILE: '#216e39',
    },
    cellStroke: 'rgba(27,31,36,0.06)',
  },
};

async function carregarCalendario() {
  if (process.env.INPUT_JSON) {
    const raw = JSON.parse(fs.readFileSync(process.env.INPUT_JSON, 'utf8'));
    const node = raw.data?.viewer || raw.data?.user;
    if (!node?.contributionsCollection?.contributionCalendar) {
      throw new Error('JSON de entrada sem contributionCalendar.');
    }
    return node.contributionsCollection.contributionCalendar;
  }

  const token = process.env.PROFILE_TOKEN || process.env.GITHUB_TOKEN;
  if (!token) {
    throw new Error('Defina GITHUB_TOKEN (ou INPUT_JSON) para gerar os SVGs.');
  }

  const query = `
    query($login: String!) {
      user(login: $login) {
        contributionsCollection {
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                date
                contributionCount
                contributionLevel
              }
            }
          }
        }
      }
    }
  `;

  const resp = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'barbaro-br-profile-generator',
    },
    body: JSON.stringify({ query, variables: { login: USERNAME } }),
  });

  if (!resp.ok) {
    throw new Error(`GitHub GraphQL respondeu HTTP ${resp.status}`);
  }
  const body = await resp.json();
  if (body.errors?.length) {
    throw new Error(`Erro GraphQL: ${body.errors.map((e) => e.message).join('; ')}`);
  }
  return body.data.user.contributionsCollection.contributionCalendar;
}

function calcularMetricas(cal) {
  const weeks = cal.weeks.slice(-53);
  const days = weeks.flatMap((w) => w.contributionDays);

  let longestStreak = 0;
  let running = 0;
  let activeDays = 0;
  let maxDay = { date: '', count: 0 };

  for (const d of days) {
    if (d.contributionCount > 0) {
      activeDays++;
      running++;
      if (running > longestStreak) longestStreak = running;
      if (d.contributionCount > maxDay.count) {
        maxDay = { date: d.date, count: d.contributionCount };
      }
    } else {
      running = 0;
    }
  }

  let currentStreak = 0;
  let idx = days.length - 1;
  if (idx >= 0 && days[idx].contributionCount === 0) idx--;
  while (idx >= 0 && days[idx].contributionCount > 0) {
    currentStreak++;
    idx--;
  }

  const lastDateStr = days[days.length - 1]?.date || new Date().toISOString().slice(0, 10);
  const [, mm, dd] = lastDateStr.split('-');
  const atualizadoEm = `${dd} ${MESES_PT[Number(mm) - 1]}`;

  return {
    total: cal.totalContributions,
    weeks,
    activeDays,
    currentStreak,
    longestStreak,
    maxDay,
    atualizadoEm,
  };
}

function fmtNum(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function gerarMeses(weeks, x0, stepX) {
  const labels = [];
  let ultimoMes = -1;
  let ultimoX = -999;

  for (let w = 0; w < weeks.length; w++) {
    const days = weeks[w].contributionDays;
    const diaRef = days[days.length - 1] || days[0];
    if (!diaRef) continue;
    const mes = Number(diaRef.date.split('-')[1]) - 1;
    const x = x0 + w * stepX;
    if (mes !== ultimoMes) {
      if (x - ultimoX >= 42) {
        labels.push({ x, label: MESES_PT[mes] });
        ultimoX = x;
      }
      ultimoMes = mes;
    }
  }
  return labels;
}

function renderSvg(m, temaNome) {
  const t = TEMAS[temaNome];
  const W = 860;
  const H = 374;

  const numWeeks = m.weeks.length;
  const cellSize = 12;
  const cellGap = 3;
  const stepX = cellSize + cellGap; // 15
  const stepY = 11 + 3; // 14
  const gridWidth = numWeeks * stepX - cellGap;
  const x0 = Math.round((W - gridWidth) / 2);
  const y0 = 266;

  const meses = gerarMeses(m.weeks, x0, stepX);
  const mesesSvg = meses
    .map((lb) => `<text x="${lb.x}" y="${y0 - 9}" class="mono mes">${lb.label}</text>`)
    .join('\n    ');

  const celulas = [];
  for (let w = 0; w < numWeeks; w++) {
    const days = m.weeks[w].contributionDays;
    const rects = [];
    for (let d = 0; d < days.length; d++) {
      const day = days[d];
      const fill = t.levels[day.contributionLevel] || t.levels.NONE;
      const cx = x0 + w * stepX;
      const cy = y0 + d * stepY;
      rects.push(
        `<rect x="${cx}" y="${cy}" width="${cellSize}" height="11" rx="2.5" fill="${fill}" stroke="${t.cellStroke}" stroke-width="1"><title>${day.date}: ${day.contributionCount} contribuições</title></rect>`,
      );
    }
    celulas.push(`<g>${rects.join('')}</g>`);
  }

  const legendLevels = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];
  const rightEdge = W - x0;
  const legendStartX = rightEdge - 32 - legendLevels.length * 14;
  const legendRects = legendLevels
    .map((lvl, i) => {
      const lx = legendStartX + i * 14;
      return `<rect x="${lx}" y="226" width="10" height="10" rx="2" fill="${t.levels[lvl]}" stroke="${t.cellStroke}" stroke-width="1"/>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Francisco Montalvão (@barbaro-br) — ${fmtNum(m.total)} contribuições nos últimos 12 meses">
  <style>
    text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; fill: ${t.text}; }
    .mono { font-family: ui-monospace, "Cascadia Code", "Fira Code", SFMono-Regular, Menlo, Consolas, monospace; }
    .title { font-size: 20px; font-weight: 700; letter-spacing: -0.3px; }
    .handle { font-size: 13px; fill: ${t.muted}; font-weight: 500; }
    .sub { font-size: 12.5px; fill: ${t.muted}; }
    .k { font-size: 12px; fill: ${t.dim}; }
    .v { font-size: 12px; fill: ${t.textSoft}; }
    .kpi-num { font-size: 22px; font-weight: 700; letter-spacing: -0.5px; }
    .kpi-green { fill: ${t.green}; }
    .kpi-accent { fill: ${t.accent}; }
    .kpi-purple { fill: ${t.purple}; }
    .kpi-lbl { font-size: 11px; fill: ${t.muted}; }
    .sec-lbl { font-size: 10.5px; font-weight: 600; fill: ${t.muted}; letter-spacing: 0.9px; }
    .sec-meta { font-size: 11px; fill: ${t.dim}; }
    .mes { font-size: 10px; fill: ${t.dim}; }
    .bar-txt { font-size: 11.5px; fill: ${t.muted}; }
    .bar-accent { fill: ${t.accent}; font-weight: 600; }
    .bar-green { fill: ${t.green}; }
    .pulse { animation: pulse 2.2s ease-in-out infinite; }
    @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
  </style>

  <!-- Card -->
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="14" fill="${t.bg}" stroke="${t.border}" stroke-width="1"/>

  <!-- Top Bar -->
  <circle cx="24" cy="21" r="4.5" fill="${t.dot1}"/>
  <circle cx="39" cy="21" r="4.5" fill="${t.dot2}"/>
  <circle cx="54" cy="21" r="4.5" fill="${t.dot3}"/>
  <text x="72" y="25" class="mono bar-txt"><tspan class="bar-accent">barbaro@mg</tspan>:<tspan class="bar-green">~</tspan>$ whoami --activity</text>
  <circle cx="${W - 126}" cy="21" r="3.5" fill="${t.green}" class="pulse"/>
  <text x="${W - 24}" y="25" text-anchor="end" class="mono bar-txt">sync · ${m.atualizadoEm}</text>
  <line x1="1" y1="42" x2="${W - 1}" y2="42" stroke="${t.borderSoft}" stroke-width="1"/>

  <!-- Left Column: Identity / Neofetch -->
  <text x="28" y="76" class="title">Francisco Montalvão <tspan class="mono handle">@barbaro-br</tspan></text>
  <text x="28" y="97" class="sub">De vendas no campo → engenharia de sistemas reais em produção.</text>

  <text x="28" y="126" class="mono k">core</text>
  <text x="86" y="126" class="mono v">Java 25 · Spring Boot 4 · Go · PostgreSQL 18</text>

  <text x="28" y="147" class="mono k">front</text>
  <text x="86" y="147" class="mono v">Angular 22 · PWA (Web Push) · Capacitor Android</text>

  <text x="28" y="168" class="mono k">infra</text>
  <text x="86" y="168" class="mono v">Linux VPS · Docker · Caddy · Cloudflare WAF</text>

  <text x="28" y="189" class="mono k">editor</text>
  <text x="86" y="189" class="mono v">Neovim · IntelliJ · Minas Gerais, Brasil</text>

  <!-- Vertical Divider -->
  <line x1="468" y1="58" x2="468" y2="196" stroke="${t.borderSoft}" stroke-width="1"/>

  <!-- Right Column: 2x2 KPI Bento -->
  <g>
    <rect x="488" y="58" width="166" height="62" rx="10" fill="${t.surface}" stroke="${t.borderSoft}" stroke-width="1"/>
    <text x="504" y="88" class="mono kpi-num kpi-green">${fmtNum(m.total)}</text>
    <text x="504" y="107" class="kpi-lbl">contribuições (12m)</text>
  </g>
  <g>
    <rect x="668" y="58" width="164" height="62" rx="10" fill="${t.surface}" stroke="${t.borderSoft}" stroke-width="1"/>
    <text x="684" y="88" class="mono kpi-num kpi-accent">${m.currentStreak}d</text>
    <text x="684" y="107" class="kpi-lbl">streak atual</text>
  </g>
  <g>
    <rect x="488" y="132" width="166" height="62" rx="10" fill="${t.surface}" stroke="${t.borderSoft}" stroke-width="1"/>
    <text x="504" y="162" class="mono kpi-num">${m.longestStreak}d</text>
    <text x="504" y="181" class="kpi-lbl">maior streak (12m)</text>
  </g>
  <g>
    <rect x="668" y="132" width="164" height="62" rx="10" fill="${t.surface}" stroke="${t.borderSoft}" stroke-width="1"/>
    <text x="684" y="162" class="mono kpi-num kpi-purple">3 SaaS</text>
    <text x="684" y="181" class="kpi-lbl">ativos em produção</text>
  </g>

  <!-- Horizontal Divider -->
  <line x1="28" y1="212" x2="${W - 28}" y2="212" stroke="${t.borderSoft}" stroke-width="1"/>

  <!-- Heatmap Header -->
  <text x="${x0}" y="235" class="sec-lbl">ATIVIDADE · 52 SEMANAS</text>
  <text x="${x0 + 164}" y="235" class="mono sec-meta">· ${m.activeDays} dias ativos · pico de ${m.maxDay.count}/dia</text>

  <text x="${legendStartX - 8}" y="235" text-anchor="end" class="mes">Menos</text>
  ${legendRects}
  <text x="${rightEdge}" y="235" text-anchor="end" class="mes">Mais</text>

  <!-- Month Labels -->
  <g>
    ${mesesSvg}
  </g>

  <!-- Contribution Grid -->
  <g>
    ${celulas.join('\n    ')}
  </g>
</svg>
`;
}

async function main() {
  const cal = await carregarCalendario();
  const metricas = calcularMetricas(cal);

  // Evita sobrescrever o SVG completo caso a Action rode antes de habilitar
  // "Include private contributions on my profile" no perfil do GitHub.
  const metaPath = path.join(ROOT, 'assets', 'stats.json');
  if (!process.env.FORCE_UPDATE && !process.env.INPUT_JSON && fs.existsSync(metaPath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (prev.total >= 500 && metricas.total < prev.total * 0.4) {
        console.log(
          `[skip] Contagem atual (${metricas.total}) muito abaixo da anterior (${prev.total}). ` +
            'Ative "Include private contributions on my profile" no GitHub para sync automático completo.',
        );
        return;
      }
    } catch {
      // ignora meta inválido
    }
  }

  fs.mkdirSync(path.join(ROOT, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'assets', 'dashboard-dark.svg'), renderSvg(metricas, 'dark'));
  fs.writeFileSync(path.join(ROOT, 'assets', 'dashboard-light.svg'), renderSvg(metricas, 'light'));
  fs.writeFileSync(
    metaPath,
    JSON.stringify(
      {
        total: metricas.total,
        activeDays: metricas.activeDays,
        currentStreak: metricas.currentStreak,
        longestStreak: metricas.longestStreak,
        maxDay: metricas.maxDay,
        atualizadoEm: metricas.atualizadoEm,
      },
      null,
      2,
    ) + '\n',
  );

  console.log(
    `[ok] SVGs gerados: ${metricas.total} contribuições, streak ${metricas.currentStreak}d (recorde ${metricas.longestStreak}d), ${metricas.activeDays} dias ativos.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

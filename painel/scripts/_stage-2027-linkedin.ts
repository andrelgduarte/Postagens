/**
 * Organiza os posts de LinkedIn do pacote "blog e LinkedIn - jan e fev 2027"
 * (26 posts, 08/01 a 02/03/2027) no formato de staging do sistema:
 * staging/li-2027/<slug>/ com a imagem (capa) + post.yaml.
 *
 * Fontes:
 *   - calendario.csv  → mapeia Data LinkedIn → Imagem (capa) + Título.
 *   - linkedin/*.txt  → legenda (fonte da verdade do texto, 1 por dia).
 *
 * Regras:
 *   - type: single (1 imagem = a capa 1200x630).
 *   - time: 08:00, platforms: ["li"], auto_publish: true.
 *   - HOLD (auto_publish: false) em 2027-02-11 e 2027-02-23 (dependem do marco
 *     legal da IA — André confirma antes; ver INSTRUCOES item 9).
 *   - Ignora linkedin/serie ja agendada/ (já agendada no painel).
 *
 * Uso: tsx scripts/_stage-2027-linkedin.ts
 */
import { readFileSync, existsSync, promises as fs } from "node:fs";
import path from "node:path";
import YAML from "yaml";

const PKG =
  process.env.LI_2027_PKG ||
  "C:/PROJETOS/AndreDuarte/Publica/Pacote blog e LinkedIn - jan e fev 2027";
const OUT_DIR = path.resolve(process.cwd(), "staging", "li-2027");
const HOLD = new Set(["2027-02-11", "2027-02-23"]);
const TIME = "08:00";

function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

// DD/MM/YYYY -> YYYY-MM-DD
function toISO(d: string): string {
  const m = d.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) throw new Error(`data inválida: ${d}`);
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function parseCSV(text: string, delim = ";"): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQ = false;
      } else field += c;
    } else if (c === '"') inQ = true;
    else if (c === delim) { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c === "\r") { /* skip */ }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}

type Row = { date: string; title: string; image: string; text: string };

function loadCalendar(): Map<string, Row> {
  const raw = readFileSync(path.join(PKG, "calendario.csv"), "utf8").replace(/^﻿/, "");
  const rows = parseCSV(raw);
  const h: Record<string, number> = {};
  rows[0].forEach((c, i) => (h[c.trim()] = i));
  const map = new Map<string, Row>();
  for (const r of rows.slice(1)) {
    const rawDate = r[h["Data LinkedIn"]];
    if (!rawDate || !rawDate.trim()) continue;
    const date = toISO(rawDate);
    map.set(date, {
      date,
      title: (r[h["Título"]] || "").trim(),
      image: (r[h["Imagem"]] || "").trim(),
      text: (r[h["Texto do LinkedIn"]] || "").trim(),
    });
  }
  return map;
}

// Lê os .txt de linkedin/ (ignora subpastas) e indexa por data (prefixo YYYY-MM-DD).
async function loadTxtByDate(): Promise<Map<string, string>> {
  const dir = path.join(PKG, "linkedin");
  const dirents = await fs.readdir(dir, { withFileTypes: true });
  const byDate = new Map<string, string>();
  for (const d of dirents) {
    if (!d.isFile() || !d.name.toLowerCase().endsWith(".txt")) continue;
    const m = d.name.match(/^(\d{4}-\d{2}-\d{2})/);
    if (!m) continue;
    const content = (await fs.readFile(path.join(dir, d.name), "utf8")).replace(/\r\n/g, "\n").trim();
    byDate.set(m[1], content);
  }
  return byDate;
}

async function main() {
  const cal = loadCalendar();
  const txt = await loadTxtByDate();

  await fs.rm(OUT_DIR, { recursive: true, force: true });
  await fs.mkdir(OUT_DIR, { recursive: true });

  const dates = [...cal.keys()].sort();
  let staged = 0;
  let held = 0;
  const errors: string[] = [];

  for (const date of dates) {
    const row = cal.get(date)!;
    // Legenda: preferir o .txt do dia (fonte da verdade); fallback = calendário.
    const caption = (txt.get(date) ?? row.text).replace(/\r\n/g, "\n").trim();
    if (!caption) { errors.push(`${date}: sem legenda`); continue; }
    if (!row.image) { errors.push(`${date}: sem imagem no calendário`); continue; }

    const src = path.join(PKG, row.image);
    if (!existsSync(src)) { errors.push(`${date}: imagem ausente: ${row.image}`); continue; }

    const slug = `${date}-${slugify(row.title) || "post"}`;
    const dir = path.join(OUT_DIR, slug);
    await fs.mkdir(dir, { recursive: true });

    const ext = path.extname(row.image).toLowerCase();
    const imgName = `01${ext}`;
    await fs.copyFile(src, path.join(dir, imgName));

    const isHeld = HOLD.has(date);
    if (isHeld) held += 1;

    const fm: Record<string, unknown> = {
      date,
      title: row.title,
      type: "single",
      time: TIME,
      auto_publish: !isHeld,
      platforms: ["li"],
      caption_li: caption,
      images: [imgName],
    };
    await fs.writeFile(path.join(dir, "post.yaml"), YAML.stringify(fm), "utf8");

    const flag = isHeld ? "⏸ HOLD (auto_publish=false)" : "✓";
    console.log(`  ${flag}  ${date} ${TIME}  ${slug}`);
    staged += 1;
  }

  console.log(`\nStaging em ${OUT_DIR}`);
  console.log(`Resumo: ${staged} organizado(s) · ${held} em HOLD · ${errors.length} erro(s)`);
  for (const e of errors) console.log(`  ✗ ${e}`);
  process.exit(errors.length > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

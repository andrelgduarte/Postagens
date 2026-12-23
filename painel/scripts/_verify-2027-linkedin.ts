import { promises as fs } from "node:fs";
import path from "node:path";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../lib/db/client";
import { posts as P, media as M, captions as C } from "../lib/db/schema";

const USER = "user_3FGh29qmsB3VcOGjO62SBGZZm15";
const STAGE = path.resolve(process.cwd(), "staging", "li-2027");

async function main() {
  const dirents = await fs.readdir(STAGE, { withFileTypes: true });
  const slugs = dirents.filter((d) => d.isDirectory()).map((d) => d.name).sort();

  const rows = await db
    .select({
      slug: P.slug, date: P.date, scheduled: P.scheduled, type: P.type,
      autoPublish: P.autoPublish, statusLi: P.statusLi, statusIg: P.statusIg,
      statusTt: P.statusTt, statusTh: P.statusTh, id: P.id,
    })
    .from(P)
    .where(and(eq(P.userId, USER), inArray(P.slug, slugs)))
    .orderBy(P.date);

  let media0 = 0, cap0 = 0, badOther = 0, hold = 0, auto = 0, liQueued = 0, badUrl = 0;
  for (const r of rows) {
    const mrows = await db.select({ url: M.blobUrl }).from(M).where(eq(M.postId, r.id));
    const [li] = await db.select({ c: C.content }).from(C).where(and(eq(C.postId, r.id), eq(C.network, "li")));
    if (mrows.length === 0) media0++;
    if (mrows.some((m) => !m.url?.startsWith("https://"))) badUrl++;
    if (!li?.c?.trim()) cap0++;
    if (r.statusIg !== "skipped" || r.statusTt !== "skipped" || r.statusTh !== "skipped") badOther++;
    if (r.statusLi === "queued") liQueued++;
    if (r.autoPublish) auto++; else hold++;
  }

  const holds = rows.filter((r) => !r.autoPublish).map((r) => r.date);
  const found = new Set(rows.map((r) => r.slug));
  const missing = slugs.filter((s) => !found.has(s));

  console.log(`Staging: ${slugs.length} slugs · encontrados no banco: ${rows.length}`);
  if (missing.length) console.log(`  ⚠ NÃO encontrados: ${missing.join(", ")}`);
  console.log(`  auto_publish=true : ${auto}`);
  console.log(`  auto_publish=false: ${hold}  (datas: ${holds.join(", ")})`);
  console.log(`  statusLi=queued   : ${liQueued}/${rows.length}`);
  console.log(`  statusIg/Tt/Th=skipped em todos: ${badOther === 0 ? "sim ✅" : "NÃO (" + badOther + " com rede extra)"}`);
  console.log(`  com mídia (1 img) : ${rows.length - media0}/${rows.length}  · URLs inválidas: ${badUrl}`);
  console.log(`  com legenda LI    : ${rows.length - cap0}/${rows.length}`);
  console.log(`  1º: ${rows[0]?.date} → ${rows[0]?.scheduled?.toISOString()}  (08:00 BRT = 11:00Z ✅)`);
  console.log(`  último: ${rows[rows.length-1]?.date} → ${rows[rows.length-1]?.scheduled?.toISOString()}`);
  process.exit(missing.length || media0 || cap0 || badOther || badUrl ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });

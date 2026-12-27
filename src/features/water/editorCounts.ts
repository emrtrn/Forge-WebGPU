import type { ActorId } from "../../core/index.ts";
import type { DetailsExtensionContext } from "../../editor-sdk/index.ts";
import { FOLIAGE_REJECTS, type FoliageReject } from "../../engine/foliage/foliageTrace.ts";
import type { RiverReport, RiverReportCounts } from "../../engine/water/ecosystem/riverReport.ts";
import { compareRiverReports } from "../../engine/water/ecosystem/riverReportDiff.ts";
import type { RiverCount } from "../foliage/riverCount.ts";
import { RiverCountsKey, type RiverCounts } from "../foliage/riverInstances.ts";
import { lockMessage } from "./editorLocks.ts";
import { reachMessage } from "./editorReaches.ts";
import { NO_RIVER_ISLAND, type RiverEcosystemData } from "./schema.ts";

type Result = Extract<RiverCount, { estimate: RiverReport }>;
interface Snapshot {
  result: Result;
  reaches: Map<string, string>;
  changes: string[];
}
interface History {
  last?: Snapshot;
  running?: AbortController;
  reason?: string;
}

// The service belongs to the open world's services. Rebuilding Details or changing selection keeps the report.
let histories: WeakMap<RiverCounts, Map<ActorId, History>> | undefined;

function changes(before: RiverReport, after: RiverReport, names: Map<string, string>) {
  const diff = compareRiverReports(before, after);
  if (!diff.comparable) return ["Üretici sürümü değiştiği için sayımlar karşılaştırılamıyor."];
  const dependents = [...new Set(diff.dependents.map(({ layer, on }) => layer + " ← " + on))];
  const banks = diff.unchanged.banks.map(({ reach, bank }) =>
    (reach === null ? "Base" : names.get(reach) ?? reach) + (bank === "left" ? " sol" : " sağ"));
  return [
    `Placed ${diff.placed.before} → ${diff.placed.after} · ${diff.cells.length} hücre değişti`,
    ...diff.changed.map(({ layer, before, after, cells }) => `${layer} ${before} → ${after} (${cells} hücre)`),
    "Bağımlı katmanlar · " + (dependents.join(", ") || "yok"),
    "Değişmeyen kıyılar · " + (banks.join(", ") || "yok"),
  ];
}

function issues(report: RiverReport) {
  const skipped = (reason: string) => {
    switch (reason) {
      case "zero density": return "yoğunluk sıfır";
      case "missing profile": return "profil bulunamadı";
      case "no river island": return NO_RIVER_ISLAND;
      case "no profile selected": return "profil seçilmedi";
      case "duplicate layer id": return "aynı katman kimliği tekrarlandı";
      case "no foliage type": return "tür seçilmedi";
      case "missing foliage type or model": return "tür veya model bulunamadı";
      default: return "bağlı katmanda uygun merkez yok";
    }
  };
  return [...new Set([
    ...report.skipped.map(({ layer, reason }) => `${layer} · ${skipped(reason)}`),
    ...report.reachProblems.map(({ id, reason }) => `Kesim ${id} · ${reachMessage(reason)}`),
    ...report.lockProblems.map(({ id, reason }) => `Kilit ${id} · ${lockMessage(reason)}`),
  ])].join(" / ");
}

function tooltip(row: RiverReportCounts) {
  const reasons: Record<FoliageReject, string> = {
    density: "Yoğunluk", excluded: "Dışlanan alan", water: "Su içinde", paint: "Arazi boyası",
    cluster: "Küme dışında", around: "Komşu katmana uzaklık", noGround: "Zemin bulunamadı",
    noWater: "Su verisi yok", reach: "Başka kesim", brush: "Fırça maskesi", habitat: "Yaşam alanı koşulları",
    filter: "Türün yükseklik veya eğim sınırı", bands: "Katman aralığı", clear: "Gövdeye çok yakın",
    channel: "Akış kanalını daraltır", crossing: "Yol veya geçit", obstacle: "Engel", rest: "Zemine oturmadı",
    lock: "Kilitli örnek", budget: "Hücre sınırı",
  };
  const lines = ["Aday " + row.candidates];
  for (const key of FOLIAGE_REJECTS) {
    const count = key === "budget" ? row.budget : row.rejected[key];
    if (count) lines.push(reasons[key] + " · " + count);
  }
  return lines.join("\n");
}

function layerTable(doc: Document, snapshot: Snapshot) {
  const { result: { estimate }, reaches } = snapshot;
  const filters = doc.createElement("div"), table = doc.createElement("table");
  filters.className = "detail-row";
  filters.style.cssText = "display:flex;gap:5px;min-width:0";
  const picker = (field: string, labels: string[]) => {
    const select = doc.createElement("select");
    select.style.cssText = "flex:1;min-width:0";
    select.setAttribute("aria-label", field);
    select.dataset.testid = "river-count-" + field.toLowerCase();
    for (const label of labels) {
      const option = doc.createElement("option");
      option.textContent = label;
      select.append(option);
    }
    filters.append(select);
    return select;
  };
  const reach = picker("Reach", ["All", "Base", ...reaches.values()]);
  const bank = picker("Bank", ["Both", "Left", "Right"]);
  table.style.cssText = "width:100%;table-layout:fixed;text-align:right;font-size:11px;font-variant-numeric:tabular-nums";
  table.dataset.testid = "river-count-layers";
  const head = table.createTHead().insertRow();
  for (const text of ["Layer", "Eligible", "Placed", "Capped"]) {
    const cell = doc.createElement("th");
    cell.textContent = text;
    if (!head.cells.length) cell.style.cssText = "width:36%;text-align:left";
    head.append(cell);
  }
  const body = table.createTBody();
  const update = () => {
    const section = [undefined, null, ...reaches.keys()][reach.selectedIndex];
    const side = [undefined, "left", "right"][bank.selectedIndex];
    const layers = new Map<string, RiverReportCounts>();
    for (const { layer } of [...estimate.layers, ...estimate.skipped.filter(s => !s.reason.includes("profile"))]) {
      layers.set(layer, { candidates: 0, placed: 0, eligible: 0, budget: 0, rejected: {} });
    }
    for (const row of estimate.rows) {
      if ((section !== undefined && row.reach !== section) || (side && side !== row.bank)) continue;
      const total = layers.get(row.layer)!;
      total.candidates += row.candidates;
      total.eligible += row.eligible;
      total.placed += row.placed;
      total.budget += row.budget;
      for (const key of FOLIAGE_REJECTS) {
        const n = row.rejected[key];
        if (n) total.rejected[key] = (total.rejected[key] ?? 0) + n;
      }
    }
    body.replaceChildren();
    for (const [name, counts] of layers) {
      const row = body.insertRow();
      row.title = name + "\n" + tooltip(counts);
      if (!counts.placed) row.style.opacity = "0.55";
      const label = row.insertCell();
      label.style.textAlign = "left";
      label.textContent = name;
      for (const n of [counts.eligible, counts.placed, counts.budget]) row.insertCell().textContent = String(n);
    }
  };
  reach.addEventListener("change", update);
  bank.addEventListener("change", update);
  update();
  return [filters, table];
}

function showReport(host: HTMLElement, snapshot: Snapshot) {
  const doc = host.ownerDocument;
  const { estimate, generated, drawn } = snapshot.result;
  const line = (text: string, hint = true) => {
    const node = doc.createElement("div");
    if (hint) node.className = "detail-hint";
    node.textContent = text;
    host.append(node);
    return node;
  };
  const metric = (id: string, label: string, count: number, hint: string) => {
    const node = line(label, false), number = doc.createElement("strong");
    node.title = hint;
    node.style.cssText = "display:flex;justify-content:space-between;gap:4px";
    number.dataset.testid = "river-count-" + id;
    number.textContent = String(count);
    node.append(number);
  };
  metric("estimated", "Estimated total", estimate.totals.placed, "Tüm nehir boyunca tam yoğunlukta yerleşecek örnek sayısı.");
  const byLayer = [...generated.layers].map(([layer, n]) => `${layer} · ${n}`);
  metric("generated", "Generated now", generated.instances,
    [`Kamera yakınında ${generated.cells} dolu hücrede üretilen örnekler. Her kuralın hücreleri ayrı sayılır.`, ...byLayer].join("\n"));
  const far = generated.far;
  line(`${generated.cells} yakın hücre` + (far?.blocks ? ` · Uzakta ${far.blocks} blokta ${far.instances} örnek` : ""));
  const shared = drawn.sharedTypes ? `${drawn.sharedTypes} tür başka yerleşimlerle ortak.` : "";
  metric("drawn", "Drawn this frame", drawn.instances, "Ana görünümde bu nehrin kullandığı türlerden çizilen tüm örnekler. " + shared);
  if (shared) line(shared);
  host.append(...layerTable(doc, snapshot));
  const problems = issues(estimate);
  if (problems) {
    const hint = line(problems);
    hint.title = problems;
    hint.style.cssText = "white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
  }
  const { area, seed, generator } = estimate;
  const size = area ? `${Math.ceil(area.maxX - area.minX)} × ${Math.ceil(area.maxZ - area.minZ)} m` : "0 m";
  line(`${size} · Seed ${seed} · Generator v${generator}`);
  if (snapshot.changes.length) {
    line("Since last count", false).dataset.testid = "river-count-since";
    snapshot.changes.forEach((text, index) => {
      const node = line(text);
      if (!index) node.dataset.testid = "river-count-change";
    });
  }
}

export function createCountDetails(ctx: DetailsExtensionContext) {
  const doc = ctx.document, element = doc.createElement("div");
  const target = ctx.target(), service = ctx.service(RiverCountsKey);
  if (!target || !service) return element;
  const { actor } = target;
  element.className = "detail-extension";
  element.style.cssText = "min-width:0;grid-template-columns:minmax(0,1fr);overflow-wrap:anywhere";
  const header = doc.createElement("div"), title = doc.createElement("strong"), button = doc.createElement("button");
  header.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:4px";
  title.textContent = "Placement Counts";
  button.type = "button";
  button.className = "detail-inline-button";
  button.dataset.testid = "river-count";
  button.textContent = "Count";
  button.title = "Nehrin tamamındaki yerleşimi say.";
  header.append(title, button);
  element.append(header);

  let history = histories?.get(service)?.get(actor);
  let shown: Snapshot | undefined, status: HTMLElement | undefined, report: HTMLElement | undefined;
  let stop: (() => void) | undefined, wasRunning = false;
  const refresh = () => {
    if (!history) return;
    if (!status || !report) {
      status = doc.createElement("div");
      status.className = "detail-hint";
      status.setAttribute("role", "status");
      report = doc.createElement("div");
      report.style.cssText = "display:grid;gap:4px;grid-template-columns:minmax(0,1fr)";
      element.append(status, report);
    }
    const { running, last, reason } = history;
    const stale = !running && !reason && last && !last.result.current();
    const message = running ? "Yerleşimler sayılıyor…" : reason ?? (stale ? "Düzenlemeden önceki sayım" : "");
    if (!running && (stale || reason || !last)) { stop?.(); stop = undefined; }
    if (message !== status.textContent || !status.dataset.testid) {
      status.textContent = message;
      status.hidden = !message;
      status.dataset.testid = stale ? "river-count-stale" : "river-count-status";
    }
    if (wasRunning !== !!running) {
      wasRunning = !!running;
      button.textContent = running ? "Cancel" : "Count";
      button.title = running ? "Sayımı durdur." : "Nehrin tamamındaki yerleşimi say.";
    }
    if (shown !== last) {
      shown = last;
      report.replaceChildren();
      if (last) showReport(report, last);
    }
    const display = reason || !last ? "none" : "grid";
    if (report.style.display !== display) report.style.display = display;
  };
  const watch = () => {
    // After a rebuild a pending count can complete in the previous panel's click handler.
    stop ??= ctx.onFrame(() => {
      if (!history?.running && (wasRunning || (shown && !shown.result.current()))) refresh();
    });
    refresh();
  };
  if (history) watch();
  button.addEventListener("click", async () => {
    if (history?.running) { history.running.abort(); return; }
    if (!service.count) return;
    histories ??= new WeakMap();
    let byActor = histories.get(service);
    if (!byActor) histories.set(service, byActor = new Map());
    if (!history) byActor.set(actor, history = {});
    const controller = history.running = new AbortController();
    delete history.reason;
    watch();
    const value = ctx.value();
    try {
      const result = await service.count(actor, controller.signal, value);
      if (controller.signal.aborted) return;
      if ("reason" in result) { history.reason = result.reason; return; }
      const reaches = new Map((value.reaches as RiverEcosystemData["reaches"]).map(({ id, name }) => [id, name.trim() || id]));
      history.last = { result, reaches, changes: history.last ? changes(history.last.result.estimate, result.estimate, reaches) : [] };
    } catch (error) {
      if (!controller.signal.aborted && !(history.last && error instanceof Error && error.name === "AbortError")) {
        history.reason = error instanceof Error ? error.message : "Sayım tamamlanamadı.";
      }
    } finally {
      delete history.running;
      refresh();
    }
  });
  return element;
}

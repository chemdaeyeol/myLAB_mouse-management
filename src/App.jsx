import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Plus, Pencil, Trash2, Check, X, ChevronDown, ChevronUp, Search, Globe,
  ListTodo, GripVertical, Rat, CheckCircle2, RotateCcw, Lock, Unlock, MessageCircle, Users, FlaskConical, CalendarDays, StickyNote, Microscope,
} from "lucide-react";
import { hasConfig, supabase, OWNER_EMAIL } from "./supabaseClient";
import { useTable } from "./db";
import { ConfirmProvider, useConfirm, usePrompt, useScrollLock } from "./ui.jsx";
import { tr, getLang, setLang as saveLang, weekdayShort, LOCALE } from "./i18n";
import { ChatPanel, IntroModal, shouldShowIntro, usePresence, readChatName } from "./Extras.jsx";

/* ---------------- constants ---------------- */
const GROUPS = [
  { key: "chd8", label: "CHD8", icon: Rat },
  { key: "gfap", label: "GFAP x rtTA x 4F2A", icon: Rat },
  { key: "dox", label: "Dox", icon: Rat },
  { key: "behavior", label: "Behavior Test · IHC", icon: Rat },
];
const CAGE_TYPES = {
  mating: { label: "Mating", color: "#0071E3" },
  dox: { label: "DOX", color: "#C2610B" },
  behavior: { label: "Behavior", color: "#7A3FBF" },
  ihc: { label: "IHC", color: "#0F7C8A" },
  other: { label: "기타", color: "#86868B" },
};
// 실험 상태 태그 (여러 개 동시 선택 가능)
const EXP_TAGS = [
  { key: "genotyping", label: "Genotyping",  color: "#8A5316", bg: "#FDF3E3" },
  { key: "tam",        label: "TAM Treatment",    color: "#5B37A7", bg: "#EFEAFB" },
  { key: "dox",        label: "DOX Treatment",    color: "#12509B", bg: "#E8F1FD" },
  { key: "tam_plan",   label: "TAM 예정",    color: "#9C2F6B", bg: "#FBEAF3" },
  { key: "weaning",    label: "DOX 예정",    color: "#166B3C", bg: "#E8F6ED" },
  { key: "waiting",    label: "실험 대기",    color: "#5A6470", bg: "#EFF1F4" },
];
const tagInfo = (k) => EXP_TAGS.find((t) => t.key === k);
// tags 는 항상 배열로 다룬다 (문자열/널로 와도 안전하게)
const asTags = (v) => {
  if (Array.isArray(v)) return v;
  if (typeof v === "string") return v.replace(/[{}"]/g, "").split(",").filter(Boolean);
  return [];
};
// 첫 번째 태그 색으로 카드 테두리를 은은하게
// 카드 자체에는 색을 넣지 않는다 (상태는 오른쪽 배지로만 표시)
const tagStyle = () => undefined;

const GENO_TIP = {
  HM: "Homozygous",
  HT: "Heterozygous",
  WT: "Wild type",
  O: "Positive",
  X: "Negative",
};
const genoTip = (v) => GENO_TIP[(v || "").toUpperCase()] || v;

const DOX_STATUS = { 완료: "#1D8C4B", 진행중: "#C2610B", 예정: "#98989D" };

// 본문 패널 바깥(여백/화면 가장자리)인지 — 여기로 던지면 삭제
function isOutsidePanel(x, y) {
  const panel = document.querySelector(".app");
  const vw = window.innerWidth, vh = window.innerHeight;
  if (panel) {
    const r = panel.getBoundingClientRect();
    const sideMargin = r.left > 12 || r.right < vw - 12;
    if (sideMargin && (x < r.left + 18 || x > r.right - 18)) return true;
  }
  return x < 30 || x > vw - 30 || y < 30 || y > vh - 30;
}

// 배열을 from → to 로 옮기고, sort 값을 0..n 으로 다시 매겨 저장
async function persistOrder(list, from, to, table) {
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  await Promise.all(next.map((r, i) => (r.sort === i ? null : supabase.from(table).update({ sort: i }).eq("id", r.id))));
  return next;
}

/* ---------------- date helpers ---------------- */
// "25.03.27", "26.01.16~18", "2026.7.23~24" 등 → 첫 날짜만 파싱
function parseDob(s) {
  if (!s) return null;
  const m = String(s).match(/(\d{2,4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
  if (!m) return null;
  let y = Number(m[1]); if (y < 100) y += 2000;
  const d = new Date(y, Number(m[2]) - 1, Number(m[3]));
  return isNaN(d) ? null : d;
}
// 케이지 표는 DOB 순으로 자동 정렬 (그래서 드래그로 순서 바꾸기는 끔)
const SORT_BY_DOB = true;
// DOB 빠른 순(나이 많은 순). DOB가 없으면 뒤로, 같으면 원래 순서 유지
function sortByDob(list) {
  return list
    .map((m, i) => ({ m, i, t: parseDob(m.dob)?.getTime() ?? Infinity }))
    .sort((a, b) => (a.t - b.t) || (a.i - b.i))
    .map((x) => x.m);
}

function ageWeeks(dobStr) {
  const d = parseDob(dobStr); if (!d) return null;
  const w = (Date.now() - d.getTime()) / (7 * 86400000);   // 소수 주령 (2주 6일 → 2.9)
  return w >= 0 && w < 400 ? w : null;
}
// 표시 단위: auto → w → m → y (배지 클릭으로 순환)
const AGE_UNITS = ["w", "m", "y"];
const AGE_KEY = "mc_age_unit";
export const AgeUnitCtx = createContext({ unit: "m", cycle: () => {} });
export const EditCtx = createContext(false);

const ageBadge = (w, unit = "m") => {
  if (w == null) return null;
  if (unit === "w") return `${(Math.floor(w * 10) / 10).toFixed(1)}w`;   // 반올림 없이 내림 (2.95 → 2.9)
  if (unit === "y") return `${(w / 52.14).toFixed(1)}y`;
  return `${Math.floor(w / 4.345)}m`;
};

/* ---------------- small UI ---------------- */
function Field({ label, children }) {
  return <label className="field"><span className="flabel">{label}</span>{children}</label>;
}

// 드래그로 순서를 바꾼 직후 이름 클릭(메모 열기)이 같이 일어나지 않게
let lastDragEnd = 0;

// 메모 팝업 (케이지·마우스 공용) — 편집 모드면 수정, 아니면 읽기만
function MemoModal({ title, sub, value, weight, withWeight, canEdit, onSave, onClose }) {
  const [text, setText] = useState(value || "");
  const [wt, setWt] = useState(weight || "");
  const [busy, setBusy] = useState(false);
  useScrollLock(true);
  return createPortal(
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal memo-modal" role="dialog" aria-modal="true">
        <div className="memo-head">
          <StickyNote size={16} /><b>{title}</b>{sub && <span className="dox-sum">{sub}</span>}
          <button className="iconbtn" onClick={onClose}><X size={16} /></button>
        </div>
        {canEdit ? (
          <>
            <textarea className="in memo-text" rows={6} autoFocus value={text}
              placeholder={tr("메모를 입력하세요")} onChange={(e) => setText(e.target.value)} />
            {withWeight && (
              <label className="memo-wt"><span>{tr("무게")}</span>
                <input className="in" value={wt} placeholder="14.5g" onChange={(e) => setWt(e.target.value)} /></label>
            )}
            <div className="modal-actions">
              <button className="btn btn-s" onClick={onClose}>{tr("취소")}</button>
              <button className="btn btn-p" disabled={busy} onClick={async () => {
                setBusy(true); await onSave({ text: text.trim(), weight: wt.trim() }); setBusy(false); onClose();
              }}>{tr("저장")}</button>
            </div>
          </>
        ) : (
          <>
            {text ? <p className="memo-view">{text}</p> : <p className="muted">{tr("메모가 없어요.")}</p>}
            {withWeight && wt && <p className="memo-view-wt">{tr("무게")} <b>{wt}</b></p>}
            <div className="modal-actions">
              <button className="btn btn-p" style={{ flex: 1 }} onClick={onClose}>{tr("닫기")}</button>
            </div>
          </>
        )}
      </div>
    </div>, document.body);
}

function MouseForm({ init, cage, onSave, onCancel, cols = 6 }) {
  const [f, setF] = useState({
    label: init?.label || "", g1: init?.g1 || "", g2: init?.g2 || "", g3: init?.g3 || "",
    dob: init?.dob || "", note: init?.note || "", weight: init?.weight || "", dose: init?.dose || "",
  });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <tr className="form-row">
      <td colSpan={cols}>
        <div className="mform">
          <Field label="Mouse"><input className="in" value={f.label} onChange={set("label")} placeholder="M1 / F5 / baby" autoFocus /></Field>
          <Field label={cage.g1_label || "G1"}><input className="in" value={f.g1} onChange={set("g1")} placeholder="HM/HT/WT/O/X" /></Field>
          <Field label={cage.g2_label || "G2"}><input className="in" value={f.g2} onChange={set("g2")} placeholder="O/X/HT" /></Field>
          <Field label={cage.g3_label || "G3"}><input className="in" value={f.g3} onChange={set("g3")} placeholder="O/X/HM" /></Field>
          <Field label="DOB"><input className="in" value={f.dob} onChange={set("dob")} placeholder="26.05.18" /></Field>
          <Field label={tr("무게")}><input className="in" value={f.weight} onChange={set("weight")} placeholder="14.5g" /></Field>
          <Field label={tr("비고")}><input className="in wide" value={f.note} onChange={set("note")} placeholder={tr("tdT HM로 교체필요 / IHC-14")} /></Field>
          <div className="mform-actions">
            <button className="btn btn-s" onClick={onCancel}><X size={14} /> {tr("취소")}</button>
            <button className="btn btn-p" onClick={() => onSave(f)}><Check size={14} /> {tr("저장")}</button>
          </div>
        </div>
      </td>
    </tr>
  );
}

function MouseRow({ m, idx, cage, ops, me, canDrag, isBaby, w, drag, onGrab, setEditing, confirmDelete, doses, doseCol, onMemo }) {
  const { unit, cycle } = useContext(AgeUnitCtx);
  const canEdit = useContext(EditCtx);
  const [tip, setTip] = useState(null);     // 말풍선 {left, top, text} — 메모·농도 공용
  const tipText = [m.note, m.weight ? `${tr("무게")} ${m.weight}` : ""].filter(Boolean).join("\n");
  useEffect(() => {                          // 스크롤하면 말풍선 닫기 (위치 어긋남 방지)
    if (!tip) return;
    const off = () => setTip(null);
    window.addEventListener("scroll", off, true);
    return () => window.removeEventListener("scroll", off, true);
  }, [tip]);
  const showTipText = (e, text) => {
    if (!text || drag) return;
    const r = e.currentTarget.getBoundingClientRect();
    // 가리키는 칸 가운데 위쪽 (화면 양 끝에서는 잘리지 않게 중심만 안쪽으로)
    const cx = Math.min(Math.max(r.left + r.width / 2, 150), window.innerWidth - 150);
    setTip({ left: cx, top: r.top - 8, text });
  };
  const showTip = (e) => showTipText(e, tipText);
  const isDragging = drag?.idx === idx;
  const isTarget = drag && drag.mode === "move" && drag.overIdx === idx && drag.idx !== idx;

  return (
    <tr
      className={(isBaby ? "baby" : "") + (m.prep ? " prepped" : "") +
        (isDragging ? " swiping" : "") +
        (isDragging && drag.mode === "delete" && drag.armed ? " armed" : "") +
        (isTarget ? (drag.side === "above" ? " drop-above" : " drop-below") : "")}
      style={isDragging ? {
        transform: `translate(${drag.dx}px, ${drag.dy}px) scale(${drag.armed ? 0.97 : 1})`,
      } : undefined}
      data-row={idx} data-cage={cage.id}
      onPointerDown={(e) => canEdit && canDrag && onGrab(e, idx)}>
      <td className="mono strong c">
        {/* 마우스를 올리면 메모가 말풍선으로 (유전자형 칩과 같은 방식) · 수정은 편집 모드에서 아이콘 클릭 */}
        <span className={"mouse-cell" + (m.note || m.weight ? " has" : "") + (canEdit ? " editable" : "")}
          onMouseEnter={showTip} onMouseLeave={() => setTip(null)}
          onClick={canEdit ? (e) => {
            if (Date.now() - lastDragEnd < 400) return;   // 드래그 직후 클릭은 무시
            e.stopPropagation(); onMemo(m);
          } : undefined}>
          {m.prep && <span className="prep-tag">Prep</span>}
          {m.label}
          {/* 알림 점: 메모 있으면 주황, 편집 모드에서 없으면 올렸을 때 빈 동그라미 */}
          {(m.note || m.weight || canEdit) && <span className="memo-dot" aria-hidden="true" />}
        </span>
        {tip && createPortal(
          <div className="memo-tip" style={{ left: tip.left, top: tip.top }}>{tip.text}</div>, document.body)}
      </td>
      <td className="c">{m.g1 && <span className={"gchip g-" + (m.g1 || "").toUpperCase()} data-tip={`${cage.g1_label || "G1"} · ${genoTip(m.g1)}`}>{m.g1}</span>}</td>
      <td className="c">{m.g2 && <span className={"gchip g-" + (m.g2 || "").toUpperCase()} data-tip={`${cage.g2_label || "G2"} · ${genoTip(m.g2)}`}>{m.g2}</span>}</td>
      <td className="c">{m.g3 && <span className={"gchip g-" + (m.g3 || "").toUpperCase()} data-tip={`${cage.g3_label || "G3"} · ${genoTip(m.g3)}`}>{m.g3}</span>}</td>
      <td className="mono c dob-cell">
        <span className="dob-wrap">
          <span className="dob-date">{m.dob}</span>
          {ageBadge(w, unit) && (
            <button className="age" title={tr("클릭하면 단위 전환 (주 · 개월 · 년)")}
              onClick={(e) => { e.stopPropagation(); cycle(); }}
              onPointerDown={(e) => e.stopPropagation()}>{ageBadge(w, unit)}</button>
          )}
        </span>
      </td>
      {doseCol && (
        <td className="c dose-cell">
          {(doses || []).map((d, i) => (
            <span key={i} className={"dose-now d-" + d.kind}
              onMouseEnter={(e) => showTipText(e, d.tip || d.dose)} onMouseLeave={() => setTip(null)}>{d.text}</span>
          ))}
        </td>
      )}
      <td className="row-actions">
        {canEdit && <>
          <button className={"iconbtn" + (m.prep ? " prep-on" : "")}
            title={m.prep ? tr("Prep 완료 취소") : tr("Prep 완료로 표시")}
            onClick={() => ops.update(m.id, { prep: !m.prep }, me, `${cage.label} / ${m.label} Prep ${m.prep ? "취소" : "완료"}`)}
            onPointerDown={(e) => e.stopPropagation()}><Microscope size={13} /></button>
          <button className="iconbtn" title={tr("수정")} onClick={() => setEditing(m.id)}
            onPointerDown={(e) => e.stopPropagation()}><Pencil size={13} /></button>
          <button className="iconbtn danger" title={tr("삭제")} onClick={() => confirmDelete(m)}
            onPointerDown={(e) => e.stopPropagation()}><Trash2 size={13} /></button>
        </>}
      </td>
    </tr>
  );
}

/* ---------------- 투여 스케줄 ---------------- */
// yy.MM.dd 형식 (기존 표기와 동일)
const p2 = (n) => String(n).padStart(2, "0");
const fmtDay = (d) => `${p2(d.getFullYear() % 100)}.${p2(d.getMonth() + 1)}.${p2(d.getDate())}`;
const fmtRange = (a, b) => {
  if (a.getTime() === b.getTime()) return fmtDay(a);
  if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear())
    return `${fmtDay(a)}~${p2(b.getDate())}`;              // 26.09.08~10
  return `${fmtDay(a)}~${p2(b.getMonth() + 1)}.${p2(b.getDate())}`;  // 26.09.28~10.02
};
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

// "26.09.21~23" → 시작일 (정렬용)
const cycleStart = (dates) => {
  const m = String(dates || "").match(/(\d{2,4})\.(\d{1,2})\.(\d{1,2})/);
  if (!m) return Infinity;
  let y = +m[1]; if (y < 100) y += 2000;
  return new Date(y, +m[2] - 1, +m[3]).getTime();
};
const byDate = (a, b) => cycleStart(a.dates) - cycleStart(b.dates);
// 대상별로 묶고(케이지 전체 먼저, 이후 M1·M2… 자연 정렬) 묶음 안은 날짜순
function groupCycles(list) {
  const map = new Map();
  list.forEach((r) => {
    const k = (r.target || "").trim();
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(r);
  });
  const groups = [...map.entries()].map(([k, items]) => ({ target: k, items: items.sort(byDate) }));
  // 먼저 투여를 시작한 대상이 위로 (같으면 이름순)
  return groups.sort((a, b) =>
    (cycleStart(a.items[0]?.dates) - cycleStart(b.items[0]?.dates)) ||
    a.target.localeCompare(b.target, undefined, { numeric: true }));
}
const hasTargets = (list) => list.some((r) => (r.target || "").trim());

// "26.09.21~23" / "26.09.28~10.02" / "26.10.01" → { a: 시작, b: 종료 }
function cycleSpan(dates) {
  const m = String(dates || "").match(/(\d{2,4})\.(\d{1,2})\.(\d{1,2})(?:~(?:(\d{1,2})\.)?(\d{1,2}))?/);
  if (!m) return null;
  let y = +m[1]; if (y < 100) y += 2000;
  const a = new Date(y, +m[2] - 1, +m[3]);
  let b = a;
  if (m[5]) {
    const mo = m[4] ? +m[4] - 1 : a.getMonth();
    b = new Date(mo < a.getMonth() ? y + 1 : y, mo, +m[5]);
  }
  return { a, b };
}
const isAllDone = (items) => items.length > 0 && items.every((r) => r.status === "완료");
// Cycle 하나의 투여 일수 (26.09.20~24 → 5)
const spanDays = (sp) => (sp ? Math.round((sp.b - sp.a) / 86400000) + 1 : 0);
// TAM은 며칠 연속 주사라 일수(D)로, DOX 등은 Cycle 수로 센다
const isTamKind = (kind) => String(kind || "").trim().toUpperCase() === "TAM";
// 소수 Cycle 표기: 2 → "2", 1.333 → "1.3"
const fmtCycle = (x) => (Math.abs(x - Math.round(x)) < 1e-9 ? String(Math.round(x)) : x.toFixed(1));

// 완료 묶음 요약
//  DOX: "0.2mg × 4 Cycle" / "총 5 Cycle (0.2mg × 4, 2mg × 1)"
//  TAM: "10 mg/ml × 5D"   / "총 8D (10 mg/ml × 5D, 5 mg/ml × 3D)"
function doneSummary(items, kind) {
  const tam = isTamKind(kind);
  const byDose = new Map();
  items.forEach((r) => {
    const d = (r.dose || "").trim() || tr("용량 미기재");
    const add = tam ? spanDays(cycleSpan(r.dates)) : 1;
    byDose.set(d, (byDose.get(d) || 0) + add);
  });
  const unit = tam ? "D" : " Cycle";
  const total = [...byDose.values()].reduce((a, b) => a + b, 0);
  const parts = [...byDose].map(([d, n]) => (tam ? `${d} × ${n}D` : `${d} × ${n}`));
  const doses = parts.length === 1
    ? (tam ? parts[0] : `${parts[0]} Cycle`)
    : tr("총 {x} ({p})", { x: `${total}${unit}`, p: parts.join(", ") });
  const first = cycleSpan(items[0].dates), last = cycleSpan(items[items.length - 1].dates);
  const range = first && last ? fmtRange(first.a, last.b) : "";
  return { doses, range };
}

// 스케줄 머리줄: 아직 끝나지 않은 마우스(또는 케이지)의 진행된 양만
//  진행된 양 = 완료 + 지금 투여 중인 회차 (예정은 미리 만들어둔 것이라 세지 않음)
//  마우스별    → "M5 1 · M4 1 Cycle"   (TAM "M1 3D · M2 3D")
//  케이지 전체 → "3 Cycle"             (TAM "3D")
//  모두 끝남 → "모두 완료" / 아직 시작 전 → "시작 전"
function schedAmount(items, kind) {
  const tam = isTamKind(kind);
  if (!items.length) return tr("시작 전");
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const done = (r, sp) => r.status === "완료" || (sp && sp.b < t);
  const progressed = (list) => {
    const spans = list.map((r) => cycleSpan(r.dates));
    if (tam) {
      return list.reduce((n, r, i) => {
        const sp = spans[i];
        if (done(r, sp)) return n + spanDays(sp);
        if (sp && t >= sp.a) return n + Math.round((t - sp.a) / 86400000) + 1;   // 투여 중인 회차는 오늘까지
        return n;
      }, 0);
    }
    // 완료 회차는 1, 투여 중인 회차는 진행 비율만큼
    return list.reduce((n, r, i) => {
      const sp = spans[i];
      if (sp && t >= sp.a && t <= sp.b) return n + (Math.round((t - sp.a) / 86400000) + 1) / spanDays(sp);
      if (done(r, sp) || r.status === "진행중") return n + 1;
      return n;
    }, 0);
  };
  const unit = (n) => (tam ? `${n}D` : fmtCycle(n));
  const allDone = (list) => list.every((r) => done(r, cycleSpan(r.dates)));

  if (!hasTargets(items)) {
    if (allDone(items)) return tr("모두 완료");
    const n = progressed(items);
    return n ? (tam ? `${n}D` : `${fmtCycle(n)} Cycle`) : tr("시작 전");
  }
  const groups = groupCycles(items);
  if (groups.every((g) => allDone(g.items))) return tr("모두 완료");
  // 완료된 마우스와 아직 시작 전인 마우스는 제외
  const active = groups
    .filter((g) => !allDone(g.items))
    .map((g) => ({ g, n: progressed(g.items) }))
    .filter((x) => x.n > 0);
  if (!active.length) return tr("시작 전");
  const shown = active.slice(0, 4).map(({ g, n }) => `${g.target || tr("케이지 전체")} ${unit(n)}`);
  const more = active.length > 4 ? ` ${tr("외 {n}", { n: active.length - 4 })}` : "";
  return shown.join(" · ") + (tam ? "" : " Cycle") + more;
}

// 투여 n일 / 휴식 m일 패턴으로 Cycle 날짜를 계산
function buildCycles({ start, on, off, times }) {
  const s0 = new Date(start + "T00:00:00");
  if (isNaN(s0) || on < 1 || times < 1) return [];
  const out = [];
  for (let i = 0; i < times; i++) {
    const a = addDays(s0, i * (on + off));
    const b = addDays(a, on - 1);
    out.push({ dates: fmtRange(a, b), start: a, end: b });
  }
  return out;
}

// Cycle 자동 생성 폼
function CycleGen({ sched, countFor, onCreate }) {
  const [g, setG] = useState({ start: "", on: 3, off: 2, times: 6, dose: "0.15mg", label: "{n}차", target: "" });
  const [busy, setBusy] = useState(false);
  const preview = buildCycles({ start: g.start, on: +g.on, off: +g.off, times: +g.times });

  return (
    <div className="gen">
      <div className="gen-row">
        <label className="gen-f sm"><span>{tr("대상")}</span>
          <input className="in" value={g.target} placeholder="M4"
            onChange={(e) => setG({ ...g, target: e.target.value })} /></label>
        <label className="gen-f"><span>{tr("시작일")}</span>
          <input className="in" type="date" value={g.start}
            onChange={(e) => setG({ ...g, start: e.target.value })} /></label>
        <label className="gen-f sm"><span>{tr("투여")}</span>
          <input className="in" type="number" min="1" value={g.on}
            onChange={(e) => setG({ ...g, on: e.target.value })} /><i>{tr("일")}</i></label>
        <label className="gen-f sm"><span>{tr("휴식")}</span>
          <input className="in" type="number" min="0" value={g.off}
            onChange={(e) => setG({ ...g, off: e.target.value })} /><i>{tr("일")}</i></label>
        <label className="gen-f sm"><span>{tr("반복")}</span>
          <input className="in" type="number" min="1" value={g.times}
            onChange={(e) => setG({ ...g, times: e.target.value })} /><i>{tr("회")}</i></label>
        <label className="gen-f"><span>{tr("농도")}</span>
          <input className="in" value={g.dose} placeholder="0.15mg"
            onChange={(e) => setG({ ...g, dose: e.target.value })} /></label>
        <label className="gen-f"><span>{tr("이름 형식")}</span>
          <input className="in" value={g.label} placeholder={tr("{n}차")}
            onChange={(e) => setG({ ...g, label: e.target.value })} /></label>
      </div>

      {preview.length > 0 && (
        <div className="gen-prev">
          <span className="gen-prev-t">{tr("미리보기 {n}개", { n: preview.length })}</span>
          {preview.slice(0, 8).map((c, i) => <span key={i} className="gen-chip mono">{c.dates}</span>)}
          {preview.length > 8 && <span className="gen-chip more">＋{preview.length - 8}</span>}
        </div>
      )}

      <button className="btn btn-p" disabled={!preview.length || busy}
        onClick={async () => {
          setBusy(true);
          const t = g.target.trim();
          const base = countFor(t);                 // 대상별로 회차 번호를 이어서
          await onCreate(preview.map((c, i) => ({
            target: t,
            cycle: (g.label || "{n}차").replace("{n}", String(base + i + 1)),
            dates: c.dates, dose: g.dose.trim(),
            status: "예정", sort: base + i + 1,
          })));
          setBusy(false);
        }}>
        <Plus size={14} /> {busy ? tr("생성 중…") : tr("Cycle {n}개 생성", { n: preview.length })}
      </button>
    </div>
  );
}

const SCHED_STATUS = ["예정", "진행중", "완료"];
const statusClass = (st) => (st === "완료" ? "s-done" : st === "진행중" ? "s-run" : "s-plan");

// 상태 배지: 클릭하면 예정·진행중·완료를 직접 선택
function StatusBadge({ value, onChange, disabled }) {
  const [pos, setPos] = useState(null);   // 열려 있으면 {top,left}
  const btnRef = useRef(null);

  const openMenu = () => {
    if (disabled) return;
    const r = btnRef.current.getBoundingClientRect();
    const H = 132;                                   // 메뉴 대략 높이
    const below = window.innerHeight - r.bottom > H + 12;
    setPos({ top: below ? r.bottom + 7 : r.top - H - 7, left: r.left });
  };

  return (
    <span className="stat-wrap">
      <button ref={btnRef} className={"dstat " + statusClass(value)} disabled={disabled}
        onClick={() => (pos ? setPos(null) : openMenu())}>{tr(value)}</button>
      {pos && createPortal(
        <>
          <div className="menu-back" onClick={() => setPos(null)} />
          <div className="statmenu fixed" style={{ top: pos.top, left: pos.left }}>
            {SCHED_STATUS.map((st) => (
              <button key={st} className={"statmenu-item" + (st === value ? " on" : "")}
                onClick={() => { setPos(null); if (st !== value) onChange(st); }}>
                <span className={"dstat " + statusClass(st)}>{tr(st)}</span>
                {st === value && <Check size={14} className="tagmenu-check" />}
              </button>
            ))}
          </div>
        </>, document.body)}
    </span>
  );
}

// 케이지에 배정된 스케줄: 접힌 요약 → 클릭하면 회차 펼침
// 마우스 이름 ↔ 대상 매칭용 정규화: "(F3)" → "F3"
const normTarget = (v) => String(v || "").replace(/[()\s]/g, "").toUpperCase();
// 대상이 비어 있거나 케이지 이름("IHC-14-1", "IHC-14-1 (CNT)")이면 케이지 전체 Cycle로 본다
// 케이지에 배정된 스케줄 목록 (여러 개 가능 · 예전 단일 칸 sched_id도 읽음)
const schedIdsOf = (c) => {
  const arr = Array.isArray(c?.sched_ids) ? c.sched_ids.filter(Boolean) : [];
  if (arr.length) return arr;
  return c?.sched_id ? [c.sched_id] : [];
};

const isCageWide = (target, cageLabel) => {
  const k = normTarget(target);
  if (!k) return true;
  const full = normTarget(cageLabel);
  const base = normTarget(String(cageLabel || "").replace(/\([^)]*\)/g, ""));   // 괄호 부분 제외
  return k === full || k === base;
};

// 이 기간 이상 쉬면 "다른 투여 차례"로 본다 (보통 회차 사이 휴식은 2~4일)
const BREAK_DAYS = 7;

// 진행된 양을 연속 구간별로: 계속 줬으면 "6 Cycle", 중간에 쉬었으면 "3 + 1 Cycle"
//  완료 회차는 1(TAM은 일수), 투여 중인 회차는 오늘까지의 비율(TAM은 오늘까지 일수), 예정은 세지 않음
function runsText(sorted, spans, t, tam) {
  const runs = [];
  let prevEnd = null;
  sorted.forEach((r, i) => {
    const sp = spans[i];
    if (!sp) return;
    const rest = prevEnd ? Math.round((sp.a - prevEnd) / 86400000) - 1 : 0;   // 앞 회차와의 휴식 일수
    if (!runs.length || rest >= BREAK_DAYS) runs.push(0);
    prevEnd = sp.b;
    const len = spanDays(sp);
    let add = 0;
    if (r.status === "완료" || sp.b < t) add = tam ? len : 1;
    else if (t >= sp.a) {
      const d = Math.round((t - sp.a) / 86400000) + 1;
      add = tam ? d : d / len;
    }
    runs[runs.length - 1] += add;
  });
  const parts = runs.filter((x) => x > 0).map((x) => (tam ? String(x) : fmtCycle(x)));
  if (!parts.length) return null;
  return parts.join(" + ") + (tam ? "D" : " Cycle");
}

// 투여 칸 요약: 진행단계 · 진행량 · 농도 (세부 날짜는 아래 스케줄에서)
//  진행량은 연속 구간별 → "투여 중 · 5 + 1.7 Cycle · 2 mg/ml", TAM "완료 · 5 + 3D · 10 mg/ml"
function doseToday(items, kind) {
  if (!items || !items.length) return null;
  const tam = isTamKind(kind);
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const sorted = [...items].sort(byDate);
  const spans = sorted.map((r) => cycleSpan(r.dates));
  const started = sorted.filter((r, i) => r.status === "완료" || (spans[i] && spans[i].a <= t));
  // 사용한 농도 (중간에 바꿨으면 모두)
  const doseOf = (list) => [...new Set(list.map((r) => (r.dose || "").trim()).filter(Boolean))].join(", ");
  const line = (stage, amount, dose) => [stage, amount || null, dose || null].filter(Boolean).join(" · ");
  const amount = runsText(sorted, spans, t, tam);

  const allDone = sorted.every((r) => r.status === "완료") || spans.every((sp) => sp && sp.b < t);
  if (allDone) return { kind: "done", text: line(tr("완료"), amount), dose: doseOf(sorted) };
  const cur = spans.findIndex((sp) => sp && t >= sp.a && t <= sp.b);
  if (cur >= 0) {
    const curDose = (sorted[cur].dose || "").trim();
    const curDates = String(sorted[cur].dates || "").trim().replace(/^\d{2,4}\./, "");   // 26.10.06~10 → 10.06~10
    return { kind: "on", text: line(tr("투여 중"), amount), dose: curDose, tip: [curDose, curDates].filter(Boolean).join(" · ") };
  }
  if (started.length === 0) return { kind: "next", text: line(tr("예정"), null), dose: (sorted[0].dose || "").trim() };
  // 휴식: 말풍선에 가장 최근 회차의 농도 + 날짜
  const last = started[started.length - 1];
  const lastDose = (last.dose || "").trim();
  const lastDates = String(last.dates || "").trim().replace(/^\d{2,4}\./, "");
  return { kind: "next", text: line(tr("휴식"), amount), dose: doseOf(started), tip: [lastDose, lastDates].filter(Boolean).join(" · ") };
}

// 오늘 투여 중 + 3일 안에 시작할 Cycle 모으기 (모든 탭의 케이지 대상)
function collectToday(cages, byCage, doxRows) {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const on = [], soon = [];
  cages.forEach((c) => {
    const ids = schedIdsOf(c);
    if (!ids.length || c.done) return;
    const labels = new Set((byCage[c.id] || []).map((m) => normTarget(m.label)));
    (doxRows || []).filter((r) => ids.includes(r.sched_id)).forEach((r) => {
      const k = normTarget(r.target);
      if (k && !labels.has(k) && !isCageWide(r.target, c.label)) return;   // 이 케이지에 없는 마우스의 Cycle은 제외
      const sp = cycleSpan(r.dates); if (!sp) return;
      const who = (r.target || "").trim() || tr("전체");
      if (t >= sp.a && t <= sp.b) {
        const day = Math.round((t - sp.a) / 86400000) + 1;
        const len = Math.round((sp.b - sp.a) / 86400000) + 1;
        on.push({ key: c.id + r.id, text: `${c.label} · ${who} ${tr("{d}/{l}일", { d: day, l: len })}${r.dose ? ` · ${r.dose}` : ""}` });
      } else {
        const diff = Math.round((sp.a - t) / 86400000);
        if (diff > 0 && diff <= 3)
          soon.push({ key: c.id + r.id, diff,
            text: `${c.label} · ${who} ${sp.a.getMonth() + 1}/${sp.a.getDate()} (${diff === 1 ? tr("내일") : tr("{n}일 후", { n: diff })})${r.dose ? ` · ${r.dose}` : ""}` });
      }
    });
  });
  soon.sort((a, b) => a.diff - b.diff);
  return { on, soon };
}

// 페이지 맨 위 여백의 흐르는 알림 띠 (없으면 숨김 · 마우스를 올리면 멈춤)
function Ticker({ cages, byCage, doxRows }) {
  const { on, soon } = collectToday(cages, byCage, doxRows);
  if (!on.length && !soon.length) return null;

  const seq = (
    <span className="ticker-seq">
      {on.length > 0 && <span className="ticker-h on">{tr("● 오늘 투여")}</span>}
      {on.map((x) => <span key={x.key} className="ticker-item on">{x.text}</span>)}
      {soon.length > 0 && <span className="ticker-h">{tr("○ 곧 시작")}</span>}
      {soon.map((x) => <span key={x.key} className="ticker-item">{x.text}</span>)}
    </span>
  );
  // 글자 수에 비례해 속도 조절 (짧으면 너무 빨리 돌지 않게 최소 22초)
  const chars = [...on, ...soon].reduce((n, x) => n + x.text.length, 0);
  const dur = Math.max(22, Math.round(chars * 0.35));

  return (
    <div className="ticker" role="status" aria-label={tr("오늘 투여 알림")}>
      <div className="ticker-track" style={{ animationDuration: `${dur}s` }}>
        {seq}
        <span aria-hidden="true">{seq}</span>
      </div>
    </div>
  );
}

// 주간 현황(월~일): 자동(Cycle 시작·종료, 3주 된 baby) + 직접 입력한 기록
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fromYmd = (v) => { const m = String(v || "").match(/(\d{4})-(\d{2})-(\d{2})/); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
// 몇 년 몇 주차 (월요일 시작 · 그 주 목요일이 속한 해 기준, ISO 방식)
const weekNo = (ws) => {
  const th = new Date(ws); th.setDate(ws.getDate() + 3);
  const jan1 = new Date(th.getFullYear(), 0, 1);
  return { y: th.getFullYear() % 100, w: Math.floor((th - jan1) / 86400000 / 7) + 1 };
};
const dayLabel = (d) => `${d.getMonth() + 1}/${d.getDate()} (${weekdayShort(d.getDay())})`;

function collectWeek(cages, byCage, doxRows, scheds, todos) {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const ws = new Date(t); ws.setDate(t.getDate() - ((t.getDay() + 6) % 7));   // 이번 주 월요일
  const we = new Date(ws); we.setDate(ws.getDate() + 6);                       // 일요일
  const inWeek = (d) => d && d >= ws && d <= we;
  const items = [];
  cages.forEach((c) => {
    if (c.done) return;
    const mm = byCage[c.id] || [];
    // Cycle 시작·종료
    const ids = schedIdsOf(c);
    const labels = new Set(mm.map((m) => normTarget(m.label)));
    (doxRows || []).filter((r) => ids.includes(r.sched_id)).forEach((r) => {
      const k = normTarget(r.target);
      if (k && !labels.has(k) && !isCageWide(r.target, c.label)) return;
      const sp = cycleSpan(r.dates); if (!sp) return;
      const kind = (scheds || []).find((x) => x.id === r.sched_id)?.kind || "DOX";
      const who = (r.target || "").trim() && !isCageWide(r.target, c.label) ? ` · ${r.target.trim()}` : "";
      const dose = r.dose ? ` · ${r.dose}` : "";
      if (inWeek(sp.a)) items.push({ key: "s" + c.id + r.id, d: sp.a, tag: kind, text: `${c.label}${who} ${tr("{k} 시작", { k: kind })}${dose}` });
      if (inWeek(sp.b) && sp.b.getTime() !== sp.a.getTime())
        items.push({ key: "e" + c.id + r.id, d: sp.b, tag: kind, text: `${c.label}${who} ${tr("{k} 종료", { k: kind })}` });
    });
    // baby 3주 → Genotyping (이미 지났는데 그대로면 계속 표시)
    mm.forEach((m) => {
      if (!(m.label || "").trim().toUpperCase().startsWith("BABY")) return;
      const b = parseDob(m.dob); if (!b) return;
      const d = new Date(b); d.setDate(b.getDate() + 21);
      if (d <= we) items.push({ key: "b" + m.id, d, tag: "Genotyping", late: d < ws, text: `${c.label} ${tr("baby 3주 (DOB {d})", { d: m.dob })}` });
    });
  });
  // 직접 입력: 이번 주 것 + 지난 주까지 체크 안 된 것
  (todos || []).forEach((x) => {
    const d = fromYmd(x.day); if (!d) return;
    if (inWeek(d) || (d < ws && !x.done))
      items.push({ key: "t" + x.id, d, tag: tr("기록"), late: d < ws, todo: x, text: x.text });
  });
  items.sort((a, b) => (a.d - b.d) || (a.todo ? 1 : 0) - (b.todo ? 1 : 0));
  return { ws, we, items };
}

function WeekPanel({ cages, byCage, doxRows, scheds, todos, todoOps, canEdit, me }) {
  const { ws, we, items } = collectWeek(cages, byCage, doxRows, scheds, todos);
  const [day, setDay] = useState(() => ymd(new Date()));
  const [text, setText] = useState("");
  const add = async () => {
    const v = text.trim(); if (!v || !day) return;
    setText("");
    await todoOps.add({ day, text: v, done: false }, me, `기록 ${v}`);
  };
  return (
    <div className="panel logs">
      <h3>{tr("{y}년 {w}주차 주간 현황", weekNo(ws))} <span className="week-range">{dayLabel(ws)} ~ {dayLabel(we)}</span></h3>
      {items.length === 0 ? <p className="muted">{tr("이번 주 기록이 없어요.")}</p> :
        items.map((x) => (
          <div key={x.key} className={"logrow" + (x.todo?.done ? " todo-done" : "")}>
            <span className={"lwho mono" + (x.late ? " late" : "")}>{dayLabel(x.d)}</span>
            <span className="lact">{x.tag}</span>
            <span className="ltar">{x.text}</span>
            {x.todo && (
              <span className="todo-act">
                <input type="checkbox" checked={!!x.todo.done} disabled={!canEdit}
                  onChange={() => todoOps.update(x.todo.id, { done: !x.todo.done }, me, `기록 ${x.todo.text}`)} />
                {canEdit && (
                  <button className="iconbtn danger" title={tr("삭제")}
                    onClick={() => todoOps.remove(x.todo.id, me, `기록 ${x.todo.text}`)}><Trash2 size={13} /></button>
                )}
              </span>
            )}
          </div>
        ))}
      {canEdit && (
        <div className="todo-add">
          <input className="in" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
          <input className="in" value={text} placeholder={tr("기록 입력")} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && add()} />
          <button className="btn btn-p" onClick={add} disabled={!text.trim()}><Plus size={15} /> {tr("추가")}</button>
        </div>
      )}
    </div>
  );
}

// 완료된 대상 한 줄 요약 (onToggle 이 있으면 눌러서 펼침)
function DoneLine({ target, items, open, onToggle, kind }) {
  const { doses, range } = doneSummary(items, kind);
  const Tag = onToggle ? "button" : "div";
  return (
    <Tag className={"cdone" + (onToggle ? " click" : "")} onClick={onToggle}>
      <CheckCircle2 size={14} className="cdone-ic" />
      <b>{target || tr("케이지 전체")}</b>
      <span className="cdone-t">{tr("완료")}</span>
      <span className="cdone-s">{doses}{range ? ` · ${range}` : ""}</span>
      {onToggle && (open ? <ChevronUp size={14} className="cdone-chev" /> : <ChevronDown size={14} className="cdone-chev" />)}
    </Tag>
  );
}

function CageSched({ cage, schedId, scheds, cycles, ops, me }) {
  const canEdit = useContext(EditCtx);
  const [open, setOpen] = useState(false);
  const sched = scheds.find((x) => x.id === schedId);
  if (!sched) return null;

  const mine = cycles.filter((r) => r.sched_id === sched.id);
  const sorted = [...mine].sort(byDate);
  const done = mine.filter((r) => r.status === "완료").length;
  const cur = sorted.find((r) => r.status === "진행중");
  const next = sorted.find((r) => r.status === "예정");

  return (
    <div className="csched">
      <button className="csched-bar" onClick={() => setOpen((v) => !v)}>
        <span className="csched-kind">{sched.kind}</span>
        <b>{sched.name}</b>
        <span className="csched-sum">
          {isAllDone(mine) && !hasTargets(mine)
            ? `${tr("완료")} · ${doneSummary(sorted, sched.kind).doses}`
            : <>{tr("완료")} {done}/{mine.length}{cur ? ` · ${tr("진행 중")} ${cur.dates}` : next ? ` · ${tr("다음")} ${next.dates}` : ""}</>}
        </span>
        {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
      </button>
      {open && (
        <div className="csched-list">
          {mine.length === 0 && <p className="muted" style={{ margin: "6px 2px" }}>{tr("등록된 Cycle이 없어요.")}</p>}
          {groupCycles(mine).map((grp) => isAllDone(grp.items) ? (
            <div key={grp.target || "_all"} className="cgroup">
              <DoneLine target={grp.target} items={grp.items} kind={sched.kind} />
            </div>
          ) : (
            <div key={grp.target || "_all"} className="cgroup">
              {hasTargets(mine) && (
                <div className="cgroup-h">{grp.target || tr("케이지 전체")}<span>{grp.items.length}</span></div>
              )}
              {grp.items.map((r) => (
                <div key={r.id} className="csched-row">
                  <StatusBadge value={r.status} disabled={!canEdit}
                    onChange={(st) => ops.update(r.id, { status: st }, me, `${sched.name} ${r.cycle} → ${st}`)} />
                  <span className="csched-cycle">{r.cycle}</span>
                  <span className="mono csched-date">{r.dates}</span>
                  {r.dose && <span className="sched-dose">{r.dose}</span>}
                  {r.note && <span className="sched-note">{r.note}</span>}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// 스케줄 관리: 목록 · 회차 편집 · 케이지 배정
function SchedLibrary({ me, scheds, schedOps, cycles, cycleOps, cages, cageOps, onClose }) {
  const canEdit = useContext(EditCtx);
  const confirm = useConfirm();
  const askText = usePrompt();
  const [expand, setExpand] = useState(null);
  const [f, setF] = useState({ target: "", cycle: "", dates: "", dose: "", note: "" });
  const [edit, setEdit] = useState(null);
  const [ef, setEf] = useState({ target: "", cycle: "", dates: "", dose: "" });
  const [rename, setRename] = useState(null);
  const [openDone, setOpenDone] = useState({});
  const [rf, setRf] = useState({ name: "", kind: "DOX" });
  const [showDoneSched, setShowDoneSched] = useState(false);
  useScrollLock(true);

  // 스케줄 진행 상태: 진행 중 / 예정 / 완료 (오늘 날짜 + Cycle 상태 기준)
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const stateOf = (sc) => {
    const mine = cycles.filter((r) => r.sched_id === sc.id);
    if (!mine.length) return "plan";
    const spans = mine.map((r) => cycleSpan(r.dates));
    if (mine.every((r, i) => r.status === "완료" || (spans[i] && spans[i].b < today))) return "done";
    if (mine.some((r, i) => r.status === "완료" || r.status === "진행중" || (spans[i] && spans[i].a <= today))) return "run";
    return "plan";
  };
  const byName = (a, b) => String(a.name || "").localeCompare(String(b.name || ""), undefined, { numeric: true });
  const byState = { run: [], plan: [], done: [] };
  [...scheds].sort(byName).forEach((sc) => byState[stateOf(sc)].push(sc));
  const SECTIONS = [{ key: "run", label: "진행 중" }, { key: "plan", label: "예정" }, { key: "done", label: "완료" }];

  const addSched = async () => {
    const name = await askText({ title: tr("새 투여 스케줄"), body: tr("스케줄 이름을 입력하세요."), placeholder: tr("예: DOX 0.15mg 3일 사이클"), okText: tr("만들기") });
    if (name) await schedOps.add({ name, kind: "DOX" }, me, `스케줄 ${name} 생성`);
  };

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal lib-modal" role="dialog" aria-modal="true">
        <div className="lib-modal-head">
          <CalendarDays size={17} />
          <b>{tr("투여 스케줄")}</b>
          <span className="dox-sum">{tr("{n}개 · 해당하는 케이지에 배정", { n: scheds.length })}</span>
          <button className="iconbtn" onClick={onClose}><X size={17} /></button>
        </div>
        <div className="lib-modal-body">
          {scheds.length === 0 && <p className="muted" style={{ padding: "10px 2px" }}>{tr("등록된 스케줄이 없어요.")}</p>}
          {SECTIONS.map((sec) => {
            const list = byState[sec.key];
            if (!list.length) return null;
            const folded = sec.key === "done" && !showDoneSched;   // 완료는 기본 접힘
            return (
            <div key={sec.key} className="lib-sec">
              {sec.key === "done" ? (
                <button className="lib-sec-h click" onClick={() => setShowDoneSched((v) => !v)}>
                  {tr(sec.label)}<span>{list.length}</span>{folded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                </button>
              ) : (
                <div className={"lib-sec-h" + (sec.key === "run" ? " run" : "")}>{tr(sec.label)}<span>{list.length}</span></div>
              )}
            {!folded && list.map((sc) => {
            const mine = cycles.filter((r) => r.sched_id === sc.id);
            const applied = cages.filter((c) => schedIdsOf(c).includes(sc.id));
            const on = expand === sc.id;
            return (
              <div key={sc.id} className="lib-item">
                {rename === sc.id ? (
                  <div className="lib-head" onClick={(e) => e.stopPropagation()}>
                    <select className="in" style={{ maxWidth: 96 }} value={rf.kind}
                      onChange={(e) => setRf({ ...rf, kind: e.target.value })}>
                      {["DOX", "TAM", "기타"].map((k) => <option key={k} value={k}>{tr(k)}</option>)}
                    </select>
                    <input className="in" autoFocus value={rf.name} placeholder={tr("스케줄 이름")}
                      onChange={(e) => setRf({ ...rf, name: e.target.value })}
                      onKeyDown={async (e) => {
                        if (e.key === "Escape") setRename(null);
                        if (e.key === "Enter" && rf.name.trim()) {
                          await schedOps.update(sc.id, { name: rf.name.trim(), kind: rf.kind }, me, `스케줄 ${rf.name} 수정`);
                          setRename(null);
                        }
                      }} />
                    <button className="btn btn-s" onClick={() => setRename(null)}><X size={14} /></button>
                    <button className="btn btn-p" disabled={!rf.name.trim()}
                      onClick={async () => {
                        await schedOps.update(sc.id, { name: rf.name.trim(), kind: rf.kind }, me, `스케줄 ${rf.name} 수정`);
                        setRename(null);
                      }}><Check size={14} /> {tr("저장")}</button>
                  </div>
                ) : (
                <div className="lib-head" onClick={() => setExpand(on ? null : sc.id)}>
                  <span className="csched-kind">{sc.kind}</span>
                  <b>{sc.name}</b>
                  <span className="dox-sum">{schedAmount(mine, sc.kind)}</span>
                  {/* 배정된 케이지는 숫자와 헷갈리지 않게 칩으로 */}
                  {applied.length ? (
                    <span className="lib-applied">
                      {applied.slice(0, 3).map((c) => <span key={c.id} className="lib-cchip">{c.label}</span>)}
                      {applied.length > 3 && <span className="lib-more">{tr("외 {n}", { n: applied.length - 3 })}</span>}
                    </span>
                  ) : <span className="lib-none">{tr("배정된 케이지 없음")}</span>}
                  {canEdit && (
                    <span className="lib-act">
                      <button className="iconbtn" title={tr("이름 수정")}
                        onClick={(e) => { e.stopPropagation(); setRename(sc.id); setRf({ name: sc.name || "", kind: sc.kind || "DOX" }); }}>
                        <Pencil size={14} /></button>
                      <button className="iconbtn danger" title={tr("스케줄 삭제")}
                        onClick={async (e) => {
                          e.stopPropagation();
                          const ok = await confirm({ title: tr("스케줄을 삭제할까요?"), body: tr("{name} · Cycle {n}건이 함께 삭제됩니다.", { name: sc.name, n: mine.length }) });
                          if (ok) await schedOps.remove(sc.id, me, `스케줄 ${sc.name} 삭제`);
                        }}><Trash2 size={14} /></button>
                    </span>
                  )}
                  {on ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                </div>
                )}

                {on && (
                  <div className="lib-body">
                    <div className="lib-sub">Cycle</div>
                    {groupCycles(mine).map((grp) => {
                      const gk = sc.id + ":" + (grp.target || "_all");
                      const folded = isAllDone(grp.items) && !openDone[gk];
                      return (
                      <div key={grp.target || "_all"} className="cgroup">
                        {isAllDone(grp.items) ? (
                          <DoneLine target={grp.target} items={grp.items} kind={sc.kind} open={!folded}
                            onToggle={() => setOpenDone((o) => ({ ...o, [gk]: !o[gk] }))} />
                        ) : hasTargets(mine) && (
                          <div className="cgroup-h">{grp.target || tr("케이지 전체")}<span>{grp.items.length}</span></div>
                        )}
                    {!folded && grp.items.map((r) => (
                      edit === r.id ? (
                        <div key={r.id} className="sched-form">
                          <input className="in" style={{ maxWidth: 76 }} value={ef.target}
                            placeholder={tr("대상")} onChange={(e) => setEf({ ...ef, target: e.target.value })} />
                          <input className="in" style={{ maxWidth: 96 }} value={ef.cycle} autoFocus
                            placeholder={tr("1차")} onChange={(e) => setEf({ ...ef, cycle: e.target.value })} />
                          <input className="in" style={{ maxWidth: 160 }} value={ef.dates}
                            placeholder="26.09.08~10" onChange={(e) => setEf({ ...ef, dates: e.target.value })} />
                          <input className="in" style={{ maxWidth: 104 }} value={ef.dose}
                            placeholder="0.15mg" onChange={(e) => setEf({ ...ef, dose: e.target.value })} />
                          <button className="btn btn-s" onClick={() => setEdit(null)}><X size={14} /></button>
                          <button className="btn btn-p" onClick={async () => {
                            await cycleOps.update(r.id, {
                              target: ef.target.trim(),
                              cycle: ef.cycle.trim(), dates: ef.dates.trim(), dose: ef.dose.trim(),
                            }, me, `${sc.name} ${ef.cycle} 수정`);
                            setEdit(null);
                          }}><Check size={14} /> {tr("저장")}</button>
                        </div>
                      ) : (
                        <div key={r.id} className="csched-row">
                          <StatusBadge value={r.status} disabled={!canEdit}
                            onChange={(st) => cycleOps.update(r.id, { status: st }, me, `${sc.name} ${r.cycle} → ${st}`)} />
                          <span className="csched-cycle">{r.cycle}</span>
                          <span className="mono csched-date">{r.dates}</span>
                          {r.dose && <span className="sched-dose">{r.dose}</span>}
                          {canEdit && (
                            <span className="csched-act">
                              <button className="iconbtn" title={tr("수정")}
                                onClick={() => { setEdit(r.id); setEf({ target: r.target || "", cycle: r.cycle || "", dates: r.dates || "", dose: r.dose || "" }); }}>
                                <Pencil size={13} /></button>
                              <button className="iconbtn danger" title={tr("삭제")}
                                onClick={() => cycleOps.remove(r.id, me, `${sc.name} ${r.cycle} 삭제`)}><Trash2 size={13} /></button>
                            </span>
                          )}
                        </div>
                      )
                    ))}
                      </div>
                      );
                    })}
                    {canEdit && (
                      <>
                        <div className="lib-sub">{tr("Cycle 자동 생성")}</div>
                        <CycleGen sched={sc}
                          countFor={(t) => mine.filter((r) => (r.target || "").trim() === t).length}
                          onCreate={async (rows) => {
                            for (const r of rows) await cycleOps.add({ ...r, sched_id: sc.id }, me, `${sc.name} Cycle 자동 생성`);
                          }} />
                        <div className="lib-sub">{tr("직접 추가")}</div>
                      </>
                    )}

                    {canEdit && (
                      <div className="sched-form">
                        <input className="in" style={{ maxWidth: 76 }} placeholder={tr("대상")} value={f.target}
                          onChange={(e) => setF({ ...f, target: e.target.value })} />
                        <input className="in" style={{ maxWidth: 88 }} placeholder={tr("1차")} value={f.cycle}
                          onChange={(e) => setF({ ...f, cycle: e.target.value })} />
                        <input className="in" style={{ maxWidth: 160 }} placeholder="26.09.08~10" value={f.dates}
                          onChange={(e) => setF({ ...f, dates: e.target.value })} />
                        <input className="in" style={{ maxWidth: 104 }} placeholder="0.15mg" value={f.dose}
                          onChange={(e) => setF({ ...f, dose: e.target.value })} />
                        <button className="btn btn-p" disabled={!f.dates.trim() && !f.cycle.trim()}
                          onClick={async () => {
                            const t = f.target.trim();
                            const n = mine.filter((r) => (r.target || "").trim() === t).length + 1;
                            await cycleOps.add({
                              sched_id: sc.id, target: t, cycle: f.cycle.trim() || `${n}차`,
                              dates: f.dates.trim(), dose: f.dose.trim(), note: f.note.trim(),
                              status: "예정", sort: n,
                            }, me, `${sc.name} Cycle 추가`);
                            setF({ target: t, cycle: "", dates: "", dose: "", note: "" });
                          }}><Plus size={14} /> {tr("Cycle 추가")}</button>
                      </div>
                    )}

                    {canEdit && (
                      <>
                        <div className="lib-sub">{tr("적용 케이지")}</div>
                        {GROUPS.map((g) => {
                          const inTab = cages.filter((c) => c.grp === g.key);
                          if (!inTab.length) return null;
                          return (
                            <div key={g.key} className="lib-cg">
                              <div className="lib-cg-t">{g.label}</div>
                              <div className="lib-cages">
                                {inTab.map((c) => {
                                  const checked = schedIdsOf(c).includes(sc.id);
                                  return (
                                    <label key={c.id} className={"lib-cage" + (checked ? " on" : "")}>
                                      <input type="checkbox" checked={checked}
                                        onChange={() => {
                                          const cur = schedIdsOf(c);
                                          const next = checked ? cur.filter((x) => x !== sc.id) : [...cur, sc.id];
                                          return cageOps.update(c.id, { sched_ids: next, sched_id: next[0] || null }, me,
                                          `케이지 ${c.label} · ${sc.name} ${checked ? "해제" : "배정"}`);
                                        }} />
                                      {c.label}
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
            </div>
            );
          })}
          {canEdit && <button className="sched-add" onClick={addSched}><Plus size={14} /> {tr("새 스케줄")}</button>}
        </div>
      </div>
    </div>
  );
}

function CageCard({ cage, mice, ops, cageOps, me, q, dragCage, doxRows, doxOps, scheds, doseCol }) {
  const confirm = useConfirm();
  const canEdit = useContext(EditCtx);
  const deleteCage = async () => {
    const ok = await confirm({
      title: tr("케이지를 삭제할까요?"),
      body: tr("{c} · 소속 mouse {n}마리가 함께 삭제됩니다.", { c: cage.label, n: mice.length }),
    });
    if (ok) await cageOps.remove(cage.id, me, `케이지 ${cage.label}`);
    return ok;
  };
  const [open, setOpen] = useState(!cage.done);
  const [editing, setEditing] = useState(null); // id | 'new'
  const [editCage, setEditCage] = useState(false);
  const [tagMenu, setTagMenu] = useState(null);
  const [memo, setMemo] = useState(null);   // {type:"cage"} | {type:"mouse", m}
  const tagBtnRef = useRef(null);
  const [drag, setDrag] = useState(null); // {idx,dx,dy,mode,overIdx,side}
  const dragRef = useRef(null);
  const [cf, setCf] = useState({ label: cage.label, note: cage.note || "", type: cage.type, grp: cage.grp });
  const t = CAGE_TYPES[cage.type] || CAGE_TYPES.other;

  const list = useMemo(() => {
    const s = q ? q.toLowerCase() : "";
    const base = s
      ? mice.filter((m) => [m.label, m.g1, m.g2, m.g3, m.dob, m.note].join(" ").toLowerCase().includes(s))
      : mice;
    // 순서: 일반 마우스 → Prep 완료 마우스 → baby (각 묶음 안의 순서는 그대로)
    const isBabyM = (m) => (m.label || "").trim().toUpperCase().startsWith("BABY");
    const ord = SORT_BY_DOB ? sortByDob : (x) => x;
    return [
      ...ord(base.filter((m) => !isBabyM(m) && !m.prep)),
      ...ord(base.filter((m) => !isBabyM(m) && m.prep)),
      ...ord(base.filter(isBabyM)),
    ];
  }, [mice, q]);

  const counts = useMemo(() => {
    let male = 0, female = 0, baby = 0, prep = 0, total = 0;
    mice.forEach((m) => {
      if (m.prep) { prep++; return; }            // Prep 완료는 남은 마우스 수에서 제외
      const L = (m.label || "").toUpperCase();
      if (L.startsWith("BABY")) { baby++; return; }
      total++;
      if (L.startsWith("M")) male++;
      else if (L.startsWith("F")) female++;
    });
    return { male, female, baby, prep, total };
  }, [mice]);

  const confirmDelete = async (mouse) => {
    const ok = await confirm({
      title: tr("Mouse를 삭제할까요?"),
      body: `${cage.label} · ${mouse.label || tr("이름 없음")}`,
    });
    if (ok) await ops.remove(mouse.id, me, `${cage.label} / ${mouse.label}`);
    return ok;
  };

  // 행 아무 곳이나 잡아서: 위아래로 옮기면 순서 변경 / 멀리 던지면 삭제
  const onGrab = (e, idx) => {
    if (e.button === 1 || e.button === 2) return;
    if (e.target.closest("button,input,select,textarea,a")) return;
    const touch = e.pointerType === "touch" || window.matchMedia("(hover: none)").matches;
    if (touch) return;   // 모바일은 표 가로 스크롤 우선 (삭제는 휴지통 버튼으로)
    const st = { idx, x: e.clientX, y: e.clientY, active: false, mode: "move",
      overIdx: null, side: "above", touch };
    dragRef.current = st;

    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.classList.remove("dragging-row");
      setDrag(null);
    };

    const move = (ev) => {
      const d = dragRef.current; if (!d) return;
      const dx = ev.clientX - d.x, dy = ev.clientY - d.y;
      if (!d.active) {
        if (d.touch) {
          // 모바일: 세로로 움직이면 페이지 스크롤에 양보, 가로일 때만 시작
          if (Math.abs(dy) > Math.abs(dx)) { dragRef.current = null; cleanup(); return; }
          if (Math.abs(dx) < 14) return;
        } else if (Math.hypot(dx, dy) < 8) return;
        d.active = true;
        document.body.classList.add("dragging-row");
      }
      ev.preventDefault();
      // 모바일은 항상 '스와이프 삭제'
      const far = d.touch
        ? Math.abs(dx) > 96 || isOutsidePanel(ev.clientX, ev.clientY)
        : isOutsidePanel(ev.clientX, ev.clientY) || Math.abs(dx) > 150;
      d.mode = d.touch ? "delete" : (far ? "delete" : "move");
      d.overIdx = null;
      if (!d.touch && !far && !SORT_BY_DOB) {
        const el = document.elementFromPoint(ev.clientX, ev.clientY);
        const tr = el && el.closest("tr[data-row]");
        if (tr && tr.dataset.cage === cage.id) {
          const ti = Number(tr.dataset.row);
          const r = tr.getBoundingClientRect();
          d.overIdx = ti;
          d.side = ev.clientY < r.top + r.height / 2 ? "above" : "below";
        }
      }
      d.lastDx = dx; d.wasOutside = isOutsidePanel(ev.clientX, ev.clientY);
      setDrag({ idx: d.idx, dx, dy: d.touch ? 0 : dy, mode: d.mode, overIdx: d.overIdx, side: d.side, armed: far });
    };

    const up = async () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const d = dragRef.current; dragRef.current = null;
      document.body.classList.remove("dragging-row");
      if (!d || !d.active) { setDrag(null); return; }
      lastDragEnd = Date.now();

      if (d.mode === "delete") {
        const dx = d.lastDx || 0;
        const armed = d.touch
          ? Math.abs(dx) > 96 || d.wasOutside
          : true;
        setDrag(null);
        if (armed) await confirmDelete(list[d.idx]);
        return;
      }
      if (d.overIdx != null && d.overIdx !== d.idx) {
        const from = d.idx;
        let to = d.side === "below" ? d.overIdx + 1 : d.overIdx;
        if (from < to) to -= 1;
        setDrag(null);
        if (from !== to) { await persistOrder(list, from, to, "mc_mice"); await ops.reload(); }
        return;
      }
      setDrag(null);
    };

    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
  };

  // 훅 호출이 모두 끝난 뒤에 조건부 렌더링
  if (q && list.length === 0) return null;

  return (
    <div style={tagStyle(cage.tags)}
      className={"cage" + (cage.done ? " done" : "") + (asTags(cage.tags).length ? " tagged" : "") + (dragCage?.isDragging ? " dragging" : "") +
      (dragCage?.isOver ? (dragCage.side === "above" ? " drop-above" : " drop-below") : "")}
      onDragOver={dragCage?.onDragOver} onDrop={dragCage?.onDrop} onDragLeave={dragCage?.onDragLeave}>
      <div className="cage-head">
        {canEdit && (
          <span className="handle" title={tr("드래그해서 케이지 순서 변경")}
            draggable onDragStart={dragCage?.onDragStart} onDragEnd={dragCage?.onDragEnd}><GripVertical size={15} /></span>
        )}
        <span className="ctype" style={{ background: t.color }}>{tr(t.label)}</span>
        {editCage ? (
          <div className="cage-edit">
            <input className="in" value={cf.label} onChange={(e) => setCf({ ...cf, label: e.target.value })} />
            <input className="in wide" value={cf.note} onChange={(e) => setCf({ ...cf, note: e.target.value })} placeholder={tr("비고 (CNT Cage 1 등)")} />
            <select className="in" value={cf.type} onChange={(e) => setCf({ ...cf, type: e.target.value })}>
              {Object.keys(CAGE_TYPES).map((k) => <option key={k} value={k}>{tr(CAGE_TYPES[k].label)}</option>)}
            </select>
            <select className="in" title={tr("탭 (다른 탭으로 옮기기)")} value={cf.grp} onChange={(e) => setCf({ ...cf, grp: e.target.value })}>
              {GROUPS.map((g) => <option key={g.key} value={g.key}>{tr("{g} 탭", { g: g.label })}</option>)}
            </select>
            <button className="btn btn-s" onClick={() => setEditCage(false)}><X size={14} /></button>
            <button className="btn btn-p" onClick={async () => {
              const moved = cf.grp !== cage.grp ? ` → ${GROUPS.find((g) => g.key === cf.grp)?.label || cf.grp} 탭` : "";
              await cageOps.update(cage.id, cf, me, `케이지 ${cf.label}${moved}`); setEditCage(false);
            }}><Check size={14} /></button>
          </div>
        ) : (
          <>
            <h3 className="cage-title">{cage.label}</h3>
            {cage.note && <span className="cage-note">{cage.note}</span>}
            <span className="cage-counts">
              ♂{counts.male} · ♀{counts.female}{counts.baby ? " · baby O" : ""} · {tr("총")} {counts.total}
              {counts.prep ? ` · Prep ${counts.prep}` : ""}
            </span>
            <span className="cage-status">
              {asTags(cage.tags).map((k) => {
                const t = tagInfo(k); if (!t) return null;
                return <span key={k} className="tag-badge" style={{ color: t.color, background: t.bg }}>{tr(t.label)}</span>;
              })}
              {cage.done && <span className="done-badge"><CheckCircle2 size={12} /> {tr("완료")}</span>}
            </span>
            <span className="cage-actions">
              {(canEdit || cage.memo) && (
                <button className={"iconbtn" + (cage.memo ? " memo-on" : "")}
                  title={cage.memo ? tr("케이지 메모") : tr("케이지 메모 추가")} onClick={() => setMemo({ type: "cage" })}>
                  <StickyNote size={14} />
                </button>
              )}
              {canEdit && (
                <span className="tagmenu-wrap">
                  <button ref={tagBtnRef} className={"iconbtn" + (asTags(cage.tags).length ? " on" : "")}
                    title={tr("실험 상태 선택")}
                    onClick={() => {
                      if (tagMenu) return setTagMenu(null);
                      const r = tagBtnRef.current.getBoundingClientRect();
                      const H = 230;
                      const below = window.innerHeight - r.bottom > H + 12;
                      setTagMenu({ top: below ? r.bottom + 8 : r.top - H - 8, left: Math.max(12, r.right - 186) });
                    }}>
                    <FlaskConical size={14} />
                  </button>
                  {tagMenu && createPortal(
                    <>
                      <div className="menu-back" onClick={() => setTagMenu(null)} />
                      <div className="tagmenu fixed" style={{ top: tagMenu.top, left: tagMenu.left }}>
                        <div className="tagmenu-t">{tr("실험 상태")}</div>
                        {EXP_TAGS.map((t) => {
                          const on = asTags(cage.tags).includes(t.key);
                          return (
                            <button key={t.key} className={"tagmenu-item" + (on ? " on" : "")}
                              onClick={() => {
                                const cur = asTags(cage.tags);
                                const next = on ? cur.filter((x) => x !== t.key) : [...cur, t.key];
                                cageOps.update(cage.id, { tags: next }, me,
                                  `케이지 ${cage.label} · ${t.label} ${on ? "해제" : "설정"}`);
                              }}>
                              <span className="tagmenu-dot" style={{ background: t.color }} />
                              {tr(t.label)}
                              {on && <Check size={14} className="tagmenu-check" />}
                            </button>
                          );
                        })}
                      </div>
                    </>, document.body)}
                </span>
              )}
              {canEdit && (
                <button className="iconbtn" title={cage.done ? tr("완료 취소") : tr("실험 완료로 표시")}
                  onClick={() => cageOps.update(cage.id, { done: !cage.done, done_at: cage.done ? null : new Date().toISOString() },
                    me, `케이지 ${cage.label} ${cage.done ? "완료 취소" : "실험 완료"}`)}>
                  {cage.done ? <RotateCcw size={14} /> : <CheckCircle2 size={14} />}
                </button>
              )}
              {canEdit && <>
                <button className="iconbtn" title={tr("케이지 수정")} onClick={() => setEditCage(true)}><Pencil size={14} /></button>
                <button className="iconbtn danger" title={tr("케이지 삭제")} onClick={deleteCage}><Trash2 size={14} /></button>
              </>}
              <button className="iconbtn" onClick={() => setOpen((v) => !v)}>{open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</button>
            </span>
          </>
        )}
      </div>

      {open && (
        <div className="tscroll"><table className="mtable">
          <thead>
            <tr>
              <th className="c" style={{ width: doseCol ? "14%" : "16%" }}>Mouse</th>
              <th className="c" style={{ width: doseCol ? "12%" : "14%" }}>{cage.g1_label || "G1"}</th>
              <th className="c" style={{ width: doseCol ? "12%" : "14%" }}>{cage.g2_label || "G2"}</th>
              <th className="c" style={{ width: doseCol ? "12%" : "14%" }}>{cage.g3_label || "G3"}</th>
              <th className="c">DOB</th>
              {doseCol && <th className="c" style={{ width: "22%" }}>{tr("투여")}</th>}
              <th style={{ width: "72px" }}></th>
            </tr>
          </thead>
          <tbody>
            {list.map((m, idx) => {
              if (editing === m.id) {
                return <MouseForm key={m.id} init={m} cage={cage} cols={doseCol ? 7 : 6} onCancel={() => setEditing(null)}
                  onSave={async (f) => { await ops.update(m.id, f, me, `${cage.label} / ${f.label}`); setEditing(null); }} />;
              }
              const w = ageWeeks(m.dob);
              const isBaby = (m.label || "").toUpperCase().startsWith("BABY");
              const canDrag = !q;
              return (
                <MouseRow key={m.id} m={m} idx={idx} cage={cage} ops={ops} me={me} canDrag={canDrag}
                  isBaby={isBaby} w={w} drag={drag} onGrab={onGrab}
                  setEditing={setEditing} confirmDelete={confirmDelete} doseCol={doseCol}
                  onMemo={(mm) => setMemo({ type: "mouse", m: mm })}
                  doses={(() => {
                    const ids = schedIdsOf(cage);
                    if (!ids.length || !m.label) return [];
                    const key = normTarget(m.label);
                    // baby는 케이지 전체 Cycle에서 제외 (직접 대상으로 지정한 Cycle만 표시)
                    const babyRow = (m.label || "").trim().toUpperCase().startsWith("BABY");
                    const byKind = new Map();   // 같은 종류(DOX끼리)는 Cycle을 이어서 합산
                    ids.forEach((id) => {
                      const sc = (scheds || []).find((x) => x.id === id);
                      const cyc = (doxRows || []).filter((r) => r.sched_id === id);
                      // 직접 지정된 Cycle이 있으면 그것, 없으면 케이지 전체 Cycle
                      const own = cyc.filter((r) => normTarget(r.target) === key);
                      const items = own.length ? own : (babyRow ? [] : cyc.filter((r) => isCageWide(r.target, cage.label)));
                      if (!items.length) return;
                      const k = isTamKind(sc?.kind) ? "TAM" : String(sc?.kind || "DOX").trim().toUpperCase();
                      if (!byKind.has(k)) byKind.set(k, { kind: sc?.kind, items: [] });
                      byKind.get(k).items.push(...items);
                    });
                    return [...byKind.values()].map((g) => doseToday(g.items, g.kind)).filter(Boolean);
                  })()} />
              );
            })}
            {editing === "new" && (
              <MouseForm cage={cage} cols={doseCol ? 7 : 6} onCancel={() => setEditing(null)}
                onSave={async (f) => { await ops.add({ ...f, cage_id: cage.id, sort: mice.length + 1 }, me, `${cage.label} / ${f.label}`); setEditing(null); }} />
            )}
          </tbody>
        </table></div>
      )}

      {open && canEdit && editing !== "new" && (
        <button className="add-row" onClick={() => setEditing("new")}><Plus size={14} /> {tr("Mouse 추가")}</button>
      )}

      {open && schedIdsOf(cage)
        .map((id) => (scheds || []).find((x) => x.id === id)).filter(Boolean)
        .sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), undefined, { numeric: true }))
        .map((sc) => <CageSched key={sc.id} cage={cage} schedId={sc.id} scheds={scheds} cycles={doxRows} ops={doxOps} me={me} />)}

      {memo && (memo.type === "cage" ? (
        <MemoModal title={`${cage.label} ${tr("메모")}`} sub={tr("케이지")} value={cage.memo} canEdit={canEdit}
          onSave={({ text }) => cageOps.update(cage.id, { memo: text }, me, `케이지 ${cage.label} 메모`)}
          onClose={() => setMemo(null)} />
      ) : (
        <MemoModal title={`${memo.m.label} ${tr("메모")}`} sub={cage.label} value={memo.m.note}
          weight={memo.m.weight} withWeight canEdit={canEdit}
          onSave={({ text, weight }) => ops.update(memo.m.id, { note: text, weight }, me, `${cage.label} / ${memo.m.label} 메모`)}
          onClose={() => setMemo(null)} />
      ))}
    </div>
  );
}

/* ---------------- DOX schedule ---------------- */
/* ---------------- app ---------------- */
/* 3주 넘은 baby 알림 팝업 */
function BabyAlert({ list, onClose }) {
  useScrollLock(true);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal intro" role="dialog" aria-modal="true">
        <h3 className="modal-title">{tr("Genotyping 확인 필요")}</h3>
        <p className="modal-body">{tr("3주가 지났는데 아직 baby로 표시된 마우스가 있어요")}</p>
        <ul className="intro-list">
          {list.map((b) => (
            <li key={b.id}><b>{b.cage}</b> ({b.tab}) - DOB {b.dob} · {tr("{n}주", { n: b.w.toFixed(1) })}</li>
          ))}
        </ul>
        <div className="modal-actions">
          <button className="btn btn-p" style={{ flex: 1 }} onClick={onClose}>{tr("확인")}</button>
        </div>
      </div>
    </div>
  );
}

function AppInner() {
  const [grp, setGrp] = useState("chd8");
  const [q, setQ] = useState("");
  const me = "";
  const [showLog, setShowLog] = useState(false);
  const [cDrag, setCDrag] = useState(null);
  const [cOver, setCOver] = useState(null);
  const [cSide, setCSide] = useState("above");
  const askText = usePrompt();
  const [showDone, setShowDone] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [schedOpen, setSchedOpen] = useState(false);
  const [intro, setIntro] = useState(() => shouldShowIntro());
  const [lang, setLangState] = useState(getLang);
  const changeLang = (v) => { saveLang(v); setLangState(v); };
  const [babyAlertOff, setBabyAlertOff] = useState(false);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 10000); return () => clearInterval(t); }, []);
  const people = usePresence(readChatName(), canEdit);
  useEffect(() => {
    if (!hasConfig) return;
    supabase.auth.getSession().then(({ data }) => setCanEdit(!!data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, sess) => setCanEdit(!!sess));
    return () => sub.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    document.body.classList.toggle("can-edit", canEdit);
  }, [canEdit]);
  const toggleEdit = async () => {
    if (canEdit) { await supabase.auth.signOut(); return; }
    const pw = await askText({ title: tr("편집 모드"), body: tr("관리자 비밀번호를 입력하세요."), placeholder: tr("비밀번호"), okText: tr("확인"), password: true });
    if (!pw) return;
    const { error } = await supabase.auth.signInWithPassword({ email: OWNER_EMAIL, password: pw });
    if (error) alert(tr("비밀번호가 올바르지 않아요."));
  };
  const [ageUnit, setAgeUnit] = useState(() => {
    const v = (() => { try { return localStorage.getItem(AGE_KEY); } catch { return null; } })();
    return AGE_UNITS.includes(v) ? v : "m";
  });
  const cycleAge = () => setAgeUnit((u) => {
    const next = AGE_UNITS[(AGE_UNITS.indexOf(u) + 1) % AGE_UNITS.length];
    try { localStorage.setItem(AGE_KEY, next); } catch { /* noop */ }
    return next;
  });
  const [cages, cageOps] = useTable("mc_cages", ["grp", "sort"]);
  const [mice, ops] = useTable("mc_mice", ["cage_id", "sort"]);
  const [doxRows, doxOps] = useTable("mc_dox", ["sort"]);
  const [scheds, schedOps] = useTable("mc_sched", ["created_at"]);
  const [todos, todoOps] = useTable("mc_todo", ["day"]);


  if (!hasConfig) {
    return <div className="cfg"><h1>{tr("환경 변수가 필요해요")}</h1>
      <pre>{`VITE_SUPABASE_URL=https://xxxx.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...`}</pre></div>;
  }

  const allG = cages.filter((c) => c.grp === grp);
  const doneCages = allG.filter((c) => c.done);
  const gCages = allG.filter((c) => !c.done);
  const byCage = {};
  mice.forEach((m) => { (byCage[m.cage_id] = byCage[m.cage_id] || []).push(m); });
  const totalMice = gCages.reduce((n, c) => n + (byCage[c.id]?.length || 0), 0);
  const tabDoseCol = allG.some((c) => {
    const ids = schedIdsOf(c);
    if (!ids.length) return false;
    const cyc = doxRows.filter((r) => ids.includes(r.sched_id));
    const mm = byCage[c.id] || [];
    if (cyc.some((r) => isCageWide(r.target, c.label)) && mm.length) return true;   // 케이지 전체 Cycle
    const keys = new Set(cyc.map((r) => normTarget(r.target)).filter(Boolean));
    return mm.some((m) => keys.has(normTarget(m.label)));
  });
  // 3주가 넘었는데 아직 baby로 남아 있는 마우스 (genotyping 필요) — 완료된 케이지는 제외
  const overdueBabies = cages.filter((c) => !c.done).flatMap((c) =>
    (byCage[c.id] || [])
      .filter((m) => (m.label || "").trim().toUpperCase().startsWith("BABY") && (ageWeeks(m.dob) ?? 0) >= 3)
      .map((m) => ({ id: m.id, cage: c.label, tab: GROUPS.find((g) => g.key === c.grp)?.label || "", dob: m.dob, w: ageWeeks(m.dob) })));

  const addCage = async () => {
    const label = await askText({
      title: tr("새 케이지 추가"),
      body: tr("케이지 이름을 입력하세요."),
      placeholder: tr("예: 15, GL7, IHC-14"),
      okText: tr("추가"),
    });
    if (!label) return;
    // 유전자형 열 이름은 같은 탭의 마지막 케이지를 따라감 (Dox 탭이 비어 있으면 GFAP 탭 것을 사용)
    const proto = gCages[gCages.length - 1] || (grp === "dox" ? cages.filter((c) => c.grp === "gfap").slice(-1)[0] : undefined);
    await cageOps.add({
      grp, label, type: grp === "behavior" ? "ihc" : grp === "dox" ? "dox" : "mating", note: "",
      g1_label: proto?.g1_label || "", g2_label: proto?.g2_label || "", g3_label: proto?.g3_label || "",
      sort: gCages.length + 1,
    }, me, `케이지 ${label}`);
  };

  return (
    <AgeUnitCtx.Provider value={{ unit: ageUnit, cycle: cycleAge }}>
    <EditCtx.Provider value={canEdit}>
    <Ticker cages={cages} byCage={byCage} doxRows={doxRows} />
    <div className="app">
      <header className="top">
        <div className="wrap top-in">
          <div>
            <h1>Mouse Management</h1>
            <p className="sub">Mouse Cage & Mouse list (LIVE UPDATE)</p>
          </div>
          <div className="who">
            <span className="clock" title={tr("현재 시각")}>
              {now.toLocaleDateString(LOCALE[lang], { month: "long", day: "numeric" })}
              {" ("}{weekdayShort(now.getDay())}{") "}
              {now.toLocaleTimeString(LOCALE[lang], { hour: "numeric", minute: "2-digit", hour12: true })}
            </span>
            <span className={"presence" + (people.length ? "" : " off")}
              title={people.length ? people.map((p) => p.name + (p.editor ? ` (${tr("편집 중")})` : "")).join(", ") : tr("실시간 연결 중")}>
              <span className="dot-live" /> <Users size={13} />
              {people.length ? tr("{n}명 접속", { n: people.length }) : tr("연결 중")}
            </span>
            <label className="lang-sel" title="Language">
              <Globe size={13} />
              <select value={lang} onChange={(e) => changeLang(e.target.value)}>
                <option value="ko">한국어</option>
                <option value="en">English</option>
                <option value="zh">中文</option>
              </select>
            </label>
            <button className={"btn " + (canEdit ? "btn-p" : "btn-s")} onClick={toggleEdit}>
              {canEdit ? <><Unlock size={14} /> {tr("편집 중")}</> : <><Lock size={14} /> {tr("편집")}</>}
            </button>
            <button className="btn btn-s" onClick={() => setShowLog((v) => !v)}><ListTodo size={14} /> {tr("주간 현황")}</button>
          </div>
        </div>
      </header>


      {showLog && (
        <div className="wrap">
          <WeekPanel cages={cages} byCage={byCage} doxRows={doxRows} scheds={scheds}
            todos={todos} todoOps={todoOps} canEdit={canEdit} me={me} />
        </div>
      )}

      <nav className="tabs"><div className="wrap tabs-in">
        {GROUPS.map((g) => {
          const Icon = g.icon;
          const n = cages.filter((c) => c.grp === g.key).length;
          return (
            <button key={g.key} className={"tab" + (grp === g.key ? " on" : "")} onClick={() => setGrp(g.key)}>
              <Icon size={15} /> {g.label} <span className="tcount">{n}</span>
            </button>
          );
        })}
      </div></nav>

      <main className="wrap">
        <div className="toolbar">
          <div className="search">
            <Search size={15} />
            <input className="in" value={q} onChange={(e) => setQ(e.target.value)}
              placeholder={tr("Mouse · 유전자형 · DOB 검색 (예: HM, IHC-x)")} />
            {q && <button className="iconbtn" onClick={() => setQ("")}><X size={14} /></button>}
          </div>
          <button className="tool-icon" data-tip="Treatment Schedule"
            aria-label="Treatment Schedule" onClick={() => setSchedOpen(true)}>
            <CalendarDays size={17} />
          </button>
          <span className="stat">
            {tr("케이지")} {gCages.length} · Mouse {totalMice}
            {EXP_TAGS.map((t) => {
              const n = gCages.filter((c) => asTags(c.tags).includes(t.key)).length;
              return n ? ` · ${tr(t.label)} ${n}` : "";
            }).join("")}
            {doneCages.length > 0 && ` · ${tr("완료")} ${doneCages.length}`}
          </span>
          {canEdit && <button className="btn btn-p" onClick={addCage}><Plus size={15} /> {tr("케이지 추가")}</button>}
        </div>



        {cageOps.loading ? <p className="muted">{tr("불러오는 중…")}</p> :
          gCages.length === 0 ? <p className="muted">{tr("케이지가 없어요.")}</p> :
            (q && !gCages.some((c) => (byCage[c.id] || []).some((m) =>
              [m.label, m.g1, m.g2, m.g3, m.dob, m.note].join(" ").toLowerCase().includes(q.toLowerCase())))) ? (
              <div className="empty">
                <p className="empty-t">{tr("‘{q}’ 검색 결과가 없어요", { q })}</p>
                <p className="muted">{tr("ex. HM, DOB 등을 검색하세요")}</p>
                <button className="btn btn-s" style={{ marginTop: 12 }} onClick={() => setQ("")}>{tr("검색 지우기")}</button>
              </div>
            ) :
            gCages.map((c, i) => (
              <CageCard key={c.id} cage={c} mice={byCage[c.id] || []} ops={ops} cageOps={cageOps} me={me} q={q} doxRows={doxRows} doxOps={doxOps} scheds={scheds} doseCol={tabDoseCol}
                dragCage={{
                  isDragging: cDrag === i,
                  isOver: cOver === i && cDrag !== i,
                  side: cSide,
                  onDragStart: () => setCDrag(i),
                  onDragEnd: () => { setCDrag(null); setCOver(null); },
                  onDragOver: (e) => {
                    if (q || cDrag === null) return;
                    e.preventDefault();
                    const r = e.currentTarget.getBoundingClientRect();
                    setCSide(e.clientY < r.top + r.height / 2 ? "above" : "below");
                    setCOver(i);
                  },
                  onDragLeave: () => setCOver((v) => (v === i ? null : v)),
                  onDrop: async (e) => {
                    e.preventDefault();
                    if (q || cDrag === null || cDrag === i) { setCDrag(null); setCOver(null); return; }
                    const from = cDrag;
                    let to = cSide === "below" ? i + 1 : i;
                    if (from < to) to -= 1;
                    setCDrag(null); setCOver(null);
                    if (from === to) return;
                    await persistOrder(gCages, from, to, "mc_cages");
                    await cageOps.reload();
                  },
                }} />
            ))}
        {doneCages.length > 0 && !q && (
          <div className="done-section">
            <button className="collapse-bar" onClick={() => setShowDone((v) => !v)}>
              {showDone ? <ChevronUp size={16} /> : <ChevronDown size={16} />} {tr("완료된 실험 {n}건", { n: doneCages.length })} {showDone ? tr("숨기기") : tr("보기")}
            </button>
            {showDone && doneCages.map((c) => (
              <CageCard key={c.id} cage={c} mice={byCage[c.id] || []} ops={ops} cageOps={cageOps} me={me} q={q} doxRows={doxRows} doxOps={doxOps} scheds={scheds} doseCol={tabDoseCol} />
            ))}
          </div>
        )}
      </main>

      <footer className="foot"><div className="wrap">
       {tr("마우스 관리 현황 웹사이트 made by DY")}
      </div></footer>
      {schedOpen && (
        <SchedLibrary me={me} scheds={scheds} schedOps={schedOps} cycles={doxRows}
          cycleOps={doxOps} cages={cages} cageOps={cageOps} onClose={() => setSchedOpen(false)} />
      )}
      {intro && <IntroModal onClose={() => setIntro(false)} />}
      {!intro && !babyAlertOff && overdueBabies.length > 0 && (
        <BabyAlert list={overdueBabies} onClose={() => setBabyAlertOff(true)} />
      )}
      {chatOpen
        ? <ChatPanel onClose={() => setChatOpen(false)} askName={askText} />
        : <button className="chat-fab" title={tr("참여자 대화")} onClick={() => setChatOpen(true)}>
            <MessageCircle size={22} />
          </button>}
    </div>
    </EditCtx.Provider>
    </AgeUnitCtx.Provider>
  );
}

export default function App() {
  return <ConfirmProvider><AppInner /></ConfirmProvider>;
}

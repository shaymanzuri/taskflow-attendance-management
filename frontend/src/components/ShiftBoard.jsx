import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../services/api.js";
import { fmtDay, todayStr } from "../services/format.js";

const MIN_MIN = 6 * 60; // מינימום משמרת
const MAX_MIN = 6 * 60; // מקסימום משמרת

// בוקר / צהריים / ערב לפי שעת ההתחלה
export function periodOf(start) {
  const h = Number((start || "00:00").slice(0, 2));
  return h < 12 ? "בוקר" : h < 17 ? "צהריים" : "ערב";
}
const addMinutes = (t, n) => {
  const total = mins(t) + n;
  if (total > 1440) return "";
  const v = total === 1440 ? 0 : total;
  return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
};
function ShiftText({ start, end }) {
  return (
    <>
      <span className="t">
        {start} - {end}
      </span>
      <span className="sl">/</span>
      <span className="per">{periodOf(start)}</span>
    </>
  );
}
const WEEKDAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

const addDays = (ymd, n) =>
  new Date(Date.parse(ymd + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const sundayOf = (ymd) => addDays(ymd, -new Date(Date.parse(ymd + "T00:00:00Z")).getUTCDay());

const mins = (t) => {
  if (!t) return null;
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
// "00:00" כשעת סיום = חצות בסוף היום
const lengthOf = (start, end) => {
  const s = mins(start);
  let e = mins(end);
  if (s == null || e == null) return null;
  if (e === 0) e = 1440;
  return e - s;
};
const fmtLen = (n) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;

export default function ShiftBoard({ user }) {
  const commander = user.role === "commander";
  const today = todayStr();
  const [weekStart, setWeekStart] = useState(sundayOf(today));
  const [shifts, setShifts] = useState([]);
  const [error, setError] = useState("");

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);

  const load = useCallback(
    () =>
      (commander ? api.allShifts(days[0], days[6]) : api.myShifts(days[0], days[6]))
        .then((rows) => {
          setShifts(rows);
          setError("");
        })
        .catch((e) => setError(e.message)),
    [days, commander]
  );
  useEffect(() => {
    load();
  }, [load]);

  const byDay = useMemo(() => {
    const map = {};
    for (const s of shifts) (map[s.date] ||= []).push(s);
    return map;
  }, [shifts]);

  const isCurrentWeek = weekStart === sundayOf(today);

  return (
    <aside className="shift-board" aria-label="לוח משמרות">
      <div className="shift-head">
        <h2>לוח משמרות</h2>
        <div className="shift-nav">
          <button className="btn small" onClick={() => setWeekStart(addDays(weekStart, -7))} aria-label="שבוע קודם">
            ›
          </button>
          <button className="btn small" onClick={() => setWeekStart(addDays(weekStart, 7))} aria-label="שבוע הבא">
            ‹
          </button>
          {!isCurrentWeek && (
            <button className="btn small ghost" onClick={() => setWeekStart(sundayOf(today))}>
              השבוע
            </button>
          )}
        </div>
      </div>
      <p className="muted shift-sub">
        {fmtDay(days[0])} – {fmtDay(days[6])}
        {!commander && " · משמרת היא 6 שעות. בחר שעת התחלה."}
      </p>

      {error && <p className="error" role="alert">{error}</p>}

      <div className="shift-list">
        {days.map((date, i) =>
          commander ? (
            <CommanderDay key={date} date={date} label={WEEKDAYS[i]} today={today} list={byDay[date] || []} />
          ) : (
            <SoldierDay
              key={date}
              date={date}
              label={WEEKDAYS[i]}
              today={today}
              mine={(byDay[date] || [])[0]}
              onChanged={load}
              onError={setError}
            />
          )
        )}
      </div>
    </aside>
  );
}

function DayLabel({ date, label, today }) {
  return (
    <div className={`shift-day ${date === today ? "today" : ""}`}>
      <strong>{label}</strong>
      <small>
        {date.slice(8)}/{date.slice(5, 7)}
      </small>
    </div>
  );
}

function CommanderDay({ date, label, today, list }) {
  return (
    <div className={`shift-row ${list.length ? "has" : ""}`}>
      <DayLabel date={date} label={label} today={today} />
      {list.length === 0 ? (
        <span className="muted">אין רישומים</span>
      ) : (
        <div className="shift-names">
          {list.map((x) => (
            <span key={x.id} className="shift-person">
              <span>{x.user_name}</span>
              <ShiftText start={x.start} end={x.end} />
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function SoldierDay({ date, label, today, mine, onChanged, onError }) {
  const [start, setStart] = useState(mine?.start || "");
  const [end, setEnd] = useState(mine?.end || "");
  const [busy, setBusy] = useState(false);
  const past = date < today;

  useEffect(() => {
    setStart(mine?.start || "");
    setEnd(mine?.end || "");
  }, [mine?.start, mine?.end]);

  const len = lengthOf(start, end);
  const invalid = len != null && (len < MIN_MIN || len > MAX_MIN);
  const dirty = start !== (mine?.start || "") || end !== (mine?.end === "24:00" ? "00:00" : mine?.end || "");
  const canSave = !!start && !!end && !invalid && !busy && dirty;

  async function run(fn) {
    setBusy(true);
    onError("");
    try {
      await fn();
      await onChanged();
    } catch (e) {
      onError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`shift-row ${mine ? "has" : ""}`}>
      <DayLabel date={date} label={label} today={today} />
      <div className="shift-edit">
        <input
          type="time"
          value={start}
          onChange={(e) => {
            const v = e.target.value;
            setStart(v);
            if (v) setEnd(addMinutes(v, MIN_MIN)); // סיום אוטומטי 6 שעות אחרי ההתחלה
          }}
          aria-label={`${label} משעה`}
          disabled={past || busy}
        />
        <span className="sep">עד</span>
        <input
          type="time"
          value={end === "24:00" ? "00:00" : end}
          onChange={(e) => setEnd(e.target.value)}
          aria-label={`${label} עד שעה`}
          disabled={past || busy}
        />
        {len != null && (
          <span className={`shift-len ${invalid ? "bad" : ""}`}>
            {invalid
              ? len <= 0
                ? "סיום לפני התחלה"
                : len < MIN_MIN
                ? `פחות מ-6 שעות (${fmtLen(len)})`
                : `מעל 6 שעות (${fmtLen(len)})`
              : `${fmtLen(len)} שעות`}
          </span>
        )}
        {mine && !dirty && (
          <span className="shift-saved">
            <ShiftText start={mine.start} end={mine.end} />
          </span>
        )}
        {!past && (
          <span className="shift-actions">
            <button className="btn small primary" disabled={!canSave} onClick={() => run(() => api.setShift(date, start, end))}>
              {mine ? "עדכן" : "שמור"}
            </button>
            {mine && (
              <button className="btn small ghost" disabled={busy} onClick={() => run(() => api.deleteShift(mine.id))}>
                בטל
              </button>
            )}
          </span>
        )}
      </div>
    </div>
  );
}

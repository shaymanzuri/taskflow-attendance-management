import { useCallback, useEffect, useState } from "react";
import { api } from "../services/api.js";
import Avatar from "./Avatar.jsx";
import {
  ATT_STATUSES,
  statusLabel,
  TZ,
  fmtDate,
  fmtDateSpan,
  crossesMidnight,
  fmtTime,
  duration,
  toLocalInput,
  toDateInput,
  downloadCsv,
} from "../services/format.js";

export default function Attendance({ user }) {
  return user.role === "commander" ? <CommanderAttendance /> : <UserAttendance />;
}

function useNow() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/* ------------------------------------------------------------ חייל */
function UserAttendance() {
  const [data, setData] = useState({ open: null, records: [], base_allowed: true });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("base");
  useNow(); // רענון שנייה-שנייה של משך השהייה

  const load = useCallback(
    () => api.myAttendance().then(setData).catch((e) => setError(e.message)),
    []
  );
  useEffect(() => {
    load();
  }, [load]);

  async function toggle() {
    setBusy(true);
    setError("");
    try {
      if (data.open) await api.checkOut();
      else await api.checkIn(chosen);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function pickStatus(id) {
    if (!data.open) return setStatus(id);
    setBusy(true);
    setError("");
    try {
      await api.changeStatus(id);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const present = !!data.open;
  const baseOk = data.base_allowed !== false;
  // ממכשיר שאינו מורשה לא אפשר לבחור "בבסיס" (השרת גם אוכף זאת)
  const chosen = present ? data.open.status : !baseOk && status === "base" ? "duty_out" : status;

  return (
    <section>
      <div className="punch-panel">
        <img src="/emblem.png" alt="סמל היחידה" className="emblem hero-emblem" />

        <p className="status-line">
          {present
            ? `נכנסת בשעה ${fmtTime(data.open.check_in)} · ${duration(data.open.check_in)} שעות · ${statusLabel(data.open.status)}`
            : "אינך רשום כנוכח"}
        </p>

        <label className="status-select">
          <span>היכן אתה נמצא</span>
          <select
            value={chosen}
            disabled={busy}
            onChange={(e) => pickStatus(e.target.value)}
          >
            {ATT_STATUSES.map((st) => (
              <option key={st.id} value={st.id} disabled={st.id === "base" && !baseOk}>
                {st.label}
              </option>
            ))}
          </select>
        </label>
        {!baseOk && (
          <p className="muted">
            רישום "בבסיס" אפשרי רק ממחשבי היחידה. ממכשיר זה אפשר לבחור סטטוס אחר.
          </p>
        )}

        <button
          className={`punch ${present ? "out" : "in"}`}
          onClick={toggle}
          disabled={busy}
        >
          {present ? "רישום יציאה" : "רישום כניסה"}
        </button>
        {error && <p className="error" role="alert">{error}</p>}
      </div>

      <h2>ההיסטוריה שלי</h2>
      {data.records.length === 0 ? (
        <p className="empty">עדיין אין רישומים. לחץ על "רישום כניסה" כדי להתחיל.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>תאריך</th>
                <th>כניסה</th>
                <th>יציאה</th>
                <th>משך</th>
                <th>סטטוס</th>
              </tr>
            </thead>
            <tbody>
              {data.records.map((r) => (
                <tr key={r.id}>
                  <td>
                    <span dir="ltr" className="date-span">{fmtDateSpan(r.check_in, r.check_out)}</span>
                  </td>
                  <td>{fmtTime(r.check_in)}</td>
                  <td>
                    {r.check_out ? fmtTime(r.check_out) : <em>עדיין רשום</em>}
                    {r.auto_closed && <div className="pill red small-pill">יציאה אוטומטית - כנראה נשכח</div>}
                  </td>
                  <td>{duration(r.check_in, r.check_out)}</td>
                  <td>{statusLabel(r.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ----------------------------------------------------------- מפקד */
function CommanderAttendance() {
  const [view, setView] = useState("now");
  return (
    <section>
      <div className="subtabs" role="tablist">
        <button
          role="tab"
          aria-selected={view === "now"}
          className={view === "now" ? "active" : ""}
          onClick={() => setView("now")}
        >
          מי בבסיס
        </button>
        <button
          role="tab"
          aria-selected={view === "report"}
          className={view === "report" ? "active" : ""}
          onClick={() => setView("report")}
        >
          דוח נוכחות
        </button>
      </div>
      {view === "now" ? <NowBoard /> : <Report />}
    </section>
  );
}

function NowBoard() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(
    () => api.attendanceNow().then(setRows).catch((e) => setError(e.message)),
    []
  );
  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  async function closeStuck(r) {
    if (
      !window.confirm(
        `לסגור עכשיו את הנוכחות של ${r.full_name}?\nהוא רשום כנכנס כבר ${r.hours_open} שעות ברצף. אם לא תסגור ידנית, המערכת תסגור זאת אוטומטית לבד אחרי 12 שעות.`
      )
    )
      return;
    setBusyId(r.attendance_id);
    setError("");
    try {
      await api.forceCheckout(r.attendance_id);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusyId(null);
    }
  }

  if (error) return <p className="error">{error}</p>;
  if (!rows) return <p className="muted">טוען…</p>;
  if (rows.length === 0)
    return <p className="empty">אין עדיין חיילים במערכת. הוסף אותם בלשונית "חיילים".</p>;

  const present = rows.filter((r) => r.present).length;
  const stuck = rows.filter((r) => r.stuck);

  return (
    <>
      <div className="count-line">
        <strong>{present}</strong> מתוך <strong>{rows.length}</strong> נמצאים בבסיס
      </div>

      {stuck.length > 0 && (
        <p className="error" role="alert">
          {stuck.length} {stuck.length === 1 ? "חייל רשום" : "חיילים רשומים"} כנוכחים ברצף
          קרוב ל-12 שעות וכנראה שכחו לבצע יציאה. המערכת תסגור זאת אוטומטית, או שאפשר לסגור ידנית עכשיו.
        </p>
      )}

      <div className="soldier-grid">
        {rows.map((r) => {
          // ירוק גם ל"מחוץ לבסיס בתפקיד", אבל הכיתוב נשאר כדי שהמפקד יידע איפה החייל
          const label = r.checked_in
            ? r.present && r.status === "base"
              ? "בבסיס"
              : statusLabel(r.status)
            : "לא נוכח";
          return (
            <article
              key={r.id}
              className={`soldier-card ${r.present ? "present" : "absent"} ${r.stuck ? "stuck" : ""}`}
            >
              <Avatar
                name={r.full_name}
                photo={r.photo}
                size={76}
                ring={r.stuck ? "red" : r.present ? "green" : "red"}
              />
              <strong>{r.full_name}</strong>
              <span className={`pill ${r.present ? "green" : "red"}`}>{label}</span>
              <small className="muted">
                {r.checked_in
                  ? `נכנס בשעה ${fmtTime(r.since)}`
                  : r.last_check_out
                  ? `יציאה אחרונה ${fmtDate(r.last_check_out)} ${fmtTime(r.last_check_out)}`
                  : "עדיין לא נרשמה נוכחות"}
              </small>
              <small className="muted">משימות פתוחות: {r.open_tasks}</small>
              {r.stuck && (
                <>
                  <span className="pill red">רשום {r.hours_open} שעות ברצף - ייסגר אוטומטית בקרוב</span>
                  <button
                    className="btn small danger"
                    disabled={busyId === r.attendance_id}
                    onClick={() => closeStuck(r)}
                  >
                    סגירה עכשיו (לא לחכות)
                  </button>
                </>
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}

function Report() {
  const today = new Date();
  const weekAgo = new Date(Date.now() - 6 * 86400000);
  const [from, setFrom] = useState(toDateInput(weekAgo));
  const [to, setTo] = useState(toDateInput(today));
  const [userId, setUserId] = useState("");
  const [users, setUsers] = useState([]);
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.users().then((u) => setUsers(u.filter((x) => x.role === "user")));
  }, []);

  const load = useCallback(() => {
    if (!from || !to) return;
    setError("");
    const start = new Date(from + "T00:00:00");
    const end = new Date(to + "T00:00:00");
    end.setDate(end.getDate() + 1);
    api
      .attendanceReport({ start: start.toISOString(), end: end.toISOString(), user_id: userId })
      .then(setRows)
      .catch((e) => setError(e.message));
  }, [from, to, userId]);
  useEffect(() => {
    load();
  }, [load]);

  async function removeRecord(r) {
    const reason = window.prompt(
      `מחיקת רישום הנוכחות של ${r.full_name} (${fmtDateSpan(r.check_in, r.check_out)} ${fmtTime(r.check_in)}).\nהפעולה אינה הפיכה. סיבה למחיקה (חובה, נשמרת ביומן):`
    );
    if (reason === null) return;
    if (!reason.trim()) {
      setError("חובה לציין סיבה למחיקה");
      return;
    }
    setError("");
    try {
      await api.deleteAttendance(r.id, reason.trim());
      setEditing(null);
      load();
    } catch (e) {
      setError(e.message);
    }
  }

  function exportCsv() {
    downloadCsv(`attendance_${from}_${to}.csv`, [
      ["שם", "תאריך", "כניסה", "יציאה", "משך", "סטטוס", "הערה"],
      ...rows.map((r) => [
        r.full_name,
        fmtDateSpan(r.check_in, r.check_out),
        fmtTime(r.check_in),
        r.check_out ? fmtTime(r.check_out) : "",
        r.check_out ? duration(r.check_in, r.check_out) : "",
        statusLabel(r.status),
        r.auto_closed ? "כנראה נשכחה יציאה - נסגר אוטומטית" : "",
      ]),
    ]);
  }

  return (
    <>
      <div className="filters">
        <label>
          מתאריך
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          עד תאריך
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <label>
          חייל
          <select value={userId} onChange={(e) => setUserId(e.target.value)}>
            <option value="">כולם</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.full_name}
              </option>
            ))}
          </select>
        </label>
        <button className="btn" onClick={exportCsv} disabled={!rows || rows.length === 0}>
          ייצוא לאקסל
        </button>
      </div>

      {error && <p className="error">{error}</p>}
      {!rows ? (
        <p className="muted">טוען…</p>
      ) : rows.length === 0 ? (
        <p className="empty">אין רישומים בטווח שנבחר.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>שם / פעולות</th>
                <th>תאריך</th>
                <th>כניסה</th>
                <th>יציאה</th>
                <th>משך</th>
                <th>סטטוס</th>
                <th>הערה</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) =>
                editing === r.id ? (
                  <EditRow
                    key={r.id}
                    rec={r}
                    onCancel={() => setEditing(null)}
                    onDelete={() => removeRecord(r)}
                    onSaved={() => {
                      setEditing(null);
                      load();
                    }}
                  />
                ) : (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.full_name}</strong>
                      <div className="row-actions">
                        <button className="btn small ghost" onClick={() => setEditing(r.id)}>
                          תיקון
                        </button>
                        <button className="btn small danger" onClick={() => removeRecord(r)}>
                          מחיקה
                        </button>
                      </div>
                    </td>
                    <td>
                      <span dir="ltr" className="date-span">{fmtDateSpan(r.check_in, r.check_out)}</span>
                      {crossesMidnight(r.check_in, r.check_out) && (
                        <div>
                          <span className="pill small-pill night-pill">גלש ליום הבא</span>
                        </div>
                      )}
                    </td>
                    <td>{fmtTime(r.check_in)}</td>
                    <td>{r.check_out ? fmtTime(r.check_out) : <em>עדיין רשום</em>}</td>
                    <td>{duration(r.check_in, r.check_out)}</td>
                    <td>{statusLabel(r.status)}</td>
                    <td>
                      {r.auto_closed && (
                        <span className="pill red small-pill">כנראה נשכחה יציאה</span>
                      )}
                    </td>
                  </tr>
                )
              )}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function EditRow({ rec, onCancel, onSaved, onDelete }) {
  const [ci, setCi] = useState(toLocalInput(rec.check_in));
  const [co, setCo] = useState(toLocalInput(rec.check_out));
  const [st, setSt] = useState(rec.status || "base");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setError("");
    try {
      await api.editAttendance(rec.id, {
        check_in: new Date(ci).toISOString(),
        check_out: co ? new Date(co).toISOString() : null,
        status: st,
        reason,
      });
      onSaved();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <tr className="editing">
      <td>
        <strong>{rec.full_name}</strong>
      </td>
      <td colSpan={6}>
        <div className="edit-grid">
          <label>
            כניסה
            <input type="datetime-local" value={ci} onChange={(e) => setCi(e.target.value)} />
          </label>
          <label>
            יציאה
            <input type="datetime-local" value={co} onChange={(e) => setCo(e.target.value)} />
          </label>
          <label>
            סטטוס
            <select value={st} onChange={(e) => setSt(e.target.value)}>
              {ATT_STATUSES.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </select>
          </label>
          <label className="wide">
            סיבת התיקון (חובה, נשמרת ביומן)
            <input value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="row-actions">
            <button className="btn primary small" onClick={save} disabled={busy || !reason.trim()}>
              שמירת תיקון
            </button>
            <button className="btn ghost small" onClick={onCancel}>
              ביטול
            </button>
            <button className="btn danger small" onClick={onDelete} disabled={busy}>
              מחיקת הרישום
            </button>
          </div>
        </div>
        {error && <p className="error">{error}</p>}
      </td>
    </tr>
  );
}

import React, { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage, fmtDateTime } from "../../api";
import type { MetaResponse, PipelineTask } from "../../types";

interface PipelineDrawerProps {
  open: boolean;
  onClose: () => void;
  meta: MetaResponse | null;
  onTriggered: () => void;
  showToast: (message: string) => void;
}

type BusyKind = "sync" | "train" | "enrich" | null;

interface Feedback {
  kind: "error" | "info" | "success";
  text: string;
}

export const PipelineDrawer: React.FC<PipelineDrawerProps> = ({
  open,
  onClose,
  meta,
  onTriggered,
  showToast,
}) => {
  const closeRef = useRef<HTMLButtonElement>(null);
  const wasRunning = useRef(false);

  const [status, setStatus] = useState<PipelineTask | null>(meta?.task ?? null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [busy, setBusy] = useState<BusyKind>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  // Sync form
  const [syncScope, setSyncScope] = useState<"all" | "banks" | "lq45">("all");
  const [syncYears, setSyncYears] = useState(5);
  const [tryPublicIdx, setTryPublicIdx] = useState(false);

  // Train form
  const [horizon, setHorizon] = useState(5);
  const [alpha, setAlpha] = useState(0.1);
  const [cpMethod, setCpMethod] = useState<"sliding_cp" | "split_cp">("sliding_cp");
  const [zBlock, setZBlock] = useState(2.0);
  const [ifBlock, setIfBlock] = useState(0.65);
  const [trainWindow, setTrainWindow] = useState(500);
  const [cpWindow, setCpWindow] = useState(250);

  const refreshStatus = useCallback(async () => {
    try {
      const next = await api.getPipelineStatus();
      setStatus(next);
      setStatusError(null);
      if (wasRunning.current && !next.running) {
        onTriggered();
        showToast(next.last_error ? `Pipeline gagal: ${next.last_error}` : next.message || "Pipeline selesai.");
      }
      wasRunning.current = Boolean(next.running);
    } catch (err) {
      setStatusError(errorMessage(err, "Status pipeline tidak dapat dimuat."));
    }
  }, [onTriggered, showToast]);

  useEffect(() => {
    if (!open) return;
    setFeedback(null);
    void refreshStatus();
    const focusTimer = window.setTimeout(() => closeRef.current?.focus(), 30);
    const pollTimer = window.setInterval(() => void refreshStatus(), 2500);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(focusTimer);
      window.clearInterval(pollTimer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose, refreshStatus]);

  const runSync = async () => {
    setBusy("sync");
    setFeedback(null);
    try {
      const res = await api.triggerSync(syncScope, Math.max(1, Math.min(15, syncYears)), tryPublicIdx);
      const text = res.started
        ? `Sinkronisasi dimulai (job ${res.job_id ?? "-"}).`
        : `Sinkronisasi tidak dijalankan ulang (status ${res.status ?? "idempoten"}).`;
      setFeedback({ kind: "success", text });
      showToast(text);
      await refreshStatus();
      onTriggered();
    } catch (err) {
      setFeedback({ kind: "error", text: errorMessage(err, "Gagal memulai sinkronisasi.") });
    } finally {
      setBusy(null);
    }
  };

  const runTrain = async () => {
    setBusy("train");
    setFeedback(null);
    try {
      const res = await api.triggerTrain({
        horizon,
        alpha,
        cp_method: cpMethod,
        z_block: zBlock,
        if_block: ifBlock,
        train_window: trainWindow,
        cp_window: cpWindow,
      });
      const text = res.started
        ? `Pelatihan walk-forward dimulai (job ${res.job_id ?? "-"}).`
        : `Pelatihan tidak dijalankan ulang (status ${res.status ?? "idempoten"}).`;
      setFeedback({ kind: "success", text });
      showToast(text);
      await refreshStatus();
      onTriggered();
    } catch (err) {
      setFeedback({ kind: "error", text: errorMessage(err, "Gagal memulai pelatihan.") });
    } finally {
      setBusy(null);
    }
  };

  const runEnrich = async () => {
    setBusy("enrich");
    setFeedback(null);
    try {
      const res = await api.triggerEnrich();
      const text = res.started
        ? `Enrichment dimulai (job ${res.job_id ?? "-"}).`
        : `Enrichment tidak dijalankan ulang (status ${res.status ?? "idempoten"}).`;
      setFeedback({ kind: "success", text });
      showToast(text);
      await refreshStatus();
      onTriggered();
    } catch (err) {
      setFeedback({ kind: "error", text: errorMessage(err, "Gagal memulai enrichment.") });
    } finally {
      setBusy(null);
    }
  };

  const task = status ?? meta?.task ?? null;
  const progressPct =
    task && task.total > 0 ? Math.min(100, Math.round((task.progress / task.total) * 100)) : task?.running ? 25 : 0;

  return (
    <>
      <div className="drawer-backdrop" hidden={!open} onClick={onClose} aria-hidden="true" />
      <aside
        id="pipeline-drawer"
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pipeline-drawer-title"
        hidden={!open}
      >
        <div className="drawer-head">
          <div>
            <h2 id="pipeline-drawer-title">Pipeline &amp; Model</h2>
            <p>Sinkronisasi data, pelatihan walk-forward, dan enrichment pasar.</p>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="btn btn-icon btn-ghost"
            aria-label="Tutup panel pipeline"
            onClick={onClose}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <line x1="6" y1="6" x2="18" y2="18" />
              <line x1="18" y1="6" x2="6" y2="18" />
            </svg>
          </button>
        </div>

        <div className="drawer-body">
          {feedback && (
            <div className={`alert ${feedback.kind === "error" ? "alert-error" : "alert-success"}`} role="alert">
              <span>{feedback.text}</span>
            </div>
          )}
          {statusError && (
            <div className="alert alert-warn" role="alert">
              <span>{statusError}</span>
            </div>
          )}

          <section className="drawer-section" aria-labelledby="pipe-status-title">
            <h3 id="pipe-status-title">Status tugas aktif</h3>
            {task ? (
              <div className="stack-sm">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <strong style={{ fontSize: 12.5 }}>
                    {task.running
                      ? task.kind === "sync"
                        ? "Sinkronisasi data berjalan"
                        : "Pelatihan model berjalan"
                      : "Tidak ada tugas aktif"}
                  </strong>
                  <span className={`badge ${task.running ? "badge-waspada" : "badge-neutral"}`}>
                    {task.status ?? (task.running ? "running" : "idle")}
                  </span>
                </div>
                <p className="panel-sub" style={{ margin: 0 }}>{task.message || "Belum ada pesan."}</p>
                {task.running && (
                  <>
                    <div className="progress-track" aria-label="Progres tugas">
                      <div className="progress-bar" style={{ width: `${progressPct}%` }} />
                    </div>
                    <span className="mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                      {task.total > 0 ? `${task.progress}/${task.total}` : "menyiapkan..."}
                    </span>
                  </>
                )}
                {task.last_error && <div className="alert alert-error"><span>{task.last_error}</span></div>}
                {task.updated_at && (
                  <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-muted)" }}>
                    Diperbarui {fmtDateTime(task.updated_at)}
                  </span>
                )}
                {task.job_id && (
                  <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-muted)" }}>
                    Job: {task.job_id}
                  </span>
                )}
              </div>
            ) : (
              <p className="panel-sub" style={{ margin: 0 }}>Memuat status pipeline...</p>
            )}
          </section>

          <section className="drawer-section" aria-labelledby="pipe-sync-title">
            <h3 id="pipe-sync-title">Sinkronisasi OHLCV Yahoo Finance</h3>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="pipe-sync-scope">Cakupan sinkronisasi</label>
                <select
                  id="pipe-sync-scope"
                  className="select"
                  value={syncScope}
                  onChange={(e) => setSyncScope(e.target.value as "all" | "banks" | "lq45")}
                >
                  <option value="all">Semua emiten</option>
                  <option value="banks">Bank BEI</option>
                  <option value="lq45">LQ45</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="pipe-sync-years">Jumlah tahun</label>
                <input
                  id="pipe-sync-years"
                  type="number"
                  className="input"
                  min={1}
                  max={15}
                  value={syncYears}
                  onChange={(e) => setSyncYears(Number(e.target.value) || 1)}
                />
              </div>
            </div>
            <label className="checkbox-row" style={{ marginTop: 10 }}>
              <input
                type="checkbox"
                checked={tryPublicIdx}
                onChange={(e) => setTryPublicIdx(e.target.checked)}
              />
              Coba indeks publik (eksperimen)
            </label>
            <div className="form-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void runSync()} disabled={busy !== null}>
                {busy === "sync" ? "Memulai..." : "Mulai sinkronisasi data"}
              </button>
            </div>
            <p className="field-hint" style={{ marginTop: 8 }}>
              Memerlukan token admin. Data disimpan ke SQLite dengan provenance sumber.
            </p>
          </section>

          <section className="drawer-section" aria-labelledby="pipe-train-title">
            <h3 id="pipe-train-title">Pelatihan walk-forward</h3>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="pipe-horizon">Horizon (hari)</label>
                <input
                  id="pipe-horizon"
                  type="number"
                  className="input"
                  min={1}
                  max={20}
                  value={horizon}
                  onChange={(e) => setHorizon(Number(e.target.value) || 1)}
                />
              </div>
              <div className="field">
                <label htmlFor="pipe-alpha">Alpha CP</label>
                <input
                  id="pipe-alpha"
                  type="number"
                  className="input"
                  min={0.01}
                  max={0.5}
                  step={0.01}
                  value={alpha}
                  onChange={(e) => setAlpha(Number(e.target.value) || 0.1)}
                />
              </div>
              <div className="field">
                <label htmlFor="pipe-cp-method">Metode CP</label>
                <select
                  id="pipe-cp-method"
                  className="select"
                  value={cpMethod}
                  onChange={(e) => setCpMethod(e.target.value as "sliding_cp" | "split_cp")}
                >
                  <option value="sliding_cp">Sliding-window adaptive CP</option>
                  <option value="split_cp">Split CP</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="pipe-z-block">Ambang blokir Z-score</label>
                <input
                  id="pipe-z-block"
                  type="number"
                  className="input"
                  min={1}
                  max={6}
                  step={0.1}
                  value={zBlock}
                  onChange={(e) => setZBlock(Number(e.target.value) || 2)}
                />
              </div>
              <div className="field">
                <label htmlFor="pipe-if-block">Ambang blokir Isolation Forest</label>
                <input
                  id="pipe-if-block"
                  type="number"
                  className="input"
                  min={0.2}
                  max={0.99}
                  step={0.05}
                  value={ifBlock}
                  onChange={(e) => setIfBlock(Number(e.target.value) || 0.65)}
                />
              </div>
              <div className="field">
                <label htmlFor="pipe-train-window">Train window</label>
                <input
                  id="pipe-train-window"
                  type="number"
                  className="input"
                  min={100}
                  max={2000}
                  step={50}
                  value={trainWindow}
                  onChange={(e) => setTrainWindow(Number(e.target.value) || 500)}
                />
              </div>
              <div className="field">
                <label htmlFor="pipe-cp-window">CP window</label>
                <input
                  id="pipe-cp-window"
                  type="number"
                  className="input"
                  min={50}
                  max={1000}
                  step={10}
                  value={cpWindow}
                  onChange={(e) => setCpWindow(Number(e.target.value) || 250)}
                />
              </div>
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void runTrain()} disabled={busy !== null}>
                {busy === "train" ? "Memulai..." : "Mulai pelatihan walk-forward"}
              </button>
            </div>
            <p className="field-hint" style={{ marginTop: 8 }}>
              Memerlukan token admin. Training tidak mengubah data historis maupun mengarang hasil.
            </p>
          </section>

          <section className="drawer-section" aria-labelledby="pipe-enrich-title">
            <h3 id="pipe-enrich-title">Enrichment berita, fundamental, dan aksi korporasi</h3>
            <p className="panel-sub" style={{ marginTop: 0 }}>
              Feed live memerlukan kredensial sumber berlisensi. Tanpa kredensial, pipeline tidak mengarang data;
              event manual bertanggal ISO tetap dapat tersimpan dengan provenance.
            </p>
            <div className="form-actions">
              <button type="button" className="btn btn-sm" onClick={() => void runEnrich()} disabled={busy !== null}>
                {busy === "enrich" ? "Memulai..." : "Jalankan enrichment"}
              </button>
            </div>
          </section>
        </div>

        <div className="drawer-foot">
          Esc menutup panel. Perubahan konfigurasi pipeline dicatat di audit log.
        </div>
      </aside>
    </>
  );
};

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { api, fmtIdr, fmtPrice } from "../api";
import type {
  PortfolioEntry,
  PortfolioEntryPayload,
  PortfolioPosition,
  PortfolioResponse,
  QuoteRefreshResponse,
} from "../types";

type QuantityUnit = "shares" | "lots";

interface EntryForm {
  ticker: string;
  quantity: string;
  unit: QuantityUnit;
  entryPrice: string;
  transactionDate: string;
}

function localDateToday(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function emptyForm(): EntryForm {
  return {
    ticker: "",
    quantity: "",
    unit: "shares",
    entryPrice: "",
    transactionDate: localDateToday(),
  };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Permintaan gagal.";
}

function formatFetchedAt(value?: string): string {
  if (!value) return "Waktu pengambilan tidak tersedia";
  const timestamp = new Date(value);
  if (!Number.isFinite(timestamp.getTime())) return "Waktu pengambilan tidak valid";
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(timestamp);
}

function entryPayload(form: EntryForm): PortfolioEntryPayload {
  const common = {
    ticker: form.ticker.trim().toUpperCase(),
    entry_price: Number(form.entryPrice),
    transaction_date: form.transactionDate,
  };
  const quantity = Number(form.quantity);
  return form.unit === "lots"
    ? { ...common, lots: quantity }
    : { ...common, shares: quantity };
}

export function Portfolio() {
  const [portfolio, setPortfolio] = useState<PortfolioResponse | null>(null);
  const [quotes, setQuotes] = useState<Record<string, QuoteRefreshResponse>>({});
  const [form, setForm] = useState<EntryForm>(emptyForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshingQuotes, setRefreshingQuotes] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const refreshQuotes = useCallback(async (positions: PortfolioPosition[]) => {
    setRefreshingQuotes(true);
    const results = await Promise.all(
      positions.map(async (position) => {
        try {
          return [position.ticker, await api.refreshQuote(position.ticker)] as const;
        } catch (error) {
          return [
            position.ticker,
            { ok: false, ticker: position.ticker, error: errorText(error) },
          ] as const;
        }
      }),
    );
    setQuotes(Object.fromEntries(results));
    setRefreshingQuotes(false);
  }, []);

  const loadPortfolio = useCallback(async () => {
    setLoading(true);
    setRequestError(null);
    try {
      const result = await api.getPortfolio();
      setPortfolio(result);
      await refreshQuotes(result.positions);
    } catch (error) {
      setRequestError(errorText(error));
    } finally {
      setLoading(false);
    }
  }, [refreshQuotes]);

  useEffect(() => {
    void loadPortfolio();
  }, [loadPortfolio]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setRequestError(null);
    try {
      const payload = entryPayload(form);
      if (editingId === null) {
        await api.createPortfolioEntry(payload);
      } else {
        await api.updatePortfolioEntry(editingId, payload);
      }
      setForm(emptyForm());
      setEditingId(null);
      await loadPortfolio();
    } catch (error) {
      setRequestError(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  const editEntry = (entry: PortfolioEntry) => {
    setEditingId(entry.id);
    setForm({
      ticker: entry.ticker,
      quantity: String(entry.shares),
      unit: "shares",
      entryPrice: String(entry.entry_price),
      transactionDate: entry.transaction_date,
    });
    setRequestError(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setForm(emptyForm());
    setRequestError(null);
  };

  const deleteEntry = async (entryId: number) => {
    setDeletingId(entryId);
    setRequestError(null);
    try {
      await api.deletePortfolioEntry(entryId);
      await loadPortfolio();
    } catch (error) {
      setRequestError(errorText(error));
    } finally {
      setDeletingId(null);
    }
  };

  const positions = portfolio?.positions ?? [];
  const totalCostBasis = positions.reduce((total, position) => total + position.cost_basis, 0);
  const allQuotesAvailable = positions.length > 0 && positions.every((position) => {
    const quote = quotes[position.ticker];
    return quote?.ok
      && quote.freshness_status !== "stale"
      && typeof quote.price === "number"
      && Number.isFinite(quote.price);
  });
  const totalLastValue = allQuotesAvailable
    ? positions.reduce((total, position) => total + (quotes[position.ticker]?.price ?? 0) * position.shares, 0)
    : null;
  const totalUnrealized = totalLastValue === null ? null : totalLastValue - totalCostBasis;

  return (
    <div className="stack-gap">
      <div className="page-header">
        <div>
          <h1>Portofolio manual</h1>
          <p>Catat transaksi sendiri. Aplikasi tidak terhubung ke broker dan tidak mengirim order.</p>
        </div>
        <button
          type="button"
          className="btn"
          onClick={() => portfolio && void refreshQuotes(portfolio.positions)}
          disabled={!portfolio || refreshingQuotes}
        >
          {refreshingQuotes ? "Memperbarui harga..." : "Perbarui harga terakhir"}
        </button>
      </div>

      <div className="portfolio-disclosure" role="note">
        Harga saat ini berasal dari Yahoo Finance dan tertunda sekitar 15 menit atau EOD.
        Feed live di bawah 5 detik belum aktif; hak display/redistribusi juga belum diverifikasi.
        Nilai dan P&amp;L di bawah memakai harga terakhir yang tersedia, bukan harga live.
      </div>

      {requestError && <div className="calc-error" role="alert">{requestError}</div>}

      <div className="portfolio-summary" aria-label="Ringkasan portofolio">
        <div>
          <span className="muted">Jumlah emiten</span>
          <strong className="mono">{fmtIdr(positions.length)}</strong>
        </div>
        <div>
          <span className="muted">Modal tercatat</span>
          <strong className="mono">{fmtPrice(totalCostBasis)}</strong>
        </div>
        <div>
          <span className="muted">Nilai harga terakhir</span>
          <strong className="mono">{totalLastValue === null ? "Belum lengkap" : fmtPrice(totalLastValue)}</strong>
        </div>
        <div>
          <span className="muted">P&amp;L belum direalisasi</span>
          <strong className={`mono ${totalUnrealized === null ? "" : totalUnrealized >= 0 ? "pos" : "neg"}`}>
            {totalUnrealized === null
              ? "—"
              : `${totalUnrealized >= 0 ? "+" : "−"}${fmtPrice(Math.abs(totalUnrealized))}`}
          </strong>
        </div>
      </div>

      <div className="portfolio-layout">
        <section className="panel" aria-labelledby="portfolio-form-title">
          <div className="panel-head">
            <div>
              <h2 className="panel-title" id="portfolio-form-title">
                {editingId === null ? "Tambah transaksi" : "Ubah transaksi"}
              </h2>
              <p className="panel-sub">Jumlah lot dikonversi menjadi 100 saham per lot.</p>
            </div>
          </div>
          <form className="portfolio-form panel-body" onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="portfolio-ticker">Kode emiten</label>
              <input
                id="portfolio-ticker"
                required
                value={form.ticker}
                onChange={(event) => setForm((current) => ({ ...current, ticker: event.target.value }))}
                placeholder="BBCA"
                autoComplete="off"
              />
            </div>
            <div className="field">
              <label htmlFor="portfolio-unit">Satuan jumlah</label>
              <select
                id="portfolio-unit"
                value={form.unit}
                onChange={(event) => setForm((current) => ({ ...current, unit: event.target.value as QuantityUnit }))}
              >
                <option value="shares">Saham</option>
                <option value="lots">Lot (100 saham)</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="portfolio-quantity">{form.unit === "lots" ? "Jumlah lot" : "Jumlah saham"}</label>
              <input
                id="portfolio-quantity"
                type="number"
                min="1"
                step="1"
                required
                value={form.quantity}
                onChange={(event) => setForm((current) => ({ ...current, quantity: event.target.value }))}
              />
            </div>
            <div className="field">
              <label htmlFor="portfolio-entry-price">Harga beli per saham (Rp)</label>
              <input
                id="portfolio-entry-price"
                type="number"
                min="0.01"
                step="any"
                required
                value={form.entryPrice}
                onChange={(event) => setForm((current) => ({ ...current, entryPrice: event.target.value }))}
              />
            </div>
            <div className="field">
              <label htmlFor="portfolio-date">Tanggal transaksi</label>
              <input
                id="portfolio-date"
                type="date"
                required
                value={form.transactionDate}
                onChange={(event) => setForm((current) => ({ ...current, transactionDate: event.target.value }))}
              />
            </div>
            <div className="portfolio-form-actions">
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? "Menyimpan..." : editingId === null ? "Simpan transaksi" : "Simpan perubahan"}
              </button>
              {editingId !== null && (
                <button type="button" className="btn" onClick={cancelEdit} disabled={saving}>
                  Batal
                </button>
              )}
            </div>
          </form>
        </section>

        <div className="stack-gap">
          <section className="panel" aria-labelledby="portfolio-positions-title">
            <div className="panel-head">
              <div>
                <h2 className="panel-title" id="portfolio-positions-title">Posisi per emiten</h2>
                <p className="panel-sub">P&amp;L dihitung dari harga terakhir, belum dikurangi biaya transaksi.</p>
              </div>
            </div>
            {loading ? (
              <div className="empty-state" role="status">Memuat portofolio dan harga terakhir...</div>
            ) : positions.length === 0 ? (
              <div className="empty-state">Belum ada transaksi. Tambahkan transaksi untuk mulai mencatat posisi.</div>
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Emiten</th>
                      <th className="num">Saham</th>
                      <th className="num">Rata-rata beli</th>
                      <th className="num">Harga terakhir</th>
                      <th className="num">Nilai terakhir</th>
                      <th className="num">P&amp;L</th>
                    </tr>
                  </thead>
                  <tbody>
                    {positions.map((position) => {
                      const quote = quotes[position.ticker];
                      const lastPrice = quote?.ok
                        && quote.freshness_status !== "stale"
                        && typeof quote.price === "number"
                        && Number.isFinite(quote.price)
                        ? quote.price
                        : null;
                      const lastValue = lastPrice === null ? null : lastPrice * position.shares;
                      const pnl = lastValue === null ? null : lastValue - position.cost_basis;
                      return (
                        <tr key={position.ticker}>
                          <td className="portfolio-position-cell">
                            <strong className="mono">{position.ticker}</strong>
                            <small>
                              {quote?.ok
                                ? `${quote.source ?? "Sumber tidak tersedia"} · data ${quote.date ?? "tanggal tidak tersedia"}`
                                : quote?.error ?? (refreshingQuotes ? "Memuat harga..." : "Harga belum diperbarui")}
                            </small>
                            {quote?.ok && (
                              <small>
                                {formatFetchedAt(quote.fetched_at)} · Tertunda/EOD · {quote.license_note ?? "Batas lisensi tidak tersedia"}
                              </small>
                            )}
                          </td>
                          <td className="num">{fmtIdr(position.shares)}</td>
                          <td className="num">{fmtPrice(position.average_entry_price)}</td>
                          <td className="num">{lastPrice === null ? "—" : fmtPrice(lastPrice)}</td>
                          <td className="num">{lastValue === null ? "—" : fmtPrice(lastValue)}</td>
                          <td className={`num ${pnl === null ? "" : pnl >= 0 ? "pos" : "neg"}`}>
                            {pnl === null ? "—" : `${pnl >= 0 ? "+" : "−"}${fmtPrice(Math.abs(pnl))}`}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="panel" aria-labelledby="portfolio-entries-title">
            <div className="panel-head">
              <div>
                <h2 className="panel-title" id="portfolio-entries-title">Transaksi tercatat</h2>
                <p className="panel-sub">Setiap baris dapat diubah atau dihapus secara manual.</p>
              </div>
            </div>
            {loading ? (
              <div className="empty-state" role="status">Memuat transaksi...</div>
            ) : (portfolio?.entries.length ?? 0) === 0 ? (
              <div className="empty-state">Daftar transaksi masih kosong.</div>
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Emiten</th>
                      <th className="num">Saham</th>
                      <th className="num">Harga beli</th>
                      <th>Tanggal</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {portfolio?.entries.map((entry) => (
                      <tr key={entry.id}>
                        <td className="mono">{entry.ticker}</td>
                        <td className="num">{fmtIdr(entry.shares)}</td>
                        <td className="num">{fmtPrice(entry.entry_price)}</td>
                        <td>{entry.transaction_date}</td>
                        <td>
                          <div className="portfolio-entry-actions">
                            <button type="button" className="btn btn-sm" onClick={() => editEntry(entry)}>
                              Ubah
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => void deleteEntry(entry.id)}
                              disabled={deletingId !== null}
                              aria-label={`Hapus transaksi ${entry.ticker} tanggal ${entry.transaction_date}`}
                            >
                              {deletingId === entry.id ? "Menghapus..." : "Hapus"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

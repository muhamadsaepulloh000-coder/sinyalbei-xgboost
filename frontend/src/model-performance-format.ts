export function getBootstrapSummary(bootstrap: { count: number; note: string | null }): {
  summary: string;
  note: string | null;
} {
  return {
    summary: bootstrap.count > 0
      ? `${bootstrap.count} perbandingan bootstrap tersimpan.`
      : "Belum ada perbandingan bootstrap tersimpan.",
    note: bootstrap.note,
  };
}

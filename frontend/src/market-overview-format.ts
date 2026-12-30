export function getMarketChangeClassName(changePct: number): "pos" | "neg" | "neutral" {
  return changePct > 0 ? "pos" : changePct < 0 ? "neg" : "neutral";
}

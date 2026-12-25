"""Market-volume anomaly classification helpers."""

from typing import Tuple


def _classify_anomaly(
    z_score: float,
    if_score: float,
    ret_1d: float,
    z_warn: float,
    z_block: float,
    if_warn: float,
    if_block: float,
) -> Tuple[str, str, str]:
    az = abs(z_score)
    if az >= z_block or if_score >= if_block:
        if ret_1d >= 2.0:
            return (
                "diblokir",
                "Lonjakan markup",
                f"Volume {z_score:+.2f}σ disertai kenaikan harga {ret_1d:+.2f}%; rawan koreksi cepat.",
            )
        if ret_1d <= -2.0:
            return (
                "diblokir",
                "Distribusi panik",
                f"Volume {z_score:+.2f}σ disertai tekanan jual {ret_1d:+.2f}%; sinyal beli ditahan.",
            )
        return (
            "diblokir",
            "Divergensi harga-volume",
            f"Volume tidak wajar (Z {z_score:+.2f}σ, IF {if_score:.2f}) saat harga bergerak {ret_1d:+.2f}%.",
        )
    if az >= z_warn or if_score >= if_warn:
        return (
            "waspada",
            "Volume meningkat",
            f"Aktivitas volume di atas normal (Z {z_score:+.2f}σ, IF {if_score:.2f}); posisi dipangkas 50%.",
        )
    return "lolos", "Normal", "Aktivitas volume berada dalam rentang historis wajar."

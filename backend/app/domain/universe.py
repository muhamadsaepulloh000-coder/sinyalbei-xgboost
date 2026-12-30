"""IDX (Bursa Efek Indonesia) issuer universe:
- IHSG benchmark (^JKSE)
- Comprehensive IDX Banking Sector (KBMI 1-4 listed banks)
- Major LQ45 / IDX80 / top-cap non-bank issuers across sectors
- Survivorship-bias tracking flags (delisted/suspended/renamed notes)
- Optional best-effort sync from public non-gated sources (no anti-bot bypass)
"""

from typing import List, Dict

IHSG_SYMBOL = "^JKSE"

# (ticker, company_name, sector, is_bank, is_lq45, board, listing_status, note)
CURATED_IDX_UNIVERSE: List[tuple] = [
    # --- IDX BANKING SECTOR (Perbankan terdaftar di BEI) ---
    ("BBCA", "Bank Central Asia Tbk.", "Perbankan", True, True, "Utama", "aktif", "KBMI 4"),
    ("BBRI", "Bank Rakyat Indonesia (Persero) Tbk.", "Perbankan", True, True, "Utama", "aktif", "KBMI 4"),
    ("BMRI", "Bank Mandiri (Persero) Tbk.", "Perbankan", True, True, "Utama", "aktif", "KBMI 4"),
    ("BBNI", "Bank Negara Indonesia (Persero) Tbk.", "Perbankan", True, True, "Utama", "aktif", "KBMI 4"),
    ("BRIS", "Bank Syariah Indonesia Tbk.", "Perbankan", True, True, "Utama", "aktif", "Bank syariah terbesar"),
    ("BNGA", "Bank CIMB Niaga Tbk.", "Perbankan", True, False, "Utama", "aktif", "KBMI 3"),
    ("BDMN", "Bank Danamon Indonesia Tbk.", "Perbankan", True, False, "Utama", "aktif", "KBMI 3"),
    ("BNLI", "Bank Permata Tbk.", "Perbankan", True, False, "Utama", "aktif", "KBMI 3"),
    ("NISP", "Bank OCBC NISP Tbk.", "Perbankan", True, False, "Utama", "aktif", "KBMI 3"),
    ("BBTN", "Bank Tabungan Negara (Persero) Tbk.", "Perbankan", True, True, "Utama", "aktif", "KBMI 3"),
    ("PNBN", "Bank Pan Indonesia Tbk.", "Perbankan", True, False, "Utama", "aktif", "KBMI 3"),
    ("MEGA", "Bank Mega Tbk.", "Perbankan", True, False, "Utama", "aktif", "KBMI 3"),
    ("BNII", "Bank Maybank Indonesia Tbk.", "Perbankan", True, False, "Utama", "aktif", "KBMI 2"),
    ("BJBR", "BPD Jawa Barat dan Banten Tbk.", "Perbankan", True, False, "Utama", "aktif", "BPD"),
    ("BJTM", "BPD Jawa Timur Tbk.", "Perbankan", True, False, "Utama", "aktif", "BPD"),
    ("BTPS", "Bank BTPN Syariah Tbk.", "Perbankan", True, False, "Utama", "aktif", "Syariah"),
    ("ARTO", "Bank Jago Tbk.", "Perbankan", True, True, "Utama", "aktif", "Bank digital"),
    ("BBYB", "Bank Neo Commerce Tbk.", "Perbankan", True, False, "Utama", "aktif", "Bank digital"),
    ("BBSI", "Krom Bank Indonesia Tbk.", "Perbankan", True, False, "Utama", "aktif", "Tercantum pada katalog saham XIDX Twelve Data; verifikasi listing IDX langsung masih diperlukan"),
    ("BBHI", "Allo Bank Indonesia Tbk.", "Perbankan", True, False, "Utama", "aktif", "Bank digital"),
    ("AGRO", "Bank Raya Indonesia Tbk.", "Perbankan", True, False, "Utama", "aktif", "Bank digital BRI"),
    ("AGRS", "Bank IBK Indonesia Tbk.", "Perbankan", True, False, "Utama", "aktif", "Tercantum pada katalog saham XIDX Twelve Data; verifikasi listing IDX langsung masih diperlukan"),
    ("BANK", "Bank Aladin Syariah Tbk.", "Perbankan", True, False, "Pengembangan", "aktif", "Bank syariah digital"),
    ("AMAR", "Bank Amar Indonesia Tbk.", "Perbankan", True, False, "Pengembangan", "aktif", "Bank digital"),
    ("BBKP", "Bank KB Bukopin Tbk.", "Perbankan", True, False, "Utama", "aktif", "KBMI 2"),
    ("BINA", "Bank Ina Perdana Tbk.", "Perbankan", True, False, "Utama", "aktif", "KBMI 1"),
    ("BMAS", "Bank Maspion Indonesia Tbk.", "Perbankan", True, False, "Pengembangan", "aktif", "KBMI 1"),
    ("BNBA", "Bank Bumi Arta Tbk.", "Perbankan", True, False, "Utama", "aktif", "KBMI 1"),
    ("BSIM", "Bank Sinarmas Tbk.", "Perbankan", True, False, "Utama", "aktif", "KBMI 2"),
    ("BVIC", "Bank Victoria International Tbk.", "Perbankan", True, False, "Utama", "aktif", "KBMI 1"),
    ("BABP", "Bank MNC Internasional Tbk.", "Perbankan", True, False, "Pengembangan", "aktif", "KBMI 1"),
    ("BACA", "Bank Capital Indonesia Tbk.", "Perbankan", True, False, "Utama", "aktif", "KBMI 1"),
    ("BBMD", "Bank Mestika Dharma Tbk.", "Perbankan", True, False, "Utama", "aktif", "KBMI 1"),
    ("BGTG", "Bank Ganesha Tbk.", "Perbankan", True, False, "Utama", "aktif", "KBMI 1"),
    ("BCIC", "Bank JTrust Indonesia Tbk.", "Perbankan", True, False, "Pengembangan", "aktif", "KBMI 1"),
    ("BEKS", "BPD Banten Tbk.", "Perbankan", True, False, "Pengembangan", "aktif", "BPD"),
    ("BKSW", "Bank QNB Indonesia Tbk.", "Perbankan", True, False, "Pengembangan", "aktif", "KBMI 1"),
    ("DNAR", "Bank Oke Indonesia Tbk.", "Perbankan", True, False, "Pengembangan", "aktif", "KBMI 1"),
    ("INPC", "Bank Artha Graha Internasional Tbk.", "Perbankan", True, False, "Utama", "aktif", "KBMI 1"),
    ("MAYA", "Bank Mayapada Internasional Tbk.", "Perbankan", True, False, "Utama", "aktif", "KBMI 1"),
    ("MCOR", "Bank China Construction Bank Indonesia Tbk.", "Perbankan", True, False, "Utama", "aktif", "KBMI 1"),
    ("NOBU", "Bank Nationalnobu Tbk.", "Perbankan", True, False, "Utama", "aktif", "KBMI 1"),
    ("PNBS", "Bank Panin Dubai Syariah Tbk.", "Perbankan", True, False, "Pengembangan", "aktif", "Syariah"),
    ("SDRA", "Bank Woori Saudara Indonesia 1906 Tbk.", "Perbankan", True, False, "Utama", "aktif", "KBMI 2"),
    ("MASB", "Bank Multiarta Sentosa Tbk.", "Perbankan", True, False, "Pengembangan", "aktif", "KBMI 1"),
    ("BSWD", "Bank of India Indonesia Tbk.", "Perbankan", True, False, "Pengembangan", "aktif", "KBMI 1"),
    ("BTPN", "Bank SMBC Indonesia Tbk. (ex BTPN)", "Perbankan", True, False, "Utama", "aktif", "Perubahan nama SMBC/BTPN"),
    ("SUPA", "Super Bank Indonesia Tbk.", "Perbankan", True, False, "Utama", "aktif", "Tercantum pada katalog saham XIDX Twelve Data; verifikasi listing IDX langsung masih diperlukan"),
    ("BSSR", "Baramulti Suksessarana Tbk.", "Energi & Pertambangan", False, False, "Utama", "aktif", "IDX energi"),

    # --- LQ45 / TOP-CAP NON-BANK IDX ---
    ("TLKM", "Telkom Indonesia (Persero) Tbk.", "Telekomunikasi", False, True, "Utama", "aktif", "Blue chip BUMN"),
    ("ISAT", "Indosat Tbk.", "Telekomunikasi", False, True, "Utama", "aktif", "LQ45"),
    ("EXCL", "XL Axiata Tbk.", "Telekomunikasi", False, True, "Utama", "aktif", "LQ45"),
    ("MTEL", "Dayamitra Telekomunikasi Tbk.", "Infrastruktur", False, False, "Utama", "aktif", "Menara telko"),
    ("TOWR", "Sarana Menara Nusantara Tbk.", "Infrastruktur", False, True, "Utama", "aktif", "LQ45"),
    ("TBIG", "Tower Bersama Infrastructure Tbk.", "Infrastruktur", False, False, "Utama", "aktif", "IDX80"),
    ("ASII", "Astra International Tbk.", "Otomotif & Konglomerasi", False, True, "Utama", "aktif", "LQ45"),
    ("UNTR", "United Tractors Tbk.", "Alat Berat & Energi", False, True, "Utama", "aktif", "LQ45"),
    ("ICBP", "Indofood CBP Sukses Makmur Tbk.", "Barang Konsumen Primer", False, True, "Utama", "aktif", "LQ45"),
    ("INDF", "Indofood Sukses Makmur Tbk.", "Barang Konsumen Primer", False, True, "Utama", "aktif", "LQ45"),
    ("UNVR", "Unilever Indonesia Tbk.", "Barang Konsumen Primer", False, True, "Utama", "aktif", "LQ45"),
    ("MYOR", "Mayora Indah Tbk.", "Barang Konsumen Primer", False, False, "Utama", "aktif", "IDX80"),
    ("CPIN", "Charoen Pokphand Indonesia Tbk.", "Barang Konsumen Primer", False, True, "Utama", "aktif", "LQ45"),
    ("JPFA", "Japfa Comfeed Indonesia Tbk.", "Barang Konsumen Primer", False, False, "Utama", "aktif", "IDX80"),
    ("AMRT", "Sumber Alfaria Trijaya Tbk.", "Ritel Konsumen", False, True, "Utama", "aktif", "LQ45"),
    ("ACES", "Aspirasi Hidup Indonesia Tbk.", "Ritel Konsumen", False, True, "Utama", "aktif", "LQ45"),
    ("MAPI", "Mitra Adiperkasa Tbk.", "Ritel Konsumen", False, True, "Utama", "aktif", "LQ45"),
    ("KLBF", "Kalbe Farma Tbk.", "Kesehatan", False, True, "Utama", "aktif", "LQ45"),
    ("MIKA", "Mitra Keluarga Karyasehat Tbk.", "Kesehatan", False, False, "Utama", "aktif", "IDX80"),
    ("ADRO", "Alamtri Resources Indonesia Tbk.", "Energi & Pertambangan", False, True, "Utama", "aktif", "LQ45"),
    ("PTBA", "Bukit Asam Tbk.", "Energi & Pertambangan", False, True, "Utama", "aktif", "LQ45"),
    ("ITMG", "Indo Tambangraya Megah Tbk.", "Energi & Pertambangan", False, True, "Utama", "aktif", "LQ45"),
    ("PGAS", "Perusahaan Gas Negara Tbk.", "Energi & Pertambangan", False, True, "Utama", "aktif", "LQ45"),
    ("MEDC", "Medco Energi Internasional Tbk.", "Energi & Pertambangan", False, True, "Utama", "aktif", "LQ45"),
    ("AKRA", "AKR Corporindo Tbk.", "Energi & Pertambangan", False, True, "Utama", "aktif", "LQ45"),
    ("ANTM", "Aneka Tambang Tbk.", "Barang Baku", False, True, "Utama", "aktif", "LQ45"),
    ("INCO", "Vale Indonesia Tbk.", "Barang Baku", False, True, "Utama", "aktif", "LQ45"),
    ("MDKA", "Merdeka Copper Gold Tbk.", "Barang Baku", False, True, "Utama", "aktif", "LQ45"),
    ("MBMA", "Merdeka Battery Materials Tbk.", "Barang Baku", False, True, "Utama", "aktif", "LQ45"),
    ("NCKL", "Trimegah Bangun Persada Tbk.", "Barang Baku", False, False, "Utama", "aktif", "IDX80"),
    ("AMMN", "Amman Mineral Internasional Tbk.", "Barang Baku", False, True, "Utama", "aktif", "LQ45"),
    ("BRPT", "Barito Pacific Tbk.", "Barang Baku", False, True, "Utama", "aktif", "LQ45"),
    ("TPIA", "Chandra Asri Pacific Tbk.", "Barang Baku", False, False, "Utama", "aktif", "Top market cap"),
    ("BREN", "Barito Renewables Energy Tbk.", "Infrastruktur", False, False, "Utama", "aktif", "Top market cap"),
    ("CUAN", "Petrindo Jaya Kreasi Tbk.", "Energi & Pertambangan", False, False, "Utama", "aktif", "Volatilitas tinggi"),
    ("SMGR", "Semen Indonesia (Persero) Tbk.", "Barang Baku", False, True, "Utama", "aktif", "LQ45"),
    ("INTP", "Indocement Tunggal Prakarsa Tbk.", "Barang Baku", False, True, "Utama", "aktif", "LQ45"),
    ("INKP", "Indah Kiat Pulp & Paper Tbk.", "Barang Baku", False, True, "Utama", "aktif", "LQ45"),
    ("TKIM", "Pabrik Kertas Tjiwi Kimia Tbk.", "Barang Baku", False, False, "Utama", "aktif", "IDX80"),
    ("GOTO", "GoTo Gojek Tokopedia Tbk.", "Teknologi", False, True, "Pengembangan", "aktif", "LQ45"),
    ("BUKA", "Bukalapak.com Tbk.", "Teknologi", False, True, "Pengembangan", "aktif", "LQ45"),
    ("EMTK", "Elang Mahkota Teknologi Tbk.", "Teknologi", False, False, "Utama", "aktif", "IDX80"),
    ("JSMR", "Jasa Marga (Persero) Tbk.", "Infrastruktur", False, True, "Utama", "aktif", "LQ45"),
    ("PWON", "Pakuwon Jati Tbk.", "Properti", False, False, "Utama", "aktif", "IDX80"),
    ("CTRA", "Ciputra Development Tbk.", "Properti", False, False, "Utama", "aktif", "IDX80"),
    ("BSDE", "Bumi Serpong Damai Tbk.", "Properti", False, False, "Utama", "aktif", "IDX80"),
    ("SMRA", "Summarecon Agung Tbk.", "Properti", False, False, "Utama", "aktif", "IDX80"),
    ("PGEO", "Pertamina Geothermal Energy Tbk.", "Infrastruktur", False, True, "Utama", "aktif", "LQ45"),

    # --- SURVIVORSHIP BIAS DISCLOSURE RECORDS (Delisted / Suspended Historis) ---
    ("SRIL", "Sri Rejeki Isman Tbk.", "Tekstil & Manufaktur", False, False, "Utama", "suspensi_delisting", "Catatan survivorship bias: suspensi panjang & pailit"),
    ("WSKT", "Waskita Karya (Persero) Tbk.", "Konstruksi", False, False, "Utama", "suspensi", "Catatan survivorship bias: suspensi panjang"),
    ("WIKA", "Wijaya Karya (Persero) Tbk.", "Konstruksi", False, False, "Utama", "suspensi", "Catatan survivorship bias: risiko restrukturisasi"),
]


def get_curated_universe() -> List[Dict]:
    items = []
    seen = set()
    for row in CURATED_IDX_UNIVERSE:
        ticker, name, sector, is_bank, is_lq45, board, status, note = row
        if ticker in seen:
            continue
        seen.add(ticker)
        items.append({
            "ticker": ticker,
            "yahoo_symbol": f"{ticker}.JK",
            "company_name": name,
            "sector": sector,
            "is_bank": int(is_bank),
            "is_lq45": int(is_lq45),
            "board": board,
            "trading_status": status,
            "note": note,
        })
    return items


def fetch_public_idx_directory() -> List[Dict]:
    """Best-effort fetch from public IDX listing endpoint (returns empty list if blocked by WAF/network).
    Never attempts to bypass CAPTCHAs or anti-bot protections.
    """
    import requests
    url = "https://www.idx.co.id/primary/StockData/GetSecuritiesStock?start=0&length=1000&language=id-id"
    headers = {
        "User-Agent": "Mozilla/5.0 (compatible; SinyalBEI-AcademicResearch/1.0)",
        "Accept": "application/json",
    }
    try:
        resp = requests.get(url, headers=headers, timeout=8)
        if resp.status_code != 200 or "application/json" not in resp.headers.get("Content-Type", ""):
            return []
        payload = resp.json()
        rows = payload.get("data") or []
        parsed = []
        for r in rows:
            code = str(r.get("Code") or "").strip().upper()
            name = str(r.get("Name") or "").strip()
            if not code or len(code) > 6 or not code.isalpha():
                continue
            is_bank = "bank" in name.lower()
            parsed.append({
                "ticker": code,
                "yahoo_symbol": f"{code}.JK",
                "company_name": name or code,
                "sector": "Perbankan" if is_bank else "Lainnya (IDX)",
                "is_bank": int(is_bank),
                "is_lq45": 0,
                "board": str(r.get("ListingBoard") or "Utama"),
                "trading_status": "aktif",
                "note": "Sumber: Direktori publik IDX",
            })
        return parsed
    except Exception:
        return []

import React from "react";
import {
  Activity,
  ArrowRight,
  BarChart3,
  Briefcase,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  Filter,
  History,
  LayoutDashboard,
  LineChart,
  Microscope,
  PieChart,
  RotateCcw,
  Settings,
  TrendingUp,
  Wrench,
  X,
} from "lucide-react";
import type { ViewId } from "../../navigation";

const NAV_PRIMARY: { key: ViewId; label: string; icon: React.ReactNode }[] = [
  { key: "dashboard", label: "Dashboard", icon: <LayoutDashboard size={17} strokeWidth={1.9} /> },
  { key: "market", label: "Markets", icon: <TrendingUp size={17} strokeWidth={1.9} /> },
  { key: "historical", label: "Data Historis", icon: <History size={17} strokeWidth={1.9} /> },
  { key: "screener", label: "Screener", icon: <Filter size={17} strokeWidth={1.9} /> },
  { key: "signals", label: "Sinyal Trading", icon: <CheckCircle2 size={17} strokeWidth={1.9} /> },
  { key: "stock", label: "Riset Emiten", icon: <Microscope size={17} strokeWidth={1.9} /> },
  { key: "prediction", label: "Analitik", icon: <PieChart size={17} strokeWidth={1.9} /> },
  { key: "performance", label: "Performa Model", icon: <LineChart size={17} strokeWidth={1.9} /> },
  { key: "backtest", label: "Backtest", icon: <RotateCcw size={17} strokeWidth={1.9} /> },
  { key: "portfolio", label: "Portofolio", icon: <Briefcase size={17} strokeWidth={1.9} /> },
  { key: "data", label: "Manajemen Data", icon: <Database size={17} strokeWidth={1.9} /> },
  { key: "monitoring", label: "Monitoring", icon: <Activity size={17} strokeWidth={1.9} /> },
];

export const StockScopeMark: React.FC<{ size?: number }> = ({ size = 34 }) => (
  <span className="ss-brand-mark" style={{ width: size, height: size }} aria-hidden="true">
    <svg width={Math.round(size * 0.62)} height={Math.round(size * 0.62)} viewBox="0 0 24 24" fill="none">
      <rect x="3" y="13" width="4" height="8" rx="1" fill="currentColor" opacity="0.65" />
      <rect x="9.5" y="8" width="4" height="13" rx="1" fill="currentColor" opacity="0.85" />
      <rect x="16" y="3" width="4" height="18" rx="1" fill="currentColor" />
      <path d="M3 10.5L9.5 6L15 8.5L21 2.5" stroke="currentColor" strokeOpacity="0.35" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  </span>
);

interface SidebarProps {
  activeView: ViewId;
  collapsed: boolean;
  mobileOpen: boolean;
  taskRunning?: boolean;
  onNavigate: (view: ViewId, anchor?: string) => void;
  onOpenPipeline: () => void;
  onCloseMobile: () => void;
  onToggleCollapse: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  collapsed,
  mobileOpen,
  taskRunning = false,
  onNavigate,
  onOpenPipeline,
  onCloseMobile,
  onToggleCollapse,
}) => {
  return (
    <aside
      className={`app-shell-sidebar ${collapsed ? "collapsed" : ""} ${mobileOpen ? "open" : ""}`}
      aria-label="Navigasi utama"
    >
      <div className="sidebar-brand-head">
        <button
          type="button"
          className="ss-brand-btn"
          onClick={() => onNavigate("historical")}
          title="SinyalBEI"
        >
          <StockScopeMark size={34} />
          <span className="ss-brand-copy">
            <span className="ss-brand-title">SinyalBEI</span>
            <span className="ss-brand-sub">Riset &amp; Decision-Support BEI</span>
          </span>
        </button>

        <button
          type="button"
          className="btn btn-icon btn-ghost sidebar-collapse-btn"
          aria-label={collapsed ? "Lebarkan sidebar" : "Ciutkan sidebar"}
          title={collapsed ? "Lebarkan sidebar" : "Ciutkan sidebar"}
          onClick={onToggleCollapse}
        >
          {collapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
        </button>

        <button
          type="button"
          className="btn btn-icon btn-ghost sidebar-close-btn"
          aria-label="Tutup menu navigasi"
          onClick={onCloseMobile}
        >
          <X size={17} />
        </button>
      </div>

      <div className="sidebar-scroll">
        <nav className="nav-list" aria-label="Halaman aplikasi">
          {NAV_PRIMARY.map((item) => {
            const active = activeView === item.key;
            return (
              <button
                key={item.key}
                type="button"
                className={`nav-item ${active ? "is-active" : ""}`}
                aria-current={active ? "page" : undefined}
                onClick={() => onNavigate(item.key)}
                title={item.label}
              >
                <span className="nav-icon" aria-hidden="true">{item.icon}</span>
                <span className="nav-label">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-divider" aria-hidden="true" />

        <nav className="nav-list" aria-label="Alat dan sistem">
          <button
            type="button"
            className="nav-item"
            onClick={onOpenPipeline}
            title="Pipeline & Model"
          >
            <span className="nav-icon" aria-hidden="true"><Wrench size={17} strokeWidth={1.9} /></span>
            <span className="nav-label">Pipeline &amp; Model</span>
            {taskRunning && <span className="nav-live-dot" aria-label="Pipeline aktif" />}
          </button>

          <button
            type="button"
            className={`nav-item ${activeView === "settings" ? "is-active" : ""}`}
            aria-current={activeView === "settings" ? "page" : undefined}
            onClick={() => onNavigate("settings")}
            title="Pengaturan"
          >
            <span className="nav-icon" aria-hidden="true"><Settings size={17} strokeWidth={1.9} /></span>
            <span className="nav-label">Pengaturan</span>
          </button>
        </nav>

        <div className="sidebar-cta-card">
          <div className="sidebar-cta-icon" aria-hidden="true">
            <BarChart3 size={22} />
          </div>
          <p className="sidebar-cta-title">Butuh Dataset Riset?</p>
          <p className="sidebar-cta-desc">
            Audit kualitas, validasi sumber &amp; kelola data historis IDX Anda.
          </p>
          <button
            type="button"
            className="sidebar-cta-btn"
            onClick={() => onNavigate("data")}
          >
            <span>Buka Data Tools</span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="sidebar-footer">
        <div className="sidebar-footer-row">
          <span className="sidebar-footer-text">SinyalBEI v2.0.0</span>
          <span className="sidebar-footer-text mono">BEI / IDX</span>
        </div>
      </div>
    </aside>
  );
};

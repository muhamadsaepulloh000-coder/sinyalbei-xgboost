import React, { ReactNode, useCallback, useEffect, useState } from "react";
import type { ViewId } from "../../navigation";
import { Header, type HeaderProps } from "./Header";
import { PipelineDrawer } from "./PipelineDrawer";
import { Sidebar } from "./Sidebar";

interface AppShellProps {
  children: ReactNode;
  activeView: ViewId;
  onNavigate: (view: ViewId, anchor?: string, ticker?: string) => void;
  headerProps?: Omit<HeaderProps, "onToggleSidebar" | "onOpenPipeline">;
}

export const AppShell: React.FC<AppShellProps> = ({
  children,
  activeView,
  onNavigate,
  headerProps,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pipelineOpen, setPipelineOpen] = useState(false);

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth > 960) setMobileOpen(false);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  const toggleSidebar = useCallback(() => {
    if (window.innerWidth <= 960) {
      setMobileOpen((open) => !open);
    } else {
      setCollapsed((value) => !value);
    }
  }, []);

  const handleNavigate = useCallback(
    (view: ViewId, anchor?: string, ticker?: string) => {
      setMobileOpen(false);
      onNavigate(view, anchor, ticker);
    },
    [onNavigate],
  );

  const openPipeline = useCallback(() => {
    setMobileOpen(false);
    setPipelineOpen(true);
  }, []);

  return (
    <div className="app-shell">
      {mobileOpen && (
        <div
          className="sidebar-backdrop open"
          role="presentation"
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <Sidebar
        activeView={activeView}
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        taskRunning={Boolean(headerProps?.meta?.task?.running)}
        onNavigate={handleNavigate}
        onOpenPipeline={openPipeline}
        onCloseMobile={() => setMobileOpen(false)}
        onToggleCollapse={() => setCollapsed((value) => !value)}
      />

      <div className="app-content-col">
        <Header
          {...headerProps}
          activeView={activeView}
          onNavigate={handleNavigate}
          onToggleSidebar={toggleSidebar}
          onOpenPipeline={openPipeline}
        />
        <main className="app-shell-main" id="main-content">
          {children}
        </main>
      </div>

      <PipelineDrawer
        open={pipelineOpen}
        onClose={() => setPipelineOpen(false)}
        meta={headerProps?.meta ?? null}
        onTriggered={() => headerProps?.onPipelineTriggered?.()}
        showToast={(message) => headerProps?.showToast?.(message)}
      />
    </div>
  );
};

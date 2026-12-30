import React, { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage, fmtNum } from "../api";
import { Button } from "../components/Button";
import {
  beginResourceRequest,
  failResourceRequest,
  initialResourceState,
  succeedResourceRequest,
} from "../resource-state";
import type { ResourceState } from "../resource-state";

export const PageHeader: React.FC<{
  title: string;
  sub?: string;
  actions?: React.ReactNode;
}> = ({ title, sub, actions }) => (
  <div className="page-header">
    <div>
      <h1>{title}</h1>
      {sub && <p>{sub}</p>}
    </div>
    {actions && <div className="page-actions">{actions}</div>}
  </div>
);

export const LoadingPanel: React.FC<{ label?: string }> = ({ label = "Memuat data..." }) => (
  <div className="page">
    <div className="panel">
      <div className="panel-body loading-state" role="status" aria-live="polite">
        <span className="spinner" aria-hidden="true" />
        <span>{label}</span>
      </div>
    </div>
  </div>
);

export const ErrorPanel: React.FC<{ message: string; onRetry?: () => void }> = ({ message, onRetry }) => (
  <div className="page">
    <div className="alert alert-error" role="alert">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <strong>Gagal memuat data:</strong> {message}
        </span>
        {onRetry && (
          <Button size="sm" onClick={onRetry}>
            Coba lagi
          </Button>
        )}
      </div>
    </div>
  </div>
);

export const EmptyPanel: React.FC<{ children: React.ReactNode; id?: string }> = ({ children, id }) => (
  <div className="page">
    <div className="panel">
      <div className="empty-state" id={id}>
        <p>{children}</p>
      </div>
    </div>
  </div>
);

export function numOrDash(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "-";
  return fmtNum(value, decimals);
}

export function fmtSignedOrDash(value: number | null | undefined, decimals = 2, suffix = "%"): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "-";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${fmtNum(Math.abs(value), decimals)}${suffix}`;
}

export function useApiData<T>(loader: () => Promise<T>, deps: React.DependencyList) {
  const [resource, setResource] = useState(() => initialResourceState<T>());
  const [tick, setTick] = useState(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  useEffect(() => {
    let alive = true;
    setResource((current) => beginResourceRequest(current));
    loaderRef
      .current()
      .then((result) => {
        if (!alive) return;
        setResource((current) => succeedResourceRequest(current, result));
      })
      .catch((err) => {
        if (!alive) return;
        setResource((current) =>
          failResourceRequest(current, errorMessage(err, "Permintaan gagal.")),
        );
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((value) => value + 1), []);
  return {
    data: resource.data,
    loading: resource.loading,
    error: resource.error,
    reload,
  };
}
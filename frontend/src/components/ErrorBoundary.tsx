import React from "react";

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { title?: string; children: React.ReactNode },
  State
> {
  state: State = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || "Terjadi kesalahan render panel." };
  }

  componentDidCatch(_error: Error): void {
    // Error is rendered visibly inside the isolated panel boundary without crashing siblings
  }

  render() {
    if (this.state.hasError) {
      return (
        <section className="panel" role="alert">
          <div className="panel-body">
            <h3 className="panel-title neg">{this.props.title ?? "Panel gagal dimuat"}</h3>
            <p className="panel-sub" style={{ marginTop: 4 }}>{this.state.message}</p>
            <button
              type="button"
              className="btn btn-sm"
              style={{ marginTop: 10 }}
              onClick={() => this.setState({ hasError: false, message: "" })}
            >
              Muat ulang panel
            </button>
          </div>
        </section>
      );
    }
    return this.props.children;
  }
}

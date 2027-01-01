import { Component } from "react";
import type { ErrorInfo, ReactNode } from "react";

interface State {
  report: string | null;
}

/** Tanpa ini, satu error saat menggambar tampilan membuat seluruh jendela kosong. */
export class CrashScreen extends Component<{ children: ReactNode }, State> {
  state: State = { report: null };

  static getDerivedStateFromError(error: unknown): State {
    return { report: error instanceof Error ? (error.stack ?? error.message) : String(error) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    this.setState({ report: `${this.state.report}\n${info.componentStack ?? ""}` });
    console.error(error);
  }

  render() {
    if (this.state.report === null) return this.props.children;
    return (
      <div className="crash" role="alert">
        <h1>Tampilan mengalami error</h1>
        <p>Project tersimpan otomatis. Salin atau foto pesan di bawah ini, lalu muat ulang.</p>
        <textarea readOnly aria-label="Pesan error" value={this.state.report} />
        <button className="primary" onClick={() => location.reload()}>Muat ulang</button>
      </div>
    );
  }
}

"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import Icon from "./Icon";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: unknown): State {
    const message =
      error instanceof Error ? error.message : "An unexpected error occurred.";
    return { hasError: true, message };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    // Log to console in development; swap for a real error reporter in production.
    console.error("[ErrorBoundary]", error, info.componentStack);
  }

  handleReset = () => {
    this.setState({ hasError: false, message: "" });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;

      return (
        <div
          className="error-boundary-panel"
          role="alert"
          aria-live="assertive"
        >
          <span className="error-boundary-icon" aria-hidden="true">
            <Icon name="alert" size={18} />
          </span>
          <div>
            <strong>Something went wrong</strong>
            <p>{this.state.message}</p>
            <button
              className="secondary-button"
              type="button"
              onClick={this.handleReset}
            >
              Try again
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

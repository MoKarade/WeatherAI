import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string;
  variant?: 'fullscreen' | 'section';
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
  };

  public static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message =
      error instanceof Error && error.message
        ? error.message
        : "Une erreur inattendue est survenue lors de l'affichage.";
    return {
      hasError: true,
      errorMessage: message,
    };
  }

  public componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('[MétéoScope] Erreur interceptée :', error, info.componentStack);
  }

  public componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: null });
    }
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false, errorMessage: null });
  };

  private handleResetLocalState = (): void => {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('meteoscope_')) {
          keysToRemove.push(key);
        }
      }
      for (const key of keysToRemove) {
        localStorage.removeItem(key);
      }
    } catch {
      // ignore storage access errors
    }
    this.setState({ hasError: false, errorMessage: null });
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isFullscreen = this.props.variant === 'fullscreen';

    const card = (
      <section
        role="alert"
        data-testid="error-boundary-fallback"
        className="max-w-xl w-full mx-auto bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-5 shadow-sm"
      >
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-center justify-center shrink-0 text-amber-600 dark:text-amber-400">
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1.5 min-w-0">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white text-balance">
              Une erreur d’affichage a été interceptée
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Cette section a rencontré un problème temporaire. Vos autres vues restent disponibles : vous pouvez relancer l’affichage ou réinitialiser les préférences locales si des données en cache sont endommagées.
            </p>
          </div>
        </div>

        {this.state.errorMessage && (
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 rounded-lg px-3.5 py-2.5 break-words">
            Détail : {this.state.errorMessage}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            onClick={this.handleRetry}
            className="min-h-[42px] px-4 py-2 text-xs sm:text-sm font-medium rounded-xl sm:rounded-lg bg-sky-600 text-white hover:bg-sky-700 inline-flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Réessayer</span>
          </button>

          <button
            type="button"
            onClick={this.handleResetLocalState}
            className="min-h-[42px] px-4 py-2 text-xs sm:text-sm font-medium rounded-xl sm:rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-2 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Réinitialiser les préférences</span>
          </button>
        </div>
      </section>
    );

    if (isFullscreen) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F5F7FA] dark:bg-[#080D1A] p-4">
          {card}
        </div>
      );
    }

    return <div className="my-6">{card}</div>;
  }
}

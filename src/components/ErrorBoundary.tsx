import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'حدث خطأ غير متوقع في التطبيق.',
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Application ErrorBoundary:', error, errorInfo);
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      let friendlyText = this.state.message;
      if (this.state.message.startsWith('{') && this.state.message.includes('operationType')) {
        friendlyText =
          'تعذر إتمام العملية بسبب صلاحيات قاعدة البيانات أو انقطاع الاتصال. يرجى التأكد من الحساب المخول والمحاولة مجدداً.';
      }

      return (
        <div className="min-h-screen aqua-canvas flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white/95 border border-teal-200/90 card-sculpted p-8 text-center shadow-sm">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-700 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold text-teal-950 mb-2">
              تعذر عرض الصفحة الحالية
            </h1>
            <p className="text-sm text-teal-800/80 leading-relaxed mb-6">{friendlyText}</p>
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-sm font-medium hover:from-teal-800 hover:to-emerald-700 transition-all whitespace-nowrap shadow-sm"
            >
              <RotateCcw className="w-4 h-4" />
              <span>إعادة تحميل النظام</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

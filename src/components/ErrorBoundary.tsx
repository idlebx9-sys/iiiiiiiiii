import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ShieldAlert, RotateCw } from 'lucide-react';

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
      message: error.message || 'حدث خطأ غير متوقع.',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('UI ErrorBoundary caught:', error, info);
  }

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#0A0810] text-white flex items-center justify-center p-6"
        >
          <div className="max-w-md w-full bg-[#13101E] border border-[#241D3A] rounded-xl p-8 text-center">
            <ShieldAlert className="w-10 h-10 text-[#C4B5FD] mx-auto mb-4" />
            <h1 className="text-xl font-bold mb-2">تعذر عرض الصفحة مؤقتاً</h1>
            <p className="text-sm text-[#A69EC0] mb-6 leading-relaxed">
              واجهت الواجهة خطأً تقنياً أثناء تحميل البيانات. يمكنك إعادة تحميل الصفحة للمتابعة.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#5D10D6] hover:bg-[#7228EA] text-white transition-colors"
            >
              <RotateCw className="w-4 h-4" />
              إعادة تحميل الصفحة
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

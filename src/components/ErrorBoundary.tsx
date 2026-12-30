import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * Global React ErrorBoundary (Apple HIG recovery card) so corrupted localStorage
 * or unexpected runtime errors never leave the user on a blank white screen.
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "页面渲染遇到未知异常",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[StudyLaunch ErrorBoundary]", error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleSafeReset = () => {
    try {
      const keysToClear = [
        "studylaunch.lastPointer.v1",
        "studylaunch.packCache.v1",
        "studylaunch.biliCache.v1",
        "studylaunch_device_record_v1",
      ];
      for (const k of keysToClear) {
        localStorage.removeItem(k);
      }
    } catch {
      // ignore
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F5F7] p-5 text-[#1D1D1F]">
        <div className="hig-panel w-full max-w-md space-y-4 p-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FEF2F2] text-xl text-[#DC2626]">
            !
          </div>
          <h1 className="text-base font-semibold">
            StudyLaunch 已自动拦截一次异常
          </h1>
          <p className="text-xs leading-relaxed text-[#6E6E73]">
            为防止页面崩溃或数据损坏，系统已安全暂停渲染。你的云端进度与课表不会丢失。
          </p>
          <p className="rounded-xl bg-[#F5F5F7] px-3 py-2 font-mono text-[11px] text-[#515154]">
            {this.state.message}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              className="hig-pill-primary rounded-full px-5 py-2.5 text-xs font-semibold text-white"
            >
              重新加载页面
            </button>
            <button
              type="button"
              onClick={this.handleSafeReset}
              className="hig-hairline rounded-full bg-white px-4 py-2.5 text-xs font-medium text-[#515154] hover:bg-[#F5F5F7]"
            >
              安全清理本地缓存并恢复
            </button>
          </div>
        </div>
      </div>
    );
  }
}

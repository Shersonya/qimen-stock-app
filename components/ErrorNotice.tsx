import type { ApiError } from '@/lib/contracts/qimen';

type ErrorNoticeProps = {
  error: ApiError;
  title?: string;
  primaryAction?: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
  };
  secondaryAction?: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
  };
};

export function ErrorNotice({
  error,
  title = '起局异常',
  primaryAction,
  secondaryAction,
}: ErrorNoticeProps) {
  return (
    <div
      className="rounded-[1.55rem] border border-[rgba(227,128,89,0.28)] bg-[linear-gradient(180deg,rgba(70,25,20,0.96),rgba(121,38,30,0.92))] p-4 text-[#fff1dc] shadow-[inset_0_1px_0_rgba(255,228,209,0.12)]"
      role="alert"
    >
      <p className="text-xs font-semibold uppercase tracking-[0.32em] text-[#f0b86f]">
        {title}
      </p>
      <p className="mt-2 text-lg font-semibold text-[#fff1dc]">{error.message}</p>
      <p className="mt-1 text-sm text-[#f4c7a7]/72">错误码：{error.code}</p>
      {primaryAction || secondaryAction ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {primaryAction ? (
            <button
              className="mystic-button-secondary"
              disabled={primaryAction.disabled}
              onClick={primaryAction.onClick}
              type="button"
            >
              {primaryAction.label}
            </button>
          ) : null}
          {secondaryAction ? (
            <button
              className="mystic-chip"
              disabled={secondaryAction.disabled}
              onClick={secondaryAction.onClick}
              type="button"
            >
              {secondaryAction.label}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

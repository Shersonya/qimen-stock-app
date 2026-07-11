import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { EstimatedProgressNotice } from '@/components/EstimatedProgressNotice';

describe('EstimatedProgressNotice', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('changes to an overdue state and exposes cancellation after the estimate expires', async () => {
    jest.useFakeTimers();
    const onCancel = jest.fn();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });

    render(
      <EstimatedProgressNotice
        description="等待服务端响应。"
        expectedDurationMs={1000}
        expectedRangeLabel="1 秒"
        cancelLabel="取消本次筛选"
        onCancel={onCancel}
        title="筛选进行中"
      />,
    );

    act(() => {
      jest.advanceTimersByTime(1200);
    });

    expect(screen.getByText('已超出预计等待时间')).toBeInTheDocument();
    expect(screen.getByText(/任务仍在后台执行/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '取消本次筛选' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

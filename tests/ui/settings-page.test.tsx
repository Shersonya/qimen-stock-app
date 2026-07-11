import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { SettingsPageClient } from '@/components/SettingsPageClient';
import { renderInWorkbench } from '@/tests/ui/render-workbench';

const mockPush = jest.fn();
const mockPathname = jest.fn(() => '/settings');

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: width,
    writable: true,
  });
  window.dispatchEvent(new Event('resize'));
}

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => mockPathname(),
}));

describe('SettingsPageClient', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockPush.mockReset();
    mockPathname.mockReturnValue('/settings');
    setViewportWidth(1024);
  });

  it('manages pattern, risk, and visual settings with import/export support', async () => {
    const user = userEvent.setup();

    renderInWorkbench(<SettingsPageClient />);

    expect(screen.getByTestId('settings-pattern-table')).toBeInTheDocument();
    expect(screen.getByTestId('settings-risk-panel')).toBeInTheDocument();
    expect(screen.getByTestId('settings-visual-panel')).toBeInTheDocument();
    expect(screen.getByTestId('settings-dragon-head-panel')).toBeInTheDocument();

    const exportTrigger = screen.getByRole('button', { name: '导出配置' });
    await user.click(exportTrigger);

    const exportDialog = await screen.findByRole('dialog', { name: '复制当前 JSON' });
    const exportTextbox = within(exportDialog).getByRole('textbox') as HTMLTextAreaElement;
    const exportCloseButton = within(exportDialog).getByRole('button', { name: '关闭' });

    expect(exportDialog).toHaveTextContent('复制当前 JSON');
    expect(exportTextbox.value).toContain('"patternMap"');
    expect(exportTextbox.value).toContain('"dragonHead"');
    expect(exportCloseButton).toHaveFocus();
    expect(screen.getByTestId('settings-page-content')).toHaveAttribute('inert');
    expect(screen.getByTestId('settings-page-content')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('workbench-sidebar')).toHaveAttribute('inert');
    expect(document.body.style.overflow).toBe('hidden');

    await user.tab({ shift: true });
    expect(exportTextbox).toHaveFocus();
    await user.tab();
    expect(exportCloseButton).toHaveFocus();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(exportTrigger).toHaveFocus();
    expect(screen.getByTestId('settings-page-content')).not.toHaveAttribute('inert');
    expect(screen.getByTestId('workbench-sidebar')).not.toHaveAttribute('inert');

    await user.click(screen.getByRole('button', { name: '导入配置' }));
    const importDialog = await screen.findByRole('dialog');
    const importTextbox = within(importDialog).getByRole('textbox');

    await user.clear(importTextbox);
    fireEvent.change(importTextbox, {
      target: {
        value:
          '{"risk":{"minRatingDefault":"S"},"visual":{"boardAccentColor":"#ffffff"},"dragonHead":{"circuitBreaker":{"limitDownCount":66}}}',
      },
    });
    await user.click(screen.getByRole('button', { name: '导入并应用' }));

    expect(await screen.findByText('配置已导入并立即生效。')).toBeInTheDocument();
    await user.click(within(importDialog).getByRole('button', { name: '关闭' }));
    expect(screen.getByRole('combobox', { name: '默认最低评级' })).toHaveValue('S');
    expect(screen.getByDisplayValue('66')).toBeInTheDocument();
  });

  it('provides section navigation, safe visual presets, and reversible reset', async () => {
    const user = userEvent.setup();

    renderInWorkbench(<SettingsPageClient />);

    expect(screen.getByRole('navigation', { name: '设置分区' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '经典暗金' })).toBeInTheDocument();
    expect(screen.queryByDisplayValue(/linear-gradient/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '冷静蓝绿' }));
    expect(screen.getByTestId('settings-visual-preview')).toHaveTextContent('冷静蓝绿');

    await user.click(screen.getByRole('button', { name: '重置默认' }));
    expect(screen.getByRole('alert')).toHaveTextContent('确认重置全部设置');
    await user.click(screen.getByRole('button', { name: '确认重置' }));
    expect(await screen.findByRole('button', { name: '撤销重置' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '撤销重置' }));
    expect(screen.getByTestId('settings-visual-preview')).toHaveTextContent('冷静蓝绿');
  });

  it('exposes numeric bounds and a local save status', async () => {
    renderInWorkbench(<SettingsPageClient />);

    expect(await screen.findByRole('status')).toHaveTextContent(/已保存到此设备|正在保存/);
    expect(screen.getByRole('spinbutton', { name: '量比' })).toHaveAttribute('min', '0');
    expect(screen.getByRole('spinbutton', { name: '量比' })).toHaveAttribute('max', '100');
  });

  it('renders stacked mobile cards for pattern settings', async () => {
    setViewportWidth(375);

    renderInWorkbench(<SettingsPageClient />);

    const mobileList = await screen.findByTestId('settings-pattern-mobile-list');

    expect(mobileList).toBeInTheDocument();
    expect(within(mobileList).getAllByRole('checkbox').length).toBeGreaterThan(0);
    expect(within(mobileList).getAllByRole('spinbutton').length).toBeGreaterThan(0);
    expect(within(mobileList).getAllByRole('combobox').length).toBeGreaterThan(0);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});

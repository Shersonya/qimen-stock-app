import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { renderInWorkbench } from '@/tests/ui/render-workbench';

const mockPathname = jest.fn(() => '/');

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: width,
    writable: true,
  });
  window.dispatchEvent(new Event('resize'));
}

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname(),
}));

describe('WorkbenchShell', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockPathname.mockReturnValue('/');
    setViewportWidth(1024);
  });

  it('keeps all seven routes directly reachable on desktop and marks the current page', () => {
    renderInWorkbench(<div />);

    const nav = screen.getByTestId('workbench-desktop-nav');
    const links = within(nav).getAllByRole('link');

    expect(links).toHaveLength(7);
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/',
      '/screen',
      '/strategy',
      '/chanlun',
      '/stock-pool',
      '/diagnosis',
      '/settings',
    ]);
    expect(within(nav).getByRole('link', { name: '市场仪表盘' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('renders a five-item mobile information architecture without horizontal discovery', async () => {
    const user = userEvent.setup();
    setViewportWidth(375);

    renderInWorkbench(<div />);

    const nav = screen.getByTestId('workbench-mobile-nav');
    expect(nav.querySelectorAll(':scope > .workbench-mobile-nav-item')).toHaveLength(5);
    expect(within(nav).getByRole('link', { name: '总览' })).toHaveAttribute('href', '/');
    expect(within(nav).getByRole('button', { name: '选股' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: '股票池' })).toHaveAttribute(
      'href',
      '/stock-pool',
    );
    expect(within(nav).getByRole('link', { name: '诊断' })).toHaveAttribute(
      'href',
      '/diagnosis',
    );
    expect(within(nav).getByRole('button', { name: '更多' })).toBeInTheDocument();

    await user.click(within(nav).getByRole('button', { name: '选股' }));
    const stockSelectionMenu = screen.getByRole('menu', { name: '选股方式' });
    expect(within(stockSelectionMenu).getByRole('menuitem', { name: '吉格筛选' })).toHaveAttribute(
      'href',
      '/screen',
    );
    expect(within(stockSelectionMenu).getByRole('menuitem', { name: '策略选股' })).toHaveAttribute(
      'href',
      '/strategy',
    );
    expect(within(stockSelectionMenu).getByRole('menuitem', { name: 'A股缠论' })).toHaveAttribute(
      'href',
      '/chanlun',
    );

    await user.click(within(nav).getByRole('button', { name: '更多' }));
    const moreMenu = screen.getByRole('menu', { name: '更多功能' });
    expect(within(moreMenu).getByRole('menuitem', { name: '系统设置' })).toHaveAttribute(
      'href',
      '/settings',
    );
    expect(within(moreMenu).getByRole('menuitem', { name: '快捷键帮助' })).toBeInTheDocument();
  });

  it('keeps a grouped mobile current destination visible while marking the exact desktop route', () => {
    mockPathname.mockReturnValue('/strategy');
    setViewportWidth(375);

    renderInWorkbench(<div />);

    expect(
      within(screen.getByTestId('workbench-mobile-nav')).getByRole('button', {
        name: '选股',
      }),
    ).toHaveAttribute('aria-current', 'page');
    expect(
      within(screen.getByTestId('workbench-desktop-nav')).getByRole('link', {
        name: '策略选股',
      }),
    ).toHaveAttribute('aria-current', 'page');
  });

  it('uses the current page for the level-one heading instead of the product brand', () => {
    mockPathname.mockReturnValue('/stock-pool');

    renderInWorkbench(<div />);

    expect(screen.getByRole('heading', { level: 1, name: '股票池' })).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 1, name: '奇门量化工作台' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('奇门量化工作台')).toBeInTheDocument();
  });

  it('uses a neutral page heading when no navigation route matches', () => {
    mockPathname.mockReturnValue('/missing-page');

    renderInWorkbench(<div />);

    expect(screen.getByRole('heading', { level: 1, name: '工作区页面' })).toBeInTheDocument();
    expect(
      screen.getByTestId('workbench-desktop-nav').querySelector('[aria-current="page"]'),
    ).not.toBeInTheDocument();
  });

  it('names the shortcut dialog, traps focus, and restores the opening trigger on Escape', async () => {
    const user = userEvent.setup();

    renderInWorkbench(<div />);

    const trigger = screen.getByRole('button', { name: '快捷键帮助' });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: '键盘快捷键帮助' });
    const closeButton = within(dialog).getByRole('button', { name: '关闭' });
    expect(closeButton).toHaveFocus();
    expect(document.querySelector('main')).toHaveAttribute('inert');

    await user.tab();
    expect(closeButton).toHaveFocus();
    await user.tab({ shift: true });
    expect(closeButton).toHaveFocus();

    const triggerFocusSpy = jest.spyOn(trigger, 'focus');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: '键盘快捷键帮助' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(triggerFocusSpy).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('lets F5 trigger only the first visible enabled page action outside inputs and dialogs', async () => {
    const user = userEvent.setup();
    const hiddenAction = jest.fn();
    const disabledAction = jest.fn();
    const visibleAction = jest.fn();

    renderInWorkbench(
      <div>
        <div hidden>
          <button data-hotkey-primary="true" onClick={hiddenAction} type="button">
            隐藏操作
          </button>
        </div>
        <button data-hotkey-primary="true" disabled onClick={disabledAction} type="button">
          禁用操作
        </button>
        <button data-hotkey-primary="true" onClick={visibleAction} type="button">
          可用操作
        </button>
        <input aria-label="代码输入" />
      </div>,
    );

    fireEvent.keyDown(screen.getByRole('textbox', { name: '代码输入' }), { key: 'F5' });
    expect(visibleAction).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'F5' });
    expect(hiddenAction).not.toHaveBeenCalled();
    expect(disabledAction).not.toHaveBeenCalled();
    expect(visibleAction).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: '快捷键帮助' }));
    fireEvent.keyDown(window, { key: 'F5' });
    expect(visibleAction).toHaveBeenCalledTimes(1);
  });

  it('provides a global keyboard-only focus indicator for interactive controls', () => {
    const css = readFileSync(join(process.cwd(), 'app/globals.css'), 'utf8');

    expect(css).toMatch(/:focus-visible\s*\{[\s\S]*?outline:/);
  });
});

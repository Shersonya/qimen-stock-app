'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';

import { useWorkspaceSettings } from '@/components/providers/WorkspaceSettingsProvider';
import { useIsMobileViewport } from '@/components/useIsMobileViewport';
import { QIMEN_PATTERN_LIBRARY } from '@/lib/contracts/qimen';
import {
  WORKSPACE_VISUAL_PRESETS,
  type WorkspaceSettings,
} from '@/lib/workspace-settings';

function boundedNumber(value: string, minimum: number, maximum: number) {
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    return minimum;
  }

  return Math.min(Math.max(parsed, minimum), maximum);
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export function SettingsPageClient() {
  const {
    exportSettings,
    importSettings,
    persistenceStatus,
    resetSettings,
    setSettings,
    settings,
  } = useWorkspaceSettings();
  const [transferMode, setTransferMode] = useState<'import' | 'export' | null>(null);
  const [transferValue, setTransferValue] = useState('');
  const [transferMessage, setTransferMessage] = useState<string | null>(null);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const [resetBackup, setResetBackup] = useState<WorkspaceSettings | null>(null);
  const transferCloseButtonRef = useRef<HTMLButtonElement>(null);
  const transferDialogRef = useRef<HTMLElement>(null);
  const transferTriggerRef = useRef<HTMLButtonElement | null>(null);
  const isMobileViewport = useIsMobileViewport();

  useEffect(() => {
    if (!transferMode) {
      return;
    }

    const trigger = transferTriggerRef.current;
    const sidebar = document.querySelector<HTMLElement>('[data-testid="workbench-sidebar"]');
    const pageTitle = document.getElementById('workbench-page-title');
    const previousBodyOverflow = document.body.style.overflow;

    sidebar?.setAttribute('aria-hidden', 'true');
    sidebar?.setAttribute('inert', '');
    pageTitle?.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = 'hidden';
    transferCloseButtonRef.current?.focus();

    return () => {
      sidebar?.removeAttribute('aria-hidden');
      sidebar?.removeAttribute('inert');
      pageTitle?.removeAttribute('aria-hidden');
      document.body.style.overflow = previousBodyOverflow;
      trigger?.focus({ preventScroll: true });
      transferTriggerRef.current = null;
    };
  }, [transferMode]);

  const groupedPatterns = useMemo(() => {
    return {
      COMPOSITE: QIMEN_PATTERN_LIBRARY.filter((item) => item.defaultLevel === 'COMPOSITE'),
      A: QIMEN_PATTERN_LIBRARY.filter((item) => item.defaultLevel === 'A'),
      B: QIMEN_PATTERN_LIBRARY.filter((item) => item.defaultLevel === 'B'),
      C: QIMEN_PATTERN_LIBRARY.filter((item) => item.defaultLevel === 'C'),
    };
  }, []);
  const activeVisualPreset = useMemo(
    () =>
      WORKSPACE_VISUAL_PRESETS.find(
        (preset) => preset.visual.boardAccentColor === settings.visual.boardAccentColor,
      ) ?? null,
    [settings.visual.boardAccentColor],
  );
  const dragonWeightTotal = Object.values(settings.dragonHead.weights).reduce(
    (sum, value) => sum + value,
    0,
  );

  function updatePattern(
    name: (typeof QIMEN_PATTERN_LIBRARY)[number]['name'],
    patch: Partial<(typeof settings.patternMap)[typeof name]>,
  ) {
    setSettings({
      ...settings,
      patternMap: {
        ...settings.patternMap,
        [name]: {
          ...settings.patternMap[name],
          ...patch,
        },
      },
    });
  }

  function updateDragonHeadSection<TKey extends keyof typeof settings.dragonHead>(
    key: TKey,
    value: (typeof settings.dragonHead)[TKey],
  ) {
    setSettings({
      ...settings,
      dragonHead: {
        ...settings.dragonHead,
        [key]: value,
      },
    });
  }

  function handleConfirmReset() {
    setResetBackup(settings);
    resetSettings();
    setIsResetConfirmOpen(false);
  }

  function handleUndoReset() {
    if (!resetBackup) {
      return;
    }

    setSettings(resetBackup);
    setResetBackup(null);
  }

  function openTransfer(
    mode: 'import' | 'export',
    trigger: HTMLButtonElement,
  ) {
    transferTriggerRef.current = trigger;
    setTransferMode(mode);
    setTransferValue(mode === 'export' ? exportSettings() : '');
    setTransferMessage(null);
  }

  function closeTransfer() {
    setTransferMode(null);
  }

  function handleTransferDialogKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Tab' || !transferDialogRef.current) {
      return;
    }

    const focusableElements = Array.from(
      transferDialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
    ).filter((element) => !element.hidden && element.getAttribute('aria-hidden') !== 'true');

    if (focusableElements.length === 0) {
      event.preventDefault();
      return;
    }

    const firstElement = focusableElements[0]!;
    const lastElement = focusableElements.at(-1) ?? firstElement;
    const activeElement = document.activeElement;

    if (
      (event.shiftKey && activeElement === firstElement) ||
      (!event.shiftKey && activeElement === lastElement)
    ) {
      event.preventDefault();
      (event.shiftKey ? lastElement : firstElement).focus();
    }
  }

  return (
    <section className="workbench-page">
      <div
        aria-hidden={transferMode ? true : undefined}
        data-testid="settings-page-content"
        inert={transferMode ? true : undefined}
      >
        <header className="workbench-page-header">
        <div>
          <p className="mystic-section-label">系统设置</p>
          <h2>统一管理筛选、风控与可视化配置</h2>
          <p>所有设置即时生效并保存到当前设备，请求发起时会作为可选覆盖参数传给分析接口。</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            className="mystic-chip"
            onClick={(event) => openTransfer('export', event.currentTarget)}
            type="button"
          >
            导出配置
          </button>
          <button
            className="mystic-chip"
            onClick={(event) => openTransfer('import', event.currentTarget)}
            type="button"
          >
            导入配置
          </button>
          <span className="mystic-chip" role="status">
            {persistenceStatus === 'saved'
              ? '已保存到此设备'
              : persistenceStatus === 'error'
                ? '保存失败，请导出备份'
                : '正在保存'}
          </span>
          <button
            className="mystic-button-secondary"
            onClick={() => setIsResetConfirmOpen(true)}
            type="button"
          >
            重置默认
          </button>
        </div>
      </header>

      {isResetConfirmOpen ? (
        <div
          className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-300/30 bg-rose-400/10 px-4 py-4"
          role="alert"
        >
          <div>
            <strong className="text-[var(--text-primary)]">确认重置全部设置？</strong>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              当前配置会被默认值替换，完成后仍可撤销一次。
            </p>
          </div>
          <div className="flex gap-2">
            <button className="mystic-button-secondary" onClick={() => setIsResetConfirmOpen(false)} type="button">
              取消
            </button>
            <button className="mystic-button-danger" onClick={handleConfirmReset} type="button">
              确认重置
            </button>
          </div>
        </div>
      ) : null}

      {resetBackup ? (
        <div
          className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/30 bg-amber-300/10 px-4 py-3 text-sm text-[var(--text-primary)]"
          role="status"
        >
          <span>设置已恢复为默认值。</span>
          <button className="mystic-chip" onClick={handleUndoReset} type="button">
            撤销重置
          </button>
        </div>
      ) : null}

      <nav
        aria-label="设置分区"
        className="workbench-card mt-6 flex flex-wrap gap-2"
      >
        <a className="mystic-chip" href="#settings-patterns">吉格权重</a>
        <a className="mystic-chip" href="#settings-risk">风控默认值</a>
        <a className="mystic-chip" href="#settings-visual">视觉主题</a>
        <a className="mystic-chip" href="#settings-dragon">龙头策略</a>
      </nav>

      <div className="mt-6 space-y-6">
        <section className="workbench-card" data-testid="settings-pattern-table" id="settings-patterns">
          <p className="mystic-section-label">吉格权重配置</p>
          <h3 className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">
            启用、权重与所属等级
          </h3>
          {isMobileViewport ? (
            <div className="space-y-6" data-testid="settings-pattern-mobile-list">
              {(['COMPOSITE', 'A', 'B', 'C'] as const).map((level, levelIndex) => (
                <div className="mt-6" key={`${level}-${levelIndex}`}>
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h4 className="text-lg font-semibold text-[var(--text-primary)]">{level} 组</h4>
                    <button
                      className="mystic-chip"
                      onClick={() => {
                        const allEnabled = groupedPatterns[level].every(
                          (entry) => settings.patternMap[entry.name].enabled,
                        );
                        const newPatternMap = { ...settings.patternMap };
                        groupedPatterns[level].forEach((item) => {
                          newPatternMap[item.name] = {
                            ...newPatternMap[item.name],
                            enabled: !allEnabled,
                          };
                        });
                        setSettings({
                          ...settings,
                          patternMap: newPatternMap,
                        });
                      }}
                      type="button"
                    >
                      组内全选 / 反选
                    </button>
                  </div>
                  <div className="grid gap-3">
                    {groupedPatterns[level].map((item, index) => (
                      <article
                        className="workbench-card workbench-subcard"
                        key={`${level}-${item.name}-${index}`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="mystic-section-label">{item.name}</p>
                            <h5 className="mt-2 text-xl font-semibold text-[var(--text-primary)]">
                              {item.meaning}
                            </h5>
                            <p className="mt-2 text-sm text-[var(--text-secondary)]">
                              当前等级 {settings.patternMap[item.name].level}
                            </p>
                          </div>
                          <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                            <input
                              checked={settings.patternMap[item.name].enabled}
                              onChange={(event) =>
                                updatePattern(item.name, { enabled: event.target.checked })
                              }
                              type="checkbox"
                            />
                            启用
                          </label>
                        </div>
                        <div className="mt-4 grid gap-3">
                          <label className="block">
                            <span className="mb-2 block text-sm text-[var(--text-secondary)]">
                              权重
                            </span>
                            <input
                              className="mystic-input workbench-mini-input"
                              inputMode="numeric"
                              max={50}
                              min={0}
                              onChange={(event) =>
                                updatePattern(item.name, {
                                  weight: boundedNumber(event.target.value, 0, 50),
                                })
                              }
                              step={1}
                              type="number"
                              value={settings.patternMap[item.name].weight}
                            />
                          </label>
                          <label className="block">
                            <span className="mb-2 block text-sm text-[var(--text-secondary)]">
                              等级
                            </span>
                            <select
                              className="mystic-select w-full"
                              onChange={(event) =>
                                updatePattern(item.name, {
                                  level: event.target.value as
                                    | 'COMPOSITE'
                                    | 'A'
                                    | 'B'
                                    | 'C',
                                })
                              }
                              value={settings.patternMap[item.name].level}
                            >
                              <option value="COMPOSITE">COMPOSITE</option>
                              <option value="A">A</option>
                              <option value="B">B</option>
                              <option value="C">C</option>
                            </select>
                          </label>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <>
              {(['COMPOSITE', 'A', 'B', 'C'] as const).map((level, levelIndex) => (
                <div className="mt-6" key={`${level}-${levelIndex}`}>
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h4 className="text-lg font-semibold text-[var(--text-primary)]">{level} 组</h4>
                    <button
                      className="mystic-chip"
                      onClick={() => {
                        const allEnabled = groupedPatterns[level].every(
                          (entry) => settings.patternMap[entry.name].enabled,
                        );
                        const newPatternMap = { ...settings.patternMap };
                        groupedPatterns[level].forEach((item) => {
                          newPatternMap[item.name] = {
                            ...newPatternMap[item.name],
                            enabled: !allEnabled,
                          };
                        });
                        setSettings({
                          ...settings,
                          patternMap: newPatternMap,
                        });
                      }}
                      type="button"
                    >
                      组内全选 / 反选
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="workbench-settings-table">
                      <thead>
                        <tr>
                          <th>启用</th>
                          <th>吉格</th>
                          <th>权重</th>
                          <th>等级</th>
                          <th>象意</th>
                        </tr>
                      </thead>
                      <tbody>
                        {groupedPatterns[level].map((item, itemIndex) => (
                          <tr key={`${level}-${item.name}-${itemIndex}`}>
                            <td>
                              <input
                                checked={settings.patternMap[item.name].enabled}
                                onChange={(event) =>
                                  updatePattern(item.name, { enabled: event.target.checked })
                                }
                                type="checkbox"
                              />
                            </td>
                            <td>{item.name}</td>
                            <td>
                              <input
                                className="mystic-input workbench-mini-input"
                                inputMode="numeric"
                                max={50}
                                min={0}
                                onChange={(event) =>
                                  updatePattern(item.name, {
                                    weight: boundedNumber(event.target.value, 0, 50),
                                  })
                                }
                                step={1}
                                type="number"
                                value={settings.patternMap[item.name].weight}
                              />
                            </td>
                            <td>
                              <select
                                className="mystic-select"
                                onChange={(event) =>
                                  updatePattern(item.name, {
                                    level: event.target.value as
                                      | 'COMPOSITE'
                                      | 'A'
                                      | 'B'
                                      | 'C',
                                  })
                                }
                                value={settings.patternMap[item.name].level}
                              >
                                <option value="COMPOSITE">COMPOSITE</option>
                                <option value="A">A</option>
                                <option value="B">B</option>
                                <option value="C">C</option>
                              </select>
                            </td>
                            <td>{item.meaning}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </>
          )}
        </section>

        <section className="workbench-card" data-testid="settings-risk-panel" id="settings-risk">
          <p className="mystic-section-label">风控规则配置</p>
          <div className="mt-5 grid gap-4 xl:grid-cols-2">
            <article className="workbench-card workbench-subcard">
              <h3 className="text-xl font-semibold text-[var(--text-primary)]">筛选默认值</h3>
              <div className="mt-4 space-y-4">
                <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                  <input
                    checked={settings.risk.marketEnvironmentRequired}
                    onChange={(event) =>
                      setSettings({
                        ...settings,
                        risk: {
                          ...settings.risk,
                          marketEnvironmentRequired: event.target.checked,
                        },
                      })
                    }
                    type="checkbox"
                  />
                  要求市场环境有 B 级以上吉气
                </label>
                <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                  <input
                    checked={settings.risk.onlyEligibleDefault}
                    onChange={(event) =>
                      setSettings({
                        ...settings,
                        risk: {
                          ...settings.risk,
                          onlyEligibleDefault: event.target.checked,
                        },
                      })
                    }
                    type="checkbox"
                  />
                  默认仅保留可执行标的
                </label>
                <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                  <input
                    checked={settings.risk.excludeInvalidCorePalaces}
                    onChange={(event) =>
                      setSettings({
                        ...settings,
                        risk: {
                          ...settings.risk,
                          excludeInvalidCorePalaces: event.target.checked,
                        },
                      })
                    }
                    type="checkbox"
                  />
                  默认剔除失效核心宫
                </label>
                <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                  <input
                    checked={settings.risk.excludeTopEvilPatterns}
                    onChange={(event) =>
                      setSettings({
                        ...settings,
                        risk: {
                          ...settings.risk,
                          excludeTopEvilPatterns: event.target.checked,
                        },
                      })
                    }
                    type="checkbox"
                  />
                  默认剔除顶级凶格
                </label>
                <label className="block">
                  <span className="mb-2 block text-sm text-[var(--text-secondary)]">
                    默认最低评级
                  </span>
                  <select
                    className="mystic-select w-full"
                    onChange={(event) =>
                      setSettings({
                        ...settings,
                        risk: {
                          ...settings.risk,
                          minRatingDefault: event.target.value as
                            | 'ALL'
                            | 'S'
                            | 'A'
                            | 'B'
                            | 'C',
                        },
                      })
                    }
                    value={settings.risk.minRatingDefault}
                  >
                    <option value="ALL">不限</option>
                    <option value="S">S</option>
                    <option value="A">A 及以上</option>
                    <option value="B">B 及以上</option>
                    <option value="C">C 及以上</option>
                  </select>
                </label>
              </div>
            </article>

            <article className="workbench-card workbench-subcard">
              <h3 className="text-xl font-semibold text-[var(--text-primary)]">强制剔除规则</h3>
              <div className="mt-4 space-y-4">
                <div>
                  <span className="mb-2 block text-sm text-[var(--text-secondary)]">
                    失效状态
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {['空亡', '击刑', '入墓', '门迫'].map((item, index) => {
                      const active = settings.risk.invalidatingStates.includes(
                        item as (typeof settings.risk.invalidatingStates)[number],
                      );

                      return (
                        <button
                          className={`workbench-pill-toggle ${active ? 'is-active' : ''}`}
                          key={`${item}-${index}`}
                          onClick={() =>
                            setSettings({
                              ...settings,
                              risk: {
                                ...settings.risk,
                                invalidatingStates: active
                                  ? settings.risk.invalidatingStates.filter(
                                      (entry) => entry !== item,
                                    )
                                  : [
                                      ...settings.risk.invalidatingStates,
                                      item as (typeof settings.risk.invalidatingStates)[number],
                                    ],
                              },
                            })
                          }
                          type="button"
                        >
                          {item}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <span className="mb-2 block text-sm text-[var(--text-secondary)]">
                    顶级凶格
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {['白虎猖狂'].map((item, index) => {
                      const active = settings.risk.topEvilPatterns.includes(
                        item as (typeof settings.risk.topEvilPatterns)[number],
                      );

                      return (
                        <button
                          className={`workbench-pill-toggle ${active ? 'is-active' : ''}`}
                          key={`${item}-${index}`}
                          onClick={() =>
                            setSettings({
                              ...settings,
                              risk: {
                                ...settings.risk,
                                topEvilPatterns: active
                                  ? settings.risk.topEvilPatterns.filter(
                                      (entry) => entry !== item,
                                    )
                                  : [
                                      ...settings.risk.topEvilPatterns,
                                      item as (typeof settings.risk.topEvilPatterns)[number],
                                    ],
                              },
                            })
                          }
                          type="button"
                        >
                          {item}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </article>
          </div>
        </section>

        <section className="workbench-card" data-testid="settings-visual-panel" id="settings-visual">
          <p className="mystic-section-label">可视化设置</p>
          <div className="mt-5 grid gap-4 xl:grid-cols-2">
            <article className="workbench-card workbench-subcard">
              <h3 className="text-xl font-semibold text-[var(--text-primary)]">安全主题预设</h3>
              <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">
                预设已经过深色界面对比度约束，不再需要直接填写 CSS。
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {WORKSPACE_VISUAL_PRESETS.map((preset) => (
                  <button
                    aria-pressed={activeVisualPreset?.id === preset.id}
                    className={`workbench-pill-toggle ${activeVisualPreset?.id === preset.id ? 'is-active' : ''}`}
                    key={preset.id}
                    onClick={() =>
                      setSettings({
                        ...settings,
                        visual: {
                          ...preset.visual,
                          ratingColors: { ...preset.visual.ratingColors },
                        },
                      })
                    }
                    type="button"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div
                className="mt-5 rounded-2xl border border-white/10 p-4"
                data-testid="settings-visual-preview"
                style={{ background: settings.visual.ratingColors.S }}
              >
                <p className="mystic-section-label">实时预览</p>
                <strong className="mt-2 block text-xl text-[var(--text-primary)]">
                  {activeVisualPreset?.label ?? '自定义强调色'}
                </strong>
                <p className="mt-2 text-sm text-[var(--text-secondary)]">
                  S 级样本 · 规则评分 42/50
                </p>
              </div>
            </article>

            <article className="workbench-card workbench-subcard">
              <h3 className="text-xl font-semibold text-[var(--text-primary)]">盘图样式</h3>
              <div className="mt-4 space-y-4">
                <label className="block">
                  <span className="mb-2 block text-sm text-[var(--text-secondary)]">
                    盘图强调色
                  </span>
                  <input
                    aria-label="盘图强调色"
                    className="h-14 w-full rounded-xl border border-white/15 bg-transparent p-2"
                    onChange={(event) =>
                      setSettings({
                        ...settings,
                        visual: {
                          ...settings.visual,
                          boardAccentColor: event.target.value,
                        },
                      })
                    }
                    type="color"
                    value={settings.visual.boardAccentColor}
                  />
                </label>
                <label className="block">
                  <span className="mb-2 block text-sm text-[var(--text-secondary)]">
                    排盘图样式密度
                  </span>
                  <select
                    className="mystic-select w-full"
                    onChange={(event) =>
                      setSettings({
                        ...settings,
                        visual: {
                          ...settings.visual,
                          boardStyle: event.target.value as
                            | 'focused'
                            | 'dense'
                            | 'minimal',
                        },
                      })
                    }
                    value={settings.visual.boardStyle}
                  >
                    <option value="focused">聚焦</option>
                    <option value="dense">紧凑</option>
                    <option value="minimal">极简</option>
                  </select>
                </label>
              </div>
            </article>
          </div>
        </section>

        <section className="workbench-card" data-testid="settings-dragon-head-panel" id="settings-dragon">
          <p className="mystic-section-label">龙头博弈配置</p>
          <div className="mt-5 grid gap-4 xl:grid-cols-2">
            <article className="workbench-card workbench-subcard">
              <h3 className="text-xl font-semibold text-[var(--text-primary)]">强度权重</h3>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">
                当前合计 {dragonWeightTotal}，执行时会按比例归一到 100。
              </p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {([
                  ['volumeRatio', '量比'],
                  ['speed10m', '10分钟涨速'],
                  ['driveRatio', '板块带动比'],
                  ['sealRatio', '封单金额比'],
                  ['breakoutFreq', '5分钟突破频次'],
                ] as const).map(([key, label]) => (
                  <label className="block" key={key}>
                    <span className="mb-2 block text-sm text-[var(--text-secondary)]">
                      {label}
                    </span>
                    <input
                      className="mystic-input"
                      max={100}
                      min={0}
                      onChange={(event) =>
                        updateDragonHeadSection('weights', {
                          ...settings.dragonHead.weights,
                          [key]: boundedNumber(event.target.value, 0, 100),
                        })
                      }
                      step={1}
                      type="number"
                      value={settings.dragonHead.weights[key]}
                    />
                  </label>
                ))}
              </div>
            </article>

            <article className="workbench-card workbench-subcard">
              <h3 className="text-xl font-semibold text-[var(--text-primary)]">切换 / 熔断阈值</h3>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-2 block text-sm text-[var(--text-secondary)]">新主线强度</span>
                  <input
                    className="mystic-input"
                    max={100}
                    min={0}
                    onChange={(event) =>
                      updateDragonHeadSection('thresholds', {
                        ...settings.dragonHead.thresholds,
                        newLeaderStrong: boundedNumber(event.target.value, 0, 100),
                      })
                    }
                    step={1}
                    type="number"
                    value={settings.dragonHead.thresholds.newLeaderStrong}
                  />
                </label>
                <label className="block">
                  <span className="mb-2 block text-sm text-[var(--text-secondary)]">老核心强度</span>
                  <input
                    className="mystic-input"
                    max={100}
                    min={0}
                    onChange={(event) =>
                      updateDragonHeadSection('thresholds', {
                        ...settings.dragonHead.thresholds,
                        oldCoreStrong: boundedNumber(event.target.value, 0, 100),
                      })
                    }
                    step={1}
                    type="number"
                    value={settings.dragonHead.thresholds.oldCoreStrong}
                  />
                </label>
                <label className="block">
                  <span className="mb-2 block text-sm text-[var(--text-secondary)]">最高标强度</span>
                  <input
                    className="mystic-input"
                    max={100}
                    min={0}
                    onChange={(event) =>
                      updateDragonHeadSection('thresholds', {
                        ...settings.dragonHead.thresholds,
                        topBoardStrong: boundedNumber(event.target.value, 0, 100),
                      })
                    }
                    step={1}
                    type="number"
                    value={settings.dragonHead.thresholds.topBoardStrong}
                  />
                </label>
                <label className="block">
                  <span className="mb-2 block text-sm text-[var(--text-secondary)]">最少首板数</span>
                  <input
                    className="mystic-input"
                    max={100}
                    min={1}
                    onChange={(event) =>
                      updateDragonHeadSection('thresholds', {
                        ...settings.dragonHead.thresholds,
                        minFirstBoardCount: boundedNumber(event.target.value, 1, 100),
                      })
                    }
                    step={1}
                    type="number"
                    value={settings.dragonHead.thresholds.minFirstBoardCount}
                  />
                </label>
                <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)] sm:col-span-2">
                  <input
                    checked={settings.dragonHead.circuitBreaker.enabled}
                    onChange={(event) =>
                      updateDragonHeadSection('circuitBreaker', {
                        ...settings.dragonHead.circuitBreaker,
                        enabled: event.target.checked,
                      })
                    }
                    type="checkbox"
                  />
                  启用灾难规避熔断
                </label>
                <label className="block">
                  <span className="mb-2 block text-sm text-[var(--text-secondary)]">跌停家数阈值</span>
                  <input
                    className="mystic-input"
                    max={1000}
                    min={0}
                    onChange={(event) =>
                      updateDragonHeadSection('circuitBreaker', {
                        ...settings.dragonHead.circuitBreaker,
                        limitDownCount: boundedNumber(event.target.value, 0, 1000),
                      })
                    }
                    step={1}
                    type="number"
                    value={settings.dragonHead.circuitBreaker.limitDownCount}
                  />
                </label>
                <label className="block">
                  <span className="mb-2 block text-sm text-[var(--text-secondary)]">昨日涨停今均幅阈值</span>
                  <input
                    className="mystic-input"
                    max={100}
                    min={-100}
                    onChange={(event) =>
                      updateDragonHeadSection('circuitBreaker', {
                        ...settings.dragonHead.circuitBreaker,
                        yesterdayLimitUpAvgReturn: boundedNumber(event.target.value, -100, 100),
                      })
                    }
                    step={0.1}
                    type="number"
                    value={settings.dragonHead.circuitBreaker.yesterdayLimitUpAvgReturn}
                  />
                </label>
                <label className="block">
                  <span className="mb-2 block text-sm text-[var(--text-secondary)]">空间板高度阈值</span>
                  <input
                    className="mystic-input"
                    max={100}
                    min={0}
                    onChange={(event) =>
                      updateDragonHeadSection('circuitBreaker', {
                        ...settings.dragonHead.circuitBreaker,
                        maxBoardHeight: boundedNumber(event.target.value, 0, 100),
                      })
                    }
                    step={1}
                    type="number"
                    value={settings.dragonHead.circuitBreaker.maxBoardHeight}
                  />
                </label>
              </div>
            </article>
          </div>

          <div className="mt-4 grid gap-4 xl:grid-cols-2">
            <article className="workbench-card workbench-subcard">
              <h3 className="text-xl font-semibold text-[var(--text-primary)]">人工维护与黑名单</h3>
              <label className="mt-4 block">
                <span className="mb-2 block text-sm text-[var(--text-secondary)]">题材关键词库</span>
                <textarea
                  className="mystic-input min-h-28 w-full"
                  onChange={(event) =>
                    updateDragonHeadSection('manual', {
                      ...settings.dragonHead.manual,
                      keywordLibrary: event.target.value
                        .split('\n')
                        .map((item) => item.trim())
                        .filter(Boolean),
                    })
                  }
                  value={settings.dragonHead.manual.keywordLibrary.join('\n')}
                />
              </label>
              <label className="mt-4 block">
                <span className="mb-2 block text-sm text-[var(--text-secondary)]">黑名单</span>
                <textarea
                  className="mystic-input min-h-24 w-full"
                  onChange={(event) =>
                    updateDragonHeadSection('manual', {
                      ...settings.dragonHead.manual,
                      blacklist: event.target.value
                        .split('\n')
                        .map((item) => item.trim())
                        .filter(Boolean),
                    })
                  }
                  value={settings.dragonHead.manual.blacklist.join('\n')}
                />
              </label>
            </article>

            <article className="workbench-card workbench-subcard">
              <h3 className="text-xl font-semibold text-[var(--text-primary)]">模板与手册入口</h3>
              <div className="mt-4 grid gap-3">
                <a className="mystic-chip justify-center" href="/templates/dragon-head-strategy.json">
                  下载半自动策略模板 JSON
                </a>
                <a className="mystic-chip justify-center" href="/templates/leader-gene-template.csv">
                  下载龙头基因库模板
                </a>
                <a className="mystic-chip justify-center" href="/templates/emotion-cycle-template.csv">
                  下载情绪周期坐标卡
                </a>
                <a className="mystic-chip justify-center" href="/templates/execution-review-template.csv">
                  下载知行合一验证表
                </a>
              </div>
              <div className="mt-4 rounded-[1rem] border border-white/10 bg-white/5 p-4 text-sm text-[var(--text-secondary)]">
                每周维护: {settings.dragonHead.manual.weeklyTasks.join(' / ')}
              </div>
            </article>
          </div>
        </section>
        </div>
      </div>

      {transferMode ? (
        <div className="workbench-overlay">
          <section
            aria-labelledby="settings-transfer-dialog-title"
            aria-modal="true"
            className="workbench-dialog workbench-dialog-wide"
            onKeyDown={handleTransferDialogKeyDown}
            ref={transferDialogRef}
            role="dialog"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="mystic-section-label">{transferMode === 'export' ? '导出配置' : '导入配置'}</p>
                <h3
                  className="mt-2 text-2xl font-semibold text-[var(--text-primary)]"
                  id="settings-transfer-dialog-title"
                >
                  {transferMode === 'export' ? '复制当前 JSON' : '粘贴 JSON 后导入'}
                </h3>
              </div>
              <button
                className="mystic-chip"
                data-hotkey-dismiss="true"
                onClick={closeTransfer}
                ref={transferCloseButtonRef}
                type="button"
              >
                关闭
              </button>
            </div>
            <textarea
              aria-label={transferMode === 'export' ? '当前配置 JSON' : '待导入配置 JSON'}
              className="mystic-input mt-5 min-h-[320px]"
              onChange={(event) => setTransferValue(event.target.value)}
              readOnly={transferMode === 'export'}
              value={transferValue}
            />
            {transferMessage ? (
              <p className="mt-3 text-sm text-[var(--text-secondary)]">{transferMessage}</p>
            ) : null}
            {transferMode === 'import' ? (
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  className="mystic-button-primary"
                  data-hotkey-primary="true"
                  onClick={() => {
                    const result = importSettings(transferValue);

                    setTransferMessage(
                      result.ok ? '配置已导入并立即生效。' : result.message,
                    );
                  }}
                  type="button"
                >
                  导入并应用
                </button>
              </div>
            ) : null}
          </section>
        </div>
      ) : null}
    </section>
  );
}

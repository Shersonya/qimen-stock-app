import { render, screen } from '@testing-library/react';

import { ExpandedPalaceGrid } from '@/components/ExpandedPalaceGrid';
import { MobilePalaceExplorer } from '@/components/MobilePalaceExplorer';
import type { QimenPalace } from '@/lib/contracts/qimen';
import { getDemoQimenResponse } from '@/lib/demo-fixtures';

function findPalaceButton(elements: HTMLElement[], palace: QimenPalace) {
  const button = elements.find(
    (element) => element.getAttribute('aria-label') === `${palace.name}宫 ${palace.star}`,
  );

  if (!button) {
    throw new Error(`未找到 ${palace.name}宫的交互按钮。`);
  }

  return button;
}

describe('palace selection accessibility state', () => {
  it('announces filter selection in selection mode and focus selection otherwise', () => {
    const palaces = getDemoQimenResponse('600519').qimen.palaces;
    const focusedPalace = palaces[0];
    const filteredPalace = palaces[1];

    if (!focusedPalace || !filteredPalace) {
      throw new Error('测试排盘至少需要两个宫位。');
    }

    const { rerender } = render(
      <>
        <MobilePalaceExplorer
          detailCardTestId="selection-mobile-detail-card"
          detailTestId="selection-mobile-detail"
          layoutTestId="selection-mobile-layout"
          onSelectPalace={() => {}}
          overviewTestId="selection-mobile-overview"
          palaceTestId="selection-mobile-palace"
          palaces={palaces}
          selectedFilterPositions={[filteredPalace.position]}
          selectedPalaceIndex={focusedPalace.index}
          selectionMode
          status="ready"
        />
        <ExpandedPalaceGrid
          isFilterSelected={(position) => position === filteredPalace.position}
          palaceTestId="selection-desktop-palace"
          palaces={palaces}
          selectedPalaceIndex={focusedPalace.index}
          selectionMode
          status="ready"
        />
      </>,
    );

    let mobileCards = screen.getAllByTestId('selection-mobile-palace');
    let desktopCards = screen.getAllByTestId('selection-desktop-palace');

    expect(findPalaceButton(mobileCards, focusedPalace)).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(findPalaceButton(mobileCards, filteredPalace)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(findPalaceButton(desktopCards, focusedPalace)).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(findPalaceButton(desktopCards, filteredPalace)).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    rerender(
      <>
        <MobilePalaceExplorer
          detailCardTestId="selection-mobile-detail-card"
          detailTestId="selection-mobile-detail"
          layoutTestId="selection-mobile-layout"
          onSelectPalace={() => {}}
          overviewTestId="selection-mobile-overview"
          palaceTestId="selection-mobile-palace"
          palaces={palaces}
          selectedFilterPositions={[filteredPalace.position]}
          selectedPalaceIndex={focusedPalace.index}
          status="ready"
        />
        <ExpandedPalaceGrid
          isFilterSelected={(position) => position === filteredPalace.position}
          palaceTestId="selection-desktop-palace"
          palaces={palaces}
          selectedPalaceIndex={focusedPalace.index}
          status="ready"
        />
      </>,
    );

    mobileCards = screen.getAllByTestId('selection-mobile-palace');
    desktopCards = screen.getAllByTestId('selection-desktop-palace');

    expect(findPalaceButton(mobileCards, focusedPalace)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(findPalaceButton(mobileCards, filteredPalace)).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(findPalaceButton(desktopCards, focusedPalace)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(findPalaceButton(desktopCards, filteredPalace)).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });
});

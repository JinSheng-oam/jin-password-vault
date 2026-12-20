export const GLASS_NAV_HEIGHT = 64;
export const GLASS_NAV_BOTTOM_GAP = 8;
export const GLASS_FAB_HEIGHT = 48;
export const GLASS_FAB_NAV_GAP = 12;
export const GLASS_CONTENT_END_GAP = 16;

export function getGlassBottomLayout(insetsBottom: number) {
  const navBottom = insetsBottom + GLASS_NAV_BOTTOM_GAP;
  const fabBottom = navBottom + GLASS_NAV_HEIGHT + GLASS_FAB_NAV_GAP;
  const listPaddingBottom = fabBottom + GLASS_FAB_HEIGHT + GLASS_CONTENT_END_GAP;
  const navOnlyPaddingBottom = navBottom + GLASS_NAV_HEIGHT + 24;
  return { navBottom, fabBottom, listPaddingBottom, navOnlyPaddingBottom };
}

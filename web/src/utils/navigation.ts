import type { MainView } from "../components/Sidebar";

export type MobileSheetState = "collapsed" | "half" | "full";

export interface BackStackSnapshot {
  contextMenuOpen: boolean;
  saveModalOpen: boolean;
  shortcutsOpen: boolean;
  mobileSearchOpen: boolean;
  nowPlayingOpen: boolean;
  mobileSheetState: MobileSheetState;
  activeView: MainView;
  viewHistory: MainView[];
}

export type BackAction =
  | "close_context_menu"
  | "close_save_modal"
  | "close_shortcuts"
  | "close_mobile_search"
  | "collapse_sheet_to_half"
  | "collapse_now_playing_sheet"
  | "close_now_playing"
  | "pop_view"
  | "none";

export function resolveBackAction(snapshot: BackStackSnapshot): BackAction {
  if (snapshot.contextMenuOpen) return "close_context_menu";
  if (snapshot.saveModalOpen) return "close_save_modal";
  if (snapshot.shortcutsOpen) return "close_shortcuts";
  if (snapshot.mobileSearchOpen) return "close_mobile_search";
  if (snapshot.nowPlayingOpen && snapshot.mobileSheetState === "full") {
    return "collapse_sheet_to_half";
  }
  if (snapshot.nowPlayingOpen && snapshot.mobileSheetState === "half") {
    return "collapse_now_playing_sheet";
  }
  if (snapshot.nowPlayingOpen) return "close_now_playing";
  if (snapshot.activeView !== "home" || snapshot.viewHistory.length > 0) {
    return "pop_view";
  }
  return "none";
}

export function hasDismissibleBackTarget(snapshot: BackStackSnapshot): boolean {
  return resolveBackAction(snapshot) !== "none";
}

export function computeBackDepth(snapshot: BackStackSnapshot): number {
  let depth = 0;
  if (snapshot.activeView !== "home" || snapshot.viewHistory.length > 0) {
    depth += Math.max(1, snapshot.viewHistory.length);
  }
  if (snapshot.nowPlayingOpen) {
    depth += 1;
    if (snapshot.mobileSheetState === "half") {
      depth += 1;
    } else if (snapshot.mobileSheetState === "full") {
      depth += 2;
    }
  }
  if (snapshot.mobileSearchOpen) depth += 1;
  if (snapshot.shortcutsOpen) depth += 1;
  if (snapshot.saveModalOpen) depth += 1;
  if (snapshot.contextMenuOpen) depth += 1;
  return depth;
}

export function pushViewHistory(
  history: MainView[],
  current: MainView,
  next: MainView,
  allowSameView = false
): MainView[] {
  if (next === "home") {
    return [];
  }
  if (!allowSameView && current === next) {
    return history;
  }
  const appended = [...history, current];
  return appended.length > 20 ? appended.slice(appended.length - 20) : appended;
}

export interface ReconcilePopAction {
  nextSuppressCount: number;
  nextHistoryDepth: number;
  pushToDepth: number | null;
  goDelta: number | null;
  unwindSteps: number;
}

/**
 * Reconciles a `popstate` event against pending programmatic `history.go` calls
 * and the current React target depth so rapid close/reopen cannot desync Back.
 */
export function reconcilePopState(params: {
  poppedDepth: number;
  historyDepth: number;
  targetDepth: number;
  suppressCount: number;
}): ReconcilePopAction {
  const { poppedDepth, historyDepth, targetDepth, suppressCount } = params;
  if (suppressCount > 0) {
    const nextSuppress = suppressCount - 1;
    if (poppedDepth < targetDepth) {
      return {
        nextSuppressCount: nextSuppress,
        nextHistoryDepth: targetDepth,
        pushToDepth: targetDepth,
        goDelta: null,
        unwindSteps: 0,
      };
    }
    if (poppedDepth > targetDepth) {
      return {
        nextSuppressCount: nextSuppress + 1,
        nextHistoryDepth: targetDepth,
        pushToDepth: null,
        goDelta: targetDepth - poppedDepth,
        unwindSteps: 0,
      };
    }
    return {
      nextSuppressCount: nextSuppress,
      nextHistoryDepth: poppedDepth,
      pushToDepth: null,
      goDelta: null,
      unwindSteps: 0,
    };
  }

  if (poppedDepth < historyDepth) {
    return {
      nextSuppressCount: 0,
      nextHistoryDepth: poppedDepth,
      pushToDepth: null,
      goDelta: null,
      unwindSteps: historyDepth - poppedDepth,
    };
  }

  return {
    nextSuppressCount: 0,
    nextHistoryDepth: historyDepth,
    pushToDepth: null,
    goDelta: null,
    unwindSteps: 0,
  };
}

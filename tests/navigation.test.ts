import { describe, expect, test } from "bun:test";
import {
  computeBackDepth,
  hasDismissibleBackTarget,
  pushViewHistory,
  reconcilePopState,
  resolveBackAction,
  type BackStackSnapshot,
} from "../web/src/utils/navigation";

const baseSnapshot: BackStackSnapshot = {
  contextMenuOpen: false,
  saveModalOpen: false,
  shortcutsOpen: false,
  mobileSearchOpen: false,
  nowPlayingOpen: false,
  mobileSheetState: "collapsed",
  activeView: "home",
  viewHistory: [],
};

describe("web/src/utils/navigation back stack", () => {
  test("resolves highest-priority overlay or sheet layer first", () => {
    expect(resolveBackAction(baseSnapshot)).toBe("none");
    expect(hasDismissibleBackTarget(baseSnapshot)).toBe(false);

    expect(
      resolveBackAction({
        ...baseSnapshot,
        contextMenuOpen: true,
        saveModalOpen: true,
        nowPlayingOpen: true,
        mobileSheetState: "full",
        activeView: "settings",
      })
    ).toBe("close_context_menu");

    expect(
      resolveBackAction({
        ...baseSnapshot,
        saveModalOpen: true,
        shortcutsOpen: true,
        nowPlayingOpen: true,
      })
    ).toBe("close_save_modal");

    expect(
      resolveBackAction({
        ...baseSnapshot,
        shortcutsOpen: true,
        mobileSearchOpen: true,
      })
    ).toBe("close_shortcuts");

    expect(
      resolveBackAction({
        ...baseSnapshot,
        mobileSearchOpen: true,
        nowPlayingOpen: true,
      })
    ).toBe("close_mobile_search");

    expect(
      resolveBackAction({
        ...baseSnapshot,
        nowPlayingOpen: true,
        mobileSheetState: "full",
        activeView: "library",
      })
    ).toBe("collapse_sheet_to_half");

    expect(
      resolveBackAction({
        ...baseSnapshot,
        nowPlayingOpen: true,
        mobileSheetState: "half",
        activeView: "library",
      })
    ).toBe("collapse_now_playing_sheet");

    expect(
      resolveBackAction({
        ...baseSnapshot,
        nowPlayingOpen: true,
        mobileSheetState: "collapsed",
        activeView: "library",
      })
    ).toBe("close_now_playing");

    expect(
      resolveBackAction({
        ...baseSnapshot,
        activeView: "settings",
      })
    ).toBe("pop_view");
  });

  test("manages dashboard view history cleanly without duplicates", () => {
    let history = pushViewHistory([], "home", "explore");
    expect(history).toEqual(["home"]);

    history = pushViewHistory(history, "explore", "explore");
    expect(history).toEqual(["home"]);

    history = pushViewHistory(history, "explore", "artist");
    expect(history).toEqual(["home", "explore"]);

    // Artist-to-artist drill-down preserves parent when allowSameView=true
    history = pushViewHistory(history, "artist", "artist", true);
    expect(history).toEqual(["home", "explore", "artist"]);

    history = pushViewHistory(history, "artist", "home");
    expect(history).toEqual([]);
  });

  test("reconciles async history.go popstate events without desyncing depth", () => {
    // Programmatic go(-1) settles cleanly at targetDepth
    expect(
      reconcilePopState({
        poppedDepth: 0,
        historyDepth: 0,
        targetDepth: 0,
        suppressCount: 1,
      })
    ).toEqual({
      nextSuppressCount: 0,
      nextHistoryDepth: 0,
      pushToDepth: null,
      goDelta: null,
      unwindSteps: 0,
    });

    // Rapid close -> reopen before async popstate fires: browser dropped to 0 while React wants 1
    expect(
      reconcilePopState({
        poppedDepth: 0,
        historyDepth: 1,
        targetDepth: 1,
        suppressCount: 1,
      })
    ).toEqual({
      nextSuppressCount: 0,
      nextHistoryDepth: 1,
      pushToDepth: 1,
      goDelta: null,
      unwindSteps: 0,
    });

    // Double close while first go(-1) was in flight: popped to 1 while targetDepth is now 0
    expect(
      reconcilePopState({
        poppedDepth: 1,
        historyDepth: 0,
        targetDepth: 0,
        suppressCount: 1,
      })
    ).toEqual({
      nextSuppressCount: 1,
      nextHistoryDepth: 0,
      pushToDepth: null,
      goDelta: -1,
      unwindSteps: 0,
    });

    // User hardware Back press unwinds stack
    expect(
      reconcilePopState({
        poppedDepth: 1,
        historyDepth: 3,
        targetDepth: 3,
        suppressCount: 0,
      })
    ).toEqual({
      nextSuppressCount: 0,
      nextHistoryDepth: 1,
      pushToDepth: null,
      goDelta: null,
      unwindSteps: 2,
    });
  });

  test("computes exact stack depth for multi-layer Back unwinding", () => {
    expect(computeBackDepth(baseSnapshot)).toBe(0);
    expect(
      computeBackDepth({
        ...baseSnapshot,
        activeView: "explore",
        viewHistory: ["home"],
      })
    ).toBe(1);
    expect(
      computeBackDepth({
        ...baseSnapshot,
        nowPlayingOpen: true,
        mobileSheetState: "collapsed",
      })
    ).toBe(1);
    expect(
      computeBackDepth({
        ...baseSnapshot,
        nowPlayingOpen: true,
        mobileSheetState: "half",
      })
    ).toBe(2);
    expect(
      computeBackDepth({
        ...baseSnapshot,
        activeView: "artist",
        viewHistory: ["home", "explore"],
        nowPlayingOpen: true,
        mobileSheetState: "full",
        contextMenuOpen: true,
      })
    ).toBe(6);
  });
});

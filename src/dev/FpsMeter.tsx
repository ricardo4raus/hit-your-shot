/**
 * Development only (docs/dev-notes.md "Test panel"): a tiny FPS meter over the game, switched on in the test panel. A frame callback on
 * the UI thread records every frame's time; twice a second the label shows the average frame rate and the worst frame of the last 2 s.
 * It costs nothing in store builds: the screen requires this file only behind __DEV__, and with the switch off nothing is mounted (no
 * frame callback). Developer text, so English here instead of src/content/strings.ts.
 */
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { runOnJS, useFrameCallback, useSharedValue, type FrameInfo } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';

import { TOP_BAR_HEIGHT } from '@/features/play/TopBar';
import { AppText, border, colors, radius } from '@/ui';

import { frameStats, makeRing, recordFrame } from './fpsStats';

const WINDOW_MS = 2000;
const REPORT_MS = 500;

/** The test panel's switch. */
export const useFpsSwitch = create<{ on: boolean; toggle(): void }>((set, get) => ({
  on: false,
  toggle: () => set({ on: !get().on }),
}));

/** Mounted by the home screen in development builds; renders nothing while the switch is off. */
export function FpsOverlay() {
  const on = useFpsSwitch((s) => s.on);
  return on ? <FpsMeter /> : null;
}

function FpsMeter() {
  const insets = useSafeAreaInsets();
  const [label, setLabel] = useState('… fps');
  const ring = useSharedValue(makeRing());
  const lastReport = useSharedValue(0);
  const stats = useSharedValue({ fps: 0, worst: 0 });
  const onFrame = useCallback(
    (info: FrameInfo) => {
      'worklet';
      const dt = info.timeSincePreviousFrame;
      if (dt === null) return;
      const r = ring.value;
      recordFrame(r, info.timestamp, dt);
      if (info.timestamp - lastReport.value < REPORT_MS) return;
      lastReport.value = info.timestamp;
      const s = stats.value;
      frameStats(r, info.timestamp, WINDOW_MS, s);
      runOnJS(setLabel)(`${s.fps.toFixed(0)} fps · worst ${s.worst.toFixed(0)} ms`);
    },
    [ring, lastReport, stats],
  );
  useFrameCallback(onFrame, true);
  return (
    <View style={[styles.wrap, { top: insets.top + TOP_BAR_HEIGHT + 4 }]} pointerEvents="none">
      <View style={styles.pill}>
        <AppText variant="caption" color={colors.paper} tabular>
          {label}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    borderWidth: border.thin,
    borderColor: colors.ink,
    backgroundColor: colors.ink,
  },
});

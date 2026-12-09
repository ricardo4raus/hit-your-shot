/**
 * Test panel at the bottom of settings, development builds only (`__DEV__`; never in a store build). docs/dev-notes.md "Test panel".
 * Instant round, the simulator's bot playing many rounds and buying, money for jumping ahead, and the switch of the FPS meter
 * (FpsMeter.tsx). Developer text, so English labels here instead of src/content/strings.ts.
 */
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { formatMoney } from '@/engine';
import { useGame } from '@/store/game';
import { AppText, OutlinedText, StickerButton, border, colors, radius, space } from '@/ui';

import { autoPlay, instantRound, stopAutoPlay } from './autoplay';
import { useFpsSwitch } from './FpsMeter';

const ROUND_COUNTS = [10, 100, 1000] as const;
const MONEY_STEPS = [
  { amount: 1_000, label: '+1K' },
  { amount: 1_000_000, label: '+1M' },
] as const;

export function TestPanel() {
  const [running, setRunning] = useState(false);
  const fpsOn = useFpsSwitch((s) => s.on);
  const [note, setNote] = useState('Rounds here skip the animation and use the simulator bot’s aim.');

  // Closing Settings (or Start over, which closes it) stops a running auto-play at its next yield.
  useEffect(() => stopAutoPlay, []);

  const playOne = useCallback(() => {
    const status = instantRound();
    const r = useGame.getState().result;
    setNote(status.ok && r ? `Round: ${formatMoney(r.money)}, ${r.hits} of ${r.shots} in.` : `Refused: ${status.ok ? 'no result' : status.error}`);
  }, []);

  const playMany = useCallback(async (n: number) => {
    setRunning(true);
    try {
      setNote(`Playing… 0 of ${n}`);
      const res = await autoPlay(n, (done) => setNote(`Playing… ${done} of ${n}`));
      const sport = useGame.getState().state.sports[useGame.getState().state.currentSport];
      const time = `${(res.ms / 1000).toFixed(1)} s`;
      const stopped = res.error ? ` Stopped early: ${res.error}.` : '';
      setNote(`${res.rounds} rounds and ${res.purchases} purchases in ${time}. Money ${formatMoney(sport.money)}, ${sport.limbs} arms.${stopped}`);
    } finally {
      setRunning(false);
    }
  }, []);

  const addMoney = useCallback((amount: number) => {
    const status = useGame.getState().actions.devAddMoney(amount);
    setNote(status.ok ? `Added ${formatMoney(amount)}.` : `Refused: ${status.error}`);
  }, []);

  return (
    <View style={styles.well}>
      <OutlinedText size={20} color={colors.paper}>
        Test panel
      </OutlinedText>
      <StickerButton title="Instant round" color={colors.blue} size="sm" disabled={running} onPress={playOne} />
      <AppText variant="body" color={colors.onPanel}>
        Bot plays and buys
      </AppText>
      <View style={styles.row}>
        {ROUND_COUNTS.map((n) => (
          <StickerButton key={n} title={String(n)} color={colors.blue} size="sm" disabled={running} onPress={() => void playMany(n)} outerStyle={styles.cell} />
        ))}
      </View>
      <AppText variant="body" color={colors.onPanel}>
        Add money
      </AppText>
      <View style={styles.row}>
        {MONEY_STEPS.map((m) => (
          <StickerButton key={m.label} title={m.label} color={colors.good} size="sm" disabled={running} onPress={() => addMoney(m.amount)} outerStyle={styles.cell} />
        ))}
      </View>
      <StickerButton title={fpsOn ? 'Hide FPS meter' : 'Show FPS meter'} color={colors.blue} size="sm" onPress={useFpsSwitch.getState().toggle} />
      <AppText variant="body" color={colors.onPanelSoft}>
        {note}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  well: {
    marginTop: space.xl,
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.well + 4,
    borderWidth: border.thin,
    borderColor: colors.ink,
    borderStyle: 'dashed',
    backgroundColor: colors.well,
  },
  row: { flexDirection: 'row', gap: space.sm },
  cell: { flex: 1 },
});

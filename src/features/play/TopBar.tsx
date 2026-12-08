/**
 * The top bar: the money box in the middle and a round 3D settings button in the top right corner, nothing else (design rules section 6).
 * The money box hangs from the top edge of the screen (owner 2026-12-08): it starts at the screen edge, under the status bar and the
 * camera cutout, and its rounded bottom holds the green banknotes and the white Nunito digits on a dark navy face, darker than the cards'
 * tray so the digits read on any sky. Three flex columns, so the corners stay corners on every width. The digits are tabular in a fixed
 * minimum width so they do not jump while the money counts; the digits and the banknotes pop on a hit (ui/feedback.ts), the box stays put.
 */
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { strings } from '@/content/strings';
import { selectMoney, useGame } from '@/store/game';
import { Money, RoundButton, border, colors, depth, drop, moneyPulse, shade, space, vgrad } from '@/ui';
import { GearGlyph } from '@/ui/glyphs';

/** The money box's face: darker than the tray navy, lit a little from the top. */
const BOX_TOP = colors.panelDeep;
const BOX_LOW = shade(colors.panelDeep, -0.35);
const BOX_LIP = shade(colors.panelDeep, -0.6);
const BOX_RADIUS = 18;
/** Wide enough to cover a phone's camera cutout in the middle of the top edge. */
const BOX_MIN_WIDTH = 150;

export interface TopBarProps {
  /** The safe area's top inset: the box reaches up past it to the screen edge, the content sits under it. */
  inset: number;
}

export function TopBar({ inset }: TopBarProps) {
  const money = useGame(selectMoney);
  const router = useRouter();
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: moneyPulse.value }] }));
  return (
    <View style={styles.row} pointerEvents="box-none">
      <View style={[styles.side, { paddingTop: inset + space.sm }]} />
      <View style={styles.box}>
        <View style={[styles.face, { paddingTop: inset + 14 }]}>
          <Animated.View style={pop}>
            <Money amount={money} size="md" color={colors.onPanel} live />
          </Animated.View>
        </View>
      </View>
      <View style={[styles.side, styles.right, { paddingTop: inset + space.sm }]}>
        <RoundButton accessibilityLabel={strings.settings.title} color={colors.blue} onPress={() => router.push('/settings')}>
          <GearGlyph size={22} color={colors.paper} />
        </RoundButton>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: space.md },
  side: { flex: 1 },
  right: { alignItems: 'flex-end' },
  // The ink outline on the sides and the bottom only: the top is the screen edge.
  box: {
    minWidth: BOX_MIN_WIDTH,
    borderWidth: border.width,
    borderTopWidth: 0,
    borderColor: colors.ink,
    borderBottomLeftRadius: BOX_RADIUS,
    borderBottomRightRadius: BOX_RADIUS,
    backgroundColor: BOX_LIP,
    paddingBottom: depth.lipSm,
    boxShadow: drop.button,
    overflow: 'hidden',
  },
  face: {
    flexGrow: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 10,
    paddingLeft: 12,
    paddingRight: 18,
    borderBottomLeftRadius: BOX_RADIUS - border.width,
    borderBottomRightRadius: BOX_RADIUS - border.width,
    backgroundColor: BOX_LOW,
    backgroundImage: vgrad(BOX_TOP, BOX_LOW),
  },
});

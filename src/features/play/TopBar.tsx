/**
 * The top bar: the money box on the left and a round 3D settings button in the top right corner, nothing else (design rules section 6).
 * The money box is attached to the left edge of the screen (owner 2026-12-09): it starts at the screen edge with no outline there, and its
 * rounded right end holds the green banknotes and the white Nunito digits on a dark navy face, darker than the cards' tray so the digits
 * read on any sky. It sits under the status bar, level with the settings button. The digits are tabular in a fixed minimum width so they
 * do not jump while the money counts; the digits and the banknotes pop on a hit (ui/feedback.ts), the box stays put.
 * In the portal round the settings button is hidden from the end of the shoot until the round's result (the portal and the catch,
 * design rules section 9.1): the drag catches balls across the whole screen, and a stray tap must not leave the catch.
 */
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { strings } from '@/content/strings';
import { selectMoney, useGame } from '@/store/game';
import { Money, RoundButton, border, colors, depth, drop, moneyPulse, radius, shade, space, touch, vgrad } from '@/ui';
import { GearGlyph } from '@/ui/glyphs';

/** The money box's face: darker than the tray navy, lit a little from the top. */
const BOX_TOP = colors.panelDeep;
const BOX_LOW = shade(colors.panelDeep, -0.35);
const BOX_LIP = shade(colors.panelDeep, -0.6);
const BOX_RADIUS = radius.button;
/** Wide enough for "999.99K", so the box's right end stays put while the money counts within K, M, B or T. */
const BOX_MIN_WIDTH = 156;
/** Room right of the digits for the pop on a hit (scale 1.12). */
const BOX_PAD_RIGHT = 18;

/** Where the top bar ends, under the safe area's top inset: its margin and the 48 pt row (money box, settings button). */
export const TOP_BAR_HEIGHT = space.sm + touch.min;

export function TopBar() {
  const money = useGame(selectMoney);
  const router = useRouter();
  const inCatch = useGame((s) => s.phase === 'playing' && s.stage !== 'shoot');
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: moneyPulse.value }] }));
  return (
    <View style={styles.row} pointerEvents="box-none">
      <View style={styles.box}>
        <View style={styles.face}>
          <Animated.View style={pop}>
            <Money amount={money} size="md" color={colors.onPanel} live />
          </Animated.View>
        </View>
      </View>
      {inCatch ? null : (
        <RoundButton accessibilityLabel={strings.settings.title} color={colors.blue} onPress={() => router.push('/settings')}>
          <GearGlyph size={22} color={colors.paper} />
        </RoundButton>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    position: 'absolute',
    top: space.sm,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingRight: space.md,
  },
  // The ink outline on the top, the right and the bottom only: the left side is the screen edge.
  box: {
    minWidth: BOX_MIN_WIDTH,
    borderWidth: border.width,
    borderLeftWidth: 0,
    borderColor: colors.ink,
    borderTopRightRadius: BOX_RADIUS,
    borderBottomRightRadius: BOX_RADIUS,
    backgroundColor: BOX_LIP,
    paddingBottom: depth.lipSm,
    boxShadow: drop.button,
    overflow: 'hidden',
  },
  face: {
    flexGrow: 0,
    minHeight: touch.min - depth.lipSm - 2 * border.width,
    alignItems: 'flex-start',
    justifyContent: 'center',
    paddingLeft: space.md,
    paddingRight: BOX_PAD_RIGHT,
    borderTopRightRadius: BOX_RADIUS - border.width,
    borderBottomRightRadius: BOX_RADIUS - border.width,
    backgroundColor: BOX_LOW,
    backgroundImage: vgrad(BOX_TOP, BOX_LOW),
  },
});

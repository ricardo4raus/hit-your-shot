/**
 * Money on screen (owner 2026-11-19: "a green money icon that makes sense and the numbers like a normal mobile game"): a green money icon,
 * then plain bold digits in Nunito. Never display lettering. The icon is two green banknotes, one over the other, both tilted (owner
 * 2026-12-08, replacing the coin): each bill has a face lit from the top, a lighter inner panel and a round seal with the dollar sign, in
 * ink outlines (owner 2026-11-22: no edge or drop under the icon or the digits, it read as a doubled bottom border). One component at four
 * sizes: prices on buttons, the money box, the round's result.
 */
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { formatAmount, formatMoney } from '@/engine';

import { AppText } from './text';
import { border, colors, font, shade, vgrad } from './theme';

export type MoneySize = 'sm' | 'md' | 'lg' | 'xl';

const GLYPH: Record<MoneySize, number> = { sm: 20, md: 28, lg: 34, xl: 44 };
const DIGITS: Record<MoneySize, number> = { sm: 16, md: 20, lg: 26, xl: 34 };
const GAP: Record<MoneySize, number> = { sm: 4, md: 6, lg: 8, xl: 8 };

const BILL_TOP = shade(colors.good, 0.12);
const BILL_LOW = shade(colors.good, -0.14);
const PANEL = shade(colors.good, 0.42);
/** Below this size the seal's dollar sign and the corner dots are too small to read and are left out. */
const DETAIL_MIN = 26;

interface BillProps {
  size: number;
  /** Center of the bill in the glyph box. */
  cx: number;
  cy: number;
  rotate: number;
}

/** One banknote: the lit face, the lighter inner panel, two dots and the round seal with "$". */
function Bill({ size, cx, cy, rotate }: BillProps) {
  const w = size * 0.88;
  const h = size * 0.5;
  const bw = size >= 40 ? border.width : border.thin;
  const line = size >= 34 ? 1.5 : 1;
  const inset = Math.max(1.5, h * 0.1);
  const seal = h * 0.56;
  const dot = h * 0.16;
  const detail = size >= DETAIL_MIN;
  return (
    <View
      style={[
        styles.bill,
        {
          left: cx - w / 2,
          top: cy - h / 2,
          width: w,
          height: h,
          borderRadius: h * 0.14,
          borderWidth: bw,
          backgroundImage: vgrad(BILL_TOP, BILL_LOW),
          transform: [{ rotate: `${rotate}deg` }],
        },
      ]}
    >
      <View style={[styles.panel, { top: inset, bottom: inset, left: inset, right: inset, borderRadius: h * 0.08, borderWidth: detail ? line : 0 }]} />
      {detail ? (
        <>
          <View style={[styles.dot, { width: dot, height: dot, borderRadius: dot / 2, borderWidth: line, left: w * 0.2 - dot / 2 - bw }]} />
          <View style={[styles.dot, { width: dot, height: dot, borderRadius: dot / 2, borderWidth: line, right: w * 0.2 - dot / 2 - bw }]} />
        </>
      ) : null}
      <View style={[styles.seal, { width: seal, height: seal, borderRadius: seal / 2, borderWidth: line }]}>
        {detail ? (
          <AppText color={colors.ink} style={[styles.sign, { fontSize: seal * 0.78, lineHeight: seal }]}>
            $
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

export interface MoneyGlyphProps {
  size?: number;
}

/** Two green banknotes, the front one up and to the right, both tilted clockwise. Decorative; the tilted bills stay inside the size × size box. */
export function MoneyGlyph({ size = 22 }: MoneyGlyphProps) {
  return (
    <View style={{ width: size, height: size }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden aria-hidden>
      <Bill size={size} cx={size * 0.48} cy={size * 0.64} rotate={8} />
      <Bill size={size} cx={size * 0.52} cy={size * 0.38} rotate={12} />
    </View>
  );
}

export interface MoneyProps {
  amount: number;
  size?: MoneySize;
  color?: string;
  /** "+" before the digits for a gain. */
  plus?: boolean;
  /** Tabular digits and a fixed minimum width for a number that changes every frame. */
  live?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Money({ amount, size = 'md', color = colors.ink, plus, live, style }: MoneyProps) {
  const text = (plus ? '+' : '') + formatAmount(amount);
  const fs = DIGITS[size];
  return (
    <View style={[styles.row, { gap: GAP[size] }, style]} accessibilityLabel={`${plus ? '+' : ''}${formatMoney(amount)}`}>
      <MoneyGlyph size={GLYPH[size]} />
      <AppText
        color={color}
        tabular={live}
        numberOfLines={1}
        style={[
          { fontFamily: font.family.bold, fontSize: fs, lineHeight: Math.round(fs * 1.25) },
          live && { minWidth: fs * 3.2, textAlign: 'left' },
        ]}
      >
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  bill: { position: 'absolute', borderColor: colors.ink, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  panel: { position: 'absolute', backgroundColor: PANEL, borderColor: colors.ink },
  dot: { position: 'absolute', backgroundColor: PANEL, borderColor: colors.ink },
  seal: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.good, borderColor: colors.ink },
  sign: { fontFamily: font.family.bold, includeFontPadding: false, textAlign: 'center', textAlignVertical: 'center' },
});

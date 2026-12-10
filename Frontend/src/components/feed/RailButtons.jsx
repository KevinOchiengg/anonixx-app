/** The feed rail's round buttons (like, comment, save, share…), shared by drops and ads. */
import React, { useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Pressable as GHPressable } from 'react-native-gesture-handler';
import { THEME } from '../../utils/theme';

// Every drop's rail fades out the moment a swipe starts and back in on the drop it lands on.
export const railOpacity = new Animated.Value(1);
export const fadeRail = (show) => Animated.timing(railOpacity, {
  toValue: show ? 1 : 0, duration: show ? 260 : 120, easing: show ? Easing.out(Easing.quad) : Easing.in(Easing.quad), useNativeDriver: true,
}).start();

export const RAIL_TINTS = {
  like:    { c: '#ff9d8c', ca: '#ff2d55', bg: 'rgba(255,99,74,0.2)',  line: 'rgba(255,99,74,0.4)' },
  comment: { c: '#cdd5ff', ca: '#cdd5ff', bg: 'rgba(205,213,255,0.16)', line: 'rgba(205,213,255,0.32)' },
  save:    { c: '#ffd27a', ca: '#ffb81f', bg: 'rgba(255,184,31,0.2)', line: 'rgba(255,210,122,0.4)' },
  more:    { c: '#e8eaf2', ca: '#e8eaf2', bg: 'rgba(255,255,255,0.14)', line: 'rgba(255,255,255,0.28)' },
  share:   { c: '#8fe8de', ca: '#8fe8de', bg: 'rgba(143,232,222,0.16)', line: 'rgba(143,232,222,0.35)' },
  edit:    { c: '#ffd9a8', ca: '#ffd9a8', bg: 'rgba(255,217,168,0.16)', line: 'rgba(255,217,168,0.38)' },
  // WhatsApp as people know it: white logo on a solid green circle.
  whatsapp:{ c: '#ffffff', ca: '#ffffff', bg: 'rgba(37,211,102,0.16)', line: '#25d366', fill: '#25d366', scale: 0.62 },
  live:    { c: '#6ee7b7', ca: '#6ee7b7', bg: 'rgba(110,231,183,0.16)', line: 'rgba(110,231,183,0.45)' },
  liveOff: { c: 'rgba(255,255,255,0.6)', ca: 'rgba(255,255,255,0.6)', bg: 'rgba(255,255,255,0.1)', line: 'rgba(255,255,255,0.22)' },
  avatar:  { c: '#c6f08a', ca: '#c6f08a', bg: 'rgba(198,240,138,0.16)', line: 'rgba(198,240,138,0.4)' },
};

export const RailIcon = ({ icon, tint, active }) => {
  const { height: winH } = useWindowDimensions();
  const t = RAIL_TINTS[tint];
  if (!t) return icon;
  const chip = Math.max(40, Math.min(52, winH * 0.063));
  const color = active ? t.ca : t.c;
  const filled = icon.props.fill && icon.props.fill !== 'none';
  // Active (liked / saved) colours and fills only the icon; the chip stays the same.
  return (
    <View
      style={{
        width: chip, height: chip, borderRadius: chip / 2, alignItems: 'center', justifyContent: 'center',
        borderWidth: 1.5, borderColor: t.line, backgroundColor: t.fill || 'rgba(10,12,18,0.5)',
      }}
    >
      {/* The icon draws in its own square (the Svg) inside the circle. Share's dots touch that
          square's edges, so it's a touch smaller and its square doesn't clip what pokes out. */}
      {React.cloneElement(icon, {
        size: Math.round(chip * (t.scale || (tint === 'share' ? 0.46 : 0.54))), color,
        ...(filled ? { fill: color } : null),
        ...(tint === 'share' ? { style: { overflow: 'visible' } } : null),
      })}
    </View>
  );
};

export const ActionBtn = ({ icon, count, onPress, active, tint }) => {
  const scale = useRef(new Animated.Value(1)).current;
  const handlePress = () => {
    Animated.sequence([
      Animated.spring(scale, { toValue: 0.82, friction: 4, useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, friction: 4, useNativeDriver: true }),
    ]).start();
    onPress?.();
  };
  return (
    <GHPressable style={rb.btn} onPress={handlePress} hitSlop={6}>
      <Animated.View style={{ transform: [{ scale }] }}><RailIcon icon={icon} tint={tint} active={active} /></Animated.View>
      {count !== null && count !== undefined && (
        <Text style={[rb.count, tint && { color: RAIL_TINTS[tint]?.c }, active && { color: tint ? RAIL_TINTS[tint]?.ca : THEME.primary }]}>
          {count >= 1000 ? `${(count / 1000).toFixed(1)}k` : count}
        </Text>
      )}
    </GHPressable>
  );
};

// Rail buttons use the gesture handler's Pressable so the feed's swipe and tap gestures
// can't swallow the first tap.
export const AnimatedActionBtn = ({ icon, count, onPress, active, scaleRef, tint }) => (
  <GHPressable style={rb.btn} onPress={onPress} hitSlop={6}>
    <Animated.View style={{ transform: [{ scale: scaleRef }] }}><RailIcon icon={icon} tint={tint} active={active} /></Animated.View>
    {count !== null && count !== undefined && (
      <Text style={[rb.count, tint && { color: RAIL_TINTS[tint]?.c }, active && { color: tint ? RAIL_TINTS[tint]?.ca : THEME.primary }]}>
        {count >= 1000 ? `${(count / 1000).toFixed(1)}k` : count}
      </Text>
    )}
  </GHPressable>
);

const rb = StyleSheet.create({
  btn: { alignItems: 'center', gap: 5 },
  count: { fontSize: 11, fontWeight: '800', color: '#fff', letterSpacing: 0.3 },
});

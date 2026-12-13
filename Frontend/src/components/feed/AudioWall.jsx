/** Audio drop background: a doodle wall unique to the drop with coral splashes, lighting up with the voice, and a thin
 * spiky wave. Web twin: Web/components/AudioStage.tsx. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Defs, G, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { SPLASHES, SPLASH_H, SPLASH_W, WALL_H, WALL_W, WAVE_BARS, buildWall, levelAt, waveColor, waveFrame } from '../../utils/doodleWall';

const FRAME_MS = 110;
const IDLE_LEVEL = 0.3;

const Doodles = React.memo(({ wall }) => (
  <Svg style={StyleSheet.absoluteFill} viewBox={`0 0 ${WALL_W} ${WALL_H}`} preserveAspectRatio="xMidYMid slice" fill="none">
    {wall.doodles.map((d, i) => (
      <G
        key={i}
        opacity={d.o}
        stroke={d.color}
        fill={d.fill}
        strokeWidth={1.35}
        strokeLinecap="round"
        strokeLinejoin="round"
        transform={`translate(${d.x} ${d.y}) scale(${d.s / 24}) rotate(${d.r} 12 12)`}
      >
        {d.paths.map((p, k) => <Path key={k} d={p} />)}
      </G>
    ))}
  </Svg>
));

const Splashes = React.memo(() => (
  <Svg style={StyleSheet.absoluteFill} viewBox={`0 0 ${SPLASH_W} ${SPLASH_H}`} preserveAspectRatio="xMidYMid slice">
    {SPLASHES.map((p, i) => (
      p.line
        ? <Path key={i} d={p.d} fill="none" stroke="#FF634A" strokeWidth={1.6} strokeOpacity={p.o} strokeLinejoin="round" />
        : <Path key={i} d={p.d} fill="#FF634A" fillOpacity={p.o} />
    ))}
  </Svg>
));

const Light = React.memo(({ id, stops }) => (
  <Svg style={StyleSheet.absoluteFill} viewBox="0 0 100 100" preserveAspectRatio="none">
    <Defs>
      <RadialGradient id={id} cx="50%" cy="48%" r="75%">
        {stops.map(([offset, color, opacity]) => <Stop key={offset} offset={offset} stopColor={color} stopOpacity={opacity} />)}
      </RadialGradient>
    </Defs>
    <Rect width="100" height="100" fill={`url(#${id})`} />
  </Svg>
));

const SHADE = [['0', '#0b0f18', 0.5], ['0.22', '#0b0f18', 0.12], ['0.78', '#0b0f18', 0.82]];

export function AudioWall({ seed, explicit, envelope, player, playing }) {
  const wall = useMemo(() => buildWall(seed, explicit), [seed, explicit]);
  const glowStops = useMemo(() => [['0', wall.main, 0.16], ['0.62', wall.main, 0]], [wall]);
  const level = useRef(new Animated.Value(IDLE_LEVEL)).current;
  const breathe = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(breathe, { toValue: 1, duration: 3000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(breathe, { toValue: 0, duration: 3000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [breathe]);

  useEffect(() => {
    if (!playing) { level.setValue(IDLE_LEVEL); return undefined; }
    const id = setInterval(() => {
      let time = 0;
      try { time = player?.currentTime || 0; } catch {}
      level.setValue(levelAt(envelope, time));
    }, FRAME_MS);
    return () => clearInterval(id);
  }, [playing, envelope, player, level]);

  const scale = breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 1.025] });
  const shade = level.interpolate({ inputRange: [0, 1], outputRange: [1, 0.45] });
  const glow = level.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] });
  const splash = level.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1] });

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ scale }] }]}>
        <Doodles wall={wall} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: shade }]}><Light id="awShade" stops={SHADE} /></Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: glow }]}><Light id={`awGlow${String(seed).replace(/\W/g, '')}`} stops={glowStops} /></Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: splash, transform: [{ scaleX: wall.flip[0] }, { scaleY: wall.flip[1] }] }]}>
        <Splashes />
      </Animated.View>
    </View>
  );
}

export function SpikyWave({ seed, explicit, envelope, player, playing }) {
  const wall = useMemo(() => buildWall(seed, explicit), [seed, explicit]);
  const colors = useMemo(() => Array.from({ length: WAVE_BARS }, (_, i) => waveColor(wall, i)), [wall]);
  const [heights, setHeights] = useState(() => waveFrame(IDLE_LEVEL, 0));
  const n = useRef(0);

  useEffect(() => {
    if (!playing) { setHeights(waveFrame(IDLE_LEVEL, 0)); return undefined; }
    const id = setInterval(() => {
      let time = 0;
      try { time = player?.currentTime || 0; } catch {}
      n.current += 1;
      setHeights(waveFrame(levelAt(envelope, time), n.current));
    }, FRAME_MS);
    return () => clearInterval(id);
  }, [playing, envelope, player]);

  return (
    <View style={s.wave} pointerEvents="none">
      {heights.map((h, i) => (
        <View key={i} style={[s.bar, { height: `${(h * 100).toFixed(1)}%`, backgroundColor: colors[i], shadowColor: colors[i] }]} />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  wave: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 150 },
  bar: { width: 2, shadowOpacity: 0.8, shadowRadius: 4, shadowOffset: { width: 0, height: 0 } },
});

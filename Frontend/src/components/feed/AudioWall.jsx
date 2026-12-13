/** Audio drop background: a doodle wall unique to the drop with coral splashes, lighting up with the voice, and a thin
 * spiky wave. Web twin: Web/components/AudioStage.tsx. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Defs, G, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { SPLASHES, SPLASH_H, SPLASH_W, WALL_H, WALL_W, WAVE_BARS, UNPLAYED, buildWall, levelAt, waveColor, waveHeights, waveShape } from '../../utils/doodleWall';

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

  useEffect(() => {
    if (!playing) { level.setValue(IDLE_LEVEL); return undefined; }
    const id = setInterval(() => {
      let time = 0;
      try { time = player?.currentTime || 0; } catch {}
      level.setValue(levelAt(envelope, time));
    }, FRAME_MS);
    return () => clearInterval(id);
  }, [playing, envelope, player, level]);

  const shade = level.interpolate({ inputRange: [0, 1], outputRange: [1, 0.45] });
  const glow = level.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] });
  const splash = level.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1] });

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={StyleSheet.absoluteFill} renderToHardwareTextureAndroid shouldRasterizeIOS>
        <Doodles wall={wall} />
      </View>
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
  const shape = useMemo(() => waveShape(envelope, String(seed)), [envelope, seed]);
  const [now, setNow] = useState({ head: -1, level: IDLE_LEVEL });

  // The wave is the clip itself: played bars fill with colour up to the playhead, and the bars at the
  // playhead bounce with the voice.
  useEffect(() => {
    const read = () => {
      let time = 0;
      let length = 0;
      try { time = player?.currentTime || 0; length = player?.duration || 0; } catch {}
      const progress = length ? time / length : 0;
      const head = progress > 0 ? Math.min(WAVE_BARS - 1, Math.floor(progress * WAVE_BARS)) : -1;
      setNow({ head, level: playing ? levelAt(envelope, time) : IDLE_LEVEL });
    };
    read();
    if (!playing) return undefined;
    const id = setInterval(read, FRAME_MS);
    return () => clearInterval(id);
  }, [playing, envelope, player]);

  const heights = waveHeights(shape, playing ? now.head : -99, now.level);
  return (
    <View style={s.wave} pointerEvents="none">
      {heights.map((h, i) => {
        const color = i < now.head ? colors[i] : i === now.head ? '#fff' : UNPLAYED;
        return <View key={i} style={[s.bar, { height: `${(h * 100).toFixed(1)}%`, backgroundColor: color, shadowColor: color, shadowOpacity: i <= now.head ? 0.8 : 0 }]} />;
      })}
    </View>
  );
}

const s = StyleSheet.create({
  wave: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 150 },
  bar: { width: 2, shadowRadius: 4, shadowOffset: { width: 0, height: 0 } },
});

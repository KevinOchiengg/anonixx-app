/** Audio drop background: a doodle wall unique to the drop with coral splashes, lighting up with the voice, and a thin
 * spiky wave. Web twin: Web/components/AudioStage.tsx. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Svg, { Circle, Defs, G, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { ICON_GRID, SPARKLE, SPLASHES, SPLASH_H, SPLASH_W, WALL_H, WALL_W, UNPLAYED_ALPHA, WAVE_BARS, buildWall, captionAt, clock, levelAt, waveColor, waveFrame } from '../../utils/doodleWall';

const FRAME_MS = 100;   // the envelope's step: one frame per measured moment of sound
const GLIDE = { duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true };
const IDLE_LEVEL = 0.3;

const Doodles = React.memo(({ wall }) => (
  <Svg style={StyleSheet.absoluteFill} viewBox={`0 0 ${WALL_W} ${WALL_H}`} preserveAspectRatio="xMidYMid slice" fill="none">
    {wall.doodles.map((d, i) => (
      <G
        key={i}
        opacity={d.o}
        stroke={d.color}
        fill="none"
        strokeWidth={1.15}
        strokeLinecap="round"
        strokeLinejoin="round"
        transform={`translate(${d.x} ${d.y}) scale(${d.s / ICON_GRID}) rotate(${d.r} 32 32)`}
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

// A sky of coral stars, like the sign-up page.
const Stars = React.memo(({ wall }) => (
  <Svg style={StyleSheet.absoluteFill} viewBox={`0 0 ${WALL_W} ${WALL_H}`} preserveAspectRatio="xMidYMid slice">
    {wall.stars.map((st, i) => <Circle key={i} cx={st.x} cy={st.y} r={st.size / 2} fill="#FF634A" opacity={st.o} />)}
    {wall.sparkles.map((sp, i) => (
      <Path key={`s${i}`} d={SPARKLE} fill="#FF634A" opacity={sp.o} transform={`translate(${sp.x} ${sp.y}) scale(${sp.s})`} />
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
      Animated.timing(level, { ...GLIDE, toValue: levelAt(envelope, time), duration: 900 }).start();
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
      <View style={StyleSheet.absoluteFill} renderToHardwareTextureAndroid shouldRasterizeIOS>
        <Stars wall={wall} />
      </View>
    </View>
  );
}

const COLORS = Array.from({ length: WAVE_BARS }, (_, i) => waveColor(i));
const DIMS = Array.from({ length: WAVE_BARS }, (_, i) => waveColor(i, UNPLAYED_ALPHA));

export function SpikyWave({ envelope, captions, player, playing }) {
  const [now, setNow] = useState({ head: -1, time: 0, length: 0 });
  const width = useRef(0);

  // The bars follow the sound itself (beats land in the middle and travel out); played bars light up in
  // full colour up to a white playhead.
  useEffect(() => {
    const read = () => {
      let time = 0;
      let length = 0;
      try { time = player?.currentTime || 0; length = player?.duration || 0; } catch {}
      const progress = length ? time / length : 0;
      const head = progress > 0 ? Math.min(WAVE_BARS - 1, Math.floor(progress * WAVE_BARS)) : -1;
      setNow({ head, time, length });
    };
    read();
    if (!playing) return undefined;
    const id = setInterval(read, FRAME_MS);
    return () => clearInterval(id);
  }, [playing, envelope, player]);

  const heights = waveFrame(envelope, now.time);
  // Drag along the wave to jump, like a voice note.
  const seekTo = (x) => {
    let length = 0;
    try { length = player?.duration || 0; } catch {}
    if (!length || !width.current) return;
    const at = Math.min(1, Math.max(0, x / width.current)) * length;
    try { player.seekTo(at); } catch {}
    setNow((n) => ({ ...n, time: at, head: Math.min(WAVE_BARS - 1, Math.floor((at / length) * WAVE_BARS)) }));
  };
  const drag = Gesture.Exclusive(
    Gesture.Pan().runOnJS(true).activeOffsetX([-8, 8]).failOffsetY([-12, 12])
      .onStart((e) => seekTo(e.x))
      .onUpdate((e) => seekTo(e.x)),
    Gesture.Tap().runOnJS(true).onEnd((e) => seekTo(e.x)),
  );

  const line = captionAt(captions, now.time);
  return (
    <View style={s.box} pointerEvents="box-none">
      <GestureDetector gesture={drag}>
      <View
        style={s.wave}
        onLayout={(e) => { width.current = e.nativeEvent.layout.width; }}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Drag to jump"
        accessibilityValue={{ text: `${clock(now.time)} of ${clock(now.length)}` }}
      >
        {heights.map((h, i) => {
          const color = i < now.head ? COLORS[i] : i === now.head ? '#fff' : DIMS[i];
          return <View key={i} style={[s.bar, { backgroundColor: color, transform: [{ scaleY: h }] }]} />;
        })}
      </View>
      </GestureDetector>
      {now.length ? <Text style={s.time}>{clock(now.time)} / {clock(now.length)}</Text> : null}
      {captions?.length ? <Text style={s.sub} numberOfLines={3}>{line}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch', paddingHorizontal: 16 },
  wave: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 1, height: 210, width: '100%', maxWidth: 260 },
  bar: { flex: 1, maxWidth: 2, height: '100%', borderRadius: 1 },
  time: { marginTop: 8, color: 'rgba(255,255,255,0.72)', fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'], textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 4 },
  sub: { marginTop: 8, minHeight: 44, maxWidth: 320, textAlign: 'center', color: '#fff', fontSize: 16, fontWeight: '600', lineHeight: 22, textShadowColor: 'rgba(0,0,0,0.9)', textShadowRadius: 3 },
});

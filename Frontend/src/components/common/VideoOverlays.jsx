import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { showsAt } from '../../utils/videoEdit';

// Text, stickers and captions over a video drop. Positions are 0-1 centre fractions, sizes a share
// of width (same as the website). `time` is seconds into the edited video; without it only untimed
// layers show.
const SIZE = { s: 0.046, m: 0.064, l: 0.088 };
const STICKER = { s: 0.056, m: 0.075, l: 0.105 };
const CAPTION = 0.052;

export const Overlay = ({ o, width, height, selected }) => {
  const [h, setH] = useState(0);
  const fontSize = width * (o.kind === 'sticker' ? STICKER[o.size] || STICKER.m : o.kind === 'caption' ? CAPTION : SIZE[o.size] || SIZE.m);
  const boxW = width * (o.kind === 'caption' ? 0.9 : 0.86);
  const pad = o.kind === 'sticker' ? [0.5, 0.18] : [0.55, 0.22];
  return (
    <View
      pointerEvents="none"
      onLayout={(e) => setH(e.nativeEvent.layout.height)}
      style={{
        position: 'absolute',
        width: boxW,
        left: o.x * width - boxW / 2,
        top: o.y * height - h / 2,
        alignItems: 'center',
        opacity: h ? 1 : 0, // hidden for the one frame before it's measured and centred
        transform: [{ rotate: `${o.rot || 0}deg` }, { scale: o.scale || 1 }],
      }}
    >
      <Text
        style={[
          s.text,
          { fontSize, lineHeight: fontSize * 1.22, borderRadius: fontSize * 0.38, fontWeight: o.kind === 'caption' ? '700' : '800' },
          o.style === 'shadow' ? s.shadow : { paddingHorizontal: fontSize * pad[0], paddingVertical: fontSize * pad[1] },
          o.style === 'dark' && s.dark,
          o.style === 'coral' && s.coral,
          o.style === 'light' && s.light,
          selected && s.selected,
        ]}
      >
        {o.text || ' '}
      </Text>
    </View>
  );
};

const VideoOverlays = ({ overlays, time }) => {
  const [box, setBox] = useState(null);
  const shown = (overlays || []).filter((o) => showsAt(o, time));
  if (!overlays?.length) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" onLayout={(e) => setBox(e.nativeEvent.layout)}>
      {box ? shown.map((o, i) => <Overlay key={i} o={o} width={box.width} height={box.height} />) : null}
    </View>
  );
};

const s = StyleSheet.create({
  text: { color: '#fff', textAlign: 'center', overflow: 'hidden' },
  shadow: { textShadowColor: 'rgba(0,0,0,0.85)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 },
  dark: { backgroundColor: 'rgba(10,12,20,0.62)' },
  coral: { backgroundColor: '#FF634A' },
  light: { backgroundColor: 'rgba(255,255,255,0.92)', color: '#0b0f18' },
  selected: { borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.85)', borderStyle: 'dashed' },
});

export default VideoOverlays;

/** The Anonixx mark at the bottom right of photo and video drops (downloads carry the same one). */
import React from 'react';
import { StyleSheet, Text } from 'react-native';

export default function MediaMark() {
  return (
    <Text style={s.mark} pointerEvents="none" accessible={false}>
      anonixx
    </Text>
  );
}

const s = StyleSheet.create({
  mark: {
    position: 'absolute', right: 12, bottom: 10, zIndex: 10,
    fontSize: 13, fontWeight: '300', letterSpacing: 0.5, color: 'rgba(205,205,210,0.55)',
    textShadowColor: 'rgba(0,0,0,0.25)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2,
  },
});

// The Anonixx logo: the "anonixx" wordmark with a coral i-dot. Web twin: Web/components/Wordmark.tsx.
import React from 'react';
import Svg, { Circle, G, Path } from 'react-native-svg';

const RATIO = 260 / 63;
const LETTERS = 'M38.25 23.5 V60 M48 23.5 H56 C62 23.5 65 27 65 33 V60 M129 60 V23.5 M129 37 C129 28 135 23.5 143 23.5 C151 23.5 157 28 157 37 V60 M173 23.5 V60 M187 23.5 L214 60 M214 23.5 L187 60 M226 23.5 L253 60 M253 23.5 L226 60';

export default function Wordmark({ height = 16, ink = '#FFFFFF' }) {
  return (
    <Svg width={Math.round(height * RATIO)} height={height} viewBox="-2 1 260 63" accessibilityLabel="Anonixx">
      <G fill="none" stroke={ink} strokeWidth={7} strokeLinejoin="round">
        <Circle cx={20} cy={41.75} r={18.25} />
        <Circle cx={98} cy={41.75} r={18.25} />
        <Path d={LETTERS} />
      </G>
      <Circle cx={173} cy={8} r={6} fill="#FF634A" />
    </Svg>
  );
}

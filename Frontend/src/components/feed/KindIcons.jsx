/** Confession and Hookup label icons. Same drawings as the web's KindIcons.tsx. */
import React, { useId } from 'react';
import Svg, { Circle, Defs, G, LinearGradient, Path, Stop } from 'react-native-svg';

const MASK = 'M1.6 9c0-2 1.6-3.2 3.5-2.8 2.6.6 4.6 1.5 6.9 1.5s4.3-.9 6.9-1.5c1.9-.4 3.5.8 3.5 2.8 0 4.3-2.6 7.6-6 7.6-2 0-3.2-1.2-4.4-2.7-1.2 1.5-2.4 2.7-4.4 2.7-3.4 0-6-3.3-6-7.6ZM4.4 10.6c1-1.6 3.4-2.1 5.2-1 .4.3.4.8 0 1.1-1.6 1.2-3.9 1.2-5.2-.1ZM19.6 10.6c-1-1.6-3.4-2.1-5.2-1-.4.3-.4.8 0 1.1 1.6 1.2 3.9 1.2 5.2-.1Z';

export function MaskIcon({ size = 16 }) {
  const id = `mask${useId().replace(/:/g, '')}`;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FF8A6B" />
          <Stop offset="1" stopColor="#E0442C" />
        </LinearGradient>
      </Defs>
      <Path d="M18.6 14.6 21.6 22" stroke="#B8B2C8" strokeWidth={1.6} strokeLinecap="round" />
      <Path fill={`url(#${id})`} fillRule="evenodd" d={MASK} />
      <Path d="M3.4 8.1c1.6-.9 4.4.2 6 .8" fill="none" stroke="#FFC2B2" strokeWidth={0.9} strokeLinecap="round" opacity={0.8} />
    </Svg>
  );
}

export function CoupleIcon({ size = 16 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <G stroke="#FF6FAE"><Circle cx="9" cy="12.5" r="4.4" /><Path d="M9 16.9V22.5M6.4 20h5.2" /></G>
      <G stroke="#5AA9FF"><Circle cx="15" cy="10" r="4.4" /><Path d="M18.2 6.8 21.8 3.2M18.4 3.2h3.4v3.4" /></G>
    </Svg>
  );
}

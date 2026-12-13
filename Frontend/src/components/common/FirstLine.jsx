/** The caption's first line on screen in the big style (web: CSS ::first-line). A hidden copy laid out
 * in that style reports what fits on its first line; the caller shows that part big and the rest normal. */
import React from 'react';
import { StyleSheet, Text } from 'react-native';

export function FirstLineProbe({ text, style, onLine }) {
  return (
    <Text
      style={[style, s.probe]}
      onTextLayout={(e) => onLine(e.nativeEvent.lines?.[0]?.text ?? text)}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {text}
    </Text>
  );
}

/** `line` is what the probe reported: { hook: that first line, rest: everything after it }. */
export function splitFirstLine(text, line) {
  const n = Math.min(line.length, text.length);
  return { hook: text.slice(0, n).trim(), rest: text.slice(n).trim() };
}

const s = StyleSheet.create({
  probe: { position: 'absolute', left: 0, right: 0, opacity: 0 },
});

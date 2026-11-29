/** Admin caption formatting rendered as nested Text: *bold*, _italic_ (utils/captionMarks.js). */
import React from 'react';
import { Text } from 'react-native';

const B = { fontWeight: '800' };
const I = { fontStyle: 'italic' };

export default function Marks({ segs }) {
  return segs.map((s, k) => (s.b ? <Text key={k} style={B}>{s.t}</Text> : s.i ? <Text key={k} style={I}>{s.t}</Text> : s.t));
}

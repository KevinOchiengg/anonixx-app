/** Download a drop's video (with the Anonixx mark, made by POST /drops/:id/download) into the gallery. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { File, Paths } from 'expo-file-system';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import { API_BASE_URL } from '../config/api';

export async function saveDropVideo(dropId) {
  const perm = await requestPermissionsAsync(true, ['video']);
  if (!perm.granted) throw new Error('Allow Anonixx to save to your gallery in Settings.');

  const token = await AsyncStorage.getItem('token');
  const res = await fetch(`${API_BASE_URL}/api/v1/drops/${dropId}/download`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.url) throw new Error(data.detail || "Couldn't save this video.");

  const target = new File(Paths.cache, `anonixx-${dropId.slice(-6)}.mp4`);
  if (target.exists) target.delete();
  const file = await File.downloadFileAsync(data.url, target);
  try {
    await Asset.create(file.uri);
  } finally {
    try { file.delete(); } catch {}
  }
}

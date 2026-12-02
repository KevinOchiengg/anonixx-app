/** Signed-in calls to /api/v1 for the ad screens. Resolves to the JSON body; throws an Error with
 * the server's message and `status` when the request fails. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '../config/api';

export async function adsCall(path, { method, body } = {}) {
  const token = await AsyncStorage.getItem('token');
  const res = await fetch(`${API_BASE_URL}/api/v1${path}`, {
    method: method || (body !== undefined ? 'POST' : 'GET'),
    headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = data?.detail;
    const err = new Error(typeof d === 'string' ? d : d?.message || 'Something went wrong.');
    err.status = res.status;
    err.code = d?.code;
    throw err;
  }
  return data;
}

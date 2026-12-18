import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '../config/api';

export const VOTE_UNDO_MS = 5000;

/** Casts a poll vote, or takes it back when optionIndex is null. Resolves to the new poll state. */
export async function sendPollVote(postId, optionIndex) {
  const token = await AsyncStorage.getItem('token');
  const undo = optionIndex === null;
  const res = await fetch(`${API_BASE_URL}/api/v1/drops/${postId}/vote`, {
    method: undo ? 'DELETE' : 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(undo ? {} : { body: JSON.stringify({ option_index: optionIndex }) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || (undo ? 'Could not undo your vote.' : 'Could not submit vote.'));
  return data;
}

export const applyPollVote = (poll, data) => ({
  ...poll,
  voted_option: data.voted_option,
  total_votes: data.total_votes,
  by_gender: data.by_gender || [],
  options: poll.options.map((o, i) => ({ ...o, votes: data.options[i].votes, percent: data.options[i].percent })),
});

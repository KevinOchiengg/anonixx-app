import { dropShareUrl, myInviteCode } from '../../utils/shareLink';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { knockIn } from '../../utils/knock';
import Slider from '@react-native-community/slider';
import { useVideoPlayer, VideoView } from 'expo-video';
import * as VideoThumbnails from 'expo-video-thumbnails';
import {
  BarChart2, Bookmark, Check, Coins, EyeOff, Flag, Heart, Link2, MessageCircle, MessageSquareMore, MoreHorizontal, Play, Share2, UserX, VolumeX, X, Eye,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Animated, Image, Modal, ScrollView,
  Share, StyleSheet, Text, TouchableOpacity, TouchableWithoutFeedback, View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { stripMarks } from '../../utils/captionMarks';
import { applyPollVote, sendPollVote, VOTE_UNDO_MS } from '../../utils/pollVote';
import { API_BASE_URL } from '../../config/api';
import { linkedChat } from '../../utils/knock';
import { useAuth } from '../../context/AuthContext';
import { useActiveVideo } from '../../context/VideoFeedContext';
import { FONT, HIT_SLOP, RADIUS, rf, rp, rs, SPACING } from '../../utils/responsive';
import T from '../../utils/theme';
import AnonProfileSheet from '../connect/AnonProfileSheet';
import { useToast } from '../ui/Toast';
import VoiceWaveform from '../common/VoiceWaveform';
import VideoOverlays from '../common/VideoOverlays';
import { CommentBottomSheet } from './CommentBottomSheet';
import ReportSheet from './ReportSheet';
import AuthorAvatar from '../../components/common/AuthorAvatar';

// Matches LINKUP_COST in utils/knock.js — shown here so
// tapping Link up is never a price surprise.
const UNLOCK_COST = 6;

// Cache so remounted cards don't regenerate video thumbnails.
const videoThumbnailCache = new Map();

// ─── Double tap like ──────────────────────────────────────────
const DoubleTapLike = React.memo(({ children, onDoubleTap }) => {
  const scaleAnim   = useRef(new Animated.Value(0)).current;
  const opacityAnim = useRef(new Animated.Value(1)).current;
  const lastTap     = useRef(null);
  const [heartVisible, setHeartVisible] = useState(false);

  const triggerHeart = useCallback(() => {
    setHeartVisible(true);
    scaleAnim.setValue(0);
    opacityAnim.setValue(1);
    Animated.parallel([
      Animated.spring(scaleAnim,   { toValue: 1, friction: 3, useNativeDriver: true }),
      Animated.timing(opacityAnim, { toValue: 0, duration: 900, delay: 200, useNativeDriver: true }),
    ]).start(() => setHeartVisible(false));
    onDoubleTap?.();
  }, [onDoubleTap]);

  const handleTap = useCallback(() => {
    const now = Date.now();
    if (lastTap.current && now - lastTap.current < 300) triggerHeart();
    else lastTap.current = now;
  }, [triggerHeart]);

  return (
    <TouchableWithoutFeedback onPress={handleTap}>
      <View style={{ position: 'relative' }}>
        {children}
        {heartVisible && (
          <Animated.View
            pointerEvents="none"
            style={[styles.heartAnim, { transform: [{ scale: scaleAnim }], opacity: opacityAnim }]}
          >
            <Heart size={rs(80)} color={T.primary} fill={T.primary} />
          </Animated.View>
        )}
      </View>
    </TouchableWithoutFeedback>
  );
});

// ─── Image Carousel ───────────────────────────────────────────
const MAX_IMG_HEIGHT = rs(420);

const ImageCarousel = React.memo(({ images }) => {
  const [activeIndex,    setActiveIndex]    = useState(0);
  const [containerWidth, setContainerWidth] = useState(0);
  const [imgHeights,     setImgHeights]     = useState({});

  const handleLayout    = useCallback((e) => setContainerWidth(e.nativeEvent.layout.width), []);
  const handleScrollEnd = useCallback((e) => {
    if (!containerWidth) return;
    setActiveIndex(Math.round(e.nativeEvent.contentOffset.x / containerWidth));
  }, [containerWidth]);

  useEffect(() => {
    if (!containerWidth) return;
    images.forEach((url, i) => {
      if (imgHeights[i] !== undefined) return;
      Image.getSize(url, (w, h) => {
        const ratio = h / w;
        setImgHeights(prev => ({ ...prev, [i]: Math.min(containerWidth * ratio, MAX_IMG_HEIGHT) }));
      }, () => {
        setImgHeights(prev => ({ ...prev, [i]: rs(240) }));
      });
    });
  }, [containerWidth, images]);


  if (!images?.length) return null;
  return (
    <View style={styles.carouselWrap} onLayout={handleLayout}>
      {containerWidth > 0 && (
        <ScrollView horizontal snapToInterval={containerWidth} snapToAlignment="start" disableIntervalMomentum
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={handleScrollEnd} scrollEventThrottle={16} decelerationRate="fast">
          {images.map((url, i) => (
            <Image
              key={i}
              source={{ uri: url }}
              style={{ width: containerWidth, height: imgHeights[i] ?? rs(240), borderRadius: RADIUS.md }}
              resizeMode="contain"
            />
          ))}
        </ScrollView>
      )}
      {images.length > 1 && containerWidth > 0 && (
        <View style={styles.dotsRow}>
          {images.map((_, i) => <View key={i} style={[styles.dot, i === activeIndex && styles.dotActive]} />)}
          <Text style={styles.dotsCount}>{activeIndex + 1}/{images.length}</Text>
        </View>
      )}
    </View>
  );
});

// ─── Audio Player (VoiceWaveform with a pill background) ──────
const AudioPlayer = React.memo(({ audioUrl }) => (
  <View style={styles.audioWrap}>
    <VoiceWaveform uri={audioUrl} />
    <Text style={styles.audioMetaText}>audio confession</Text>
  </View>
));

// ─── Video Player ─────────────────────────────────────────────
const VideoPlayer = React.memo(({ videoUrl, postId, viewCount, onMediaPress, edit, cover }) => {
  // Smart trim: only [start, end] of the original plays, looping inside that window.
  const clipStart = edit?.start || 0;
  const clipEnd = edit?.end || 0;
  const { activeVideoId } = useActiveVideo() || {};
  const isActive = activeVideoId === postId;
  // A drop's cover (chosen frame, or Stream's thumbnail) beats generating one, and
  // a Stream HLS manifest can't be thumbnailed on-device anyway.
  const [thumbnail,   setThumbnail]   = useState(() => cover || videoThumbnailCache.get(videoUrl) || null);
  const [thumbLoading,setThumbLoading]= useState(!cover && !videoThumbnailCache.has(videoUrl));
  const [isPlaying,   setIsPlaying]   = useState(false);
  const [isMuted,     setIsMuted]     = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration,    setDuration]    = useState(0);
  const isSeekingRef  = useRef(false);
  const sourceLoaded  = useRef(false);
  const overlayOp     = useRef(new Animated.Value(1)).current;

  const inlinePlayer = useVideoPlayer(null, (p) => { p.loop = true; p.muted = true; });

  useEffect(() => {
    const sub = inlinePlayer.addListener('playingChange', ({ isPlaying: playing }) => setIsPlaying(playing));
    return () => sub.remove();
  }, [inlinePlayer]);

  useEffect(() => {
    if (!isPlaying) return;
    const id = setInterval(() => {
      if (isSeekingRef.current) return;
      const ct = inlinePlayer.currentTime;
      const d  = inlinePlayer.duration;
      if (clipEnd && typeof ct === 'number' && (ct >= clipEnd || ct < clipStart - 0.25)) {
        inlinePlayer.currentTime = clipStart;
        return;
      }
      if (typeof ct === 'number' && !isNaN(ct)) setCurrentTime(ct);
      if (typeof d  === 'number' && !isNaN(d) && d > 0) setDuration(d);
    }, clipEnd ? 100 : 250);
    return () => clearInterval(id);
  }, [isPlaying, inlinePlayer, clipStart, clipEnd]);

  useEffect(() => {
    if (!isActive) { inlinePlayer.pause(); return; }
    if (!sourceLoaded.current) {
      sourceLoaded.current = true;
      inlinePlayer.replaceAsync({ uri: videoUrl })
        .then(() => {
          if (clipStart) inlinePlayer.currentTime = clipStart;
          inlinePlayer.play();
        })
        .catch(() => {});
    } else {
      inlinePlayer.play();
    }
  }, [isActive, videoUrl]);

  useEffect(() => {
    Animated.timing(overlayOp, { toValue: isPlaying ? 0 : 1, duration: 400, useNativeDriver: true }).start();
  }, [isPlaying]);

  useEffect(() => {
    if (cover || videoThumbnailCache.has(videoUrl)) return;
    let cancelled = false;
    const gen = async () => {
      try {
        const { uri } = await VideoThumbnails.getThumbnailAsync(videoUrl, { time: 1000, quality: 0.7 });
        if (!cancelled) {
          videoThumbnailCache.set(videoUrl, uri);
          setThumbnail(uri);
        }
      } catch {} finally { if (!cancelled) setThumbLoading(false); }
    };
    gen();
    return () => { cancelled = true; };
  }, [videoUrl, cover]);

  const toggleMute = useCallback(() => {
    const next = !isMuted;
    inlinePlayer.muted = next;
    setIsMuted(next);
  }, [isMuted, inlinePlayer]);

  const handleSeekComplete = useCallback((val) => {
    inlinePlayer.seekBy(val - inlinePlayer.currentTime);
    setCurrentTime(val);
    isSeekingRef.current = false;
  }, [inlinePlayer]);

  const handleVideoPress = useCallback(() => {
    inlinePlayer.pause();
    onMediaPress?.(currentTime);
  }, [inlinePlayer, onMediaPress, currentTime]);

  const views = viewCount >= 1000 ? `${(viewCount / 1000).toFixed(1)}k` : String(viewCount || 0);

  return (
    <View style={styles.videoWrap}>
      {thumbLoading && (
        <View style={styles.videoLoading}>
          <ActivityIndicator color={T.primary} />
        </View>
      )}

      {thumbnail && !isPlaying && (
        <Image source={{ uri: thumbnail }} style={styles.videoFill} resizeMode="cover" />
      )}

      <VideoView
        player={inlinePlayer}
        style={[styles.videoFill, !isPlaying && styles.hidden]}
        contentFit="cover"
        nativeControls={false}
        allowsPictureInPicture={false}
        pointerEvents="none"
      />

      <View style={styles.videoGradient} pointerEvents="none" />
      <VideoOverlays overlays={edit?.overlays} />

      <Animated.View pointerEvents="none" style={[styles.videoCenter, { opacity: overlayOp }]}>
        <View style={styles.videoPlayRing}>
          <Play size={rs(22)} color="#fff" fill="#fff" />
        </View>
      </Animated.View>

      <TouchableOpacity
        style={StyleSheet.absoluteFill}
        onPress={handleVideoPress}
        activeOpacity={1}
      />

      <View style={styles.videoBottom}>
        {isPlaying && (
          <View style={styles.videoLiveRow} pointerEvents="none">
            <View style={styles.videoLiveDot} />
            <Text style={styles.videoLiveText}>playing</Text>
          </View>
        )}
        <View style={styles.videoMetaRow}>
          {isPlaying && (
            <TouchableOpacity
              onPress={toggleMute}
              hitSlop={HIT_SLOP}
              style={styles.videoMutedChip}
              activeOpacity={0.75}
            >
              <VolumeX size={rs(10)} color="rgba(255,255,255,0.6)" />
              <Text style={styles.videoMutedText}>{isMuted ? 'unmute' : 'mute'}</Text>
            </TouchableOpacity>
          )}
          {viewCount > 0 && (
            <View style={styles.videoViewsChip} pointerEvents="none">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Eye size={rs(12)} color="#fff" strokeWidth={2} /><Text style={styles.videoViewsText}>{views}</Text></View>
            </View>
          )}
        </View>
      </View>

      {duration > 0 && (
        <View style={styles.videoProgressWrap}>
          <Slider
            style={styles.videoProgressSlider}
            minimumValue={clipStart}
            maximumValue={clipEnd || duration}
            value={currentTime}
            minimumTrackTintColor={T.primary}
            maximumTrackTintColor="rgba(255,255,255,0.22)"
            thumbTintColor={T.primary}
            onSlidingStart={() => { isSeekingRef.current = true; }}
            onValueChange={(val) => setCurrentTime(val)}
            onSlidingComplete={handleSeekComplete}
          />
        </View>
      )}
    </View>
  );
});

// ─── Poll Card (also used by DropsSwipeScreen) ────────────────
export const PollCard = React.memo(({ poll, postId, isAuthenticated, onVote, onUndo, hideQuestion }) => {
  const barAnims = useRef(poll.options.map(() => new Animated.Value(0))).current;
  const hasVoted  = poll.voted_option !== null && poll.voted_option !== undefined;
  const isExpired = poll.expired;
  const wasVoted = useRef(hasVoted);
  const [undoable, setUndoable] = useState(false);

  useEffect(() => {
    const justVoted = hasVoted && !wasVoted.current;
    wasVoted.current = hasVoted;
    if (!justVoted) return;
    setUndoable(true);
    const t = setTimeout(() => setUndoable(false), VOTE_UNDO_MS);
    return () => clearTimeout(t);
  }, [hasVoted]);

  const undo = () => { setUndoable(false); onUndo(); };

  useEffect(() => {
    if (!hasVoted) { barAnims.forEach((a) => a.setValue(0)); return; }
    Animated.stagger(60, poll.options.map((opt, i) =>
      Animated.spring(barAnims[i], { toValue: opt.percent ?? 0, tension: 80, friction: 10, useNativeDriver: false })
    )).start();
  }, [hasVoted]);

  return (
    <View style={styles.pollWrap}>
      <View style={styles.pollTopRow}>
        <BarChart2 size={rs(12)} color={T.primary} strokeWidth={2} />
        <Text style={styles.pollLabel}>{isExpired ? 'poll ended' : 'poll · 24h'}</Text>
      </View>
      {!hideQuestion && <Text style={styles.pollQuestion}>{stripMarks(poll.question)}</Text>}
      {poll.images?.length ? (
        <PicturePoll poll={poll} canVote={!hasVoted && !isExpired && isAuthenticated} onVote={onVote} />
      ) : (
      <View style={styles.pollOptions}>
        {poll.options.map((opt, i) => {
          const isChosen = poll.voted_option === i;
          const canVote  = !hasVoted && !isExpired && isAuthenticated;
          if (hasVoted) {
            const barWidth = barAnims[i].interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'], extrapolate: 'clamp' });
            return (
              <View key={i} style={styles.pollResultRow}>
                <View style={[styles.pollResultBar, isChosen && styles.pollResultBarChosen]}>
                  <Animated.View style={[styles.pollResultFill, { width: barWidth }, isChosen && styles.pollResultFillChosen]} />
                  <View style={styles.pollResultLabel}>
                    {isChosen && <View style={styles.pollTick}><Check size={rs(11)} color="#fff" strokeWidth={3} /></View>}
                    <Text style={[styles.pollResultText, isChosen && styles.pollResultTextChosen]} numberOfLines={1}>{opt.text}</Text>
                  </View>
                </View>
                <Text style={[styles.pollPercent, isChosen && styles.pollPercentChosen]}>{opt.percent ?? 0}%</Text>
              </View>
            );
          }
          return (
            <TouchableOpacity key={i} onPress={() => canVote && onVote(i)} disabled={!canVote}
              hitSlop={HIT_SLOP} style={[styles.pollOption, !canVote && styles.pollOptionDim]} activeOpacity={0.75}>
              <Text style={styles.pollOptionText}>{opt.text}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      )}
      {hasVoted ? <PollResults poll={poll} onUndo={undoable && onUndo ? undo : null} /> : poll.images?.length && isAuthenticated && !isExpired ? (
        <Text style={styles.pollHint}>Tap a side to vote.</Text>
      ) : null}
      {!hasVoted && !isExpired && !isAuthenticated && <Text style={styles.pollSignInHint}>Sign in to vote anonymously</Text>}
    </View>
  );
});

const GENDER = { female: 'Women', male: 'Men' };
const FEW_VOTES = 10;

function PollResults({ poll, onUndo }) {
  const mine = poll.options[poll.voted_option]?.percent ?? 0;
  return (
    <>
      <Text style={styles.pollTotal}>
        {(poll.total_votes || 0) < FEW_VOTES ? "You're one of the first to vote." : (
          <>
            <Text style={styles.pollTotalNum}>{poll.total_votes.toLocaleString()} votes</Text>
            {" · You're with the "}<Text style={styles.pollTotalMine}>{mine}%</Text>
          </>
        )}
        {onUndo ? <Text style={styles.pollUndo} onPress={onUndo} accessibilityRole="button" suppressHighlighting>{'   Undo'}</Text> : null}
      </Text>
      {poll.by_gender?.length ? (
        <View style={styles.pollSplit}>
          <Text style={styles.pollSplitHead}>HOW THEY VOTED</Text>
          {poll.by_gender.map((g) => (
            <View key={g.gender} style={styles.pollSplitRow}>
              <Text style={styles.pollSplitWho}>{GENDER[g.gender]}</Text>
              <Text style={styles.pollSplitPick} numberOfLines={1}>{poll.options[g.option]?.text}</Text>
              <Text style={styles.pollSplitPct}>{g.percent}%</Text>
            </View>
          ))}
        </View>
      ) : null}
    </>
  );
}

/** Two photos side by side (or one split photo); tap a side to vote. Left is option A. */
function PicturePoll({ poll, canVote, onVote }) {
  const voted = poll.voted_option !== null && poll.voted_option !== undefined;
  const [a, b] = poll.images;
  return (
    <View style={styles.picPoll}>
      {!b && <Image source={{ uri: a }} style={StyleSheet.absoluteFill} resizeMode="cover" />}
      {poll.options.slice(0, 2).map((o, i) => {
        const mine = poll.voted_option === i;
        return (
          <TouchableOpacity key={i} style={styles.picSide} activeOpacity={0.85} disabled={!canVote}
            onPress={() => onVote(i)} accessibilityRole="button" accessibilityLabel={`Vote ${o.text}`}>
            {b && <Image source={{ uri: i ? b : a }} style={StyleSheet.absoluteFill} resizeMode="cover" />}
            {voted && !mine && <View style={[StyleSheet.absoluteFill, styles.picDim]} />}
            {voted ? (
              <View style={styles.picRes}>
                <Text style={styles.picPct}>{o.percent ?? 0}%</Text>
                <Text style={styles.picResLabel} numberOfLines={1}>{o.text}</Text>
              </View>
            ) : (
              <Text style={[styles.picLabel, i ? { right: rp(10) } : { left: rp(10) }]} numberOfLines={1}>{o.text}</Text>
            )}
            {mine && (
              <>
                <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.picMine, i ? styles.picMineRight : styles.picMineLeft]} />
                <View style={styles.picTick}><Check size={rs(14)} color="#fff" strokeWidth={3} /></View>
              </>
            )}
          </TouchableOpacity>
        );
      })}
      {!voted && (
        <>
          <View pointerEvents="none" style={styles.picDivider} />
          <View pointerEvents="none" style={styles.picOr}><Text style={styles.picOrText}>or</Text></View>
        </>
      )}
    </View>
  );
}

// ─── Menu Item ────────────────────────────────────────────────
const MenuItem = React.memo(({ item }) => (
  <TouchableOpacity style={styles.menuItem} onPress={item.onPress} hitSlop={HIT_SLOP}>
    {item.icon}
    <Text style={[styles.menuItemText, item.danger && { color: T.primary }]}>{item.label}</Text>
  </TouchableOpacity>
));

// ─── Main Card ────────────────────────────────────────────────
function DropCard({
  post, onSave, onPress, onMediaPress,
}) {
  const navigation          = useNavigation();
  const { isAuthenticated } = useAuth();
  const { showToast }       = useToast();

  const [menuVisible,         setMenuVisible]         = useState(false);
  const [reportVisible,       setReportVisible]       = useState(false);
  const [profileSheetVisible, setProfileSheetVisible] = useState(false);
  const [showFullContent,     setShowFullContent]     = useState(false);
  const [textTruncated,       setTextTruncated]       = useState(false);
  const [showComments,        setShowComments]        = useState(false);
  const [liked,               setLiked]               = useState(post.is_liked || false);
  const [likesCount,          setLikesCount]          = useState(post.likes_count || 0);
  const [animating,           setAnimating]           = useState(false);
  const [poll,                setPoll]                = useState(post.poll || null);

  const scaleAnim = useRef(new Animated.Value(1)).current;

  // Multi-image posts show every photo as a slide; otherwise media_url (main content)
  // and image_url (optional extra photo).
  const images = useMemo(() => {
    if (Array.isArray(post.images) && post.images.length) return post.images;
    const arr = [];
    if (post.media_type === 'image' && post.media_url) arr.push(post.media_url);
    if (post.image_url && post.image_url !== post.media_url) arr.push(post.image_url);
    return arr;
  }, [post.images, post.media_type, post.media_url, post.image_url]);

  useEffect(() => {
    setLiked(post.is_liked || false);
    setLikesCount(post.likes_count || 0);
  }, [post.is_liked, post.likes_count]);

  const handleLike = useCallback(async () => {
    if (animating) return;
    if (!isAuthenticated) { showToast({ type: 'warning', message: "Sign in to like" }); return; }
    setAnimating(true);
    const newLiked = !liked;
    setLiked(newLiked);
    setLikesCount(c => newLiked ? c + 1 : c - 1);
    Animated.sequence([
      Animated.timing(scaleAnim, { toValue: 1.35, duration: 120, useNativeDriver: true }),
      Animated.timing(scaleAnim, { toValue: 1,    duration: 120, useNativeDriver: true }),
    ]).start(() => setAnimating(false));
    try {
      const token = await AsyncStorage.getItem('token');
      const res   = await fetch(`${API_BASE_URL}/api/v1/drops/${post.id}/like`, {
        method: newLiked ? 'POST' : 'DELETE',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setLiked(data.liked);
        setLikesCount(data.likes_count);
      } else {
        setLiked(!newLiked);
        setLikesCount(c => newLiked ? c - 1 : c + 1);
        showToast({ type: 'error', message: data.detail || `Could not save (${res.status}). Try again.` });
      }
    } catch (err) {
      setLiked(!newLiked);
      setLikesCount(c => newLiked ? c - 1 : c + 1);
      showToast({ type: 'error', message: 'Network error — could not save your like.' });
    }
  }, [animating, isAuthenticated, liked, post.id, scaleAnim, showToast]);

  const handleDoubleTap = useCallback(async () => {
    if (liked || !isAuthenticated) return;
    setLiked(true);
    setLikesCount(c => c + 1);
    Animated.sequence([
      Animated.timing(scaleAnim, { toValue: 1.35, duration: 120, useNativeDriver: true }),
      Animated.timing(scaleAnim, { toValue: 1,    duration: 120, useNativeDriver: true }),
    ]).start();
    try {
      const token = await AsyncStorage.getItem('token');
      const res   = await fetch(`${API_BASE_URL}/api/v1/drops/${post.id}/like`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setLiked(data.liked);
        setLikesCount(data.likes_count);
      } else {
        setLiked(false);
        setLikesCount(c => c - 1);
        showToast({ type: 'error', message: data.detail || `Could not save (${res.status}). Try again.` });
      }
    } catch {
      setLiked(false);
      setLikesCount(c => c - 1);
      showToast({ type: 'error', message: 'Network error — could not save your like.' });
    }
  }, [liked, isAuthenticated, post.id, scaleAnim, showToast]);

  const handleVote = useCallback(async (optionIndex) => {
    if (!isAuthenticated && optionIndex !== null) { showToast({ type: 'info', message: 'Sign in to vote' }); return; }
    try {
      const data = await sendPollVote(post.id, optionIndex);
      setPoll(prev => applyPollVote(prev, data));
    } catch (e) { showToast({ type: 'error', message: e.message }); }
  }, [isAuthenticated, post.id, showToast]);

  const handleShare = useCallback(async () => {
    try {
      await Share.share({ message: dropShareUrl(post.id, 'app', await myInviteCode()) });
    } catch {}
  }, [post.id]);

  const handleReport    = useCallback(() => { setMenuVisible(false); setReportVisible(true); }, []);

  // Never open a profile for official drops (it would reveal the admin account).
  const handleProfilePress  = useCallback(async () => {
    if (post.is_admin_drop) return;
    const chat = await linkedChat(post.user_id);
    if (chat) navigation?.navigate('DropChat', { connectionId: chat });
    else setProfileSheetVisible(true);
  }, [post.is_admin_drop, post.user_id, navigation]);
  const handleMenuOpen      = useCallback(() => setMenuVisible(true), []);
  const handleMenuClose     = useCallback(() => setMenuVisible(false), []);
  const handleCommentsOpen  = useCallback(() => setShowComments(true), []);
  const handleCommentsClose = useCallback(() => setShowComments(false), []);
  const handlePostPress     = useCallback(() => onPress?.(post), [onPress, post]);
  const handleSave          = useCallback((e) => { e.stopPropagation(); onSave(post.id); }, [onSave, post.id]);
  const handleSharePress    = useCallback((e) => { e.stopPropagation(); handleShare(); }, [handleShare]);
  const handleCommentPress  = useCallback((e) => { e.stopPropagation(); handleCommentsOpen(); }, [handleCommentsOpen]);
  const handleLikePress     = useCallback((e) => { e.stopPropagation(); handleLike(); }, [handleLike]);
  const handleLinkUpPress = useCallback((e) => {
    e.stopPropagation();
    if (!isAuthenticated) { showToast({ type: 'warning', message: 'Sign in to knock.' }); return; }
    knockIn(navigation, post, showToast);
  }, [isAuthenticated, navigation, post, showToast]);
  const handleReadMore      = useCallback((e) => { e.stopPropagation(); setShowFullContent(true); }, []);
  const handleShowLess      = useCallback((e) => { e.stopPropagation(); setShowFullContent(false); }, []);
  const handleMediaPress    = useCallback((time) => onMediaPress?.(post, time), [onMediaPress, post]);

  const menuItems = useMemo(() => [
    { icon: <Bookmark size={rs(18)} color={post.is_saved ? T.primary : T.textSecondary} fill={post.is_saved ? T.primary : 'none'} />, label: post.is_saved ? 'Unsave' : 'Save', onPress: () => { handleMenuClose(); onSave(post.id); } },
    { icon: <Share2 size={rs(18)} color={T.textSecondary} />, label: 'Share', onPress: () => { handleMenuClose(); handleShare(); } },
    { icon: <EyeOff size={rs(18)} color={T.textSecondary} />, label: 'Hide Drop', onPress: handleMenuClose },
    { icon: <Flag size={rs(18)} color={T.primary} />, label: 'Report', onPress: handleReport, danger: true },
    { icon: <UserX size={rs(18)} color={T.primary} />, label: 'Block User', onPress: handleReport, danger: true },
  ], [post.is_saved, post.id, onSave, handleShare, handleReport, handleMenuClose]);

  return (
    <View style={styles.cardWrapper}>
      <View style={styles.card}>
        <View style={styles.header}>
          <TouchableOpacity style={styles.headerLeft} onPress={handleProfilePress} activeOpacity={0.7} hitSlop={HIT_SLOP}>
            <View style={styles.avatar}>
              <AuthorAvatar uri={post.avatar_url} seed={post.user_id} name={post.anonymous_name} gender={post.author_gender} />
            </View>
            <View style={styles.authorInfo}>
              <Text style={styles.authorName}>{post.anonymous_name || 'Anonymous'}</Text>
              <Text style={styles.timestamp}>{post.time_ago}</Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity onPress={handleMenuOpen} hitSlop={HIT_SLOP} style={styles.moreBtn}>
            <MoreHorizontal size={rs(18)} color={T.textSecondary} />
          </TouchableOpacity>
        </View>

        <View style={styles.divider} />

        <DoubleTapLike onDoubleTap={handleDoubleTap}>
          <TouchableOpacity style={styles.body} onPress={handlePostPress} activeOpacity={0.97}>
            {post.content ? (
              <>
                <Text
                  style={[styles.content, { position: 'absolute', opacity: 0 }]}
                  onTextLayout={(e) => { if (!textTruncated && e.nativeEvent.lines.length > 5) setTextTruncated(true); }}
                >
                  {post.content}
                </Text>
                <Text style={styles.content} numberOfLines={showFullContent ? undefined : 5}>{stripMarks(post.content)}</Text>
                {textTruncated && !showFullContent && (
                  <TouchableOpacity onPress={handleReadMore} hitSlop={HIT_SLOP}>
                    <Text style={styles.readMore}>Read more</Text>
                  </TouchableOpacity>
                )}
                {textTruncated && showFullContent && (
                  <TouchableOpacity onPress={handleShowLess} hitSlop={HIT_SLOP}>
                    <Text style={styles.readMore}>Show less</Text>
                  </TouchableOpacity>
                )}
              </>
            ) : null}

            {images.length > 0 && <ImageCarousel images={images} />}

            {post.video_url && (
              <VideoPlayer
                videoUrl={post.video_url}
                edit={post.video_edit}
                cover={post.cover_url}
                postId={post.id}
                viewCount={post.views_count || 0}
                onMediaPress={handleMediaPress}
              />
            )}

            {post.audio_url && <AudioPlayer audioUrl={post.audio_url} />}

            {poll && (
              <PollCard poll={poll} postId={post.id} isAuthenticated={isAuthenticated} onVote={handleVote} onUndo={() => handleVote(null)}
                hideQuestion={stripMarks(poll.question).trim() === stripMarks(post.content).trim()} />
            )}

            <View style={styles.divider} />

            <View style={styles.actions}>
              <View style={styles.actionsLeft}>
                <TouchableOpacity onPress={handleSave} style={styles.action} hitSlop={HIT_SLOP}>
                  <Bookmark size={rs(17)} color={post.is_saved ? T.primary : T.textSecondary} fill={post.is_saved ? T.primary : 'none'} />
                </TouchableOpacity>
                <TouchableOpacity onPress={handleSharePress} style={styles.action} hitSlop={HIT_SLOP}>
                  <Share2 size={rs(17)} color={T.textSecondary} />
                </TouchableOpacity>
              </View>

              <View style={styles.actionsRight}>
                <TouchableOpacity onPress={handleCommentPress} style={styles.action} hitSlop={HIT_SLOP}>
                  <MessageSquareMore size={rs(18)} color={T.textSecondary} />
                  <Text style={styles.actionCount}>{post.thread_count || 0}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={handleLikePress} style={styles.action} hitSlop={HIT_SLOP}>
                  <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
                    <Heart size={rs(18)} color={liked ? T.primary : T.textSecondary} fill={liked ? T.primary : 'none'} />
                  </Animated.View>
                  <Text style={[styles.actionCount, liked && { color: T.primary }]}>{likesCount}</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Link up, on its own row. Hidden on your own drops and official drops. */}
            {!post.is_own_post && !post.is_admin_drop && post.kind !== 'confession' && (
              <TouchableOpacity onPress={handleLinkUpPress} style={styles.linkUpBtn} activeOpacity={0.85} hitSlop={HIT_SLOP}>
                {post.kind === 'hookup'
                  ? <Heart size={rs(16)} color="#fff" fill="#fff" strokeWidth={2} />
                  : <Link2 size={rs(16)} color="#fff" strokeWidth={2} />}
                <Text style={styles.linkUpBtnText}>Knock</Text>
                <View style={styles.linkUpCostPill}>
                  <Coins size={rs(11)} color="#fff" />
                  <Text style={styles.linkUpCostText}>{UNLOCK_COST}</Text>
                </View>
              </TouchableOpacity>
            )}
          </TouchableOpacity>
        </DoubleTapLike>
      </View>

      <CommentBottomSheet
        visible={showComments}
        postId={post.id}
        isAuthenticated={isAuthenticated}
        navigation={navigation}
        onClose={handleCommentsClose}
        isOwner={post.is_own_post}
      />

      <ReportSheet visible={reportVisible} post={post} onClose={() => setReportVisible(false)} />

      <Modal visible={menuVisible} transparent animationType="fade" onRequestClose={handleMenuClose}>
        <TouchableOpacity style={styles.menuOverlay} activeOpacity={1} onPress={handleMenuClose}>
          <View style={styles.menuSheet}>
            <View style={styles.menuHeader}>
              <Text style={styles.menuTitle}>Options</Text>
              <TouchableOpacity onPress={handleMenuClose} hitSlop={HIT_SLOP}>
                <X size={rs(20)} color={T.textSecondary} />
              </TouchableOpacity>
            </View>
            {menuItems.map((item, i) => <MenuItem key={i} item={item} />)}
            <TouchableOpacity style={styles.cancelBtn} onPress={handleMenuClose} hitSlop={HIT_SLOP}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      <AnonProfileSheet
        visible={profileSheetVisible}
        onClose={() => setProfileSheetVisible(false)}
        userId={post.user_id}
        anonymousName={post.anonymous_name}
        post={post}
        navigation={navigation}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  cardWrapper:      { position: 'relative', marginBottom: rp(24), marginHorizontal: SPACING.md },
  card:             { backgroundColor: T.surface, paddingVertical: rp(20), paddingHorizontal: rp(20), paddingLeft: rp(22), borderRadius: RADIUS.lg, borderLeftWidth: 1, borderLeftColor: T.primary, shadowColor: '#000', shadowOffset: { width: 0, height: rs(8) }, shadowOpacity: 0.4, shadowRadius: rs(24), elevation: 8 },
  heartAnim:        { position: 'absolute', top: '40%', left: '50%', marginLeft: -rs(40), marginTop: -rs(40), zIndex: 1000 },
  header:           { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: rp(12) },
  headerLeft:       { flexDirection: 'row', alignItems: 'center', flex: 1 },
  avatar:           { width: rs(38), height: rs(38), borderRadius: rs(19), backgroundColor: T.avatarBg, overflow: 'hidden', marginRight: rp(10), borderWidth: 1, borderColor: 'rgba(255,99,74,0.2)' },
  authorInfo:       { flex: 1 },
  authorName:       { fontSize: FONT.sm, fontWeight: '600', color: T.text },
  timestamp:        { fontSize: FONT.xs, color: T.textSecondary, marginTop: rp(1) },
  moreBtn:          { padding: rp(4) },
  divider:          { height: 1, backgroundColor: T.border, marginVertical: rp(12) },
  body:             { paddingBottom: rp(4) },
  content:          { fontSize: FONT.md, lineHeight: rf(26), color: T.text, letterSpacing: 0.2, marginBottom: rp(10), fontFamily: 'PlayfairDisplay-Regular' },
  readMore:         { fontSize: FONT.sm, fontWeight: '500', color: T.primary, marginBottom: rp(12) },
  carouselWrap:     { marginBottom: rp(14), borderRadius: RADIUS.md, overflow: 'hidden' },
  carouselImage:    { height: rs(220), borderRadius: RADIUS.md },
  dotsRow:          { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: rp(5), paddingTop: rp(8) },
  dot:              { width: rs(5), height: rs(5), borderRadius: rs(3), backgroundColor: 'rgba(255,255,255,0.2)' },
  dotActive:        { backgroundColor: T.primary, width: rs(16), borderRadius: rs(3) },
  dotsCount:        { fontSize: rf(11), fontWeight: '600', color: 'rgba(255,255,255,0.6)', marginLeft: rp(3), fontVariant: ['tabular-nums'] },
  videoWrap:        { position: 'relative', marginBottom: rp(14), borderRadius: RADIUS.lg, overflow: 'hidden', height: rs(240), backgroundColor: '#06080f', borderWidth: 1, borderColor: 'rgba(255,99,74,0.15)' },
  videoFill:        { width: '100%', height: '100%' },
  hidden:           { position: 'absolute', opacity: 0 },
  videoLoading:     { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: '#06080f' },
  videoGradient:    { position: 'absolute', bottom: 0, left: 0, right: 0, height: rs(100), backgroundColor: 'transparent', shadowColor: '#000', shadowOffset: { width: 0, height: -rs(40) }, shadowOpacity: 0.8, shadowRadius: rs(40) },
  videoCenter:      { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  videoPlayRing:    { width: rs(54), height: rs(54), borderRadius: rs(27), backgroundColor: 'rgba(255,99,74,0.85)', alignItems: 'center', justifyContent: 'center', shadowColor: T.primary, shadowOffset: { width: 0, height: rs(4) }, shadowOpacity: 0.6, shadowRadius: rs(12), borderWidth: 2, borderColor: 'rgba(255,255,255,0.2)' },
  videoBottom:      { position: 'absolute', bottom: rs(30), left: 0, right: 0, paddingHorizontal: rp(12), paddingBottom: rp(10), flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  videoLiveRow:     { flexDirection: 'row', alignItems: 'center', gap: rp(5) },
  videoLiveDot:     { width: rs(6), height: rs(6), borderRadius: rs(3), backgroundColor: T.primary },
  videoLiveText:    { fontSize: rf(10), color: 'rgba(255,255,255,0.7)', fontWeight: '500' },
  videoMetaRow:     { flexDirection: 'row', gap: rp(6), alignItems: 'center', marginLeft: 'auto' },
  videoMutedChip:   { flexDirection: 'row', alignItems: 'center', gap: rp(3), backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: rp(7), paddingVertical: rp(4), borderRadius: rp(8) },
  videoMutedText:   { fontSize: rf(10), color: 'rgba(255,255,255,0.6)' },
  videoViewsChip:   { backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: rp(8), paddingVertical: rp(4), borderRadius: rp(8) },
  videoViewsText:   { fontSize: rf(10), color: 'rgba(255,255,255,0.8)', fontWeight: '500' },
  videoProgressWrap:   { position: 'absolute', bottom: 0, left: 0, right: 0, height: rs(22) },
  videoProgressSlider: { width: '100%', height: rs(22) },
  // Voice notes have no background, like other inline media.
  audioWrap:        { gap: rp(8), marginBottom: rp(14) },
  audioMetaText:    { fontSize: FONT.xs, color: T.textSecondary },
  actions:          { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: rp(2) },
  actionsLeft:      { flexDirection: 'row', alignItems: 'center', gap: rp(16) },
  actionsRight:     { flexDirection: 'row', alignItems: 'center', gap: rp(16) },
  action:           { flexDirection: 'row', alignItems: 'center', gap: rp(6) },
  actionCount:      { fontSize: FONT.sm, fontWeight: '500', color: T.textSecondary },

  linkUpBtn: {
    flexDirection:     'row',
    alignItems:        'center',
    justifyContent:    'center',
    gap:               rp(8),
    marginTop:         rp(14),
    paddingVertical:   rp(12),
    borderRadius:      RADIUS.md,
    backgroundColor:   T.primary,
    shadowColor:       T.primary,
    shadowOffset:      { width: 0, height: rs(4) },
    shadowOpacity:     0.4,
    shadowRadius:      rs(10),
    elevation:         5,
  },
  linkUpBtnText: {
    fontSize:      FONT.sm,
    fontWeight:    '700',
    color:         '#fff',
    letterSpacing: 0.2,
  },
  linkUpCostPill: {
    flexDirection:     'row',
    alignItems:        'center',
    gap:               rp(3),
    backgroundColor:   'rgba(0,0,0,0.18)',
    borderRadius:      RADIUS.full,
    paddingHorizontal: rp(8),
    paddingVertical:   rp(3),
  },
  linkUpCostText: { fontSize: rf(11), fontWeight: '700', color: '#fff' },

  menuOverlay:      { flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', justifyContent: 'flex-end' },
  menuSheet:        { backgroundColor: T.surface, borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl, paddingBottom: rp(24) },
  menuHeader:       { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: rp(18), borderBottomWidth: 1, borderBottomColor: T.border },
  menuTitle:        { fontSize: FONT.md, fontWeight: '700', color: T.text },
  menuItem:         { flexDirection: 'row', alignItems: 'center', gap: rp(14), padding: rp(16), borderBottomWidth: 1, borderBottomColor: T.border },
  menuItemText:     { fontSize: FONT.md, fontWeight: '500', color: T.text },
  cancelBtn:        { margin: rp(16), padding: rp(16), borderRadius: RADIUS.md, alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.04)' },
  cancelText:       { fontSize: FONT.md, fontWeight: '600', color: T.textSecondary },
  pollWrap:             { alignSelf: 'stretch', marginTop: rp(4), marginBottom: rp(14), padding: rp(14), backgroundColor: 'rgba(255,99,74,0.06)', borderRadius: RADIUS.md, borderWidth: 1, borderColor: 'rgba(255,99,74,0.15)' },
  pollTopRow:           { flexDirection: 'row', alignItems: 'center', gap: rp(5), marginBottom: rp(8) },
  pollLabel:            { fontSize: rf(10), fontWeight: '700', color: T.primary, textTransform: 'uppercase', letterSpacing: rs(0.7), flex: 1 },
  pollVoteCount:        { fontSize: rf(10), color: T.textSecondary },
  pollQuestion:         { fontSize: FONT.sm, fontWeight: '600', color: T.text, fontFamily: 'DMSans-Medium', marginBottom: rp(12), lineHeight: rf(20) },
  pollOptions:          { gap: rp(8) },
  pollOption:           { paddingVertical: rp(11), paddingHorizontal: rp(14), borderRadius: RADIUS.md, borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)', backgroundColor: 'rgba(255,255,255,0.03)' },
  pollOptionDim:        { opacity: 0.55 },
  pollOptionText:       { fontSize: FONT.sm, color: T.text, fontFamily: 'DMSans-Regular' },
  pollResultRow:        { flexDirection: 'row', alignItems: 'center', gap: rp(8), marginBottom: rp(2) },
  pollResultBar:        { flex: 1, height: rs(34), borderRadius: RADIUS.md, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', justifyContent: 'center' },
  pollResultBarChosen:  { borderColor: 'rgba(255,99,74,0.35)' },
  pollResultFill:       { position: 'absolute', top: 0, left: 0, bottom: 0, backgroundColor: 'rgba(255,255,255,0.07)', borderRadius: RADIUS.md },
  pollResultFillChosen: { backgroundColor: 'rgba(255,99,74,0.22)' },
  pollResultText:       { fontSize: FONT.sm, color: T.textSecondary, paddingHorizontal: rp(10), fontFamily: 'DMSans-Regular' },
  pollResultTextChosen: { color: T.text, fontWeight: '600' },
  pollPercent:          { fontSize: FONT.xs, color: T.textSecondary, fontWeight: '600', minWidth: rs(32), textAlign: 'right' },
  pollPercentChosen:    { color: T.primary },
  pollResultLabel:      { flexDirection: 'row', alignItems: 'center', paddingLeft: rp(10) },
  pollTick:             { width: rs(18), height: rs(18), borderRadius: rs(9), backgroundColor: T.primary, alignItems: 'center', justifyContent: 'center' },
  pollHint:             { fontSize: FONT.xs, color: T.textSecondary, marginTop: rp(10) },
  pollTotal:            { fontSize: FONT.sm, color: T.textSecondary, marginTop: rp(10) },
  pollUndo:             { color: T.primary, fontFamily: 'DMSans-Bold' },
  pollTotalNum:         { color: T.text, fontWeight: '700' },
  pollTotalMine:        { color: T.primary, fontWeight: '800' },
  pollSplit:            { marginTop: rp(10), padding: rp(12), gap: rp(7), borderRadius: RADIUS.md, backgroundColor: 'rgba(21,25,36,0.9)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  pollSplitHead:        { fontSize: rf(10), fontWeight: '700', letterSpacing: rs(0.8), color: T.textSecondary },
  pollSplitRow:         { flexDirection: 'row', alignItems: 'center', gap: rp(10) },
  pollSplitWho:         { width: rs(52), fontSize: FONT.xs, fontWeight: '700', color: T.text },
  pollSplitPick:        { flex: 1, fontSize: FONT.xs, color: '#c9c9d1' },
  pollSplitPct:         { fontSize: FONT.xs, fontWeight: '800', color: T.text },
  picPoll:              { flexDirection: 'row', aspectRatio: 5 / 4, borderRadius: rs(18), overflow: 'hidden', backgroundColor: '#151924' },
  picSide:              { flex: 1, overflow: 'hidden' },
  picDim:               { backgroundColor: 'rgba(11,15,24,0.55)' },
  picLabel:             { position: 'absolute', bottom: rp(10), maxWidth: '85%', paddingHorizontal: rp(11), paddingVertical: rp(5), borderRadius: 999, overflow: 'hidden', backgroundColor: 'rgba(11,15,24,0.78)', color: '#fff', fontSize: rf(12), fontWeight: '700' },
  picRes:               { position: 'absolute', left: 0, right: 0, bottom: 0, padding: rp(10), paddingHorizontal: rp(12), backgroundColor: 'rgba(0,0,0,0.5)' },
  picPct:               { color: '#fff', fontSize: rf(26), fontWeight: '800', lineHeight: rf(28) },
  picResLabel:          { color: 'rgba(255,255,255,0.9)', fontSize: rf(12), fontWeight: '600', marginTop: rp(2) },
  picMine:              { borderWidth: 3, borderColor: T.primary },
  picMineLeft:          { borderTopLeftRadius: rs(18), borderBottomLeftRadius: rs(18) },
  picMineRight:         { borderTopRightRadius: rs(18), borderBottomRightRadius: rs(18) },
  picTick:              { position: 'absolute', top: rp(10), right: rp(10), width: rs(26), height: rs(26), borderRadius: rs(13), backgroundColor: T.primary, alignItems: 'center', justifyContent: 'center' },
  picDivider:           { position: 'absolute', top: 0, bottom: 0, left: '50%', width: 2, marginLeft: -1, backgroundColor: 'rgba(255,255,255,0.85)' },
  picOr:                { position: 'absolute', left: '50%', top: '50%', width: rs(36), height: rs(36), marginLeft: -rs(18), marginTop: -rs(18), borderRadius: rs(18), backgroundColor: '#0b0f18', borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)', alignItems: 'center', justifyContent: 'center' },
  picOrText:            { color: '#fff', fontSize: rf(15), fontStyle: 'italic' },
  pollSignInHint:       { fontSize: FONT.xs, color: T.textSecondary, fontStyle: 'italic', marginTop: rp(8), textAlign: 'center' },
});

const areEqual = (prev, next) =>
  prev.post.id                          === next.post.id                          &&
  prev.post.is_saved                    === next.post.is_saved                    &&
  prev.post.is_liked                    === next.post.is_liked                    &&
  prev.post.likes_count                 === next.post.likes_count                 &&
  prev.post.thread_count                === next.post.thread_count                &&
  prev.post.poll?.total_votes           === next.post.poll?.total_votes           &&
  prev.post.poll?.voted_option          === next.post.poll?.voted_option;

export default React.memo(DropCard, areEqual);

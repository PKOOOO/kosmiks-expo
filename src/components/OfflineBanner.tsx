import React, { useEffect, useRef, useState } from 'react';
import { Animated, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsOffline } from '@/lib/network';
import { forgetSavedNotice, useShowingSavedData } from '@/lib/offline-cache';
import { useT } from '@/i18n';

const darkBrown = '#423120';
const white = '#FFFFFF';
const BANNER_HEIGHT = 34;
const RESTORED_VISIBLE_MS = 2000;

/**
 * App-wide connection banner, mounted once in the root layout. Slides in under
 * the status bar while offline; on reconnect it briefly says the connection is
 * back, then slides away. It never blocks touches on the screen below.
 */
export default function OfflineBanner() {
  const { t } = useT();
  const isOffline = useIsOffline();
  const showingSaved = useShowingSavedData();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<'hidden' | 'offline' | 'restored' | 'saved'>('hidden');
  const translateY = useRef(new Animated.Value(-(BANNER_HEIGHT + 60))).current;

  useEffect(() => {
    if (isOffline) {
      setMode('offline');
      return;
    }
    if (mode === 'offline') {
      setMode('restored');
      // Screens showing saved copies reload on reconnect (useRefreshOnReconnect,
      // same render); after that, forget the old notice so it can't linger for
      // screens that are no longer open. A reload that fails sets it again.
      const forget = setTimeout(forgetSavedNotice, 500);
      const timer = setTimeout(() => setMode('hidden'), RESTORED_VISIBLE_MS);
      return () => { clearTimeout(timer); clearTimeout(forget); };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOffline]);

  // Online, but a screen still shows a saved copy (our server unreachable).
  useEffect(() => {
    if (isOffline || mode === 'restored') return;
    setMode(showingSaved ? 'saved' : 'hidden');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showingSaved, isOffline, mode === 'restored']);

  useEffect(() => {
    Animated.timing(translateY, {
      toValue: mode === 'hidden' ? -(BANNER_HEIGHT + insets.top) : 0,
      duration: 250,
      useNativeDriver: true,
    }).start();
  }, [mode, insets.top, translateY]);

  const restored = mode === 'restored';

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[styles.banner, { paddingTop: insets.top, height: BANNER_HEIGHT + insets.top, transform: [{ translateY }] }]}
    >
      <Ionicons name={restored ? 'wifi' : mode === 'saved' ? 'time-outline' : 'cloud-offline-outline'} size={16} color={white} />
      <Text style={styles.text} numberOfLines={1}>
        {restored
          ? t('errors.restored')
          : mode === 'saved'
            ? t('errors.savedInfo')
            : showingSaved ? t('errors.offlineSaved') : t('errors.offlineTitle')}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1000,
    elevation: 1000,
    backgroundColor: darkBrown,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  text: {
    fontFamily: 'Philosopher-Bold',
    fontSize: 14,
    color: white,
  },
});

import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsOffline } from '@/lib/network';
import { forgetSavedNotice, useShowingSavedData } from '@/lib/offline-cache';
import { useT } from '@/i18n';

const darkBrown = '#423120';
const white = '#FFFFFF';
const BANNER_HEIGHT = 34;
const RESTORED_VISIBLE_MS = 2000;

type Mode = 'hidden' | 'offline' | 'restored' | 'saved';

/**
 * App-wide connection banner, wrapped around every screen in the root layout.
 *
 * While shown it sits above the screen and pushes it down (it used to float on
 * top and covered the screens' headers — tester report, Nov 2026). The banner
 * already covers the status bar, so screens below it get a top safe-area inset
 * of 0: hook users through the context below, native `SafeAreaView`s because
 * they no longer overlap the status bar.
 */
export default function OfflineBanner({ children }: { children: React.ReactNode }) {
  const { t } = useT();
  const isOffline = useIsOffline();
  const showingSaved = useShowingSavedData();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<Mode>('hidden');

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

  const visible = mode !== 'hidden';
  const childInsets = useMemo(() => (visible ? { ...insets, top: 0 } : insets), [visible, insets]);
  const restored = mode === 'restored';

  return (
    <View style={styles.root}>
      {visible && (
        <View
          accessibilityLiveRegion="polite"
          style={[styles.banner, { paddingTop: insets.top, height: BANNER_HEIGHT + insets.top }]}
        >
          <Ionicons name={restored ? 'wifi' : mode === 'saved' ? 'time-outline' : 'cloud-offline-outline'} size={16} color={white} />
          <Text style={styles.text} numberOfLines={1}>
            {restored
              ? t('errors.restored')
              : mode === 'saved'
                ? t('errors.savedInfo')
                : showingSaved ? t('errors.offlineSaved') : t('errors.offlineTitle')}
          </Text>
        </View>
      )}
      <SafeAreaInsetsContext.Provider value={childInsets}>
        <View style={styles.root}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  banner: {
    backgroundColor: darkBrown,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  text: {
    flexShrink: 1,
    fontFamily: 'Philosopher-Bold',
    fontSize: 14,
    color: white,
  },
});

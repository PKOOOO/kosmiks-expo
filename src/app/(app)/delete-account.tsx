// src/app/(app)/delete-account.tsx — the person deletes their own account.
// What is erased and what is kept is explained on screen; the server
// (DELETE /api/user/account) refuses while there are upcoming bookings or
// unwithdrawn earnings, and for admins.
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, ActivityIndicator, Alert, KeyboardAvoidingView, Keyboard } from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth, useClerk } from '@clerk/clerk-expo';
import Header from '@/components/Header';
import { API_ENDPOINTS } from '@/config/constants';
import { apiFetch, apiHeaders, describeError } from '@/lib/api';
import { PUSH_TOKEN_STORAGE_KEY } from '@/lib/push';
import { useT, type TKey } from '@/i18n';

const darkBrown = '#423120';
const beige = '#D9C7AF';
const sand = '#F4EDE5';
const red = '#B3261E';
const muted = '#8A7A6A';
const hairline = '#EDE3D7';

const BLOCKED: Record<string, TKey> = {
  admin: 'deleteAccount.blockedAdmin',
  upcoming_bookings: 'deleteAccount.blockedUpcoming',
  provider_upcoming: 'deleteAccount.blockedProviderUpcoming',
  provider_balance: 'deleteAccount.blockedBalance',
};

export default function DeleteAccountScreen() {
  const { t } = useT();
  const router = useRouter();
  const { getToken, isSignedIn } = useAuth();
  const { signOut } = useClerk();
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const scrollRef = useRef<ScrollViewInstance>(null);

  // Once the keyboard is up, bring the input and the button into view.
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => scrollRef.current?.scrollToEnd({ animated: true }));
    return () => sub.remove();
  }, []);

  const word = t('deleteAccount.confirmWord');
  const ready = confirmText.trim().toUpperCase() === word.toUpperCase();

  const handleDelete = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try {
      const userToken = await getToken();
      const res = await apiFetch(
        API_ENDPOINTS.USER_ACCOUNT,
        { method: 'DELETE', headers: apiHeaders(userToken) },
        { timeoutMs: 30000, retry: false },
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const key = typeof body?.code === 'string' ? BLOCKED[body.code] : undefined;
        Alert.alert(t('deleteAccount.notDeleted'), key ? t(key) : t('deleteAccount.failed'));
        return;
      }
      // The server already removed the login and push tokens; tidy up the phone.
      await AsyncStorage.removeItem(PUSH_TOKEN_STORAGE_KEY).catch(() => {});
      // Leave first, sign out after. Signing out while this screen and the
      // settings screen under it were still open made both render nothing and
      // race to navigate (settings → sign-in, this → home): the app stayed
      // blank white (tester report, Nov 2026).
      setDeleted(true);
      if (router.canDismiss()) router.dismissAll();
      router.replace('/');
      setTimeout(() => {
        signOut().catch(() => {});
        Alert.alert(t('deleteAccount.doneTitle'), t('deleteAccount.doneBody'));
      }, 300);
      return;
    } catch (error) {
      Alert.alert(t('deleteAccount.notDeleted'), describeError(error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!isSignedIn || deleted) return <View style={{ flex: 1, backgroundColor: '#FFFFFF' }} />;

  const erased: TKey[] = ['deleteAccount.erased1', 'deleteAccount.erased2', 'deleteAccount.erased3'];
  const kept: TKey[] = ['deleteAccount.kept1', 'deleteAccount.kept2'];

  // Plain text, no cards or icons (client: the boxed version looked generic).
  const section = (title: TKey, items: TKey[]) => (
    <View style={{ marginBottom: 20 }}>
      <Text style={{ fontFamily: 'Philosopher-Bold', fontSize: 16, color: darkBrown, marginBottom: 6 }}>{t(title)}</Text>
      {items.map((k) => (
        <Text key={k} style={{ fontFamily: 'Philosopher-Regular', fontSize: 15, lineHeight: 22, color: darkBrown, marginBottom: 2 }}>
          {'\u2013 '}{t(k)}
        </Text>
      ))}
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#FFFFFF' }} edges={['top', 'left', 'right']}>
      <Header title="KOSMIKS" showBack showMenu={false} onBackPress={() => router.back()} disableSafeAreaPadding />
      {/* "padding" on Android too: with edge-to-edge (SDK 58) the window no
          longer resizes for the keyboard, so the input was hidden under it. */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView ref={scrollRef} contentContainerStyle={{ padding: 24, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <Text style={{ fontFamily: 'Philosopher-Bold', fontSize: 24, color: darkBrown, marginBottom: 10 }}>
            {t('deleteAccount.title')}
          </Text>
          <Text style={{ fontFamily: 'Philosopher-Regular', fontSize: 15, lineHeight: 22, color: muted, marginBottom: 24 }}>
            {t('deleteAccount.intro')}
          </Text>

          {section('deleteAccount.erasedTitle', erased)}
          {section('deleteAccount.keptTitle', kept)}

          <View style={{ height: 1, backgroundColor: hairline, marginBottom: 24 }} />

          <Text style={{ fontFamily: 'Philosopher-Bold', fontSize: 15, color: darkBrown, marginBottom: 8 }}>
            {t('deleteAccount.typeToConfirm', { word })}
          </Text>
          <TextInput
            value={confirmText}
            onChangeText={setConfirmText}
            placeholder={word}
            placeholderTextColor={beige}
            autoCapitalize="characters"
            autoCorrect={false}
            style={{
              height: 50, borderRadius: 25, borderWidth: 1, borderColor: ready ? red : beige,
              paddingHorizontal: 16, fontFamily: 'Philosopher-Bold', fontSize: 17, color: darkBrown, marginBottom: 16,
            }}
          />

          <TouchableOpacity
            onPress={handleDelete}
            disabled={!ready || busy}
            activeOpacity={0.85}
            accessibilityRole="button"
            style={{ height: 50, borderRadius: 25, backgroundColor: ready ? red : sand, alignItems: 'center', justifyContent: 'center' }}
          >
            {busy
              ? <ActivityIndicator color="#FFFFFF" />
              : <Text style={{ fontFamily: 'Philosopher-Bold', fontSize: 16, color: ready ? '#FFFFFF' : muted }}>{t('deleteAccount.button')}</Text>}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

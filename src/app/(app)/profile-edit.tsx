// src/app/(app)/profile-edit.tsx
import React, { useState, useEffect, useRef } from "react";
import {
  SafeAreaView,
  ScrollView,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
} from "react-native";
import { useRouter, useIsFocused } from "expo-router";
import { useFonts } from "expo-font";
import Header from "@/components/Header";
import { useAuth, useUser } from "@clerk/clerk-expo";
import { useT } from '@/i18n';

const darkBrown = "#423120";
const beige = "#D9C7AF";
const lightBeige = "#D7C3A7";
const inputBox = "F4EDE5"
const titleLine = "#D7C3A7";

export default function ProfileEditPage() {
  const { t } = useT();
  const router = useRouter();
  const { isSignedIn, isLoaded: authLoaded } = useAuth();
  const isFocused = useIsFocused();
  const filled = useRef(false);
  const { user: clerkUser, isLoaded: userLoaded } = useUser();
  const [isMenuVisible, setMenuVisible] = useState(false);

  // Form state
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const savedName = clerkUser?.fullName?.trim() || clerkUser?.firstName?.trim() || "";
  const email = clerkUser?.primaryEmailAddress?.emailAddress || "";
  const changed = name.trim() !== savedName;

  const [fontsLoaded] = useFonts({
    'Philosopher-Regular': require("../../assets/app-fonts/Philosopher-Regular.ttf"),
    'Philosopher-Bold': require("../../assets/app-fonts/Philosopher-Bold.ttf"),
    'Philosopher-Italic': require("../../assets/app-fonts/Philosopher-Italic.ttf"),
    'Philosopher-BoldItalic': require("../../assets/app-fonts/Philosopher-BoldItalic.ttf"),
  });

  useEffect(() => {
    // Wait for auth to load
    if (!authLoaded || !userLoaded) {
      return;
    }

    // Redirect if not authenticated — only when this screen is the one on
    // display. After an account deletion it sits under the delete screen while
    // the app goes home, and a second redirect here left the app blank.
    if (!isSignedIn) {
      if (isFocused) router.replace("/sign-in");
      return;
    }

    // Fill the name once from Clerk (later Clerk updates must not overwrite
    // what the person is typing).
    if (clerkUser && !filled.current) {
      filled.current = true;
      setName(clerkUser.fullName || clerkUser.firstName || "");
    }
  }, [clerkUser, isSignedIn, authLoaded, userLoaded, router, isFocused]);

  // Only the name can be changed. It is saved on the Clerk user; the backend
  // copies it from Clerk into users.name on the next request
  // (getOrCreateUserFromClerk), so bookings and the salon see it. The email
  // is the Google sign-in address and is shown read-only.
  const handleSave = async () => {
    const trimmed = name.trim().replace(/\s+/g, " ");
    if (!trimmed) {
      Alert.alert(t('common.error'), t('settings.saveMissing'));
      return;
    }
    if (!clerkUser || !changed) return;

    setLoading(true);
    try {
      const [firstName, ...rest] = trimmed.split(" ");
      await clerkUser.update({ firstName, lastName: rest.join(" ") });
      setName(trimmed);

      Alert.alert(t('common.success'), t('settings.saved'), [
        { text: t('common.ok'), onPress: () => router.back() }
      ]);
    } catch (error) {
      console.warn("[SETTINGS] Name update failed:", (error as any)?.errors?.[0]?.code ?? error);
      Alert.alert(t('common.error'), t('settings.saveFailed'));
    } finally {
      setLoading(false);
    }
  };

  if (!fontsLoaded || !authLoaded || !userLoaded) {
    return null;
  }

  // Redirect if not authenticated
  if (!isSignedIn) {
    return null;
  }

  return (
    <SafeAreaView style={styles.container}>
      <Header
        title="KOSMIKS"
        showBack={true}
        showMenu={true}
        onBackPress={() => router.back()}
        onMenuPress={() => setMenuVisible(true)}
        disableSafeAreaPadding={true}
      />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Card Container */}
        <View style={styles.card}>
          {/* Title */}
          <Text style={styles.title}>{t('settings.title')}</Text>

          {/* Horizontal line */}
          <View style={styles.titleLine} />

          {/* Form Fields */}
          <View style={styles.formContainer}>

            {/* Name — saved to Clerk */}
            <View style={styles.fieldContainer}>
              <Text style={styles.label}>{t('settings.username')}</Text>
              <TextInput
                style={styles.input}
                value={name}
                onChangeText={setName}
                placeholder={t('settings.usernamePlaceholder')}
                placeholderTextColor={darkBrown + "80"}
                autoCapitalize="words"
                autoComplete="name"
                maxLength={80}
              />
            </View>

            {/* Email — read-only (Google sign-in address) */}
            <View style={styles.fieldContainer}>
              <Text style={styles.label}>{t('settings.email')}</Text>
              <View style={[styles.input, styles.readOnly]}>
                <Text style={styles.readOnlyText} numberOfLines={1}>{email}</Text>
              </View>
              <Text style={styles.hint}>{t('settings.emailLocked')}</Text>
            </View>
          </View>

          {/* Save Button */}
          <TouchableOpacity
            style={[styles.saveButton, (loading || !changed) && styles.saveButtonDisabled]}
            onPress={handleSave}
            disabled={loading || !changed}
          >
            {loading ? (
              <ActivityIndicator size="small" color={darkBrown} />
            ) : (
              <Text style={styles.saveButtonText}>{t('common.save')}</Text>
            )}
          </TouchableOpacity>
        </View>

        {/* Delete account */}
        <TouchableOpacity
          onPress={() => router.push('/delete-account' as any)}
          accessibilityRole="button"
          style={{ marginTop: 28, paddingVertical: 12, paddingHorizontal: 20 }}
        >
          <Text style={{ fontFamily: 'Philosopher-Bold', fontSize: 15, color: '#B3261E', textDecorationLine: 'underline' }}>
            {t('deleteAccount.link')}
          </Text>
        </TouchableOpacity>

        {/* Bottom Spacer */}
        <View style={{ height: 100 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  scrollContent: {
    alignItems: "center",
    paddingVertical: 40,
    paddingHorizontal: 20,
    justifyContent: "center",
    flexGrow: 1,
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 27,
    borderWidth: 2,
    borderColor: beige,
    width: "100%",
    maxWidth: 400,
    paddingTop: 20,
    paddingBottom: 24,
    paddingHorizontal: 24,
  },
  title: {
    fontSize: 25,
    fontFamily: "Philosopher-Bold",
    color: darkBrown,
    textAlign: "left",
    marginTop: -8,
    marginBottom: 8,
  },
  titleLine: {
    height: 2,
    backgroundColor: titleLine,
    // Edge to edge inside the card's border: cancel the card's side padding
    // (a percentage width overshot the card on narrow phones).
    marginHorizontal: -24,
    marginBottom: 24,
  },
  formContainer: {
    gap: 20,
  },
  fieldContainer: {
    gap: 8,
  },
  label: {
    fontSize: 15,
    fontFamily: "Philosopher-Bold",
    color: darkBrown,
    marginBottom: 4,
  },
  input: {
    backgroundColor: lightBeige,
    borderRadius: 25,
    height: 50,
    paddingHorizontal: 20,
    fontSize: 15,
    fontFamily: "Philosopher-Bold",
    color: darkBrown,
    borderWidth: 0,
  },
  readOnly: {
    backgroundColor: "#F4EDE5",
    justifyContent: "center",
  },
  readOnlyText: {
    fontSize: 15,
    fontFamily: "Philosopher-Bold",
    color: darkBrown + "99",
  },
  hint: {
    fontSize: 13,
    fontFamily: "Philosopher-Regular",
    color: darkBrown + "99",
    marginLeft: 4,
  },
  saveButton: {
    backgroundColor: lightBeige,
    borderRadius: 25,
    height: 50,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 24,
  },
  saveButtonDisabled: {
    opacity: 0.6,
  },
  saveButtonText: {
    fontSize: 18,
    fontFamily: "Philosopher-Bold",
    color: darkBrown,
  },
});

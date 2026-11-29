import "../global.css";
import { GluestackUIProvider } from "@/components/ui/gluestack-ui-provider";
import { Slot, useRouter } from "expo-router";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect, useState } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import OfflineBanner from "@/components/OfflineBanner";
import { PUSH_TOKEN_STORAGE_KEY } from "@/lib/push";
import { ClerkProvider, useAuth } from "@clerk/clerk-expo";
import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { StripeProvider } from "@/lib/stripe";
import * as Device from "expo-device";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { isRunningInExpoGo } from "expo";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { API_ENDPOINTS } from "@/config/constants";
import { loadLanguage, useLanguage } from "@/i18n";
import { apiFetch, apiHeaders } from "@/lib/api";
import { clearUserCache } from "@/lib/offline-cache";

// isRunningInExpoGo() is what expo-notifications itself uses; the
// executionEnvironment check alone returned false in Expo Go (SDK 58).
const isExpoGo =
  isRunningInExpoGo() || Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

// expo-notifications must NOT be imported in Expo Go: on Android its native
// modules are missing there and the import itself throws
// ("Cannot find native module 'ExpoTopicSubscriptionModule'"). Load it only in
// dev clients / APKs, and never let a failure take the app down.
let Notifications: typeof import("expo-notifications") | null = null;
if (!isExpoGo) {
  try {
    Notifications = require("expo-notifications");
  } catch (error) {
    console.warn("[PUSH] expo-notifications unavailable:", error);
  }
}

// Read the EAS projectId from the build config so it can never drift from the
// project this app was actually built under (a mismatch makes
// getExpoPushTokenAsync throw on standalone builds). Expo's recommended pattern.
const EXPO_PUSH_PROJECT_ID =
  Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;

// Show notifications while the app is in the foreground (set once, at load).
if (Notifications) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

const notificationsModule = Notifications;

// Registers the device for push notifications once the user is signed in,
// and reports the Expo push token to the backend.
function PushNotificationRegistrar() {
  const { isSignedIn, getToken } = useAuth();

  useEffect(() => {
    const Notifications = notificationsModule;
    if (!isSignedIn || !Notifications) {
      return;
    }

    (async () => {
      try {
        if (!Device.isDevice) {
          return;
        }

        const { status: existingStatus } = await Notifications.getPermissionsAsync();
        let finalStatus = existingStatus;
        if (existingStatus !== "granted") {
          const { status } = await Notifications.requestPermissionsAsync();
          finalStatus = status;
        }
        if (finalStatus !== "granted") {
          // Expected when a user declines, but a silently unreachable device is
          // hard to diagnose later — surface the status.
          console.warn("[PUSH] Permission not granted:", finalStatus);
          return;
        }

        // Android 8+ drops any notification that has no channel, even when FCM
        // delivered it. iOS ignores channels. Create the default channel first.
        if (Platform.OS === "android") {
          await Notifications.setNotificationChannelAsync("default", {
            name: "default",
            importance: Notifications.AndroidImportance.MAX,
            vibrationPattern: [0, 250, 250, 250],
            lightColor: "#423120",
          });
        }

        if (!EXPO_PUSH_PROJECT_ID) {
          console.error("[PUSH] No projectId in app config (extra.eas.projectId); cannot register.");
          return;
        }

        const tokenResponse = await Notifications.getExpoPushTokenAsync({
          projectId: EXPO_PUSH_PROJECT_ID,
        });
        const pushToken = tokenResponse.data;

        await AsyncStorage.setItem(PUSH_TOKEN_STORAGE_KEY, pushToken);

        const adminApiKey = process.env.EXPO_PUBLIC_ADMIN_API_KEY || "";
        const clerkToken = await getToken();

        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (adminApiKey) headers["Authorization"] = `Bearer ${adminApiKey}`;
        if (clerkToken) headers["X-User-Token"] = clerkToken;

        const res = await fetch(API_ENDPOINTS.PUSH_TOKEN, {
          method: "POST",
          headers,
          body: JSON.stringify({ pushToken }),
        });
        if (!res.ok) {
          const bodyText = await res.text().catch(() => "<no body>");
          console.error("[PUSH] Token registration failed. HTTP", res.status, bodyText);
        }
      } catch (error: any) {
        // Swallow point: a projectId mismatch or FCM/Firebase init failure throws here.
        console.error("[PUSH] Registration failed:", error?.message ?? error);
      }
    })();
  }, [isSignedIn]);

  return null;
}

// Tapping a booking push (C1 confirmation, C4 reminder) opens the customer's
// upcoming bookings. Also handles the tap that launched the app.
const BOOKING_PUSH_TYPES = ["booking_reminder", "booking_confirmed"];
function BookingPushOpener() {
  const router = useRouter();
  const { isSignedIn } = useAuth();
  useEffect(() => {
    const Notifications = notificationsModule;
    if (!Notifications || !isSignedIn) return;
    const handled = new Set<string>();
    const open = (response: any) => {
      const id = response?.notification?.request?.identifier;
      const type = response?.notification?.request?.content?.data?.type;
      if (!BOOKING_PUSH_TYPES.includes(type) || (id && handled.has(id))) return;
      if (id) handled.add(id);
      Notifications.clearLastNotificationResponseAsync?.().catch?.(() => {});
      router.push("/bookings?view=upcoming" as any);
    };
    Notifications.getLastNotificationResponseAsync?.().then(open).catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [isSignedIn, router]);
  return null;
}

// Saved offline copies of personal data (bookings) belong to whoever was
// signed in: wipe them whenever nobody is (sign-out, account deletion), so the
// next person on this phone can't see them offline.
function UserCacheGuard() {
  const { isLoaded, isSignedIn } = useAuth();
  useEffect(() => {
    if (isLoaded && !isSignedIn) void clearUserCache();
  }, [isLoaded, isSignedIn]);
  return null;
}

// Tells the backend which language a signed-in user picked, so pushes and
// emails reach them in it. Runs on sign-in and on every language switch.
// Best-effort: a failure only means server messages stay in the old language.
function LanguageSync() {
  const { isSignedIn, getToken } = useAuth();
  const lang = useLanguage((s) => s.lang);
  const loaded = useLanguage((s) => s.loaded);

  useEffect(() => {
    if (!isSignedIn || !loaded) return;
    (async () => {
      try {
        const userToken = await getToken();
        if (!userToken) return;
        await apiFetch(
          API_ENDPOINTS.USER_LANGUAGE,
          { method: "PUT", headers: apiHeaders(userToken), body: JSON.stringify({ language: lang }) },
          { timeoutMs: 8000, retry: false },
        );
      } catch (error) {
        console.warn("[LANGUAGE] Could not save language on the server:", error);
      }
    })();
  }, [isSignedIn, lang, loaded]);

  return null;
}

// Custom token cache implementation
const tokenCache = {
  async getToken(key: string) {
    try {
      const value = await SecureStore.getItemAsync(key);
      console.log('TokenCache getToken:', key, value ? 'found' : 'not found');
      return value;
    } catch (error) {
      console.error('TokenCache getToken error:', error);
      return null;
    }
  },
  async saveToken(key: string, value: string) {
    try {
      console.log('TokenCache saveToken:', key);
      await SecureStore.setItemAsync(key, value);
    } catch (error) {
      console.error('TokenCache saveToken error:', error);
    }
  },
  async clearToken(key: string) {
    try {
      console.log('TokenCache clearToken:', key);
      await SecureStore.deleteItemAsync(key);
    } catch (error) {
      console.error('TokenCache clearToken error:', error);
    }
  },
};

// Keep the splash screen visible while we fetch resources
SplashScreen.preventAutoHideAsync();

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY!;
const stripePublishableKey = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY || '';

if (!publishableKey) {
  throw new Error(
    "Missing Publishable Key. Please set EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY in your .env file."
  );
}

if (!stripePublishableKey) {
  console.warn(
    "Missing Stripe Publishable Key. Please set EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY in your .env file."
  );
}

// Inner component that handles Clerk loading with timeout
function ClerkLoadedWithTimeout({ children }: { children: React.ReactNode }) {
  const { isLoaded } = useAuth();
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    // If Clerk doesn't load within 10 seconds, proceed anyway (but OAuth won't work)
    const timeout = setTimeout(() => {
      if (!isLoaded) {
        console.warn('Clerk initialization timed out after 10 seconds');
        setTimedOut(true);
      }
    }, 10000);

    return () => clearTimeout(timeout);
  }, [isLoaded]);

  // Log Clerk loading status
  useEffect(() => {
    console.log('Clerk isLoaded:', isLoaded);
  }, [isLoaded]);

  // Only now is the app ready to draw its first screen: hide the splash here,
  // not when the fonts finish. Hiding it earlier left an empty dark window on
  // screen while Clerk loaded.
  const ready = isLoaded || timedOut;
  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  // Render children if Clerk loaded OR if we timed out
  if (ready) {
    return <>{children}</>;
  }

  // Return null while waiting (the splash screen stays visible until `ready`)
  return null;
}

export default function Layout() {
  // Load all Philosopher fonts at the root level
  const [fontsLoaded, fontError] = useFonts({
    'Philosopher-Regular': require("../assets/app-fonts/Philosopher-Regular.ttf"),
    'Philosopher-Bold': require("../assets/app-fonts/Philosopher-Bold.ttf"),
    'Philosopher-Italic': require("../assets/app-fonts/Philosopher-Italic.ttf"),
    'Philosopher-BoldItalic': require("../assets/app-fonts/Philosopher-BoldItalic.ttf"),
  });

  // The saved language must be known before the first screen draws, or an
  // English user would see a flash of Finnish.
  const languageLoaded = useLanguage((s) => s.loaded);
  useEffect(() => {
    loadLanguage();
  }, []);

  // The splash is hidden by ClerkLoadedWithTimeout once Clerk is ready too.
  useEffect(() => {
    if (fontError) throw fontError;
  }, [fontError]);

  if (!fontsLoaded || !languageLoaded) {
    return null;
  }

  return (
    <ClerkProvider publishableKey={publishableKey} tokenCache={tokenCache}>
      <ClerkLoadedWithTimeout>
        <PushNotificationRegistrar />
        <LanguageSync />
        <UserCacheGuard />
        <StripeProvider
          publishableKey={stripePublishableKey}
          merchantIdentifier="merchant.com.kosmiks.app"
          urlScheme="kosmiks"
        >
          <SafeAreaProvider>
            <GluestackUIProvider mode="light">
              <OfflineBanner>
                <Slot />
                <BookingPushOpener />
              </OfflineBanner>
            </GluestackUIProvider>
          </SafeAreaProvider>
        </StripeProvider>
      </ClerkLoadedWithTimeout>
    </ClerkProvider>
  );
}

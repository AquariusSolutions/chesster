/**
 * Push notifications for online play (Android, via Firebase Cloud Messaging).
 * The server sends them (functions/src/online.ts); the app only registers its
 * device token and routes taps. The web counterpart is a no-op.
 */
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { savePushToken } from '@/lib/online';

// Show game notifications that arrive while the app is open, too.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

/**
 * Ask for permission and save this device's token. Called from the online
 * screens rather than at launch, so the permission prompt shows up when it
 * makes sense to the player.
 */
export function useRegisterPush(uid: string | undefined) {
  useEffect(() => {
    if (!uid || Platform.OS !== 'android') return;
    (async () => {
      // The server sends on this channel id; Android 8+ needs it to exist.
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Games',
        importance: Notifications.AndroidImportance.HIGH,
      });
      const { status } = await Notifications.requestPermissionsAsync();
      if (status !== 'granted') return;
      const { data } = await Notifications.getDevicePushTokenAsync();
      await savePushToken(uid, data as string);
    })().catch((e) => console.warn('[push] registration failed:', e));
  }, [uid]);
}

/** Open the right screen when a game notification is tapped. */
export function useNotificationRouting() {
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const data = response.notification.request.content.data as {
      type?: string;
      matchId?: string;
    };
    Notifications.clearLastNotificationResponseAsync().catch(() => {});
    if (data.type === 'invite') router.push('/online');
    else if (data.type === 'review' && data.matchId) {
      router.push({ pathname: '/review/[id]', params: { id: data.matchId } });
    } else if (data.matchId) {
      router.push({ pathname: '/match/[id]', params: { id: data.matchId } });
    }
  }, [response]);
}

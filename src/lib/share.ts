import { Platform, Share } from 'react-native';

/**
 * Share an invite link through the system share sheet. On web, where
 * `navigator.share` is missing on most desktops, it falls back to copying the
 * link. Resolves what happened so the UI can say "Link copied".
 */
export async function shareLink(url: string, message: string): Promise<'shared' | 'copied' | 'failed'> {
  if (Platform.OS === 'web') {
    const nav = globalThis.navigator as Navigator | undefined;
    try {
      if (nav?.share) {
        await nav.share({ text: message, url });
        return 'shared';
      }
      await nav?.clipboard?.writeText(url);
      return 'copied';
    } catch {
      return 'failed';
    }
  }
  try {
    await Share.share({ message: `${message} ${url}` });
    return 'shared';
  } catch {
    return 'failed';
  }
}

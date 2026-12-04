import { useEffect, useState } from 'react';

import {
  InboxEntry,
  LobbyEntry,
  Match,
  Profile,
  subscribeInbox,
  subscribeLobby,
  subscribeMatch,
  subscribeProfile,
} from '@/lib/online';

/**
 * Live views of online data for screens. Each subscribes while mounted and
 * starts from `undefined` (loading) so screens can tell "loading" from "none".
 */

export function useMatch(id: string | undefined) {
  const [match, setMatch] = useState<Match | null | undefined>(undefined);
  useEffect(() => {
    if (!id) return;
    return subscribeMatch(id, setMatch);
  }, [id]);
  return match;
}

export function useLobby(uid: string | undefined) {
  const [entries, setEntries] = useState<LobbyEntry[] | undefined>(undefined);
  useEffect(() => {
    if (!uid) return;
    return subscribeLobby(uid, setEntries);
  }, [uid]);
  return entries;
}

export function useInbox(uid: string | undefined) {
  const [entries, setEntries] = useState<InboxEntry[] | undefined>(undefined);
  useEffect(() => {
    if (!uid) return;
    return subscribeInbox(uid, setEntries);
  }, [uid]);
  return entries;
}

export function useProfile(uid: string | undefined) {
  const [profile, setProfile] = useState<Profile | undefined>(undefined);
  useEffect(() => {
    if (!uid) return;
    return subscribeProfile(uid, setProfile);
  }, [uid]);
  return profile;
}

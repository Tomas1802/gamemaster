import Storage from 'expo-sqlite/kv-store';
import { useState } from 'react';

const NAME_KEY = 'profile.name';
export const MAX_NAME_LENGTH = 20;

export const cleanName = (name: string): string => name.trim().slice(0, MAX_NAME_LENGTH);

/** The player's display name, saved on this device only. No accounts. */
export function usePlayerName(): [string, (name: string) => void] {
  const [name, setName] = useState(() => Storage.getItemSync(NAME_KEY) ?? '');
  const save = (value: string) => {
    setName(value);
    Storage.setItemSync(NAME_KEY, cleanName(value));
  };
  return [name, save];
}

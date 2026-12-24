'use client';

import { useSyncExternalStore } from 'react';
import { EMPTY_MEMORY, Memory, parseMemory } from './memory';

const STORAGE_KEY = 'job-finder-memory-v1';

let current: Memory | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

function read(): Memory {
  try {
    return parseMemory(localStorage.getItem(STORAGE_KEY));
  } catch {
    return current ?? EMPTY_MEMORY; // Storage can be blocked.
  }
}

const getMemory = () => (current ??= read());

function subscribe(listener: () => void) {
  // Another tab changed something.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY && e.key !== null) return;
    current = read();
    listener();
  };
  listeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/** Starts from what is stored now, so two open tabs do not undo each other. */
export function updateMemory(change: (memory: Memory) => Memory) {
  current = change(read());
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Full or blocked. It still works until the page closes.
  }
  notify();
}

export const useMemory = (): Memory => useSyncExternalStore(subscribe, getMemory, () => EMPTY_MEMORY);

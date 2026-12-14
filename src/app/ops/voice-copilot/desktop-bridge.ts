"use client";

export type DesktopIncomingCall = {
  id: string;
  phone: string;
  expiresAt: number;
  displayName?: string;
};

type DesktopBridge = {
  isMacPilot?: boolean;
  notifyIncomingCall?: (call: DesktopIncomingCall) => void;
  closeIncomingCall?: (id: string) => void;
  onIncomingCall?: (callback: (call: DesktopIncomingCall) => void) => (() => void);
};

function bridge(): DesktopBridge | null {
  if (typeof window === "undefined") return null;
  return (window as Window & { neontripDesktop?: DesktopBridge }).neontripDesktop || null;
}

export function isMacPilot() {
  return bridge()?.isMacPilot === true;
}

export function notifyDesktopIncomingCall(call: DesktopIncomingCall) {
  try {
    bridge()?.notifyIncomingCall?.(call);
  } catch {
    // Native notification delivery must never interrupt the phone poller.
  }
}

export function closeDesktopIncomingCall(id: string) {
  try {
    bridge()?.closeIncomingCall?.(id);
  } catch {
    // Native notification cleanup is best effort.
  }
}

export function subscribeDesktopIncomingCall(callback: (call: DesktopIncomingCall) => void) {
  try {
    return bridge()?.onIncomingCall?.(callback) || (() => undefined);
  } catch {
    return () => undefined;
  }
}

"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { StreamChat } from "stream-chat";
import { useStaffSession } from "@/common/auth/staff-session";
import { inboxKeys } from "@/features/inbox/queries";
import { createOutboxStore, flushOutbox, type OutboxStore } from "@/features/inbox/lib/outbox-store";
import { ChatAccessError, connectStaffChat, disconnectStaffChat, onAccessDenied } from "@/features/inbox/lib/stream-client";
import { refreshesThreadList } from "@/features/inbox/lib/thread-list-events";

export type StaffChatState =
  | { status: "connecting"; client: null }
  | { status: "ready"; client: StreamChat }
  | { status: "denied" | "error"; client: null };

const StaffChatContext = createContext<StaffChatState>({ status: "connecting", client: null });

const OutboxContext = createContext<OutboxStore | null>(null);

/** The per-channel outbox that outlives the open conversation. */
export function useOutboxStore() {
  const store = useContext(OutboxContext);
  if (!store) throw new Error("useOutboxStore needs StaffChatProvider");
  return store;
}

/** The workspace's one Stream connection for the signed-in staff member (13.1). */
export function useStaffChat() {
  return useContext(StaffChatContext);
}

// Bursts of student messages coalesce into one thread-list refetch.
const REFRESH_DEBOUNCE_MS = 1500;

export function StaffChatProvider({ children }: { children: ReactNode }) {
  const { id } = useStaffSession();
  const queryClient = useQueryClient();
  const [outbox] = useState(createOutboxStore);
  const [state, setState] = useState<StaffChatState>({ status: "connecting", client: null });

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe: (() => void) | undefined;
    let stopNetwork: (() => void) | undefined;
    let stopRecovered: (() => void) | undefined;
    // A token refused mid-session: chat has already stopped. 401 goes to sign-in, 403 shows the access-ended state.
    const stopDenied = onAccessDenied((error) => {
      if (cancelled) return;
      if (error.status === 401) {
        queryClient.clear();
        window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
      } else setState({ status: "denied", client: null });
    });
    connectStaffChat()
      .then((client) => {
        if (cancelled) return;
        setState({ status: "ready", client });
        // Waiting messages of closed threads go out on reconnect or when the network returns.
        const flushAll = () => outbox.channelIds().forEach((channelId) => void flushOutbox(client, outbox, channelId));
        stopNetwork = client.networkConnection.state.subscribe((net) => net.isOnline !== false && flushAll());
        stopRecovered = client.on("connection.recovered", flushAll).unsubscribe;
        // A student's or staff member's new, edited or deleted message anywhere refreshes the thread list.
        unsubscribe = client.on((event) => {
          if (!refreshesThreadList(event)) return;
          clearTimeout(timer);
          timer = setTimeout(() => void queryClient.invalidateQueries({ queryKey: inboxKeys.threads() }), REFRESH_DEBOUNCE_MS);
        }).unsubscribe;
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setState({ status: error instanceof ChatAccessError ? "denied" : "error", client: null });
      });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      unsubscribe?.();
      stopDenied();
      stopNetwork?.();
      stopRecovered?.();
      // Leaving the workspace (sign-out) or another account: drop the connection and every cache.
      void disconnectStaffChat();
      queryClient.clear();
      outbox.clear();
    };
  }, [id, queryClient, outbox]);

  return (
    <OutboxContext.Provider value={outbox}>
      <StaffChatContext.Provider value={state}>{children}</StaffChatContext.Provider>
    </OutboxContext.Provider>
  );
}

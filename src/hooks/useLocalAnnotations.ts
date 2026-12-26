import { useEffect, useState } from "react";
import type { SearchDoc } from "../types";
import {
  getLocalAnnotations,
  type LocalAnnotations,
} from "../services/localAnnotations";
import { watchLocalSourceRevocations } from "../services/localSourcePermissions";

export const useLocalAnnotations = (docs: SearchDoc[], enabled: boolean) => {
  const [snapshot, setSnapshot] = useState<{
    docs: SearchDoc[];
    badges: LocalAnnotations;
  }>();
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    setSnapshot(undefined);
    if (!enabled || !docs.length || !chrome.permissions) return;
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      try {
        const badges = await getLocalAnnotations(docs, signal);
        if (!signal.aborted) setSnapshot({ docs, badges });
      } catch {
        // A permission or browser API failure leaves the server results usable.
      }
    };
    void load();
    const unsubscribe = watchLocalSourceRevocations(() => {
      controller.abort();
      setSnapshot(undefined);
      setRevision((value) => value + 1);
    });
    return () => {
      controller.abort();
      unsubscribe();
    };
  }, [docs, enabled, revision]);

  return enabled && snapshot?.docs === docs ? snapshot.badges : undefined;
};

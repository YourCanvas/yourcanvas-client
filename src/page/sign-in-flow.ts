import { useEffect, useRef, useState } from "react";
import type { Client } from "../lib/client.ts";
import { FrontDoorError, isLocked } from "../lib/errors.ts";
import type { Harness } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { HarnessSignIn } from "../lib/types.ts";
import { message } from "./words.ts";

export const UNDER_WAY: HarnessSignIn["state"][] = ["starting", "waiting for you", "signing in"];

interface SignInFlow {
  flow?: HarnessSignIn;
  problem?: string;
  busy: boolean;
  underWay: boolean;
  answer(code: string): Promise<boolean>;
  cancel(): Promise<void>;
  again(): void;
  leave(): void;
}

export function useSignInFlow(client: Client, harness: Harness, ended: () => void): SignInFlow {
  const [flow, setFlow] = useState<HarnessSignIn>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  const underWay = flow !== undefined && UNDER_WAY.includes(flow.state);
  const left = useRef(false);
  const onEnded = useRef(ended);
  onEnded.current = ended;

  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    const follow = async () => {
      try {
        const latest = (await client.signInFlows()).find((f) => f.harness === harness);
        if (gone || !latest) return;
        setFlow(latest);
        if (UNDER_WAY.includes(latest.state)) timer = setTimeout(follow, 1000);
        else onEnded.current();
      } catch (error) {
        if (gone) return;
        if (isLocked(error)) return setFlow((f) => f && { ...f, state: "cancelled" });
        setProblem(message(error));
        timer = setTimeout(follow, 2000);
      }
    };
    (async () => {
      setProblem(undefined);
      const before = (await client.signInFlows().catch(() => [])).find((f) => f.harness === harness);
      if (gone) return;
      if (!before || !UNDER_WAY.includes(before.state)) {
        try {
          const started = await client.startSignIn(harness);
          if (gone) return void client.cancelSignIn(harness).catch(() => {});
          setFlow(started);
        } catch (error) {
          if (!(error instanceof FrontDoorError && error.status === 409)) return gone ? undefined : setProblem(message(error));
        }
      }
      await follow();
    })();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [client, harness, round]);

  return {
    flow, problem, busy, underWay,
    async answer(code) {
      setBusy(true);
      setProblem(undefined);
      try {
        setFlow(await client.answerSignIn(harness, code));
        return true;
      } catch (error) {
        setProblem(message(error));
        return false;
      } finally {
        setBusy(false);
      }
    },
    async cancel() {
      setBusy(true);
      try {
        setFlow(await client.cancelSignIn(harness));
      } catch (error) {
        setProblem(message(error));
      } finally {
        setBusy(false);
      }
    },
    again() {
      left.current = false;
      setFlow(undefined);
      setRound((n) => n + 1);
    },
    leave() {
      if (underWay && !left.current) {
        left.current = true;
        void client.cancelSignIn(harness).catch(() => {}).finally(() => onEnded.current());
      }
    },
  };
}

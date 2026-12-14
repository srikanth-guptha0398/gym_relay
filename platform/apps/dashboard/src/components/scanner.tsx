"use client";

import type { ScanResult } from "@gymrelay/contracts";
import { BarcodeDetector, setZXingModuleOverrides } from "barcode-detector/ponyfill";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { scanAction } from "../app/(app)/attendance/actions";
import { ScanResultCard } from "./scan-result";

type Phase = "idle" | "starting" | "scanning" | "denied" | "no-camera" | "insecure" | "failed";

let decoderReady = false;
function prepareDecoder(): void {
  if (decoderReady) return;
  decoderReady = true;
  // Load the decoder from this site (copied into /public at build), not from a public CDN.
  setZXingModuleOverrides({ locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? "/zxing_reader.wasm" : prefix + path) });
}

function feedback(outcome: ScanResult["outcome"] | "error"): void {
  try {
    navigator.vibrate?.(outcome === "credited" ? 80 : outcome === "already_credited" ? [60, 60, 60] : [200]);
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const tones = outcome === "credited" ? [880] : outcome === "already_credited" ? [520, 520] : [200, 160];
    tones.forEach((hz, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = hz;
      gain.gain.value = 0.08;
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.18);
      osc.stop(ctx.currentTime + i * 0.18 + 0.14);
    });
    window.setTimeout(() => void ctx.close(), 800);
  } catch {
    // Feedback is a nicety; a browser that refuses sound must not break scanning.
  }
}

/** Camera scanner for the front desk. The decoded text is sent to the API once per code and is never kept. */
export function Scanner() {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<number | null>(null);
  const busy = useRef(false);
  const last = useRef<{ text: string; at: number } | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [shown, setShown] = useState<{ result: ScanResult | null; error: string | null } | null>(null);

  const stop = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
  }, []);

  useEffect(() => stop, [stop]);

  const handle = useCallback(
    async (text: string) => {
      const now = Date.now();
      // The same code seen again within a few seconds is the same person still holding their phone up.
      if (busy.current || (last.current && last.current.text === text && now - last.current.at < 5000)) return;
      busy.current = true;
      last.current = { text, at: now };
      const outcome = await scanAction(text, crypto.randomUUID());
      busy.current = false;
      if (outcome.ok) {
        setShown({ result: outcome.result, error: null });
        feedback(outcome.result.outcome);
        if (outcome.result.outcome !== "rejected") router.refresh();
      } else {
        setShown({ result: null, error: outcome.message });
        feedback("error");
      }
    },
    [router],
  );

  const start = useCallback(async () => {
    if (!window.isSecureContext) return setPhase("insecure");
    if (!navigator.mediaDevices?.getUserMedia) return setPhase("no-camera");
    setPhase("starting");
    try {
      prepareDecoder();
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      stream.current = media;
      const el = video.current;
      if (!el) return stop();
      el.srcObject = media;
      await el.play();
      const detector = new BarcodeDetector({ formats: ["qr_code"] });
      setPhase("scanning");
      const tick = async () => {
        if (!stream.current) return;
        try {
          if (el.readyState >= 2 && !busy.current) {
            const found = await detector.detect(el);
            const text = found[0]?.rawValue;
            if (text) await handle(text);
          }
        } catch {
          // A frame that cannot be read is skipped; the next one is tried.
        }
        timer.current = window.setTimeout(() => void tick(), 180);
      };
      void tick();
    } catch (error) {
      stop();
      const name = (error as { name?: string }).name;
      setPhase(name === "NotAllowedError" || name === "SecurityError" ? "denied" : name === "NotFoundError" || name === "OverconstrainedError" ? "no-camera" : "failed");
    }
  }, [handle, stop]);

  const idleLike = phase === "idle" || phase === "failed" || phase === "denied" || phase === "no-camera" || phase === "insecure";
  return (
    <section className="stack" aria-labelledby="scan-h">
      <h2 id="scan-h" style={{ margin: 0 }}>Scan a member&apos;s code</h2>
      <div className="scanner" hidden={phase !== "scanning" && phase !== "starting"}>
        <video ref={video} playsInline muted aria-label="Camera view" data-testid="scanner-video" />
        <div className="frame" aria-hidden="true" />
      </div>
      {idleLike ? (
        <div className="stack">
          {phase === "denied" ? <p className="msg bad" role="alert">The camera is blocked. Allow camera access for this site in the browser settings, then try again. You can still check members in below.</p> : null}
          {phase === "no-camera" ? <p className="msg bad" role="alert">No camera was found on this device. Use manual check-in below.</p> : null}
          {phase === "insecure" ? <p className="msg bad" role="alert">The camera only works on a secure (https) connection. Open this page over https, or use manual check-in below.</p> : null}
          {phase === "failed" ? <p className="msg bad" role="alert">The camera could not be started. Try again, or use manual check-in below.</p> : null}
          <div className="row">
            <button type="button" className="btn primary" onClick={() => void start()}>Start the camera</button>
          </div>
        </div>
      ) : (
        <div className="row">
          <button type="button" className="btn" onClick={() => { stop(); setPhase("idle"); }}>Stop the camera</button>
          <small>{phase === "starting" ? "Starting…" : "Hold the member's code in the frame."}</small>
        </div>
      )}
      {shown?.result ? <ScanResultCard result={shown.result} /> : null}
      {shown?.error ? <p className="msg bad" role="alert">{shown.error}</p> : null}
    </section>
  );
}

"use client";

import * as React from "react";
import jsQR from "jsqr";
import { ImageUp, ScanLine } from "lucide-react";
import { PermissionPromptCard } from "@/components/permission-prompt";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/feedback";
import { extractJoinCodeFromQr } from "@/lib/join-code";
import { queryPermissionState, type DevicePermissionState } from "@/lib/permissions-helper";

export function JoinQrScannerDialog({
  open,
  onOpenChange,
  onScanned,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onScanned: (code: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <ScannerBody
          onClose={() => onOpenChange(false)}
          onScanned={(code) => {
            onScanned(code);
            onOpenChange(false);
          }}
        />
      ) : null}
    </Dialog>
  );
}

function ScannerBody({
  onClose,
  onScanned,
}: {
  onClose: () => void;
  onScanned: (code: string) => void;
}) {
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const fileRef = React.useRef<HTMLInputElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const rafTimerRef = React.useRef<number | null>(null);
  const doneRef = React.useRef(false);
  const activeRef = React.useRef(true);

  const [permState, setPermState] = React.useState<DevicePermissionState>("prompt");
  const [status, setStatus] = React.useState<"checking" | "prompt" | "starting" | "scanning" | "error">("checking");
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [checkingPhoto, setCheckingPhoto] = React.useState(false);

  const stopCamera = React.useCallback(() => {
    if (rafTimerRef.current) {
      window.clearTimeout(rafTimerRef.current);
      rafTimerRef.current = null;
    }
    const s = streamRef.current;
    if (s) {
      for (const track of s.getTracks()) track.stop();
      streamRef.current = null;
    }
  }, []);

  const handleDecoded = React.useCallback(
    (raw: string): boolean => {
      const code = extractJoinCodeFromQr(raw);
      if (!code) {
        setErrorMsg("That QR code isn’t a Quorum trip invite. Try another one.");
        return false;
      }
      if (doneRef.current) return true;
      doneRef.current = true;
      stopCamera();
      onScanned(code);
      return true;
    },
    [onScanned, stopCamera],
  );

  const startCamera = React.useCallback(async () => {
    stopCamera();
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setPermState("unsupported");
      setStatus("error");
      setErrorMsg("Camera isn’t available in this browser. Upload a QR screenshot instead.");
      return;
    }

    setStatus("starting");
    setErrorMsg(null);

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
      } catch (firstErr) {
        // Fallback if rear camera constraint fails on laptops / older phones.
        if (
          firstErr instanceof DOMException &&
          (firstErr.name === "OverconstrainedError" || firstErr.name === "NotFoundError")
        ) {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } else {
          throw firstErr;
        }
      }

      if (!activeRef.current) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }

      setPermState("granted");
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play();
      if (!activeRef.current) return;
      setStatus("scanning");

      const scanFrame = () => {
        if (!activeRef.current || doneRef.current) return;
        const v = videoRef.current;
        const c = canvasRef.current;
        if (v && c && v.readyState === v.HAVE_ENOUGH_DATA) {
          const w = Math.min(640, v.videoWidth || 640);
          const scale = w / (v.videoWidth || 640);
          const h = Math.max(1, Math.round((v.videoHeight || 480) * scale));
          c.width = w;
          c.height = h;
          const ctx = c.getContext("2d", { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(v, 0, 0, w, h);
            const imgData = ctx.getImageData(0, 0, w, h);
            const found = jsQR(imgData.data, w, h, { inversionAttempts: "dontInvert" });
            if (found?.data && handleDecoded(found.data)) {
              return;
            }
          }
        }
        rafTimerRef.current = window.setTimeout(scanFrame, 180);
      };

      rafTimerRef.current = window.setTimeout(scanFrame, 180);
    } catch (err) {
      if (!activeRef.current) return;
      setStatus("error");
      if (err instanceof DOMException && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError")) {
        setPermState("denied");
        setErrorMsg(null);
      } else if (err instanceof DOMException && err.name === "NotFoundError") {
        setPermState("unsupported");
        setErrorMsg("No camera was found on this device. Upload a QR screenshot instead.");
      } else if (err instanceof DOMException && err.name === "NotReadableError") {
        setErrorMsg("Your camera is busy in another app. Close it and tap Try again.");
      } else {
        setErrorMsg("Couldn’t open the camera. Tap Try again or upload a QR screenshot.");
      }
    }
  }, [handleDecoded, stopCamera]);

  React.useEffect(() => {
    activeRef.current = true;

    const timer = window.setTimeout(() => {
      void queryPermissionState("camera").then((state) => {
        if (!activeRef.current) return;
        setPermState(state);
        if (state === "granted") {
          void startCamera();
        } else if (state === "unsupported") {
          setStatus("error");
          setErrorMsg("Camera isn’t available here. Upload a QR screenshot instead.");
        } else if (state === "denied") {
          setStatus("error");
        } else {
          setStatus("prompt");
        }
      });
    }, 0);

    return () => {
      activeRef.current = false;
      window.clearTimeout(timer);
      stopCamera();
    };
  }, [startCamera, stopCamera]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setCheckingPhoto(true);
    setErrorMsg(null);
    try {
      const url = URL.createObjectURL(file);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Couldn’t read that image."));
        img.src = url;
      });
      const maxDim = 1024;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Couldn’t process the image.");
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);

      const imgData = ctx.getImageData(0, 0, w, h);
      const found = jsQR(imgData.data, w, h, { inversionAttempts: "attemptBoth" });
      if (!found?.data) {
        setErrorMsg("No QR code found in that image. Try a clearer screenshot.");
        return;
      }
      handleDecoded(found.data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Couldn’t scan that image.");
    } finally {
      setCheckingPhoto(false);
    }
  };

  return (
    <DialogContent className="gap-4 sm:max-w-sm">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <ScanLine className="size-5 text-primary" aria-hidden /> Scan invite QR
        </DialogTitle>
        <DialogDescription className="text-[13px]">
          Point your camera at a friend’s trip QR code to join fast.
        </DialogDescription>
      </DialogHeader>

      {/* Camera viewfinder */}
      <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-line/80 bg-black">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className="h-full w-full object-cover"
        />
        <canvas ref={canvasRef} className="hidden" aria-hidden />

        {/* Subtle corner reticle */}
        {status === "scanning" ? (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-10 rounded-2xl border-2 border-primary/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]"
          />
        ) : null}

        {status === "checking" || status === "starting" ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/75 text-white">
            <Spinner className="size-5 text-primary" label="Starting camera" />
            <p className="text-xs text-white/80">
              {status === "checking" ? "Checking camera access…" : "Opening camera…"}
            </p>
          </div>
        ) : null}

        {status === "prompt" || status === "error" ? (
          <PermissionPromptCard
            kind="camera"
            state={status === "prompt" ? "prompt" : permState}
            description={errorMsg ?? undefined}
            onAllow={() => void startCamera()}
            className="absolute inset-0 rounded-none border-0"
          />
        ) : null}
      </div>

      {status === "scanning" && errorMsg ? (
        <p className="text-center text-xs text-destructive">{errorMsg}</p>
      ) : null}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void handlePhotoUpload(e)}
      />

      <div className="flex flex-col gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={checkingPhoto}
          onClick={() => fileRef.current?.click()}
          className="w-full"
        >
          {checkingPhoto ? <Spinner className="size-4" /> : <ImageUp className="size-4" aria-hidden />}
          {checkingPhoto ? "Reading image…" : "Upload QR screenshot"}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onClose} className="w-full text-muted-foreground">
          Enter code manually
        </Button>
      </div>
    </DialogContent>
  );
}

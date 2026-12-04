import { useCallback, useEffect, useRef, useState } from "react";
import OBR, { buildPath, isPath } from "@/lib/obr-sdk";
import {
  buildVisibleRulerOutlineCommands,
  parseRulerSyncMessage,
  RULER_BROADCAST_CHANNEL,
} from "@/lib/ruler-sync";
import type { RulerMeasurement } from "@/lib/ruler-geometry";
import type { VisionPolygon } from "@/lib/player-vision";

const BROADCAST_INTERVAL_MS = 50;
const HEARTBEAT_INTERVAL_MS = 5_000;
const REQUEST_INTERVAL_MS = 3_000;
const RULER_TIMEOUT_MS = 20_000;

export function useSharedRuler({
  isGm,
  isPlayerView,
  ruler,
  visionPolygons,
}: {
  isGm: boolean;
  isPlayerView: boolean;
  ruler: RulerMeasurement | null;
  visionPolygons: VisionPolygon[];
}) {
  const [remoteRuler, setRemoteRuler] = useState<RulerMeasurement | null>(null);
  const [syncError, setSyncError] = useState<unknown>(null);
  const rulerRef = useRef(ruler);
  const sequenceRef = useRef(0);
  const lastReceivedSequence = useRef(-1);
  const lastSentAt = useRef(0);
  const pendingRuler = useRef<RulerMeasurement | null>(null);
  const sendTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  rulerRef.current = ruler;

  const sendState = useCallback(
    (measurement: RulerMeasurement | null) => {
      if (!isGm || !OBR.isAvailable) return;
      sequenceRef.current += 1;
      void OBR.broadcast
        .sendMessage(
          RULER_BROADCAST_CHANNEL,
          { type: "state", sequence: sequenceRef.current, measurement },
          { destination: "REMOTE" },
        )
        .then(() => setSyncError(null))
        .catch((error: unknown) => setSyncError(error));
      lastSentAt.current = Date.now();
    },
    [isGm],
  );

  const publishRuler = useCallback(
    (measurement: RulerMeasurement | null) => {
      if (!isGm || !OBR.isAvailable) return;
      pendingRuler.current = measurement;
      const elapsed = Date.now() - lastSentAt.current;

      if (measurement === null || elapsed >= BROADCAST_INTERVAL_MS) {
        if (sendTimer.current !== null) {
          clearTimeout(sendTimer.current);
          sendTimer.current = null;
        }
        pendingRuler.current = null;
        sendState(measurement);
        return;
      }

      if (sendTimer.current === null) {
        sendTimer.current = setTimeout(() => {
          sendTimer.current = null;
          const queued = pendingRuler.current;
          pendingRuler.current = null;
          sendState(queued);
        }, BROADCAST_INTERVAL_MS - elapsed);
      }
    },
    [isGm, sendState],
  );

  useEffect(() => {
    if ((!isGm && !isPlayerView) || !OBR.isAvailable) return;
    let active = true;
    let receivedState = false;
    let rulerTimeout: ReturnType<typeof setTimeout> | null = null;
    const stop = OBR.broadcast.onMessage(RULER_BROADCAST_CHANNEL, (event) => {
      const message = parseRulerSyncMessage(event.data);
      if (!message) return;

      if (isGm && message.type === "request") {
        sendState(rulerRef.current);
        return;
      }
      if (!isPlayerView || message.type !== "state") return;
      if (message.sequence < lastReceivedSequence.current) return;

      lastReceivedSequence.current = message.sequence;
      receivedState = true;
      setRemoteRuler(message.measurement);
      if (rulerTimeout !== null) clearTimeout(rulerTimeout);
      rulerTimeout = message.measurement
        ? setTimeout(() => {
            if (active) setRemoteRuler(null);
          }, RULER_TIMEOUT_MS)
        : null;
    });

    let requestTimer: ReturnType<typeof setInterval> | null = null;
    if (isPlayerView) {
      void OBR.broadcast
        .sendMessage(RULER_BROADCAST_CHANNEL, { type: "request" }, { destination: "REMOTE" })
        .then(() => setSyncError(null))
        .catch((error: unknown) => setSyncError(error));
      requestTimer = setInterval(() => {
        if (receivedState || !active) return;
        void OBR.broadcast
          .sendMessage(RULER_BROADCAST_CHANNEL, { type: "request" }, { destination: "REMOTE" })
          .then(() => setSyncError(null))
          .catch((error: unknown) => setSyncError(error));
      }, REQUEST_INTERVAL_MS);
    }

    return () => {
      active = false;
      stop();
      if (requestTimer !== null) clearInterval(requestTimer);
      if (rulerTimeout !== null) clearTimeout(rulerTimeout);
    };
  }, [isGm, isPlayerView, sendState]);

  useEffect(() => {
    if (!isGm || !ruler || !OBR.isAvailable) return;
    const heartbeat = setInterval(() => sendState(rulerRef.current), HEARTBEAT_INTERVAL_MS);
    return () => clearInterval(heartbeat);
  }, [isGm, ruler, sendState]);

  useEffect(() => {
    if (!isPlayerView || !OBR.isAvailable) return;

    let active = true;
    let hasLocalPath = false;
    let pathId: string | null = null;
    let queue = Promise.resolve();
    const dpiPromise = OBR.scene.grid.getDpi();

    const syncLocalPath = async (measurement: RulerMeasurement | null) => {
      const dpi = await dpiPromise;
      const commands = measurement
        ? buildVisibleRulerOutlineCommands(measurement, dpi, visionPolygons)
        : [];
      if (commands.length === 0) {
        if (hasLocalPath && pathId) {
          await OBR.scene.local.deleteItems([pathId]);
          hasLocalPath = false;
          pathId = null;
        }
        return;
      }

      const builder = buildPath()
        .name("Shared area ruler")
        .position({ x: measurement!.start.x * dpi, y: measurement!.start.z * dpi })
        .commands(commands)
        .fillOpacity(0)
        .strokeColor("#06b6d4")
        .strokeWidth(Math.max(3, dpi * 0.02))
        .layer("CONTROL")
        .locked(true)
        .disableHit(true);
      if (pathId) builder.id(pathId);
      const nextPath = builder.build();

      if (hasLocalPath) {
        await OBR.scene.local.updateItems([nextPath.id], (items) => {
          const item = items[0];
          if (!item || !isPath(item)) return;
          item.position = nextPath.position;
          item.commands = nextPath.commands;
          item.style = nextPath.style;
        });
        setSyncError(null);
      } else {
        pathId = nextPath.id;
        await OBR.scene.local.addItems([nextPath]);
        hasLocalPath = true;
        setSyncError(null);
      }
    };

    const enqueue = (measurement: RulerMeasurement | null) => {
      queue = queue
        .then(() => (active ? syncLocalPath(measurement) : undefined))
        .catch((error: unknown) => {
          setSyncError(error);
        });
    };

    enqueue(remoteRuler);
    return () => {
      active = false;
      queue = queue
        .then(async () => {
          if (hasLocalPath && pathId) await OBR.scene.local.deleteItems([pathId]);
        })
        .catch((error: unknown) => setSyncError(error));
    };
  }, [isPlayerView, remoteRuler, visionPolygons]);

  useEffect(
    () => () => {
      if (sendTimer.current !== null) clearTimeout(sendTimer.current);
    },
    [],
  );

  return { remoteRuler, syncError, publishRuler };
}

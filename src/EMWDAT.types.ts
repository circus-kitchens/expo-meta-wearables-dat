import type { StyleProp, ViewStyle } from "react-native";

// =============================================================================
// LOG LEVEL
// =============================================================================

export type LogLevel = "debug" | "info" | "warn" | "error" | "none";

// =============================================================================
// REGISTRATION
// =============================================================================

/**
 * Registration state flow: unavailable → available → registering → registered
 *
 * `unregistering` is Android-only — iOS has no such state.
 */
export type RegistrationState =
  | "unavailable"
  | "available"
  | "registering"
  | "registered"
  | "unregistering";

// =============================================================================
// PERMISSIONS
// =============================================================================

export type Permission = "camera";

export type PermissionStatus = "granted" | "denied";

// =============================================================================
// DEVICE
// =============================================================================

export type DeviceIdentifier = string;

export type LinkState = "connected" | "disconnected" | "connecting";

export type Compatibility =
  | "compatible"
  | "undefined"
  | "deviceUpdateRequired"
  | "sdkUpdateRequired";

export type DeviceType =
  | "rayBanMeta"
  | "oakleyMetaHSTN"
  | "oakleyMetaVanguard"
  | "metaRayBanDisplay"
  | "rayBanMetaOptics"
  /** Added in SDK 0.8. */
  | "metaGlasses"
  | "unknown";

export interface Device {
  identifier: DeviceIdentifier;
  name: string;
  linkState: LinkState;
  deviceType: DeviceType;
  compatibility: Compatibility;
  /** Whether the device can render Display content. Added in SDK 0.7. */
  supportsDisplay: boolean;
}

/**
 * Per-device thermal state, reported without needing an active session (SDK 0.7+).
 */
export type ThermalLevel =
  | "unknown"
  | "none"
  | "light"
  | "moderate"
  | "severe"
  | "critical"
  | "emergency"
  | "shutdown";

export interface DeviceState {
  deviceId: DeviceIdentifier;
  thermalLevel: ThermalLevel;
}

// =============================================================================
// STREAMING
// =============================================================================

export type StreamingResolution = "high" | "medium" | "low";

export type VideoCodec = "raw" | "hvc1";

export interface StreamConfiguration {
  videoCodec: VideoCodec;
  resolution: StreamingResolution;
  /** Accepted values: 2, 7, 15, 24, 30. */
  frameRate: number;
  /** Target a specific device by identifier. When omitted, auto-selects a connected device. */
  deviceId?: DeviceIdentifier;
  /**
   * When true, the SDK delivers compressed HEVC buffers instead of decoded YUV pixel data.
   * On iOS this maps to videoCodec "hvc1". On Android it uses StreamConfiguration.compressVideo.
   * Default: false.
   */
  compressVideo?: boolean;
}

/**
 * @deprecated Renamed to {@link StreamConfiguration} to match DAT SDK 0.7+.
 * The `skipAppLaunch` option was removed from the SDK and is now ignored.
 */
export type StreamSessionConfig = StreamConfiguration;

/**
 * Camera stream state.
 *
 * iOS: `stopped → waitingForDevice → starting → streaming → paused → stopping → stopped`
 * Android: `stopped → starting → started → streaming → paused → stopping → stopped → closed`
 *
 * `waitingForDevice` is iOS-only; `started` and `closed` are Android-only.
 */
export type StreamState =
  | "stopping"
  | "stopped"
  | "waitingForDevice"
  | "starting"
  | "started"
  | "streaming"
  | "paused"
  | "closed";

/** @deprecated Renamed to {@link StreamState} to match DAT SDK 0.7+. */
export type StreamSessionState = StreamState;

/**
 * Lifecycle of the consolidated `Camera` capability introduced in DAT SDK 0.9.
 * The camera owns the hardware resource; stopping it cascades to its stream.
 */
export type CameraState = "starting" | "started" | "stopping" | "stopped";

/**
 * Metadata sent over the bridge for each video frame.
 * Actual pixel data stays on the native side (rendered via EMWDATStreamView).
 */
export interface VideoFrameMetadata {
  timestamp: number;
  width: number;
  height: number;
  /** Whether this frame contains compressed HEVC data (true) or decoded pixel data (false). */
  isCompressed?: boolean;
  /**
   * Whether this frame carries codec configuration (VPS/SPS/PPS) rather than displayable
   * video. Only meaningful when `isCompressed` is true. Added in SDK 0.7.
   */
  isCodecConfig?: boolean;
}

// =============================================================================
// PHOTO CAPTURE
// =============================================================================

export type PhotoCaptureFormat = "jpeg" | "heic";

export interface PhotoData {
  filePath: string;
  format: PhotoCaptureFormat;
  timestamp: number;
  width?: number;
  height?: number;
  base64?: string;
}

// =============================================================================
// DEVICE SESSION
// =============================================================================

/**
 * Lifecycle of a DeviceSession: idle → starting → started → paused → stopping → stopped.
 * `stopped` is terminal — create a new session via createSession().
 */
export type DeviceSessionState =
  | "idle"
  | "starting"
  | "started"
  | "paused"
  | "stopping"
  | "stopped";

/**
 * Errors that can occur during DeviceSession operations.
 *
 * Thermal, battery, peak-power, glasses-app-update and DWA cases were added in SDK 0.7–0.9.
 * `capabilityDenied`, `deviceDisconnected` and `sessionEndedByDevice` are Android-only.
 */
export type DeviceSessionErrorCode =
  | "noEligibleDevice"
  | "sessionAlreadyStopped"
  | "sessionAlreadyExists"
  | "sessionIdle"
  | "capabilityAlreadyActive"
  | "capabilityNotFound"
  | "capabilityDenied"
  | "deviceDisconnected"
  | "sessionEndedByDevice"
  | "thermalCritical"
  | "thermalEmergency"
  | "peakPowerShutdown"
  | "batteryCritical"
  | "datAppOnTheGlassesUpdateRequired"
  | "dwaUnavailable"
  | "unexpectedError";

/**
 * State of a capability (e.g. Stream) attached to a DeviceSession.
 */
export type CapabilityState = "active" | "stopped";

// =============================================================================
// MOCK DEVICE
// =============================================================================

/**
 * Configuration for enabling MockDeviceKit.
 */
export interface MockDeviceKitConfig {
  /** Whether to start in registered state. Default: true. */
  initiallyRegistered?: boolean;
  /** Whether camera permission starts as granted. Default: true. */
  initialPermissionsGranted?: boolean;
}

/**
 * Which phone camera to use as mock device camera source.
 */
export type CameraFacing = "front" | "back";

/**
 * Glasses models MockDeviceKit can simulate. Added in SDK 0.8, replacing `pairRaybanMeta()`.
 */
export type GlassesModel =
  | "rayBanMeta"
  | "oakleyMetaHSTN"
  | "oakleyMetaVanguard"
  | "rayBanMetaOptics"
  | "metaGlasses";

// =============================================================================
// ERRORS
// =============================================================================

export type WearablesErrorCode = "internalError" | "alreadyConfigured" | "configurationError";

export type RegistrationErrorCode =
  | "alreadyRegistered"
  | "configurationInvalid"
  | "metaAINotInstalled"
  | "networkUnavailable"
  /** Added in SDK 0.8. */
  | "timeout"
  /** Android-only cases surfaced via `Wearables.registrationErrorStream`. */
  | "alreadyUnregistered"
  | "failedToRegister"
  | "failedToUnregister"
  | "unknown";

export type UnregistrationErrorCode =
  | "alreadyUnregistered"
  | "configurationInvalid"
  | "metaAINotInstalled"
  /** Added in SDK 0.8. */
  | "timeout"
  | "unknown";

/**
 * Errors from `openFirmwareUpdate()` / `openDATGlassesAppUpdate()`. Added in SDK 0.7.
 */
export type NavigationErrorCode = "metaAINotInstalled" | "notRegistered";

export type PermissionErrorCode =
  | "noDevice"
  | "noDeviceWithConnection"
  | "connectionError"
  | "metaAINotInstalled"
  | "requestInProgress"
  | "requestTimeout"
  | "internalError";

export type WearablesHandleURLErrorCode = "registrationError" | "unregistrationError";

/**
 * Discriminated union — errors with associated values carry extra fields.
 *
 * Each payload also carries the originating `sessionId` and the SDK's own human-readable
 * `message`. iOS emits `internalError`, `deviceNotFound`, `deviceNotConnected`,
 * `videoStreamingError`, `thermalCritical`, `thermalEmergency`, `peakPowerShutdown`,
 * `batteryCritical` and `photoCaptureFailed`; Android emits `streamError`,
 * `criticalStreamError`, `thermalHot`, `batteryLow` and `peakPowerLimit`. Both platforms
 * emit `timeout`, `permissionDenied` and `hingesClosed`.
 */
export type StreamError =
  | { type: "internalError"; sessionId?: string; message?: string }
  | { type: "deviceNotFound"; deviceId: DeviceIdentifier; sessionId?: string; message?: string }
  | { type: "deviceNotConnected"; deviceId: DeviceIdentifier; sessionId?: string; message?: string }
  | { type: "timeout"; sessionId?: string; message?: string }
  | { type: "videoStreamingError"; sessionId?: string; message?: string }
  | { type: "permissionDenied"; sessionId?: string; message?: string }
  | { type: "hingesClosed"; sessionId?: string; message?: string }
  | { type: "thermalCritical"; sessionId?: string; message?: string }
  | { type: "thermalEmergency"; sessionId?: string; message?: string }
  | { type: "peakPowerShutdown"; sessionId?: string; message?: string }
  | { type: "batteryCritical"; sessionId?: string; message?: string }
  | { type: "photoCaptureFailed"; sessionId?: string; message?: string }
  | { type: "streamError"; sessionId?: string; message?: string }
  | { type: "criticalStreamError"; sessionId?: string; message?: string }
  | { type: "thermalHot"; sessionId?: string; message?: string }
  | { type: "batteryLow"; sessionId?: string; message?: string }
  | { type: "peakPowerLimit"; sessionId?: string; message?: string };

export type StreamErrorCode = StreamError["type"];

/** @deprecated Renamed to {@link StreamError} to match DAT SDK 0.7+. */
export type StreamSessionError = StreamError;

/** @deprecated Renamed to {@link StreamErrorCode} to match DAT SDK 0.7+. */
export type StreamSessionErrorCode = StreamErrorCode;

export type CaptureError =
  | "deviceDisconnected"
  | "notStreaming"
  | "captureInProgress"
  | "captureFailed";

export type DecoderError =
  | { type: "unexpected" }
  | { type: "cancelled" }
  | { type: "invalidFormat" }
  | { type: "configurationError"; status: number }
  | { type: "decodingFailed"; status: number };

export type DecoderErrorCode = DecoderError["type"];

// =============================================================================
// NATIVE MODULE EVENTS
// =============================================================================

/** Event map — function signatures as required by Expo NativeModule<EventsMap>. */
export type EMWDATModuleEvents = {
  onRegistrationStateChange: (payload: { state: RegistrationState }) => void;
  onDevicesChange: (payload: { devices: Device[] }) => void;
  onLinkStateChange: (payload: { deviceId: DeviceIdentifier; linkState: LinkState }) => void;
  onStreamStateChange: (payload: { sessionId?: string; state: StreamState }) => void;
  onVideoFrame: (payload: VideoFrameMetadata) => void;
  onPhotoCaptured: (payload: PhotoData) => void;
  onStreamError: (payload: StreamError) => void;
  onPermissionStatusChange: (payload: { permission: Permission; status: PermissionStatus }) => void;
  onCompatibilityChange: (payload: {
    deviceId: DeviceIdentifier;
    compatibility: Compatibility;
  }) => void;
  onDeviceSessionStateChange: (payload: { sessionId: string; state: DeviceSessionState }) => void;
  onDeviceSessionError: (payload: {
    sessionId: string;
    error: DeviceSessionErrorCode;
    message?: string;
  }) => void;
  onCapabilityStateChange: (payload: { sessionId: string; state: CapabilityState }) => void;
  /** Lifecycle of the consolidated `Camera` capability (SDK 0.9+). */
  onCameraStateChange: (payload: { sessionId: string; state: CameraState }) => void;
  /** Per-device health, including thermal level (SDK 0.7+). */
  onDeviceStateChange: (payload: DeviceState) => void;
  /**
   * Registration failures, delivered out-of-band from `RegistrationState` (SDK 0.7+).
   * Android only — on iOS registration errors are thrown by `startRegistration()`.
   */
  onRegistrationError: (payload: { error: RegistrationErrorCode; message?: string }) => void;
};

export type EMWDATEventName = keyof EMWDATModuleEvents;

// =============================================================================
// CALLBACKS (for hook consumers)
// =============================================================================

export interface MetaWearablesCallbacks {
  onRegistrationStateChange?: (state: RegistrationState) => void;
  onDevicesChange?: (devices: Device[]) => void;
  onLinkStateChange?: (deviceId: DeviceIdentifier, linkState: LinkState) => void;
  onStreamStateChange?: (state: StreamState) => void;
  onVideoFrame?: (metadata: VideoFrameMetadata) => void;
  onPhotoCaptured?: (photo: PhotoData) => void;
  onStreamError?: (error: StreamError) => void;
  onPermissionStatusChange?: (permission: Permission, status: PermissionStatus) => void;
  onCompatibilityChange?: (deviceId: DeviceIdentifier, compatibility: Compatibility) => void;
  onDeviceSessionStateChange?: (sessionId: string, state: DeviceSessionState) => void;
  onDeviceSessionError?: (
    sessionId: string,
    error: DeviceSessionErrorCode,
    message?: string
  ) => void;
  onCapabilityStateChange?: (sessionId: string, state: CapabilityState) => void;
  onCameraStateChange?: (sessionId: string, state: CameraState) => void;
  onDeviceStateChange?: (deviceId: DeviceIdentifier, thermalLevel: ThermalLevel) => void;
  onRegistrationError?: (error: RegistrationErrorCode, message?: string) => void;
}

// =============================================================================
// HOOK TYPES
// =============================================================================

export interface UseMetaWearablesOptions extends MetaWearablesCallbacks {
  /** Call configure() automatically on mount (default: true) */
  autoConfig?: boolean;
  /** Initial log level (default: "info") */
  logLevel?: LogLevel;
}

export interface UseMetaWearablesReturn {
  // State
  isConfigured: boolean;
  isConfiguring: boolean;
  configError: Error | null;
  registrationState: RegistrationState;
  permissionStatus: PermissionStatus;
  devices: Device[];
  deviceSessionStates: Record<string, DeviceSessionState>;
  deviceSessionErrors: Record<string, { error: DeviceSessionErrorCode; message?: string }>;
  capabilityStates: Record<string, CapabilityState>;
  cameraStates: Record<string, CameraState>;
  streamState: StreamState;
  /** Latest thermal level per device, keyed by device identifier. */
  thermalLevels: Record<DeviceIdentifier, ThermalLevel>;

  // Actions — configuration
  configure: () => Promise<void>;
  setLogLevel: (level: LogLevel) => void;

  // Actions — registration
  startRegistration: () => Promise<void>;
  startUnregistration: () => Promise<void>;

  // Actions — permissions
  checkPermissionStatus: (permission: Permission) => Promise<PermissionStatus>;
  requestPermission: (permission: Permission) => Promise<PermissionStatus>;

  // Actions — devices
  getDevice: (identifier: DeviceIdentifier) => Promise<Device | null>;
  refreshDevices: () => Promise<Device[]>;

  // Actions — session-based streaming
  createSession: (deviceId?: DeviceIdentifier) => Promise<string>;
  startSession: (sessionId: string) => Promise<void>;
  stopSession: (sessionId: string) => Promise<void>;
  addCameraToSession: (sessionId: string, config?: Partial<StreamConfiguration>) => Promise<void>;
  removeCameraFromSession: (sessionId: string) => Promise<void>;
  /** @deprecated Use {@link addCameraToSession} — the SDK consolidated Stream under Camera in 0.9. */
  addStreamToSession: (sessionId: string, config?: Partial<StreamConfiguration>) => Promise<void>;
  /** @deprecated Use {@link removeCameraFromSession}. */
  removeStreamFromSession: (sessionId: string) => Promise<void>;
  capturePhoto: (format?: PhotoCaptureFormat) => Promise<void>;

  // Actions — Meta AI navigation
  openFirmwareUpdate: () => Promise<void>;
  openDATGlassesAppUpdate: () => Promise<void>;

  // Actions — mock device kit
  enableMockDeviceKit: (config?: MockDeviceKitConfig) => Promise<void>;
  disableMockDeviceKit: () => Promise<void>;
  isMockDeviceKitEnabled: () => Promise<boolean>;
  pairMockDevice: (model?: GlassesModel) => Promise<string>;
  unpairMockDevice: (deviceId: string) => Promise<void>;
  mockSetPermissionStatus: (permission: Permission, status: PermissionStatus) => Promise<void>;
  mockSetPermissionRequestResult: (
    permission: Permission,
    result: PermissionStatus
  ) => Promise<void>;
  mockDeviceSetCameraFeedFromCamera: (id: string, facing: CameraFacing) => Promise<void>;
  mockDeviceTap: (id: string) => Promise<void>;
  mockDeviceTapAndHold: (id: string) => Promise<void>;
}

// =============================================================================
// VIEW PROPS
// =============================================================================

export type StreamViewResizeMode = "contain" | "cover" | "stretch";

export interface EMWDATStreamViewProps {
  isActive?: boolean;
  resizeMode?: StreamViewResizeMode;
  style?: StyleProp<ViewStyle>;
}

// =============================================================================
// CONFIG PLUGIN
// =============================================================================

export interface EMWDATPluginProps {
  /** URL scheme for Meta AI app callback (required) */
  urlScheme: string;
  /** Meta App ID (defaults to "0") */
  metaAppId?: string;
  /** Client Token from Meta Wearables Developer Center */
  clientToken?: string;
  /** Custom NSBluetoothAlwaysUsageDescription */
  bluetoothUsageDescription?: string;
  /**
   * Custom NSLocalNetworkUsageDescription. Wi-Fi transport is used for high-bandwidth
   * camera streaming; without local network access the integration falls back to Bluetooth LE.
   */
  localNetworkUsageDescription?: string;
  /** GitHub token for accessing Meta Wearables Maven packages. Falls back to GITHUB_TOKEN env var. */
  githubToken?: string;
  /** Opt out of DAT SDK crash reporting (SDK 0.9+). Default: false. */
  crashReportingOptOut?: boolean;
  /** Opt out of DAT SDK analytics/telemetry. Default: false. */
  analyticsOptOut?: boolean;
}

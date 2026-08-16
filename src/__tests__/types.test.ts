import type {
  CameraState,
  CaptureError,
  Device,
  DeviceSessionErrorCode,
  DeviceType,
  GlassesModel,
  NavigationErrorCode,
  StreamConfiguration,
  StreamError,
  StreamSessionConfig,
  StreamSessionError,
  StreamState,
  ThermalLevel,
  VideoCodec,
  VideoFrameMetadata,
} from "../EMWDAT.types";

describe("v0.5 type changes", () => {
  it("VideoCodec accepts 'hvc1' and 'raw'", () => {
    const raw: VideoCodec = "raw";
    const hvc1: VideoCodec = "hvc1";
    expect(raw).toBe("raw");
    expect(hvc1).toBe("hvc1");
  });

  it("StreamError includes thermalCritical", () => {
    const error: StreamError = { type: "thermalCritical" };
    expect(error.type).toBe("thermalCritical");
  });

  it("StreamConfiguration accepts hvc1 codec", () => {
    const config: StreamConfiguration = {
      videoCodec: "hvc1",
      resolution: "high",
      frameRate: 30,
    };
    expect(config.videoCodec).toBe("hvc1");
  });

  it("CaptureError type values", () => {
    const errors: CaptureError[] = [
      "deviceDisconnected",
      "notStreaming",
      "captureInProgress",
      "captureFailed",
    ];
    expect(errors).toHaveLength(4);
  });

  it("keeps the pre-0.7 aliases assignable", () => {
    const config: StreamSessionConfig = { videoCodec: "raw", resolution: "low", frameRate: 15 };
    const error: StreamSessionError = { type: "timeout" };
    expect(config.resolution).toBe("low");
    expect(error.type).toBe("timeout");
  });
});

describe("v0.7–0.9 type changes", () => {
  it("DeviceType includes metaGlasses (0.8)", () => {
    const type: DeviceType = "metaGlasses";
    expect(type).toBe("metaGlasses");
  });

  it("Device reports display capability (0.7)", () => {
    const device: Device = {
      identifier: "d1",
      name: "Glasses",
      linkState: "connected",
      deviceType: "metaRayBanDisplay",
      compatibility: "compatible",
      supportsDisplay: true,
    };
    expect(device.supportsDisplay).toBe(true);
  });

  it("StreamState covers both platforms' lifecycles", () => {
    const states: StreamState[] = [
      "stopped",
      "waitingForDevice",
      "starting",
      "started",
      "streaming",
      "paused",
      "stopping",
      "closed",
    ];
    expect(states).toHaveLength(8);
  });

  it("CameraState models the consolidated camera capability (0.9)", () => {
    const states: CameraState[] = ["starting", "started", "stopping", "stopped"];
    expect(states).toHaveLength(4);
  });

  it("StreamError covers the thermal, battery and peak-power cases", () => {
    const errors: StreamError[] = [
      { type: "thermalEmergency" },
      { type: "peakPowerShutdown" },
      { type: "batteryCritical" },
      { type: "photoCaptureFailed" },
      { type: "thermalHot" },
      { type: "batteryLow" },
      { type: "peakPowerLimit" },
      { type: "criticalStreamError" },
      { type: "streamError" },
    ];
    expect(errors).toHaveLength(9);
  });

  it("DeviceSessionErrorCode covers the cases added in 0.7–0.9", () => {
    const codes: DeviceSessionErrorCode[] = [
      "thermalCritical",
      "thermalEmergency",
      "peakPowerShutdown",
      "batteryCritical",
      "datAppOnTheGlassesUpdateRequired",
      "dwaUnavailable",
      "capabilityDenied",
      "deviceDisconnected",
      "sessionEndedByDevice",
    ];
    expect(codes).toHaveLength(9);
  });

  it("ThermalLevel exposes the full device-health ladder (0.7)", () => {
    const levels: ThermalLevel[] = [
      "unknown",
      "none",
      "light",
      "moderate",
      "severe",
      "critical",
      "emergency",
      "shutdown",
    ];
    expect(levels).toHaveLength(8);
  });

  it("GlassesModel lists every model MockDeviceKit can pair (0.8)", () => {
    const models: GlassesModel[] = [
      "rayBanMeta",
      "oakleyMetaHSTN",
      "oakleyMetaVanguard",
      "rayBanMetaOptics",
      "metaGlasses",
    ];
    expect(models).toHaveLength(5);
  });

  it("NavigationErrorCode covers the Meta AI navigation failures (0.7)", () => {
    const codes: NavigationErrorCode[] = ["metaAINotInstalled", "notRegistered"];
    expect(codes).toHaveLength(2);
  });

  it("VideoFrameMetadata flags codec-config frames (0.7)", () => {
    const frame: VideoFrameMetadata = {
      timestamp: 1,
      width: 504,
      height: 896,
      isCompressed: true,
      isCodecConfig: true,
    };
    expect(frame.isCodecConfig).toBe(true);
  });
});
